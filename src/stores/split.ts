import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  SPLIT_DEFAULT_SENSITIVITY,
  SPLIT_EVENT,
  isShotSensitivity,
  type ShotSensitivity,
  type SplitBootstrap,
  type SplitInputView,
  type SplitJob,
  type SplitResult,
  type SplitState,
  type SplitStartInput
} from '../../src-dashou/contracts/split'

const SENSITIVITY_KEY = 'split.shotSensitivity'

function emptyState(): SplitState {
  return {
    input: null,
    exportDir: '',
    exportName: '',
    running: false,
    jobs: [],
    result: null
  }
}

function readSensitivity(): ShotSensitivity {
  try {
    const stored = window.localStorage.getItem(SENSITIVITY_KEY)
    return isShotSensitivity(stored) ? stored : SPLIT_DEFAULT_SENSITIVITY
  } catch {
    return SPLIT_DEFAULT_SENSITIVITY
  }
}

function normalizeInput(value: SplitInputView | null): SplitInputView | null {
  if (!value || typeof value !== 'object' || typeof value.path !== 'string') return null
  return {
    path: value.path,
    name: typeof value.name === 'string' ? value.name : '',
    isDir: value.isDir === true
  }
}

function normalizeResult(value: SplitResult | null): SplitResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    folder: typeof value.folder === 'string' ? value.folder : '',
    folderName: typeof value.folderName === 'string' ? value.folderName : '',
    clips: Array.isArray(value.clips) ? value.clips : [],
    errors: Array.isArray(value.errors) ? value.errors : [],
    notes: Array.isArray(value.notes) ? value.notes : [],
    cpuFallbackClips: typeof value.cpuFallbackClips === 'number' ? value.cpuFallbackClips : 0,
    canceled: value.canceled === true
  }
}

/** 分割页状态桥：同步 core 事件，记住镜头检测灵敏度。 */
export const useSplitStore = defineStore('split', () => {
  const state = ref<SplitState>(emptyState())
  const sensitivity = ref<ShotSensitivity>(readSensitivity())
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  const input = computed<SplitInputView | null>(() => state.value.input)
  const exportDir = computed(() => state.value.exportDir)
  const exportName = computed(() => state.value.exportName)
  const running = computed(() => state.value.running)
  const jobs = computed<SplitJob[]>(() => state.value.jobs)
  const result = computed<SplitResult | null>(() => state.value.result)
  const busy = computed(() => state.value.running)
  const activeJob = computed(
    () =>
      state.value.jobs.find((job) => job.status === 'pending' || job.status === 'running') ?? null
  )
  const headerProgress = computed(() => activeJob.value?.progress ?? 0)
  const headerBusy = computed(() => busy.value)

  function applyState(next: SplitState): void {
    if (!next || typeof next !== 'object') return
    state.value = {
      input: normalizeInput(next.input),
      exportDir: typeof next.exportDir === 'string' ? next.exportDir : '',
      exportName: typeof next.exportName === 'string' ? next.exportName : '',
      running: next.running === true,
      jobs: Array.isArray(next.jobs) ? next.jobs : [],
      result: normalizeResult(next.result)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<SplitState>(SPLIT_EVENT, (event) => applyState(event.payload))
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
        const data: SplitBootstrap = await api.splitBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  function setSensitivity(next: ShotSensitivity): void {
    if (!isShotSensitivity(next)) return
    sensitivity.value = next
    try {
      window.localStorage.setItem(SENSITIVITY_KEY, next)
    } catch {
      // 记不住只影响下次默认灵敏度
    }
  }

  async function pickInput(kind: 'file' | 'folder'): Promise<boolean> {
    const picked = await api.splitPickInput(kind)
    if (picked.canceled) return false
    state.value = {
      ...state.value,
      input: { path: picked.path, name: picked.name, isDir: picked.isDir }
    }
    return true
  }

  async function setInput(path: string): Promise<void> {
    await api.splitSetInput({ path })
  }

  async function pickOutput(): Promise<string | null> {
    const dir = await api.splitPickOutput()
    if (dir !== null) {
      state.value = {
        ...state.value,
        exportDir: dir,
        exportName: dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
      }
    }
    return dir
  }

  async function setOutput(path: string | null): Promise<void> {
    await api.splitSetOutput({ path })
  }

  async function run(next: SplitStartInput): Promise<void> {
    await api.splitRun(next)
  }

  async function cancelJob(id: string): Promise<void> {
    await api.splitCancelJob(id)
  }

  async function cancelAll(): Promise<void> {
    await api.splitCancelAll()
  }

  async function clearFinished(): Promise<void> {
    await api.splitClearFinished()
  }

  async function reveal(path: string): Promise<void> {
    await api.splitRevealPath(path)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    input,
    exportDir,
    exportName,
    running,
    jobs,
    result,
    busy,
    activeJob,
    headerProgress,
    headerBusy,
    sensitivity,
    ensureReady,
    setSensitivity,
    pickInput,
    setInput,
    pickOutput,
    setOutput,
    run,
    cancelJob,
    cancelAll,
    clearFinished,
    reveal,
    unlistenAll
  }
})
