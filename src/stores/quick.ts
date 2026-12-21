import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  QUICK_EVENT,
  type QuickBlock,
  type QuickBootstrap,
  type QuickJob,
  type QuickResult,
  type QuickSourceView,
  type QuickState
} from '../../src-dashou/contracts/quick'
import {
  quickBlocks,
  quickKeptSegments,
  quickSegmentsDuration
} from '../../src-dashou/features/quick/rules'

function emptyState(): QuickState {
  return {
    source: null,
    loading: false,
    loadingText: '',
    waveLoading: false,
    waveform: [],
    cuts: [],
    removed: [false],
    exportDir: '',
    exportName: '',
    running: false,
    jobs: [],
    result: null,
    notice: ''
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeSource(value: QuickSourceView | null): QuickSourceView | null {
  if (!value || typeof value !== 'object') return null
  return {
    name: typeof value.name === 'string' ? value.name : '视频',
    duration: Math.max(0, numberOr(value.duration, 0)),
    hasAudio: value.hasAudio === true,
    previewPath: typeof value.previewPath === 'string' ? value.previewPath : '',
    startOffset: Math.max(0, numberOr(value.startOffset, 0))
  }
}

function normalizeJob(value: QuickJob): QuickJob {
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

function normalizeResult(value: QuickResult | null): QuickResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    output: typeof value.output === 'string' ? value.output : '',
    name: typeof value.name === 'string' ? value.name : '',
    folder: typeof value.folder === 'string' ? value.folder : '',
    folderName: typeof value.folderName === 'string' ? value.folderName : '',
    durationSeconds: numberOr(value.durationSeconds, 0),
    segmentCount: numberOr(value.segmentCount, 0),
    removedSeconds: numberOr(value.removedSeconds, 0),
    cpuFallback: value.cpuFallback === true
  }
}

function normalizeWaveform(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const out: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isFinite(item)) continue
    out.push(Math.min(1, Math.max(0, item)))
  }
  return out
}

function normalizeCuts(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const cuts = value
    .filter((item): item is number => typeof item === 'number' && Number.isFinite(item) && item > 0)
    .sort((a, b) => a - b)
  return cuts.filter((cut, index) => index === 0 || cut !== cuts[index - 1])
}

function basenameOf(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
}

/** 快剪页状态桥：同步 core 事件，维护当前视频、波形、切点分块与导出结果。 */
export const useQuickStore = defineStore('quick', () => {
  const state = ref<QuickState>(emptyState())
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  const source = computed<QuickSourceView | null>(() => state.value.source)
  const loading = computed(() => state.value.loading)
  const loadingText = computed(() => state.value.loadingText)
  const waveLoading = computed(() => state.value.waveLoading)
  const waveform = computed(() => state.value.waveform)
  const cuts = computed(() => state.value.cuts)
  const removed = computed(() => state.value.removed)
  const exportDir = computed(() => state.value.exportDir)
  const exportName = computed(() => state.value.exportName)
  const running = computed(() => state.value.running)
  const jobs = computed<QuickJob[]>(() => state.value.jobs)
  const result = computed<QuickResult | null>(() => state.value.result)
  const notice = computed(() => state.value.notice)
  const busy = computed(() => state.value.loading || state.value.running)
  const blocks = computed<QuickBlock[]>(() => {
    const current = state.value.source
    if (current === null) return []
    return quickBlocks(state.value.cuts, state.value.removed, current.duration)
  })
  const keptSegments = computed(() => {
    const current = state.value.source
    if (current === null) return []
    return quickKeptSegments(state.value.cuts, state.value.removed, current.duration)
  })
  const keptCount = computed(() => keptSegments.value.length)
  const keptSeconds = computed(() => quickSegmentsDuration(keptSegments.value))
  const removedCount = computed(() => blocks.value.filter((block) => block.removed).length)
  const activeJob = computed(
    () =>
      state.value.jobs.find((job) => job.status === 'pending' || job.status === 'running') ?? null
  )
  const headerProgress = computed(() => activeJob.value?.progress ?? 0)
  const headerBusy = computed(() => busy.value)

  function applyState(next: QuickState): void {
    if (!next || typeof next !== 'object') return
    const cutsNext = normalizeCuts(next.cuts)
    const rawRemoved = Array.isArray(next.removed) ? next.removed : []
    const removedNext: boolean[] = []
    for (let index = 0; index <= cutsNext.length; index += 1) {
      removedNext.push(rawRemoved[index] === true)
    }
    state.value = {
      source: normalizeSource(next.source),
      loading: next.loading === true,
      loadingText: typeof next.loadingText === 'string' ? next.loadingText : '',
      waveLoading: next.waveLoading === true,
      waveform: normalizeWaveform(next.waveform),
      cuts: cutsNext,
      removed: removedNext,
      exportDir: typeof next.exportDir === 'string' ? next.exportDir : '',
      exportName: typeof next.exportName === 'string' ? next.exportName : '',
      running: next.running === true,
      jobs: Array.isArray(next.jobs) ? next.jobs.map(normalizeJob) : [],
      result: normalizeResult(next.result),
      notice: typeof next.notice === 'string' ? next.notice : ''
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<QuickState>(QUICK_EVENT, (event) => applyState(event.payload))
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
        const data: QuickBootstrap = await api.quickBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function pick(): Promise<boolean> {
    await ensureReady()
    return api.quickPick()
  }

  async function collectPaths(paths: readonly string[]): Promise<void> {
    await api.quickCollectPaths({ paths: [...paths] })
  }

  async function addCut(time: number): Promise<void> {
    await api.quickAddCut({ time })
  }

  async function removeCut(index: number): Promise<void> {
    await api.quickRemoveCut({ index })
  }

  async function toggleBlock(index: number): Promise<void> {
    await api.quickToggleBlock({ index })
  }

  async function clearCuts(): Promise<void> {
    await api.quickClearCuts()
  }

  async function pickExport(): Promise<string | null> {
    const dir = await api.quickPickExport()
    if (dir !== null) {
      state.value = { ...state.value, exportDir: dir, exportName: basenameOf(dir) }
    }
    return dir
  }

  async function resetExport(): Promise<void> {
    await api.quickSetExport({ path: null })
    state.value = { ...state.value, exportDir: '', exportName: '' }
  }

  async function run(): Promise<void> {
    await api.quickRun()
  }

  async function cancelJob(id: string): Promise<void> {
    await api.quickCancelJob(id)
  }

  async function cancelAll(): Promise<void> {
    await api.quickCancelAll()
  }

  async function clearFinished(): Promise<void> {
    await api.quickClearFinished()
  }

  async function reveal(path: string): Promise<void> {
    await api.quickRevealPath(path)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    source,
    loading,
    loadingText,
    waveLoading,
    waveform,
    cuts,
    removed,
    exportDir,
    exportName,
    running,
    jobs,
    result,
    notice,
    busy,
    blocks,
    keptSegments,
    keptCount,
    keptSeconds,
    removedCount,
    activeJob,
    headerProgress,
    headerBusy,
    ensureReady,
    pick,
    collectPaths,
    addCut,
    removeCut,
    toggleBlock,
    clearCuts,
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
