import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  CAMERA_EVENT,
  type CameraAnalyzeStage,
  type CameraBootstrap,
  type CameraInputFile,
  type CameraItemView,
  type CameraLaneView,
  type CameraPickKind,
  type CameraPickResult,
  type CameraPieceView,
  type CameraProblemView,
  type CameraResult,
  type CameraScanView,
  type CameraState
} from '../../src-dashou/contracts/camera'

function emptyState(): CameraState {
  return {
    analyzing: false,
    analyzeStage: '',
    analyzeDone: 0,
    analyzeTotal: 0,
    analyzeProgress: 0,
    analyzeText: '',
    items: [],
    scan: null,
    exportDir: '',
    exportName: '',
    running: false,
    progress: 0,
    message: '',
    result: null
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function textOr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function normalizeItem(value: CameraItemView): CameraItemView {
  return {
    item: numberOr(value.item, 0),
    name: textOr(value.name),
    video: value.video === true,
    duration: numberOr(value.duration, 0),
    problem: textOr(value.problem)
  }
}

function normalizePiece(value: CameraPieceView): CameraPieceView {
  return {
    item: numberOr(value.item, 0),
    name: textOr(value.name),
    video: value.video === true,
    start: numberOr(value.start, 0),
    end: numberOr(value.end, 0),
    duration: numberOr(value.duration, 0),
    choices: Array.isArray(value.choices)
      ? value.choices.filter((item) => typeof item === 'number' && Number.isFinite(item))
      : [],
    chosen: value.chosen === 1 ? 1 : 0,
    unsure: value.unsure === true
  }
}

function normalizeLane(value: CameraLaneView): CameraLaneView {
  return {
    name: textOr(value.name),
    video: value.video === true,
    pieces: Array.isArray(value.pieces) ? value.pieces.map(normalizePiece) : []
  }
}

function normalizeProblems(value: CameraProblemView[] | undefined): CameraProblemView[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => ({
    name: textOr(item?.name),
    reason: textOr(item?.reason)
  }))
}

function normalizeScan(value: CameraScanView | null): CameraScanView | null {
  if (!value || typeof value !== 'object') return null
  return {
    totalSeconds: numberOr(value.totalSeconds, 0),
    placedCount: numberOr(value.placedCount, 0),
    usableCount: numberOr(value.usableCount, 0),
    unsureCount: numberOr(value.unsureCount, 0),
    lanes: Array.isArray(value.lanes) ? value.lanes.map(normalizeLane) : [],
    problems: normalizeProblems(value.problems),
    unmatched: normalizeProblems(value.unmatched)
  }
}

function normalizeResult(value: CameraResult | null): CameraResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    folder: textOr(value.folder),
    folderName: textOr(value.folderName),
    outputs: Array.isArray(value.outputs)
      ? value.outputs.map((item) => ({
          name: textOr(item?.name),
          path: textOr(item?.path)
        }))
      : [],
    check: textOr(value.check),
    errors: Array.isArray(value.errors)
      ? value.errors.map((item) => ({
          name: textOr(item?.name),
          message: textOr(item?.message)
        }))
      : [],
    seconds: numberOr(value.seconds, 0)
  }
}

function normalizeStage(value: unknown): CameraAnalyzeStage {
  return value === 'reading' || value === 'matching' || value === 'placing' ? value : ''
}

/** 机位页状态桥：同步 core 的对齐进度、时间线与结果。 */
export const useCameraStore = defineStore('camera', () => {
  const state = ref<CameraState>(emptyState())
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  const analyzing = computed(() => state.value.analyzing)
  const analyzeStage = computed<CameraAnalyzeStage>(() => state.value.analyzeStage)
  const analyzeDone = computed(() => state.value.analyzeDone)
  const analyzeTotal = computed(() => state.value.analyzeTotal)
  const analyzeProgress = computed(() => state.value.analyzeProgress)
  const analyzeText = computed(() => state.value.analyzeText)
  const items = computed<CameraItemView[]>(() => state.value.items)
  const scan = computed<CameraScanView | null>(() => state.value.scan)
  const exportDir = computed(() => state.value.exportDir)
  const exportName = computed(() => state.value.exportName)
  const running = computed(() => state.value.running)
  const progress = computed(() => state.value.progress)
  const message = computed(() => state.value.message)
  const result = computed<CameraResult | null>(() => state.value.result)
  const busy = computed(() => state.value.analyzing || state.value.running)
  const headerProgress = computed(() => {
    if (state.value.analyzing) return state.value.analyzeProgress / 100
    if (state.value.running) return state.value.progress
    return 0
  })

  function applyState(next: CameraState): void {
    if (!next || typeof next !== 'object') return
    const analyzingNext = next.analyzing === true
    state.value = {
      analyzing: analyzingNext,
      analyzeStage: normalizeStage(next.analyzeStage),
      analyzeDone: numberOr(next.analyzeDone, 0),
      analyzeTotal: numberOr(next.analyzeTotal, 0),
      analyzeProgress: numberOr(next.analyzeProgress, 0),
      analyzeText: textOr(next.analyzeText),
      items: Array.isArray(next.items) ? next.items.map(normalizeItem) : [],
      scan: normalizeScan(next.scan ?? null),
      exportDir: textOr(next.exportDir),
      exportName: textOr(next.exportName),
      running: next.running === true,
      progress: numberOr(next.progress, 0),
      message: textOr(next.message),
      result: normalizeResult(next.result ?? null)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<CameraState>(CAMERA_EVENT, (event) => applyState(event.payload))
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
        const data: CameraBootstrap = await api.cameraBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function pick(kind: CameraPickKind): Promise<CameraPickResult> {
    await ensureReady()
    return api.cameraPick({ kind })
  }

  async function collect(paths: string[]): Promise<CameraPickResult> {
    await ensureReady()
    return api.cameraCollectPaths({ paths })
  }

  async function analyze(files: CameraInputFile[]): Promise<void> {
    await api.cameraAnalyze({ files })
  }

  async function choose(item: number, choice: number): Promise<void> {
    await api.cameraChoose({ item, choice })
  }

  async function drop(item: number): Promise<void> {
    await api.cameraDrop({ item })
  }

  async function preview(item: number, choice: number): Promise<boolean> {
    return api.cameraPreview({ item, choice })
  }

  async function pickExport(): Promise<string | null> {
    const dir = await api.cameraPickOutput()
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
    await api.cameraSetOutput({ path: null })
    state.value = { ...state.value, exportDir: '', exportName: '' }
  }

  async function run(): Promise<void> {
    await api.cameraRun()
  }

  async function cancel(): Promise<void> {
    await api.cameraCancel()
  }

  async function clearResult(): Promise<void> {
    await api.cameraClearResult()
  }

  async function reveal(path: string): Promise<void> {
    await api.cameraRevealPath(path)
  }

  async function openCheck(): Promise<void> {
    await api.cameraOpenCheck()
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    analyzing,
    analyzeStage,
    analyzeDone,
    analyzeTotal,
    analyzeProgress,
    analyzeText,
    items,
    scan,
    exportDir,
    exportName,
    running,
    progress,
    message,
    result,
    busy,
    headerProgress,
    ensureReady,
    pick,
    collect,
    analyze,
    choose,
    drop,
    preview,
    pickExport,
    resetExport,
    run,
    cancel,
    clearResult,
    reveal,
    openCheck,
    unlistenAll
  }
})
