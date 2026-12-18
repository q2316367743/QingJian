import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import { useAppStore } from './app'
import {
  ORGANIZE_EVENT,
  type OrganizeBatchInfo,
  type OrganizeBootstrap,
  type OrganizeJob,
  type OrganizeJobKind,
  type OrganizePlanEdits,
  type OrganizePlanView,
  type OrganizePickSourceResult,
  type OrganizeResult,
  type OrganizeState
} from '../../src-dashou/contracts/organize'

const AI_CONSENT_KEY = 'qingjian.organize.aiConsent'

function emptyState(): OrganizeState {
  return {
    root: '',
    rootName: '',
    scanning: false,
    scanDone: 0,
    scanTotal: 0,
    scanError: '',
    batches: [],
    plan: null,
    result: null,
    jobs: [],
    running: false,
    currentJobId: null,
    aiAvailable: false,
    vadReady: false
  }
}

function readAiConsent(): boolean {
  try {
    return window.localStorage.getItem(AI_CONSENT_KEY) === '1'
  } catch {
    return false
  }
}

/** 整理页的状态桥：同步 core 事件、方案编辑、智能复核与移动。 */
export const useOrganizeStore = defineStore('organize', () => {
  const app = useAppStore()
  const state = ref<OrganizeState>(emptyState())
  const bootstrapped = ref(false)
  const booting = ref(false)
  const sourceRoot = ref('')
  const sourceName = ref('')
  const lastRoot = ref('')
  const lastRootName = ref('')
  const updating = ref(false)
  const opening = ref(false)
  const aiConsented = ref(readAiConsent())
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null
  const waiters: Array<{ done: () => boolean }> = []

  const plan = computed(() => state.value.plan)
  const batches = computed<OrganizeBatchInfo[]>(() => state.value.batches)
  const result = computed<OrganizeResult | null>(() => state.value.result)
  const scanning = computed(() => state.value.scanning)
  const vadReady = computed(() => app.models.vad.ready || state.value.vadReady)
  const hasSource = computed(() => sourceRoot.value !== '')
  const scanJob = computed<OrganizeJob | null>(
    () =>
      state.value.jobs.find(
        (job) => job.kind === 'scan' && (job.status === 'pending' || job.status === 'running')
      ) ?? null
  )
  const reviewJob = computed<OrganizeJob | null>(
    () =>
      state.value.jobs.find(
        (job) => job.kind === 'review' && (job.status === 'pending' || job.status === 'running')
      ) ?? null
  )
  const moveJob = computed<OrganizeJob | null>(
    () =>
      state.value.jobs.find(
        (job) => job.kind === 'move' && (job.status === 'pending' || job.status === 'running')
      ) ?? null
  )
  const activeJob = computed<OrganizeJob | null>(
    () => moveJob.value ?? reviewJob.value ?? scanJob.value ?? null
  )
  const headerProgress = computed(() => {
    if (scanning.value) {
      return state.value.scanTotal > 0 ? state.value.scanDone / state.value.scanTotal : 0
    }
    return activeJob.value?.progress ?? 0
  })
  const headerBusy = computed(() => scanning.value || state.value.running)

  function applyState(next: OrganizeState): void {
    if (!next || typeof next !== 'object' || !Array.isArray(next.jobs)) return
    state.value = {
      ...next,
      batches: Array.isArray(next.batches) ? next.batches : [],
      jobs: next.jobs
    }
    if (typeof next.root === 'string' && next.root !== '') {
      sourceRoot.value = next.root
      sourceName.value = typeof next.rootName === 'string' ? next.rootName : ''
      lastRoot.value = next.root
      lastRootName.value = sourceName.value
    }
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      const waiter = waiters[index]
      if (waiter !== undefined && waiter.done()) waiters.splice(index, 1)
    }
  }

  function jobIds(kind: OrganizeJobKind): Set<string> {
    return new Set(state.value.jobs.filter((job) => job.kind === kind).map((job) => job.id))
  }

  function terminalJob(kind: OrganizeJobKind, before: Set<string>): OrganizeJob | null {
    const jobs = state.value.jobs.filter((job) => job.kind === kind && !before.has(job.id))
    for (let index = jobs.length - 1; index >= 0; index -= 1) {
      const job = jobs[index]
      if (job !== undefined && job.status !== 'pending' && job.status !== 'running') return job
    }
    return null
  }

  /** 后台任务启动后由 core 事件推进度与终态，这里等这一项任务结束再返回结果。 */
  function waitTerminal(kind: OrganizeJobKind, before: Set<string>): Promise<OrganizeJob> {
    const existing = terminalJob(kind, before)
    if (existing !== null) return Promise.resolve(existing)
    return new Promise((resolve) => {
      waiters.push({
        done: () => {
          const job = terminalJob(kind, before)
          if (job === null) return false
          resolve(job)
          return true
        }
      })
    })
  }

  function applyBootstrap(data: OrganizeBootstrap): void {
    if (!data || typeof data !== 'object') return
    applyState(data.state)
    if (typeof data.lastRoot === 'string') lastRoot.value = data.lastRoot
    if (typeof data.lastRootName === 'string') lastRootName.value = data.lastRootName
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listen<OrganizeState>(ORGANIZE_EVENT, (event) => applyState(event.payload))
    } catch (error) {
      subscribed = false
      unlisten = null
      throw error
    }
  }

  async function bootstrap(): Promise<void> {
    if (bootstrapped.value) return
    if (bootPromise !== null) return bootPromise
    booting.value = true
    bootPromise = (async () => {
      try {
        const data = await api.organizeBootstrap()
        applyBootstrap(data)
        bootstrapped.value = true
      } finally {
        booting.value = false
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function ensureReady(): Promise<void> {
    await subscribe().catch(() => undefined)
    await bootstrap()
  }

  async function pickSource(): Promise<OrganizePickSourceResult> {
    const picked = await api.organizePickSource()
    if (!picked.canceled) {
      sourceRoot.value = picked.root
      sourceName.value = picked.name
      lastRoot.value = picked.root
      lastRootName.value = picked.name
    }
    return picked
  }

  async function scan(): Promise<void> {
    if (sourceRoot.value === '') throw new Error('请先选择要整理的文件夹。')
    await api.organizeScan({ root: sourceRoot.value })
  }

  async function scanLast(): Promise<void> {
    if (lastRoot.value === '') throw new Error('请先选择要整理的文件夹。')
    sourceRoot.value = lastRoot.value
    sourceName.value = lastRootName.value
    await scan()
  }

  function setPlan(view: OrganizePlanView): void {
    state.value = { ...state.value, plan: view }
  }

  async function openPlan(batchId: string): Promise<OrganizePlanView> {
    opening.value = true
    try {
      const view = await api.organizePlan({ batchId })
      setPlan(view)
      return view
    } finally {
      opening.value = false
    }
  }

  async function updatePlan(edits: OrganizePlanEdits): Promise<OrganizePlanView> {
    const current = state.value.plan
    if (current === null) throw new Error('方案已经失效，请重新打开这一批。')
    updating.value = true
    try {
      const view = await api.organizeUpdatePlan({ planId: current.planId, edits })
      setPlan(view)
      return view
    } finally {
      updating.value = false
    }
  }

  function closePlan(): void {
    state.value = { ...state.value, plan: null }
  }

  async function review(): Promise<OrganizePlanView> {
    const current = state.value.plan
    if (current === null) throw new Error('方案已经失效，请重新打开这一批。')
    const before = jobIds('review')
    await api.organizeReview({ planId: current.planId })
    const job = await waitTerminal('review', before)
    const view = state.value.plan
    if (view === null) throw new Error('方案已经失效，请重新打开这一批。')
    if (view.review === 'running') {
      const fallback: OrganizePlanView = {
        ...view,
        review: job.status === 'done' ? 'done' : 'failed',
        reviewMessage: job.status === 'failed' ? job.message : '智能复核已取消，先用这版方案。'
      }
      setPlan(fallback)
      return fallback
    }
    return view
  }

  async function execute(): Promise<OrganizeResult> {
    const current = state.value.plan
    if (current === null) throw new Error('方案已经失效，请重新打开这一批。')
    const before = jobIds('move')
    await api.organizeExecute({ planId: current.planId })
    const job = await waitTerminal('move', before)
    const next = state.value.result
    if (next !== null) return next
    if (job.status === 'canceled') throw new Error('已取消整理，文件都还在原处。')
    throw new Error(job.message !== '' ? job.message : '整理没有成功，请稍后再试。')
  }

  async function cancelScan(): Promise<void> {
    const job = scanJob.value
    if (job !== null) await api.organizeCancelJob(job.id)
  }

  async function cancelActive(): Promise<void> {
    const job = activeJob.value
    if (job !== null) await api.organizeCancelJob(job.id)
  }

  async function clearFinished(): Promise<void> {
    await api.organizeClearFinished()
  }

  async function reveal(path: string): Promise<void> {
    await api.organizeRevealPath(path)
  }

  function rememberAiConsent(): void {
    aiConsented.value = true
    try {
      window.localStorage.setItem(AI_CONSENT_KEY, '1')
    } catch {
      // 存不下只影响下次是否还要确认
    }
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    bootstrapped,
    booting,
    sourceRoot,
    sourceName,
    lastRoot,
    lastRootName,
    updating,
    opening,
    aiConsented,
    plan,
    batches,
    result,
    scanning,
    vadReady,
    hasSource,
    scanJob,
    reviewJob,
    moveJob,
    activeJob,
    headerProgress,
    headerBusy,
    ensureReady,
    pickSource,
    scan,
    scanLast,
    openPlan,
    updatePlan,
    closePlan,
    review,
    execute,
    cancelScan,
    cancelActive,
    clearFinished,
    reveal,
    rememberAiConsent,
    unlistenAll
  }
})
