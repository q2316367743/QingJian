import { open } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import type { FfmpegBridge } from '../../ffmpeg'
import { canceledError } from '../../lib/util.ts'
import { parseProbe } from '../sound/probeParse.ts'
import { findIccProfile, iccIsDisplayP3 } from './rules-image.ts'

/**
 * 媒体探测：用 `ffmpeg -hide_banner -i` 的日志读取时长、画面尺寸、透明通道与旋转等。
 * 图片另外检查实际透明像素、内嵌 Display P3 配置；不依赖 ffprobe。
 */

export interface ConvertProbe {
  durationSeconds: number | null
  /** 第一条视频流自身的时长（日志带流时长元数据时才有，否则回退容器时长） */
  videoDurationSeconds: number | null
  /** 视频流起点相对容器起点的偏移秒数（用于 GIF 截短读取上限，默认 0） */
  videoStartOffset: number
  hasAudio: boolean
  channels: number | null
  sampleRate: number | null
  bits: number | null
  width: number | null
  height: number | null
  /** 像素宽高比（SAR）：1 为正方形像素，DV 720×576 常见 64:45 */
  sampleAspect: number
  /** 按像素宽高比还原、取偶并按旋转转正后的显示宽高 */
  displayWidth: number | null
  displayHeight: number | null
  alphaChannel: boolean
  rotation: number
  displayP3Hint: boolean
}

export interface ImageProbe extends ConvertProbe {
  hasAlpha: boolean
  displayP3: boolean
  tileGrid?: number
}

const DURATION_PATTERN = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/
const FORMAT_START_PATTERN = /Duration:[^\n]*?\bstart:\s*(-?\d+(?:\.\d+)?)/
const VIDEO_PATTERN = /Stream #\d+:\d+[^:]*:\s*Video:\s*([^\n]+)/
const STREAM_START_PATTERN = /\bstart\s+(-?\d+(?:\.\d+)?)/
const STREAM_DURATION_PATTERN = /\bDURATION\s*:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/i
const SIZE_PATTERN = /(\d{2,5})x(\d{2,5})/g
const ROTATION_PATTERN = /rotation of\s*(-?\d+(?:\.\d+)?)\s*degrees|rotate\s*:\s*(-?\d+)/
const SAR_PATTERN = /\bSAR\s+(\d+)\s*:\s*(\d+)\b/i
const SAMPLE_ASPECT_PATTERN = /\bsample_aspect_ratio\s*[:=]\s*(\d+)\s*:\s*(\d+)\b/i
const PIX_PATTERN = /^[^,]+,\s*([a-zA-Z0-9_]+)/
const ALPHA_PIX = /^(?:yuva|gbrap|rgba|argb|bgra|abgr|ya8|ya16|pal8)/
const OUT_TIME_US = /out_time_us=(-?\d+)/g
const OUT_TIME_MS = /out_time_ms=(-?\d+)/g

function parseDuration(log: string): number | null {
  const matched = DURATION_PATTERN.exec(log)
  if (matched === null) return null
  return Number(matched[1]) * 3600 + Number(matched[2]) * 60 + Number(matched[3])
}

function parseTimestamp(matched: RegExpExecArray | null): number | null {
  if (matched === null) return null
  const value = Number(matched[1]) * 3600 + Number(matched[2]) * 60 + Number(matched[3])
  return Number.isFinite(value) ? value : null
}

/** 视频流行之后的元数据块（到下一个流 / 输入 / 输出行或日志末尾为止）。 */
function videoMetadata(log: string, matched: RegExpExecArray): string {
  const rest = log.slice(matched.index + matched[0].length)
  const end = rest.search(/\n\s*(?:Stream #|Input #|Output #)/)
  return end < 0 ? rest : rest.slice(0, end)
}

function parseRotation(log: string): number {
  const matched = ROTATION_PATTERN.exec(log)
  if (matched === null) return 0
  const value = Number(matched[1] ?? matched[2] ?? 0)
  return Number.isFinite(value) ? value : 0
}

function parseSize(videoLine: string): [number | null, number | null] {
  let width: number | null = null
  let height: number | null = null
  for (const matched of videoLine.matchAll(SIZE_PATTERN)) {
    const w = Number(matched[1])
    const h = Number(matched[2])
    if (w > 0 && h > 0) {
      width = w
      height = h
    }
  }
  return [width, height]
}

function parseSampleAspect(videoLine: string, block: string): number {
  const matched =
    SAR_PATTERN.exec(videoLine) ??
    SAMPLE_ASPECT_PATTERN.exec(videoLine) ??
    SAMPLE_ASPECT_PATTERN.exec(block)
  if (matched === null) return 1
  const numerator = Number(matched[1])
  const denominator = Number(matched[2])
  return Number.isFinite(numerator) &&
    Number.isFinite(denominator) &&
    numerator > 0 &&
    denominator > 0
    ? numerator / denominator
    : 1
}

function evenDimension(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2)
}

/** 解析探测日志；判断有没有画面、尺寸、透明通道和旋转。 */
export function parseConvertProbe(log: string): ConvertProbe | null {
  const base = parseProbe(log)
  const videoMatch = VIDEO_PATTERN.exec(log)
  if (base === null && videoMatch === null && !log.includes('Input #')) return null
  let width: number | null = null
  let height: number | null = null
  let sampleAspect = 1
  let displayWidth: number | null = null
  let displayHeight: number | null = null
  let alphaChannel = false
  let displayP3Hint = false
  let videoDurationSeconds: number | null = null
  let videoStartOffset = 0
  if (videoMatch !== null) {
    const videoLine = videoMatch[1]
    const [rawWidth, rawHeight] = parseSize(videoLine)
    width = rawWidth
    height = rawHeight
    const pix = PIX_PATTERN.exec(videoLine)
    alphaChannel = pix !== null && ALPHA_PIX.test(pix[1])
    displayP3Hint = /\bsmpte432\b/.test(videoLine)
    const rotation = parseRotation(log)
    const block = videoMetadata(log, videoMatch)
    sampleAspect = parseSampleAspect(videoLine, block)
    if (rawWidth !== null && rawHeight !== null) {
      const evenWidth = evenDimension(rawWidth * (sampleAspect > 0 ? sampleAspect : 1))
      const evenHeight = evenDimension(rawHeight)
      if (Math.abs(rotation) % 180 === 90) {
        displayWidth = evenHeight
        displayHeight = evenWidth
      } else {
        displayWidth = evenWidth
        displayHeight = evenHeight
      }
    }
    if (width !== null && height !== null && Math.abs(rotation) % 180 === 90) {
      const swap = width
      width = height
      height = swap
    }
    const streamDuration = parseTimestamp(STREAM_DURATION_PATTERN.exec(block))
    if (streamDuration !== null && streamDuration > 0) videoDurationSeconds = streamDuration
    const streamStartMatch = STREAM_START_PATTERN.exec(videoLine)
    const formatStartMatch = FORMAT_START_PATTERN.exec(log)
    if (streamStartMatch !== null && formatStartMatch !== null) {
      const streamStart = Number(streamStartMatch[1])
      const formatStart = Number(formatStartMatch[1])
      if (Number.isFinite(streamStart) && Number.isFinite(formatStart)) {
        videoStartOffset = streamStart - formatStart
      }
    }
  }
  return {
    durationSeconds: parseDuration(log) ?? base?.durationSeconds ?? null,
    videoDurationSeconds,
    videoStartOffset,
    hasAudio: base?.hasAudio ?? false,
    channels: base?.channels ?? null,
    sampleRate: base?.sampleRate ?? null,
    bits: base?.bits ?? null,
    width,
    height,
    sampleAspect,
    displayWidth,
    displayHeight,
    alphaChannel,
    rotation: parseRotation(log),
    displayP3Hint
  }
}

export async function probeConvertMedia(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<ConvertProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseConvertProbe(result.logs)
}

async function hasTransparentPixel(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<boolean> {
  try {
    const result = await bridge.run(
      [
        '-hide_banner',
        '-i',
        input,
        '-map',
        '0:v:0',
        '-vf',
        'format=rgba,alphaextract,signalstats,metadata=mode=print:key=lavfi.signalstats.YMIN',
        '-frames:v',
        '1',
        '-f',
        'null',
        '-'
      ],
      signal,
      { timeoutMs: 15_000, maxLogBytes: 64 * 1024 }
    )
    if (signal.aborted) throw canceledError()
    if (result.code !== 0) return true
    const matched = /YMIN=(\d+)/.exec(result.logs)
    return matched === null ? true : Number(matched[1]) < 255
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'CanceledError')) throw error
    return true
  }
}

async function hasP3Profile(path: string): Promise<boolean> {
  try {
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(1024 * 1024)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      const head = new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead)
      const icc = findIccProfile(head, (data) => inflateSync(data))
      return icc !== null && iccIsDisplayP3(icc)
    } finally {
      await handle.close()
    }
  } catch {
    return false
  }
}

/** 解析只复制视频流跑完的进度日志，取最大输出时间（秒）；ffmpeg 的 out_time_* 单位是微秒。 */
export function parseVideoOnlyDuration(log: string): number | null {
  const best = (pattern: RegExp): number => {
    let value = -1
    for (const matched of log.matchAll(pattern)) {
      const seconds = Number(matched[1]) / 1_000_000
      if (Number.isFinite(seconds) && seconds > value) value = seconds
    }
    return value
  }
  const seconds = Math.max(best(OUT_TIME_US), best(OUT_TIME_MS))
  return seconds > 0 ? seconds : null
}

/**
 * 量视频流自身的时长：只复制视频流跑一遍空输出（不解码不落盘）。
 * 对齐飞剪按画面时长估算 GIF 截短；超时或失败返回 null，调用方回退容器时长。
 */
export async function measureVideoDuration(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<number | null> {
  try {
    const result = await bridge.run(
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        input,
        '-map',
        '0:V:0',
        '-c',
        'copy',
        '-f',
        'null',
        '-',
        '-progress',
        'pipe:2'
      ],
      signal,
      { timeoutMs: 60_000, maxLogBytes: 128 * 1024 }
    )
    if (signal.aborted) throw canceledError()
    if (result.code !== 0) return null
    return parseVideoOnlyDuration(result.logs)
  } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'CanceledError')) throw error
    return null
  }
}

/** 读图片：尺寸、是否真有透明像素、是否 Display P3。 */
export async function probeImage(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<ImageProbe | null> {
  const probe = await probeConvertMedia(bridge, input, signal)
  if (probe === null || probe.width === null || probe.height === null) return null
  const hasAlpha = probe.alphaChannel ? await hasTransparentPixel(bridge, input, signal) : false
  const displayP3 = probe.displayP3Hint || (await hasP3Profile(input))
  return { ...probe, hasAlpha, displayP3 }
}
