import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  MIX_DEFAULT_OPTIONS,
  MIX_EVENT,
  mergeMixOptions,
  type MixBootstrap,
  type MixClipView,
  type MixJob,
  type MixOptions,
  type MixResult,
  type MixState
} from '../../src-dashou/contracts/mix'

const OPTIONS_KEY = 'mix.options'

function emptyState(): MixState {
  return {
    source: '',
    sourceName: '',
    scanning: false,
    scanDone: 0,
    scanTotal: 0,
    scanNotice: '',
    clips: [],
    totalSeconds: 0,
    usableSeconds: 0,
    analyzedAll: false,
    exportDir: '',
    exportName: '',
    options: { ...MIX_DEFAULT_OPTIONS },
    running: false,
    jobs: [],
    result: null
  }
}

function readOptions(): MixOptions {
  try {
    const raw = window.localStorage.getItem(OPTIONS_KEY)
    if (raw === null) return { ...MIX_DEFAULT_OPTIONS }
    const parsed: unknown = JSON.parse(raw)
    return mergeMixOptions(MIX_DEFAULT_OPTIONS, parsed)
  } catch {
    return { ...MIX_DEFAULT_OPTIONS }
  }
}

function saveOptions(value: MixOptions): void {
  try {
    window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(value))
  } catch {
    // 记不住只影响下次默认参数
  }
}

function sameOptions(a: MixOptions, b: MixOptions): boolean {
  return (
    a.mode === b.mode &&
    a.pace === b.pace &&
    a.skipWaste === b.skipWaste &&
    a.order === b.order &&
    a.fill === b.fill &&
    a.mute === b.mute
  )
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeClip(value: MixClipView): MixClipView {
  return {
    relative: typeof value.relative === 'string' ? value.relative : '',
    name: typeof value.name === 'string' ? value.name : '',
    duration: numberOr(value.duration, 0),
    usableSeconds: typeof value.usableSeconds === 'number' ? value.usableSeconds : null
  }
}

function normalizeJob(value: MixJob): MixJob {
  const phase =
    value.phase === 'analyze' || value.phase === 'encode' ? value.phase : ''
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
    kind: 'run',
    phase,
    status,
    progress: Math.min(1, Math.max(0, numberOr(value.progress, 0))),
    message: typeof value.message === 'string' ? value.message : ''
  }
}

function normalizeResult(value: MixResult | null): MixResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    folder: typeof value.folder === 'string' ? value.folder : '',
    folderName: typeof value.folderName === 'string' ? value.folderName : '',
    outputs: Array.isArray(value.outputs)
      ? value.outputs.map((item) => ({
          name: typeof item.name === 'string' ? item.name : '',
          output: typeof item.output === 'string' ? item.output : ''
        }))
      : [],
    failed: numberOr(value.failed, 0),
    errors: Array.isArray(value.errors)
      ? value.errors.map((item) => ({
          name: typeof item.name === 'string' ? item.name : '',
          message: typeof item.message === 'string' ? item.message : ''
        }))
      : [],
    canceled: value.canceled === true,
    mode: value.mode === 'classic' ? 'classic' : 'smart',
    sourceCount: numberOr(value.sourceCount, 0),
    skippedSeconds: numberOr(value.skippedSeconds, 0),
    cpuFallbackClips: numberOr(value.cpuFallbackClips, 0)
  }
}

/** 混剪页状态桥：同步 core 事件，记住上次的合成参数与输入的时长。 */
export const useMixStore = defineStore('mix', () => {
  const state = ref<MixState>(emptyState())
  const options = ref<MixOptions>(readOptions())
  const targetText = ref('')
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null
  let optionsSync: Promise<void> = Promise.resolve()

  function syncOptionsToCore(): Promise<void> {
    const snapshot: MixOptions = { ...options.value }
    const request = optionsSync.then(() => api.mixSetOptions({ options: snapshot }))
    optionsSync = request.then(
      () => undefined,
      () => undefined
    )
    return request
  }

  const source = computed(() => state.value.source)
  const sourceName = computed(() => state.value.sourceName)
  const scanning = computed(() => state.value.scanning)
  const scanDone = computed(() => state.value.scanDone)
  const scanTotal = computed(() => state.value.scanTotal)
  const scanNotice = computed(() => state.value.scanNotice)
  const clips = computed<MixClipView[]>(() => state.value.clips)
  const totalSeconds = computed(() => state.value.totalSeconds)
  const usableSeconds = computed(() => state.value.usableSeconds)
  const analyzedAll = computed(() => state.value.analyzedAll)
  const exportDir = computed(() => state.value.exportDir)
  const exportName = computed(() => state.value.exportName)
  const running = computed(() => state.value.running)
  const jobs = computed<MixJob[]>(() => state.value.jobs)
  const result = computed<MixResult | null>(() => state.value.result)
  const busy = computed(() => state.value.running || state.value.scanning)
  const activeJob = computed(
    () =>
      state.value.jobs.find((job) => job.status === 'pending' || job.status === 'running') ?? null
  )
  const analyzing = computed(() => activeJob.value?.phase === 'analyze')
  const headerProgress = computed(() => {
    const job = activeJob.value
    if (job !== null) return job.progress
    if (state.value.scanning && state.value.scanTotal > 0) {
      return state.value.scanDone / state.value.scanTotal
    }
    return 0
  })
  const headerBusy = computed(() => busy.value)

  function applyState(next: MixState): void {
    if (!next || typeof next !== 'object') return
    state.value = {
      source: typeof next.source === 'string' ? next.source : '',
      sourceName: typeof next.sourceName === 'string' ? next.sourceName : '',
      scanning: next.scanning === true,
      scanDone: numberOr(next.scanDone, 0),
      scanTotal: numberOr(next.scanTotal, 0),
      scanNotice: typeof next.scanNotice === 'string' ? next.scanNotice : '',
      clips: Array.isArray(next.clips) ? next.clips.map(normalizeClip) : [],
      totalSeconds: numberOr(next.totalSeconds, 0),
      usableSeconds: numberOr(next.usableSeconds, 0),
      analyzedAll: next.analyzedAll === true,
      exportDir: typeof next.exportDir === 'string' ? next.exportDir : '',
      exportName: typeof next.exportName === 'string' ? next.exportName : '',
      options: { ...options.value },
      running: next.running === true,
      jobs: Array.isArray(next.jobs) ? next.jobs.map(normalizeJob) : [],
      result: normalizeResult(next.result)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<MixState>(MIX_EVENT, (event) => applyState(event.payload))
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
        const data: MixBootstrap = await api.mixBootstrap()
        applyState(data.state)
        const remote = mergeMixOptions(MIX_DEFAULT_OPTIONS, data.state.options)
        if (!sameOptions(remote, options.value)) await syncOptionsToCore()
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  function setTargetText(value: string): void {
    targetText.value = value
  }

  async function updateOptions(next: MixOptions): Promise<void> {
    const merged = mergeMixOptions(options.value, next)
    options.value = merged
    saveOptions(merged)
    state.value = { ...state.value, options: { ...merged } }
    await syncOptionsToCore()
  }

  async function pickSource(): Promise<boolean> {
    await ensureReady()
    const picked = await api.mixPickSource()
    return !picked.canceled
  }

  async function pickExport(): Promise<string | null> {
    const dir = await api.mixPickExport()
    if (dir !== null) {
      state.value = {
        ...state.value,
        exportDir: dir,
        exportName: dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
      }
    }
    return dir
  }

  async function resetExport(): Promise<void> {
    await api.mixSetExport({ path: null })
    state.value = { ...state.value, exportDir: '', exportName: '' }
  }

  async function run(targetSeconds: number): Promise<void> {
    await api.mixRun({ targetSeconds, options: { ...options.value } })
  }

  async function cancelJob(id: string): Promise<void> {
    await api.mixCancelJob(id)
  }

  async function cancelAll(): Promise<void> {
    await api.mixCancelAll()
  }

  async function clearFinished(): Promise<void> {
    await api.mixClearFinished()
  }

  async function reveal(path: string): Promise<void> {
    await api.mixRevealPath(path)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    options,
    targetText,
    source,
    sourceName,
    scanning,
    scanDone,
    scanTotal,
    scanNotice,
    clips,
    totalSeconds,
    usableSeconds,
    analyzedAll,
    exportDir,
    exportName,
    running,
    jobs,
    result,
    busy,
    activeJob,
    analyzing,
    headerProgress,
    headerBusy,
    ensureReady,
    setTargetText,
    updateOptions,
    pickSource,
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
