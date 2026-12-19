import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { parseConvertProbe } from '../convert/probe.ts'
import { HDR_HLG, HDR_PQ, hdrTransferOf } from './hdr.ts'
import type { ReviewMedia } from './rules-signals.ts'

/**
 * 审片探测：读 `ffmpeg -i` 日志里的时长、画面尺寸（按旋转转正并取偶）、
 * 帧率、码率、编码、色彩传递函数与文件说明信息（comment / location 等）。
 */

const VIDEO_LINE_PATTERN = /Stream #\d+:\d+[^:]*:\s*Video:\s*([^\n]+)/
const CODEC_PATTERN = /Video:\s*([a-zA-Z0-9_]+)/
const FPS_FIELD_PATTERN = /\b(?:avg_frame_rate|r_frame_rate|frame_rate)\s*[:=]\s*([0-9]+(?:\/[0-9]+)?)/i
const FPS_TOKEN_PATTERN = /(\d+(?:\.\d+)?(?:\/\d+)?)\s+(?:fps|tbr)\b/i
const BITRATE_PATTERN = /(\d+(?:\.\d+)?)\s*kb\/s\b/i
const COLOR_TRANSFER_PATTERN = /color_transfer\s*[:=]\s*([a-z0-9_-]+)/i
const METADATA_LINE_PATTERN = /^\s+([A-Za-z0-9_ .-]+?)\s*:\s*(.*)$/
const SKIP_METADATA_KEY = /^(?:duration|start|bitrate|stream|input|output|encoder|handler_name)$/i

export interface ReviewProbe {
  duration: number
  hasVideo: boolean
  hasAudio: boolean
  width: number | null
  height: number | null
  fps: number | null
  videoBitRate: number | null
  videoCodec: string | null
  colorTransfer: string | null
  tags: Record<string, string>
}

function parseRate(value: string): number | null {
  const text = value.trim()
  if (text === '') return null
  if (text.includes('/')) {
    const [num, den] = text.split('/')
    const n = Number(num)
    const d = Number(den)
    if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null
    const rate = n / d
    return rate > 0 ? rate : null
  }
  const rate = Number(text)
  return Number.isFinite(rate) && rate > 0 ? rate : null
}

function parseFps(log: string, videoLine: string | null): number | null {
  const field = FPS_FIELD_PATTERN.exec(log)
  if (field !== null) {
    const value = parseRate(field[1])
    if (value !== null) return value
  }
  if (videoLine === null) return null
  const token = FPS_TOKEN_PATTERN.exec(videoLine)
  return token === null ? null : parseRate(token[1])
}

function parseBitRate(videoLine: string | null): number | null {
  if (videoLine === null) return null
  const matched = BITRATE_PATTERN.exec(videoLine)
  if (matched === null) return null
  const value = Number(matched[1])
  return Number.isFinite(value) && value > 0 ? Math.round(value * 1000) : null
}

function parseColorTransfer(log: string, videoLine: string | null): string | null {
  const matched = COLOR_TRANSFER_PATTERN.exec(log)
  if (matched !== null) return matched[1].toLowerCase()
  const source = videoLine ?? log
  for (const name of [HDR_HLG.ffmpegName, HDR_PQ.ffmpegName]) {
    if (source.includes(name) && hdrTransferOf(name) !== null) return name
  }
  return null
}

/** 读 `Metadata:` 块里的键值（文件名小写）；遇到下一个顶层块就停。 */
function parseTags(log: string): Record<string, string> {
  const tags: Record<string, string> = {}
  let inMetadata = false
  let baseIndent = 0
  for (const line of log.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === 'Metadata:') {
      inMetadata = true
      baseIndent = line.length - line.trimStart().length
      continue
    }
    if (!inMetadata) continue
    const indent = line.length - line.trimStart().length
    if (trimmed !== '' && indent <= baseIndent && !METADATA_LINE_PATTERN.test(line)) {
      inMetadata = false
      continue
    }
    const matched = METADATA_LINE_PATTERN.exec(line)
    if (matched === null) continue
    const key = matched[1].trim().toLowerCase()
    const value = matched[2].trim()
    if (key === '' || value === '' || SKIP_METADATA_KEY.test(key)) continue
    const existing = tags[key]
    tags[key] = existing === undefined ? value : `${existing}\n${value}`
  }
  return tags
}

/** 解析探测日志；缺的字段留 null，不猜。 */
export function parseReviewProbe(log: string): ReviewProbe | null {
  const base = parseConvertProbe(log)
  const videoMatch = VIDEO_LINE_PATTERN.exec(log)
  if (base === null && videoMatch === null && !log.includes('Input #')) return null
  const videoLine = videoMatch === null ? null : videoMatch[1]
  const hasVideo = videoLine !== null || base?.width !== null && base?.width !== undefined
  const hasAudio = base?.hasAudio === true
  const duration = base?.durationSeconds ?? null
  if (duration === null || duration <= 0) return null
  let width = base?.displayWidth ?? base?.width ?? null
  let height = base?.displayHeight ?? base?.height ?? null
  if (width !== null && height !== null) {
    width = Math.max(2, Math.round(width / 2) * 2)
    height = Math.max(2, Math.round(height / 2) * 2)
  }
  const codecMatch = CODEC_PATTERN.exec(log)
  const codec = codecMatch === null ? null : codecMatch[1].toLowerCase()
  const video = hasVideo && width !== null && height !== null
  return {
    duration,
    hasVideo: video,
    hasAudio,
    width: video ? width : null,
    height: video ? height : null,
    fps: video ? parseFps(log, videoLine) : null,
    videoBitRate: video ? parseBitRate(videoLine) : null,
    videoCodec: video ? codec : null,
    colorTransfer: video ? parseColorTransfer(log, videoLine) : null,
    tags: parseTags(log)
  }
}

/** 把探测结果转成规则用的媒体信息。 */
export function probeToMedia(probe: ReviewProbe): ReviewMedia {
  return {
    duration: probe.duration,
    hasVideo: probe.hasVideo,
    hasAudio: probe.hasAudio,
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    videoBitRate: probe.videoBitRate,
    videoCodec: probe.videoCodec,
    colorTransfer: probe.colorTransfer,
    tags: probe.tags
  }
}

export async function probeReviewMedia(
  bridge: Pick<FfmpegBridge, 'run'>,
  input: string,
  signal: AbortSignal
): Promise<ReviewProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 64 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseReviewProbe(result.logs)
}
