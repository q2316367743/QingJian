import type {
  WatermarkMode,
  WatermarkPreset,
  WatermarkResult,
  WatermarkState,
  WatermarkStyle
} from '../../contracts/watermark.ts'
import type { WatermarkFileRecord } from './probe.ts'

export interface WatermarkViewSource {
  records: readonly WatermarkFileRecord[]
  scanning: boolean
  scanDone: number
  scanTotal: number
  scanText: string
  scanNotice: string
  text: string
  mode: WatermarkMode
  style: WatermarkStyle
  presets: readonly WatermarkPreset[]
  imagePath: string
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

function cloneResult(result: WatermarkResult | null): WatermarkResult | null {
  if (result === null) return null
  return {
    ...result,
    outputs: result.outputs.map((item) => ({ ...item })),
    errors: result.errors.map((item) => ({ ...item }))
  }
}

/** 把服务内部记录转成发给窗口的状态快照（复制数组和对象，避免窗口拿到内部引用）。 */
export function watermarkStateView(source: WatermarkViewSource): WatermarkState {
  return {
    files: source.records.map((item) => ({
      id: item.id,
      name: item.name,
      size: item.size,
      duration: item.duration,
      width: item.width,
      height: item.height,
      hasAudio: item.hasAudio
    })),
    scanning: source.scanning,
    scanDone: source.scanDone,
    scanTotal: source.scanTotal,
    scanText: source.scanText,
    scanNotice: source.scanNotice,
    text: source.text,
    mode: source.mode,
    style: { ...source.style },
    presets: source.presets.map((item) => ({
      name: item.name,
      style: { ...item.style }
    })),
    hasImage: source.imagePath !== '',
    imageName: source.imageName,
    imageWidth: source.imageWidth,
    imageHeight: source.imageHeight,
    imageVersion: source.imageVersion,
    exportDir: source.exportDir,
    exportName: source.exportName,
    running: source.running,
    progress: source.progress,
    message: source.message,
    result: cloneResult(source.result)
  }
}
