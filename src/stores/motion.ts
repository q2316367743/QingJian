import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  MOTION_AMPS,
  MOTION_CURVES,
  MOTION_DEFAULT_AMP,
  MOTION_DEFAULT_CURVE,
  MOTION_DEFAULT_LOOK,
  MOTION_DEFAULT_STYLE,
  MOTION_EVENT,
  MOTION_LOOKS,
  MOTION_STYLES,
  type MotionBootstrap,
  type MotionCollectResult,
  type MotionFileView,
  type MotionOptionsInput,
  type MotionPreviewView,
  type MotionResult,
  type MotionState,
  type MotionViewResult
} from '../../src-dashou/contracts/motion'

interface RecordLike {
  [key: string]: unknown
}

function isRecord(value: unknown): value is RecordLike {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickOption<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  if (typeof value !== 'string') return fallback
  const matched = options.find((option) => option === value)
  return matched ?? fallback
}

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

function normalizeFiles(value: unknown): MotionFileView[] {
  if (!Array.isArray(value)) return []
  const out: MotionFileView[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    out.push({
      name: typeof item.name === 'string' ? item.name : '',
      video: item.video === true
    })
  }
  return out
}

function normalizeResult(value: unknown): MotionResult | null {
  if (!isRecord(value)) return null
  const outputs = Array.isArray(value.outputs)
    ? value.outputs
        .filter(isRecord)
        .map((item) => ({
          name: typeof item.name === 'string' ? item.name : '',
          path: typeof item.path === 'string' ? item.path : ''
        }))
        .filter((item) => item.path !== '')
    : []
  const errors = Array.isArray(value.errors)
    ? value.errors
        .filter(isRecord)
        .map((item) => ({
          name: typeof item.name === 'string' ? item.name : '',
          message: typeof item.message === 'string' ? item.message : ''
        }))
        .filter((item) => item.message !== '')
    : []
  return {
    outputs,
    errors,
    folder: typeof value.folder === 'string' ? value.folder : '',
    folderName: typeof value.folderName === 'string' ? value.folderName : '',
    single: value.single === true,
    canceled: value.canceled === true
  }
}

function emptyState(): MotionState {
  return {
    available: false,
    unavailable: '',
    style: MOTION_DEFAULT_STYLE,
    amp: MOTION_DEFAULT_AMP,
    curve: MOTION_DEFAULT_CURVE,
    look: MOTION_DEFAULT_LOOK,
    outputName: '',
    files: [],
    previewIndex: 0,
    hasPreview: false,
    analyzing: null,
    running: false,
    progress: 0,
    message: '',
    result: null
  }
}

function normalizeState(previous: MotionState, raw: unknown): MotionState {
  if (!isRecord(raw)) return previous
  const analyzing = raw.analyzing
  return {
    available: typeof raw.available === 'boolean' ? raw.available : previous.available,
    unavailable: typeof raw.unavailable === 'string' ? raw.unavailable : previous.unavailable,
    style: pickOption(raw.style, MOTION_STYLES, previous.style),
    amp: pickOption(raw.amp, MOTION_AMPS, previous.amp),
    curve: pickOption(raw.curve, MOTION_CURVES, previous.curve),
    look: pickOption(raw.look, MOTION_LOOKS, previous.look),
    outputName: typeof raw.outputName === 'string' ? raw.outputName : '',
    files: normalizeFiles(raw.files),
    previewIndex:
      typeof raw.previewIndex === 'number' && Number.isFinite(raw.previewIndex) && raw.previewIndex >= 0
        ? Math.floor(raw.previewIndex)
        : 0,
    hasPreview: raw.hasPreview === true,
    analyzing:
      analyzing === null
        ? null
        : typeof analyzing === 'number' && Number.isFinite(analyzing)
          ? clamp01(analyzing, 0)
          : previous.analyzing,
    running: raw.running === true,
    progress: clamp01(raw.progress, 0),
    message: typeof raw.message === 'string' ? raw.message : '',
    result: normalizeResult(raw.result)
  }
}

/** 运镜页状态桥：同步 core 的素材、取景器预览、进度与结果，按需读取录屏小图帧。 */
export const useMotionStore = defineStore('motion', () => {
  const state = ref<MotionState>(emptyState())
  const view = ref<MotionPreviewView | null>(null)
  const viewError = ref('')
  const localBusy = ref(false)
  const viewSyncing = ref(false)
  const booted = ref(false)
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null
  let refreshSerial = 0
  let frameGeneration = -1
  const frameCache = new Map<number, string>()
  const framePending = new Map<number, Promise<string | null>>()

  const running = computed(() => state.value.running)
  const busy = computed(
    () => localBusy.value || viewSyncing.value || state.value.running || state.value.analyzing !== null
  )
  const progress = computed(() => state.value.progress)
  const message = computed(() => state.value.message)
  const result = computed(() => state.value.result)
  const hasPreview = computed(() => state.value.hasPreview && view.value !== null)

  function resetFrames(generation: number): void {
    if (generation === frameGeneration) return
    frameGeneration = generation
    frameCache.clear()
    framePending.clear()
  }

  function setView(next: MotionPreviewView | null): void {
    view.value = next
    if (next !== null) resetFrames(next.generation)
  }

  function applyBootstrap(data: MotionBootstrap): void {
    state.value = normalizeState(state.value, data.state)
    setView(data.view ?? null)
    viewError.value = typeof data.viewError === 'string' ? data.viewError : ''
  }

  function applyViewResult(data: MotionViewResult): void {
    if (data.view !== null) setView(data.view)
    viewError.value = typeof data.error === 'string' ? data.error : ''
  }

  function applyCollect(data: MotionCollectResult): void {
    setView(data.view ?? null)
    viewError.value = typeof data.error === 'string' ? data.error : ''
    state.value = {
      ...state.value,
      files: normalizeFiles(data.files),
      previewIndex: typeof data.previewIndex === 'number' ? data.previewIndex : 0,
      hasPreview: data.view !== null
    }
    // 录屏在后台准备：立即核对一次核心状态，避免返回值与事件到达顺序造成状态回退
    if (data.files.length > 0 && data.view === null) void refreshState()
  }

  function onStateEvent(previous: MotionState, next: MotionState): void {
    const ready = next.hasPreview && view.value === null
    const failed =
      !next.hasPreview && view.value === null && previous.analyzing !== null && next.analyzing === null
    if (ready || failed) void refreshState()
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<MotionState>(MOTION_EVENT, (event) => {
        const previous = state.value
        state.value = normalizeState(previous, event.payload)
        onStateEvent(previous, state.value)
      })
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
        const data: MotionBootstrap = await api.motionBootstrap()
        applyBootstrap(data)
      } finally {
        bootPromise = null
        booted.value = true
      }
    })()
    return bootPromise
  }

  async function refreshState(): Promise<void> {
    const serial = ++refreshSerial
    viewSyncing.value = true
    try {
      const data: MotionBootstrap = await api.motionBootstrap()
      if (serial === refreshSerial) applyBootstrap(data)
    } catch {
      // 刷新状态失败时保持当前界面，不打断已有预览
    } finally {
      if (serial === refreshSerial) viewSyncing.value = false
    }
  }

  async function pick(): Promise<MotionCollectResult> {
    localBusy.value = true
    try {
      await ensureReady()
      const collected = await api.motionPick()
      applyCollect(collected)
      return collected
    } finally {
      localBusy.value = false
    }
  }

  async function collect(paths: string[]): Promise<MotionCollectResult> {
    localBusy.value = true
    try {
      await ensureReady()
      const collected = await api.motionCollectPaths({ paths })
      applyCollect(collected)
      return collected
    } finally {
      localBusy.value = false
    }
  }

  async function clearFiles(): Promise<void> {
    localBusy.value = true
    try {
      await api.motionClearFiles()
      setView(null)
      frameCache.clear()
      framePending.clear()
      viewError.value = ''
      state.value = {
        ...state.value,
        files: [],
        previewIndex: 0,
        hasPreview: false,
        analyzing: null,
        result: null,
        progress: 0,
        message: ''
      }
    } finally {
      localBusy.value = false
    }
  }

  async function setOptions(input: MotionOptionsInput): Promise<MotionViewResult> {
    localBusy.value = true
    const previous = state.value
    state.value = {
      ...previous,
      style: pickOption(input.style, MOTION_STYLES, previous.style),
      amp: pickOption(input.amp, MOTION_AMPS, previous.amp),
      curve: pickOption(input.curve, MOTION_CURVES, previous.curve),
      look: pickOption(input.look, MOTION_LOOKS, previous.look)
    }
    try {
      const data = await api.motionSetOptions(input)
      applyViewResult(data)
      return data
    } catch (error) {
      state.value = previous
      throw error
    } finally {
      localBusy.value = false
    }
  }

  async function toggleFocus(u: number, v: number): Promise<MotionViewResult> {
    localBusy.value = true
    try {
      const data = await api.motionToggleFocus({ u, v })
      applyViewResult(data)
      return data
    } finally {
      localBusy.value = false
    }
  }

  async function loadFrame(index: number): Promise<string | null> {
    const current = view.value
    if (current === null || !current.video) return null
    resetFrames(current.generation)
    const cached = frameCache.get(index)
    if (cached !== undefined) return cached
    const pending = framePending.get(index)
    if (pending !== undefined) return pending
    const job = (async (): Promise<string | null> => {
      try {
        const data = await api.motionFrame({ index, generation: current.generation })
        if (data === null || view.value?.generation !== current.generation) return null
        const url = `data:${data.mime};base64,${data.data}`
        frameCache.set(index, url)
        while (frameCache.size > 48) {
          const first = frameCache.keys().next().value
          if (typeof first !== 'number') break
          frameCache.delete(first)
        }
        return url
      } catch {
        return null
      } finally {
        framePending.delete(index)
      }
    })()
    framePending.set(index, job)
    return job
  }

  async function pickOutput(): Promise<string | null> {
    localBusy.value = true
    try {
      const path = await api.motionPickOutput()
      if (path !== null) await refreshState()
      return path
    } finally {
      localBusy.value = false
    }
  }

  async function setOutput(path: string | null): Promise<void> {
    localBusy.value = true
    try {
      await api.motionSetOutput({ path })
      await refreshState()
    } finally {
      localBusy.value = false
    }
  }

  async function run(): Promise<void> {
    localBusy.value = true
    try {
      await api.motionRun()
      if (!state.value.running) {
        const data: MotionBootstrap = await api.motionBootstrap()
        state.value = normalizeState(state.value, data.state)
      }
    } finally {
      localBusy.value = false
    }
  }

  async function cancel(): Promise<void> {
    await api.motionCancel()
  }

  async function clearResult(): Promise<void> {
    await api.motionClearResult()
    state.value = { ...state.value, result: null, progress: 0, message: '' }
  }

  async function reveal(path: string): Promise<void> {
    await api.motionRevealPath(path)
  }

  async function open(path: string): Promise<void> {
    await api.motionOpenPath(path)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
    frameCache.clear()
    framePending.clear()
  }

  return {
    state,
    view,
    viewError,
    localBusy,
    booted,
    running,
    busy,
    progress,
    message,
    result,
    hasPreview,
    ensureReady,
    pick,
    collect,
    clearFiles,
    setOptions,
    toggleFocus,
    loadFrame,
    pickOutput,
    setOutput,
    run,
    cancel,
    clearResult,
    reveal,
    open,
    unlistenAll
  }
})
