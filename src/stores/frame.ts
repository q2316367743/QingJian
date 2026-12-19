import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  frameCanRedo,
  FRAME_EVENT,
  updateFrameRedoCache,
  type FrameBootstrap,
  type FrameCollectResult,
  type FrameMode,
  type FramePickKind,
  type FrameResult,
  type FrameState
} from '../../src-dashou/contracts/frame'
import { PhoneModel } from '../pages/frame/lib/phoneSpec'
import { canvasToPngBase64, renderPhoneFrameCanvas } from '../pages/frame/lib/framePainter'

function emptyState(): FrameState {
  return {
    modelKey: PhoneModel.standard().key,
    mode: 'single',
    outputName: '',
    pending: null,
    running: false,
    progress: 0,
    message: '',
    result: null
  }
}

function normalizeResult(value: FrameResult | null): FrameResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    folder: typeof value.folder === 'string' ? value.folder : '',
    folderName: typeof value.folderName === 'string' ? value.folderName : '',
    outputs: Array.isArray(value.outputs)
      ? value.outputs.map((item) => ({
          name: typeof item?.name === 'string' ? item.name : '',
          path: typeof item?.path === 'string' ? item.path : '',
          kind: item?.kind === 'video' ? 'video' : 'image'
        }))
      : [],
    errors: Array.isArray(value.errors)
      ? value.errors.map((item) => ({
          name: typeof item?.name === 'string' ? item.name : '',
          message: typeof item?.message === 'string' ? item.message : ''
        }))
      : [],
    notes: Array.isArray(value.notes)
      ? value.notes.filter((item): item is string => typeof item === 'string')
      : [],
    single: value.single === true
  }
}

function applySnapshot(previous: FrameState, next: FrameState): FrameState {
  if (!next || typeof next !== 'object') return previous
  const pending = next.pending
  return {
    modelKey: typeof next.modelKey === 'string' && next.modelKey !== '' ? next.modelKey : previous.modelKey,
    mode: next.mode === 'collage' ? 'collage' : 'single',
    outputName: typeof next.outputName === 'string' ? next.outputName : '',
    pending:
      pending && typeof pending === 'object'
        ? {
            images: Number.isFinite(pending.images) ? pending.images : 0,
            videos: Number.isFinite(pending.videos) ? pending.videos : 0,
            modelKey: typeof pending.modelKey === 'string' ? pending.modelKey : next.modelKey,
            mode: pending.mode === 'collage' ? 'collage' : 'single'
          }
        : null,
    running: next.running === true,
    progress:
      typeof next.progress === 'number' && Number.isFinite(next.progress) ? next.progress : 0,
    message: typeof next.message === 'string' ? next.message : '',
    result: normalizeResult(next.result ?? null)
  }
}

/** 加壳页状态桥：同步 core 的机型、模式、进度与结果，并在任务开始前把壳图交给 core。 */
export const useFrameStore = defineStore('frame', () => {
  const state = ref<FrameState>(emptyState())
  const localBusy = ref(false)
  const preparing = ref(false)
  const lastPaths = ref<string[] | null>(null)
  const lastDropKey = ref('')
  const uploaded = new Set<string>()
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null
  let awaitingStart = false
  let startTimer: ReturnType<typeof setTimeout> | null = null
  let eventSeq = 0

  const running = computed(() => state.value.running)
  const busy = computed(() => localBusy.value || preparing.value || state.value.running)
  const progress = computed(() => state.value.progress)
  const message = computed(() => state.value.message)
  const result = computed(() => state.value.result)
  const headerProgress = computed(() => (preparing.value ? 0 : state.value.progress))
  const canRedo = computed(() =>
    frameCanRedo(
      { paths: lastPaths.value, dropKey: lastDropKey.value },
      busy.value,
      state.value.modelKey,
      state.value.mode
    )
  )

  function clearStartTimer(): void {
    if (startTimer !== null) {
      clearTimeout(startTimer)
      startTimer = null
    }
  }

  function finishStart(): void {
    awaitingStart = false
    clearStartTimer()
    preparing.value = false
  }

  /** 开跑后等第一条运行 / 结束事件；若事件异常迟到，兜底刷新一次状态并解除准备标记。 */
  function scheduleStartRecovery(): void {
    clearStartTimer()
    const seq = eventSeq
    startTimer = setTimeout(() => {
      startTimer = null
      if (!awaitingStart) return
      if (eventSeq !== seq) {
        finishStart()
        return
      }
      void recoverStart(seq)
    }, 1200)
  }

  async function recoverStart(seq: number): Promise<void> {
    try {
      const data: FrameBootstrap = await api.frameBootstrap()
      if (!awaitingStart || eventSeq !== seq) return
      state.value = applySnapshot(state.value, data.state)
    } catch {
      // 兜底刷新失败时也解除准备状态，避免界面一直停在准备中
    } finally {
      if (awaitingStart && eventSeq === seq) finishStart()
    }
  }

  function rememberResult(collected: FrameCollectResult): void {
    const next = updateFrameRedoCache(
      { paths: lastPaths.value, dropKey: lastDropKey.value },
      collected
    )
    lastPaths.value = next.paths
    lastDropKey.value = next.dropKey
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<FrameState>(FRAME_EVENT, (event) => {
        eventSeq += 1
        state.value = applySnapshot(state.value, event.payload)
        const terminal =
          !state.value.running &&
          (state.value.result !== null || state.value.message !== '')
        if (awaitingStart && (state.value.running || terminal)) finishStart()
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
        const data: FrameBootstrap = await api.frameBootstrap()
        state.value = applySnapshot(state.value, data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function setModel(key: string): Promise<void> {
    const previous = state.value.modelKey
    if (key === previous) return
    state.value = { ...state.value, modelKey: key }
    try {
      await api.frameSetModel({ key })
    } catch (error) {
      state.value = { ...state.value, modelKey: previous }
      throw error
    }
  }

  async function setMode(mode: FrameMode): Promise<void> {
    const previous = state.value.mode
    if (mode === previous) return
    state.value = { ...state.value, mode }
    try {
      await api.frameSetMode({ mode })
    } catch (error) {
      state.value = { ...state.value, mode: previous }
      throw error
    }
  }

  async function pick(kind: FramePickKind): Promise<FrameCollectResult> {
    localBusy.value = true
    try {
      await ensureReady()
      const collected = await api.framePick({ kind })
      rememberResult(collected)
      return collected
    } finally {
      localBusy.value = false
    }
  }

  async function collect(paths: string[]): Promise<FrameCollectResult> {
    localBusy.value = true
    try {
      await ensureReady()
      const collected = await api.frameCollectPaths({ paths })
      rememberResult(collected)
      return collected
    } finally {
      localBusy.value = false
    }
  }

  async function redo(): Promise<FrameCollectResult | null> {
    const paths = lastPaths.value
    if (paths === null) return null
    return collect(paths)
  }

  /** 任务开始前，把当前机型的竖放与横放壳图都画好交给 core（同一会话只传一次）。 */
  async function ensureFrames(modelKey: string): Promise<void> {
    const base = PhoneModel.parse(modelKey)
    const models = [base.orientedFor(0, 1), base.orientedFor(1, 0)]
    for (const model of models) {
      const key = model.frameKey
      if (uploaded.has(key)) continue
      const data = canvasToPngBase64(renderPhoneFrameCanvas(model))
      if (data === '') throw new Error('手机外框没有画出来，请再试一次。')
      await api.frameSaveFrame({ key, data })
      uploaded.add(key)
    }
  }

  async function run(compress: boolean, modelKey?: string): Promise<void> {
    if (busy.value) return
    preparing.value = true
    awaitingStart = false
    clearStartTimer()
    try {
      const target =
        modelKey ?? state.value.pending?.modelKey ?? state.value.modelKey
      await ensureFrames(target)
      // 从发起运行到收到 core 的 running / 终态事件之间保持忙标记，避免窗口事件晚到短暂放开操作。
      awaitingStart = true
      await api.frameRun({ compress })
      if (awaitingStart) {
        if (state.value.running) finishStart()
        else scheduleStartRecovery()
      }
    } catch (error) {
      awaitingStart = false
      clearStartTimer()
      preparing.value = false
      throw error
    }
  }

  async function cancel(): Promise<void> {
    await api.frameCancel()
  }

  async function clearResult(): Promise<void> {
    await api.frameClearResult()
  }

  async function pickOutput(): Promise<string | null> {
    return api.framePickOutput()
  }

  async function setOutput(path: string | null): Promise<void> {
    await api.frameSetOutput({ path })
  }

  async function reveal(path: string): Promise<void> {
    await api.frameRevealPath(path)
  }

  function unlistenAll(): void {
    finishStart()
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    localBusy,
    preparing,
    lastPaths,
    running,
    busy,
    progress,
    message,
    result,
    headerProgress,
    canRedo,
    ensureReady,
    setModel,
    setMode,
    pick,
    collect,
    redo,
    ensureFrames,
    run,
    cancel,
    clearResult,
    pickOutput,
    setOutput,
    reveal,
    unlistenAll
  }
})
