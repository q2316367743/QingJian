import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import { messageOf } from '../lib/format'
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
  denoise: 10_596_848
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
  return { separate: emptyModel('separate'), denoise: emptyModel('denoise') }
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
    if (next.packId === 'separate' || next.packId === 'denoise') {
      models.value[next.packId] = state
    }
  }

  function applyJobs(next: JobState): void {
    jobs.value = next.jobs
    running.value = next.running
    currentId.value = next.currentId
  }

  async function bootstrap(): Promise<void> {
    try {
      const state = await api.bootstrap()
      version.value = state.version
      platform.value = state.platform
      models.value = {
        separate: state.models?.separate ?? state.model,
        denoise: state.models?.denoise ?? emptyModel('denoise')
      }
      applyJobs(state.jobs)
      ready.value = true
    } catch (error) {
      bootError.value = messageOf(error)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    const offModel = await listen<ModelEventPayload>(EVENTS.MODEL, (event) => applyModel(event.payload))
    try {
      const offJobs = await listen<JobState>(EVENTS.JOB, (event) => applyJobs(event.payload))
      unlisteners.push(offModel, offJobs)
      subscribed = true
    } catch (error) {
      offModel()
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
    bootstrap,
    subscribe,
    pickVideos,
    startJobs,
    cancelJob,
    cancelAll,
    clearFinished,
    revealPath,
    downloadModel,
    cancelDownloadModel
  }
})
