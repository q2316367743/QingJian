import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  MERGE_EVENT,
  type MergeBootstrap,
  type MergeClipView,
  type MergeJob,
  type MergeResult,
  type MergeState
} from '../../src-dashou/contracts/merge'

function emptyState(): MergeState {
  return {
    clips: [],
    totalSeconds: 0,
    adding: false,
    addDone: 0,
    addTotal: 0,
    addNotice: '',
    exportDir: '',
    exportName: '',
    running: false,
    jobs: [],
    result: null
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeClip(value: MergeClipView): MergeClipView {
  return {
    path: typeof value.path === 'string' ? value.path : '',
    name: typeof value.name === 'string' ? value.name : '',
    duration: numberOr(value.duration, 0)
  }
}

function normalizeJob(value: MergeJob): MergeJob {
  const status =
    value.status === 'pending' ||
    value.status === 'running' ||
    value.status === 'done' ||
    value.status === 'failed' ||
    value.status === 'canceled'
      ? value.status
      : 'pending'
  return {
    id: typeof value.id === 'string' ? value.id : '',
    status,
    progress: Math.min(1, Math.max(0, numberOr(value.progress, 0))),
    message: typeof value.message === 'string' ? value.message : ''
  }
}

function normalizeResult(value: MergeResult | null): MergeResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    output: typeof value.output === 'string' ? value.output : '',
    name: typeof value.name === 'string' ? value.name : '',
    folder: typeof value.folder === 'string' ? value.folder : '',
    folderName: typeof value.folderName === 'string' ? value.folderName : '',
    durationSeconds: numberOr(value.durationSeconds, 0),
    clipCount: numberOr(value.clipCount, 0),
    cpuFallback: value.cpuFallback === true
  }
}

function basenameOf(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
}

/** 合并页状态桥：同步 core 事件，维护待合并列表、顺序与结果。 */
export const useMergeStore = defineStore('merge', () => {
  const state = ref<MergeState>(emptyState())
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  const clips = computed<MergeClipView[]>(() => state.value.clips)
  const totalSeconds = computed(() => state.value.totalSeconds)
  const adding = computed(() => state.value.adding)
  const addDone = computed(() => state.value.addDone)
  const addTotal = computed(() => state.value.addTotal)
  const addNotice = computed(() => state.value.addNotice)
  const exportDir = computed(() => state.value.exportDir)
  const exportName = computed(() => state.value.exportName)
  const running = computed(() => state.value.running)
  const jobs = computed<MergeJob[]>(() => state.value.jobs)
  const result = computed<MergeResult | null>(() => state.value.result)
  const busy = computed(() => state.value.running || state.value.adding)
  const activeJob = computed(
    () =>
      state.value.jobs.find((job) => job.status === 'pending' || job.status === 'running') ?? null
  )
  const headerProgress = computed(() => {
    const job = activeJob.value
    if (job !== null) return job.progress
    if (state.value.adding && state.value.addTotal > 0) {
      return state.value.addDone / state.value.addTotal
    }
    return 0
  })
  const headerBusy = computed(() => busy.value)

  function applyState(next: MergeState): void {
    if (!next || typeof next !== 'object') return
    state.value = {
      clips: Array.isArray(next.clips) ? next.clips.map(normalizeClip) : [],
      totalSeconds: numberOr(next.totalSeconds, 0),
      adding: next.adding === true,
      addDone: numberOr(next.addDone, 0),
      addTotal: numberOr(next.addTotal, 0),
      addNotice: typeof next.addNotice === 'string' ? next.addNotice : '',
      exportDir: typeof next.exportDir === 'string' ? next.exportDir : '',
      exportName: typeof next.exportName === 'string' ? next.exportName : '',
      running: next.running === true,
      jobs: Array.isArray(next.jobs) ? next.jobs.map(normalizeJob) : [],
      result: normalizeResult(next.result)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<MergeState>(MERGE_EVENT, (event) => applyState(event.payload))
    } catch (error) {
      subscribed = false
      unlisten = null
      throw error
    }
  }

  async function ensureReady(): Promise<void> {
    await subscribe().catch(() => undefined)
    if (bootPromise !== null) return bootPromise
    bootPromise = (async () => {
      try {
        const data: MergeBootstrap = await api.mergeBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function pick(): Promise<boolean> {
    await ensureReady()
    return api.mergePick()
  }

  async function collectPaths(paths: readonly string[]): Promise<void> {
    await api.mergeCollectPaths({ paths: [...paths] })
  }

  async function reorder(paths: readonly string[]): Promise<void> {
    const previous = state.value.clips
    const map = new Map(previous.map((clip) => [clip.path, clip]))
    const next: MergeClipView[] = []
    for (const path of paths) {
      const clip = map.get(path)
      if (clip === undefined) {
        throw new Error('顺序没有同步好，请重试。')
      }
      next.push(clip)
    }
    if (next.length !== previous.length) {
      throw new Error('顺序没有同步好，请重试。')
    }
    state.value = { ...state.value, clips: next }
    try {
      await api.mergeReorder({ paths: [...paths] })
    } catch (error) {
      state.value = { ...state.value, clips: previous }
      throw error
    }
  }

  async function remove(path: string): Promise<void> {
    await api.mergeRemove({ path })
  }

  async function clear(): Promise<void> {
    await api.mergeClear()
  }

  async function pickExport(): Promise<string | null> {
    const dir = await api.mergePickExport()
    if (dir !== null) {
      state.value = { ...state.value, exportDir: dir, exportName: basenameOf(dir) }
    }
    return dir
  }

  async function resetExport(): Promise<void> {
    await api.mergeSetExport({ path: null })
    state.value = { ...state.value, exportDir: '', exportName: '' }
  }

  async function run(): Promise<void> {
    await api.mergeRun()
  }

  async function cancelJob(id: string): Promise<void> {
    await api.mergeCancelJob(id)
  }

  async function cancelAll(): Promise<void> {
    await api.mergeCancelAll()
  }

  async function clearFinished(): Promise<void> {
    await api.mergeClearFinished()
  }

  async function reveal(path: string): Promise<void> {
    await api.mergeRevealPath(path)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    clips,
    totalSeconds,
    adding,
    addDone,
    addTotal,
    addNotice,
    exportDir,
    exportName,
    running,
    jobs,
    result,
    busy,
    activeJob,
    headerProgress,
    headerBusy,
    ensureReady,
    pick,
    collectPaths,
    reorder,
    remove,
    clear,
    pickExport,
    resetExport,
    run,
    cancelJob,
    cancelAll,
    clearFinished,
    reveal,
    unlistenAll
  }
})
