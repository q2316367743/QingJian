import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import { messageOf } from '../lib/format'
import {
  CONVERT_CAPABILITIES_EVENT,
  CONVERT_EVENT,
  type ConvertBinary,
  type ConvertCapabilities,
  type ConvertChunk,
  type ConvertFinishInput,
  type ConvertJob,
  type ConvertJobState,
  type ConvertPreparedImage,
  type ConvertReadChunkInput,
  type ConvertStartInput,
  type ConvertStartResult,
  type ConvertWritePageInput,
  type ConvertWritePdfInput,
  type ConvertWriteResult
} from '../../src-dashou/contracts/convert'
import {
  EVENTS,
  type JobItem,
  type JobState,
  type ModelEventPayload,
  type ModelPackId,
  type ModelState,
  type PickedResult,
  type StartJobsInput,
  type StartJobsResult
} from '../../src-dashou/types'

const PACK_TOTAL: Record<ModelPackId, number> = {
  separate: 66_762_795,
  denoise: 10_596_848,
  vad: 643_854,
  asr: 323_817_506
}

function emptyModel(pack: ModelPackId): ModelState {
  return {
    ready: false,
    downloading: false,
    progress: 0,
    received: 0,
    total: PACK_TOTAL[pack],
    error: '',
    notice: ''
  }
}

function emptyModels(): Record<ModelPackId, ModelState> {
  return {
    separate: emptyModel('separate'),
    denoise: emptyModel('denoise'),
    vad: emptyModel('vad'),
    asr: emptyModel('asr')
  }
}

function emptyConvertJobs(): ConvertJobState {
  return { jobs: [], running: false, currentId: null }
}

function emptyCapabilities(): ConvertCapabilities {
  return { known: false, encoders: [], filters: [], version: '' }
}

export const useAppStore = defineStore('app', () => {
  const ready = ref(false)
  const bootError = ref('')
  const version = ref('')
  const platform = ref('')
  const models = ref<Record<ModelPackId, ModelState>>(emptyModels())
  const model = computed(() => models.value.separate)
  const jobs = ref<JobItem[]>([])
  const running = ref(false)
  const currentId = ref<string | null>(null)
  const convertJobs = ref<ConvertJob[]>([])
  const convertRunning = ref(false)
  const convertCurrentId = ref<string | null>(null)
  const convertCapabilities = ref<ConvertCapabilities>(emptyCapabilities())
  const unlisteners: UnlistenFn[] = []
  let subscribed = false

  const currentJob = computed(() => jobs.value.find((job) => job.id === currentId.value) ?? null)
  const overallProgress = computed(() => {
    if (jobs.value.length === 0) return 0
    const total = jobs.value.reduce((sum, job) => {
      if (job.status === 'done') return sum + 1
      return sum + job.progress
    }, 0)
    return Math.round((total / jobs.value.length) * 100)
  })
  const activeCount = computed(
    () => jobs.value.filter((job) => job.status !== 'done' && job.status !== 'failed' && job.status !== 'canceled').length
  )
  const finishedCount = computed(
    () => jobs.value.filter((job) => job.status === 'done' || job.status === 'failed' || job.status === 'canceled').length
  )
  const hasRunning = computed(() => running.value || activeCount.value > 0)
  const convertCurrentJob = computed(
    () => convertJobs.value.find((job) => job.id === convertCurrentId.value) ?? null
  )
  const convertActiveCount = computed(
    () => convertJobs.value.filter((job) => job.status === 'pending' || job.status === 'running').length
  )
  const convertFinishedCount = computed(
    () =>
      convertJobs.value.filter(
        (job) => job.status === 'done' || job.status === 'failed' || job.status === 'canceled'
      ).length
  )
  const convertHasRunning = computed(() => convertRunning.value || convertActiveCount.value > 0)
  const convertOverallProgress = computed(() => {
    if (convertJobs.value.length === 0) return 0
    const total = convertJobs.value.reduce((sum, job) => {
      if (job.status === 'done') return sum + 1
      return sum + job.progress
    }, 0)
    return Math.round((total / convertJobs.value.length) * 100)
  })

  function applyModel(next: ModelEventPayload): void {
    const state: ModelState = {
      ready: next.ready,
      downloading: next.downloading,
      progress: next.progress,
      received: next.received,
      total: next.total,
      error: next.error,
      notice: next.notice
    }
    if (next.packId in models.value) {
      models.value[next.packId] = state
    }
  }

  function applyJobs(next: JobState): void {
    jobs.value = next.jobs
    running.value = next.running
    currentId.value = next.currentId
  }

  function applyConvertJobs(next: ConvertJobState): void {
    if (!next || !Array.isArray(next.jobs)) return
    convertJobs.value = next.jobs
    convertRunning.value = next.running
    convertCurrentId.value = next.currentId
  }

  function applyConvertCapabilities(next: ConvertCapabilities): void {
    if (!next || typeof next !== 'object') return
    convertCapabilities.value = {
      known: next.known === true,
      encoders: Array.isArray(next.encoders) ? next.encoders : [],
      filters: Array.isArray(next.filters) ? next.filters : [],
      version: typeof next.version === 'string' ? next.version : ''
    }
  }

  async function bootstrap(): Promise<void> {
    try {
      const state = await api.bootstrap()
      version.value = state.version
      platform.value = state.platform
      models.value = {
        separate: state.models?.separate ?? state.model,
        denoise: state.models?.denoise ?? emptyModel('denoise'),
        vad: state.models?.vad ?? emptyModel('vad'),
        asr: state.models?.asr ?? emptyModel('asr')
      }
      applyJobs(state.jobs)
      if (state.convert) {
        applyConvertJobs(state.convert.jobs ?? emptyConvertJobs())
        applyConvertCapabilities(state.convert.capabilities ?? emptyCapabilities())
      }
      ready.value = true
    } catch (error) {
      bootError.value = messageOf(error)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    const offs: UnlistenFn[] = []
    try {
      offs.push(await listen<ModelEventPayload>(EVENTS.MODEL, (event) => applyModel(event.payload)))
      offs.push(await listen<JobState>(EVENTS.JOB, (event) => applyJobs(event.payload)))
      offs.push(
        await listen<ConvertJobState>(CONVERT_EVENT, (event) => applyConvertJobs(event.payload))
      )
      offs.push(
        await listen<ConvertCapabilities>(CONVERT_CAPABILITIES_EVENT, (event) =>
          applyConvertCapabilities(event.payload)
        )
      )
      unlisteners.push(...offs)
      subscribed = true
    } catch (error) {
      for (const off of offs) off()
      throw error
    }
  }

  async function pickVideos(kind: 'files' | 'folder'): Promise<PickedResult> {
    return api.pickVideos(kind)
  }

  async function startJobs(input: StartJobsInput): Promise<StartJobsResult> {
    return api.startJobs(input)
  }

  async function cancelJob(id: string): Promise<void> {
    await api.cancelJob(id)
  }

  async function cancelAll(): Promise<void> {
    await api.cancelAll()
  }

  async function clearFinished(): Promise<void> {
    await api.clearFinished()
  }

  async function revealPath(path: string): Promise<void> {
    await api.revealPath(path)
  }

  async function downloadModel(pack: ModelPackId = 'separate'): Promise<ModelState> {
    const next = await api.downloadModel(pack)
    models.value[pack] = { ...next, notice: '' }
    return next
  }

  async function cancelDownloadModel(pack: ModelPackId = 'separate'): Promise<void> {
    const next = await api.cancelDownloadModel(pack)
    models.value[pack] = next
  }

  async function convertPick(kind: 'files' | 'folder'): Promise<PickedResult> {
    return api.convertPick(kind)
  }

  async function convertPickOutput(): Promise<string | null> {
    return api.convertPickOutput()
  }

  async function convertStart(input: ConvertStartInput): Promise<ConvertStartResult> {
    return api.convertStart(input)
  }

  async function convertCancelJob(id: string): Promise<void> {
    await api.convertCancelJob(id)
  }

  async function convertCancelAll(): Promise<void> {
    await api.convertCancelAll()
  }

  async function convertClearFinished(): Promise<void> {
    await api.convertClearFinished()
  }

  async function convertRevealPath(path: string): Promise<void> {
    await api.convertRevealPath(path)
  }

  async function convertProbeCapabilities(): Promise<ConvertCapabilities> {
    const next = await api.convertProbeCapabilities()
    applyConvertCapabilities(next)
    return next
  }

  async function ensureConvertCapabilities(): Promise<void> {
    if (convertCapabilities.value.known) return
    try {
      await convertProbeCapabilities()
    } catch {
      // 探测失败不阻塞界面，未知能力按全部可用展示
    }
  }

  async function convertReadSource(path: string): Promise<ConvertBinary> {
    return api.convertReadSource(path)
  }

  async function convertReadChunk(input: ConvertReadChunkInput): Promise<ConvertChunk> {
    return api.convertReadChunk(input)
  }

  async function convertWritePage(input: ConvertWritePageInput): Promise<ConvertWriteResult> {
    return api.convertWritePage(input)
  }

  async function convertWritePdf(input: ConvertWritePdfInput): Promise<ConvertWriteResult> {
    return api.convertWritePdf(input)
  }

  async function convertPrepareImage(
    input: { jobId: string; path: string }
  ): Promise<ConvertPreparedImage> {
    return api.convertPrepareImage(input)
  }

  async function convertFinishJob(input: ConvertFinishInput): Promise<void> {
    await api.convertFinishJob(input)
  }

  return {
    ready,
    bootError,
    version,
    platform,
    models,
    model,
    jobs,
    running,
    currentId,
    currentJob,
    overallProgress,
    activeCount,
    finishedCount,
    hasRunning,
    convertJobs,
    convertRunning,
    convertCurrentId,
    convertCurrentJob,
    convertCapabilities,
    convertActiveCount,
    convertFinishedCount,
    convertHasRunning,
    convertOverallProgress,
    bootstrap,
    subscribe,
    pickVideos,
    startJobs,
    cancelJob,
    cancelAll,
    clearFinished,
    revealPath,
    downloadModel,
    cancelDownloadModel,
    convertPick,
    convertPickOutput,
    convertStart,
    convertCancelJob,
    convertCancelAll,
    convertClearFinished,
    convertRevealPath,
    convertProbeCapabilities,
    ensureConvertCapabilities,
    convertReadSource,
    convertReadChunk,
    convertWritePage,
    convertWritePdf,
    convertPrepareImage,
    convertFinishJob
  }
})
