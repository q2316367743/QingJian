/**
 * 水印模块的共享契约：窗口与 core 共用的调用类型；样式与预设规则见 watermark-style.ts。
 */

import type {
  WatermarkMode,
  WatermarkPreset,
  WatermarkStyle
} from './watermark-style.ts'

export * from './watermark-style.ts'

/* ---------- 窗口与 core 的调用契约 ---------- */

export type WatermarkPickKind = 'files' | 'folder'

export interface WatermarkPickInput {
  kind: WatermarkPickKind
}

export interface WatermarkPathsInput {
  paths: string[]
}

export interface WatermarkPickResult {
  canceled: boolean
  skipped: number
}

export interface WatermarkFileView {
  id: number
  name: string
  size: number
  duration: number
  width: number
  height: number
  hasAudio: boolean
}

export interface WatermarkSetStyleInput {
  style: WatermarkStyle
}

export interface WatermarkTextInput {
  text: string
}

export interface WatermarkModeInput {
  mode: WatermarkMode
}

export interface WatermarkPreviewInput {
  file: number
  actual: boolean
  /** 预览框的实际像素（“看原大小”裁切用） */
  viewWidth: number
  viewHeight: number
}

export interface WatermarkPreview {
  data: string
  mime: string
  width: number
  height: number
  /** 画面原始显示尺寸（窗口画水印时按这个尺寸算字号与位置） */
  frameWidth: number
  frameHeight: number
  cropX: number
  cropY: number
  /** 随机位置的两个 0~1 随机数；固定/平铺时也带回但不使用 */
  x: number
  y: number
  actual: boolean
}

export interface WatermarkImageData {
  data: string
  mime: string
  width: number
  height: number
}

export interface WatermarkOverlayInput {
  key: string
  /** base64 编码的 PNG 字节 */
  data: string
}

export interface WatermarkOverlayRef {
  file: number
  /** 该文件本次使用的水印图 key；图片水印单独摆放时为空串，直接用图片本身 */
  key: string
}

export interface WatermarkRunInput {
  overlays: WatermarkOverlayRef[]
}

export interface WatermarkSetOutputInput {
  path: string | null
}

export interface WatermarkPresetNameInput {
  name: string
}

export interface WatermarkOutputView {
  name: string
  path: string
}

export interface WatermarkFailedView {
  name: string
  message: string
}

export interface WatermarkResult {
  folder: string
  folderName: string
  outputs: WatermarkOutputView[]
  errors: WatermarkFailedView[]
  single: boolean
  seconds: number
}

export interface WatermarkState {
  files: WatermarkFileView[]
  scanning: boolean
  scanDone: number
  scanTotal: number
  scanText: string
  scanNotice: string
  text: string
  mode: WatermarkMode
  style: WatermarkStyle
  presets: WatermarkPreset[]
  hasImage: boolean
  imageName: string
  imageWidth: number
  imageHeight: number
  imageVersion: number
  exportDir: string
  exportName: string
  running: boolean
  progress: number
  message: string
  result: WatermarkResult | null
}

export interface WatermarkBootstrap {
  state: WatermarkState
}

export interface WatermarkImagePickResult {
  canceled: boolean
  image: WatermarkImageData | null
}
