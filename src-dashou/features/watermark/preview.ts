import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type {
  WatermarkMode,
  WatermarkPreview,
  WatermarkPreviewInput,
  WatermarkStyle
} from '../../contracts/watermark.ts'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import type { PathAllowlist } from '../convert/safety.ts'
import { CanceledError, canceledError } from '../../lib/util.ts'
import type { WatermarkFileRecord } from './probe.ts'
import { probeWatermarkImage } from './probe.ts'
import { renderWatermarkPreviewFrame } from './render.ts'
import { watermarkZoomCrop } from './rules.ts'

export interface WatermarkPreviewOptions {
  bridge: FfmpegBridge
  record: WatermarkFileRecord
  actual: boolean
  viewWidth: number
  viewHeight: number
  style: WatermarkStyle
  x: number
  y: number
  seconds: number
  tempDir: string
  toSdr: boolean
  signal: AbortSignal
  onDetail?: (detail: string) => void
}

function positive(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 1
}

/** 抽一帧给窗口画预览：截帧按需缩到长边 1280 以内或保留原尺寸，并算好“看原大小”的裁切块。 */
export async function buildWatermarkPreview(
  options: WatermarkPreviewOptions
): Promise<WatermarkPreview> {
  const { bridge, record, actual, style, signal, tempDir } = options
  await mkdir(tempDir, { recursive: true })
  const output = join(tempDir, `preview-${randomUUID()}.jpg`)
  try {
    await renderWatermarkPreviewFrame({
      bridge,
      input: record.path,
      output,
      seconds: options.seconds,
      fullSize: actual,
      toSdr: options.toSdr,
      signal,
      onDetail: options.onDetail
    })
    const info = await probeWatermarkImage(bridge, output, signal)
    if (info === null) throw new Error('这一帧没能出预览，点“换一帧”或换个视频试试。')
    const bytes = await readFile(output)
    const frameWidth = record.width
    const frameHeight = record.height
    const crop = actual
      ? watermarkZoomCrop({
          style,
          frameWidth,
          frameHeight,
          viewWidth: positive(options.viewWidth),
          viewHeight: positive(options.viewHeight),
          x: options.x,
          y: options.y
        })
      : null
    return {
      data: bytes.toString('base64'),
      mime: 'image/jpeg',
      width: info.width,
      height: info.height,
      frameWidth,
      frameHeight,
      cropX: crop === null ? 0 : crop.x,
      cropY: crop === null ? 0 : crop.y,
      x: options.x,
      y: options.y,
      actual
    }
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) throw canceledError()
    throw error
  } finally {
    await rm(output, { force: true }).catch(() => undefined)
  }
}

export interface ServicePreviewOptions {
  bridge: FfmpegBridge
  records: readonly WatermarkFileRecord[]
  allowlist: PathAllowlist
  mode: WatermarkMode
  imagePath: string
  imageWidth: number
  imageHeight: number
  style: WatermarkStyle
  capabilities: FfmpegCapabilities
  tempDir: string
  input: WatermarkPreviewInput
  controller: AbortController
  onDetail: (detail: string) => void
}

/** 服务层预览：检查列表项与水印图，随机选一帧并算随机位置。 */
export async function runWatermarkPreview(
  options: ServicePreviewOptions
): Promise<WatermarkPreview> {
  const { records, allowlist, mode, input } = options
  const index = input?.file
  if (!Number.isInteger(index) || index < 0 || index >= records.length) {
    throw new Error('视频已不在列表里。')
  }
  const record = records[index]!
  if (!allowlist.isSource(record.path)) throw new Error('请重新选择要加水印的视频。')
  if (!existsSync(record.path)) throw new Error('选中的视频找不到了，请重新选择。')
  if (mode === 'image') {
    if (options.imagePath === '' || !existsSync(options.imagePath)) {
      throw new Error('水印图片找不到了，请重新选一张。')
    }
    if (options.imageWidth <= 0 || options.imageHeight <= 0) {
      throw new Error('水印图片打不开，请重新选一张。')
    }
  }
  const duration = record.duration
  const seconds =
    Number.isFinite(duration) && duration > 1 ? Math.random() * (duration - 0.5) : 0
  const cap = await options.capabilities.ensure().catch(() => options.capabilities.current())
  const toSdr =
    record.hdr && cap.known && cap.filters.includes('zscale') && cap.filters.includes('tonemap')
  return buildWatermarkPreview({
    bridge: options.bridge,
    record,
    actual: input?.actual === true,
    viewWidth: input?.viewWidth,
    viewHeight: input?.viewHeight,
    style: { ...options.style },
    x: Math.random(),
    y: Math.random(),
    seconds,
    tempDir: options.tempDir,
    toSdr,
    signal: options.controller.signal,
    onDetail: options.onDetail
  })
}
