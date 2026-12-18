import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  WATERMARK_EVENT,
  defaultWatermarkStyle,
  watermarkPresetsFromJson,
  watermarkStyleFromJson,
  type WatermarkBootstrap,
  type WatermarkFileView,
  type WatermarkImageData,
  type WatermarkImagePickResult,
  type WatermarkMode,
  type WatermarkPickKind,
  type WatermarkPickResult,
  type WatermarkPreset,
  type WatermarkPreview,
  type WatermarkPreviewInput,
  type WatermarkResult,
  type WatermarkState,
  type WatermarkStyle
} from '../../src-dashou/contracts/watermark'

const TEXT_DELAY_MS = 120
const STYLE_DELAY_MS = 80

function emptyState(): WatermarkState {
  return {
    files: [],
    scanning: false,
    scanDone: 0,
    scanTotal: 0,
    scanText: '',
    scanNotice: '',
    text: '',
    mode: 'text',
    style: defaultWatermarkStyle(),
    presets: [],
    hasImage: false,
    imageName: '',
    imageWidth: 0,
    imageHeight: 0,
    imageVersion: 0,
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

function normalizeFile(value: WatermarkFileView): WatermarkFileView {
  return {
    id: numberOr(value.id, 0),
    name: textOr(value.name),
    size: numberOr(value.size, 0),
    duration: numberOr(value.duration, 0),
    width: numberOr(value.width, 0),
    height: numberOr(value.height, 0),
    hasAudio: value.hasAudio === true
  }
}

function normalizeResult(value: WatermarkResult | null): WatermarkResult | null {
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
    errors: Array.isArray(value.errors)
      ? value.errors.map((item) => ({
          name: textOr(item?.name),
          message: textOr(item?.message)
        }))
      : [],
    single: value.single === true,
    seconds: numberOr(value.seconds, 0)
  }
}

function normalizePresets(value: unknown): WatermarkPreset[] {
  return watermarkPresetsFromJson(value)
}

/** 水印页状态桥：同步 core 的文件、样式、预设、预览与结果。 */
export const useWatermarkStore = defineStore('watermark', () => {
  const state = ref<WatermarkState>(emptyState())
  const preparing = ref(false)
  const imageData = ref<WatermarkImageData | null>(null)
  let imageDataVersion = -1
  let imagePromise: Promise<WatermarkImageData | null> | null = null
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  let localText: string | null = null
  let textTimer: ReturnType<typeof setTimeout> | null = null
  let localStyle: WatermarkStyle | null = null
  let styleTimer: ReturnType<typeof setTimeout> | null = null

  const files = computed(() => state.value.files)
  const scanning = computed(() => state.value.scanning)
  const running = computed(() => state.value.running)
  const busy = computed(() => state.value.scanning || state.value.running)
  const style = computed(() => state.value.style)
  const presets = computed(() => state.value.presets)
  const text = computed(() => state.value.text)
  const mode = computed(() => state.value.mode)
  const exportDir = computed(() => state.value.exportDir)
  const exportName = computed(() => state.value.exportName)
  const progress = computed(() => state.value.progress)
  const message = computed(() => state.value.message)
  const result = computed(() => state.value.result)
  const headerProgress = computed(() => {
    if (state.value.scanning) {
      const total = state.value.scanTotal
      return total > 0 ? state.value.scanDone / total : 0
    }
    if (state.value.running) return state.value.progress
    return 0
  })

  function applyState(next: WatermarkState): void {
    if (!next || typeof next !== 'object') return
    const hasImage = next.hasImage === true
    if (!hasImage) {
      imageData.value = null
      imageDataVersion = -1
    }
    state.value = {
      files: Array.isArray(next.files) ? next.files.map(normalizeFile) : [],
      scanning: next.scanning === true,
      scanDone: numberOr(next.scanDone, 0),
      scanTotal: numberOr(next.scanTotal, 0),
      scanText: textOr(next.scanText),
      scanNotice: textOr(next.scanNotice),
      text: localText ?? textOr(next.text),
      mode: next.mode === 'image' ? 'image' : 'text',
      style: localStyle !== null ? { ...localStyle } : watermarkStyleFromJson(next.style),
      presets: normalizePresets(next.presets),
      hasImage,
      imageName: textOr(next.imageName),
      imageWidth: numberOr(next.imageWidth, 0),
      imageHeight: numberOr(next.imageHeight, 0),
      imageVersion: numberOr(next.imageVersion, 0),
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
      unlisten = await listenEvent<WatermarkState>(WATERMARK_EVENT, (event) =>
        applyState(event.payload)
      )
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
        const data: WatermarkBootstrap = await api.watermarkBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function pick(kind: WatermarkPickKind): Promise<WatermarkPickResult> {
    await ensureReady()
    return api.watermarkPick({ kind })
  }

  async function collect(paths: string[]): Promise<WatermarkPickResult> {
    await ensureReady()
    return api.watermarkCollectPaths({ paths })
  }

  async function clearFiles(): Promise<void> {
    await api.watermarkClearFiles()
    state.value = { ...state.value, files: [] }
  }

  async function setMode(next: WatermarkMode): Promise<void> {
    state.value = { ...state.value, mode: next }
    await api.watermarkSetMode({ mode: next })
  }

  async function sendText(): Promise<void> {
    if (textTimer !== null) {
      clearTimeout(textTimer)
      textTimer = null
    }
    const value = localText
    if (value === null) return
    try {
      await api.watermarkSetText({ text: value })
    } finally {
      if (localText === value) localText = null
    }
  }

  function setText(value: string): void {
    state.value = { ...state.value, text: value }
    localText = value
    if (textTimer !== null) clearTimeout(textTimer)
    textTimer = setTimeout(() => {
      textTimer = null
      void sendText().catch(() => undefined)
    }, TEXT_DELAY_MS)
  }

  async function flushText(): Promise<void> {
    await sendText()
  }

  async function sendStyle(): Promise<void> {
    if (styleTimer !== null) {
      clearTimeout(styleTimer)
      styleTimer = null
    }
    const value = localStyle
    if (value === null) return
    try {
      await api.watermarkSetStyle({ style: { ...value } })
    } finally {
      if (localStyle === value) localStyle = null
    }
  }

  function setStyle(next: WatermarkStyle): void {
    const clean = watermarkStyleFromJson(next)
    state.value = { ...state.value, style: { ...clean } }
    localStyle = clean
    if (styleTimer !== null) clearTimeout(styleTimer)
    styleTimer = setTimeout(() => {
      styleTimer = null
      void sendStyle().catch(() => undefined)
    }, STYLE_DELAY_MS)
  }

  async function flushStyle(): Promise<void> {
    await sendStyle()
  }

  async function flushPending(): Promise<void> {
    await flushText()
    await flushStyle()
  }

  async function savePreset(name: string): Promise<void> {
    await flushStyle()
    await api.watermarkSavePreset({ name })
  }

  async function applyPreset(name: string): Promise<void> {
    await flushStyle()
    const preset = state.value.presets.find((item) => item.name === name)
    if (preset) state.value = { ...state.value, style: { ...preset.style } }
    await api.watermarkApplyPreset({ name })
  }

  async function deletePreset(name: string): Promise<void> {
    await api.watermarkDeletePreset({ name })
  }

  async function pickImage(): Promise<WatermarkImagePickResult> {
    await ensureReady()
    const resultData = await api.watermarkPickImage()
    if (!resultData.canceled && resultData.image !== null) {
      imageData.value = resultData.image
      imageDataVersion = state.value.imageVersion
    }
    return resultData
  }

  async function ensureImage(force = false): Promise<WatermarkImageData | null> {
    if (!state.value.hasImage) {
      imageData.value = null
      imageDataVersion = -1
      return null
    }
    if (!force && imageData.value !== null && imageDataVersion === state.value.imageVersion) {
      return imageData.value
    }
    if (imagePromise !== null) return imagePromise
    imagePromise = (async () => {
      const data = await api.watermarkImage()
      imageData.value = data
      imageDataVersion = data === null ? -1 : state.value.imageVersion
      return data
    })().finally(() => {
      imagePromise = null
    })
    return imagePromise
  }

  async function putOverlay(key: string, data: string): Promise<void> {
    await api.watermarkPutOverlay({ key, data })
  }

  async function preview(input: WatermarkPreviewInput): Promise<WatermarkPreview> {
    return api.watermarkPreview(input)
  }

  async function pickOutput(): Promise<string | null> {
    return api.watermarkPickOutput()
  }

  async function setOutput(path: string | null): Promise<void> {
    await api.watermarkSetOutput({ path })
  }

  async function run(overlays: { file: number; key: string }[]): Promise<void> {
    await api.watermarkRun({ overlays })
  }

  async function cancel(): Promise<void> {
    await api.watermarkCancel()
  }

  async function clearResult(): Promise<void> {
    await api.watermarkClearResult()
  }

  async function reveal(path: string): Promise<void> {
    await api.watermarkRevealPath(path)
  }

  function setPreparing(value: boolean): void {
    preparing.value = value
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    preparing,
    imageData,
    files,
    scanning,
    running,
    busy,
    style,
    presets,
    text,
    mode,
    exportDir,
    exportName,
    progress,
    message,
    result,
    headerProgress,
    ensureReady,
    pick,
    collect,
    clearFiles,
    setMode,
    setText,
    flushText,
    setStyle,
    flushStyle,
    flushPending,
    savePreset,
    applyPreset,
    deletePreset,
    pickImage,
    ensureImage,
    putOverlay,
    preview,
    pickOutput,
    setOutput,
    run,
    cancel,
    clearResult,
    reveal,
    setPreparing,
    unlistenAll
  }
})
