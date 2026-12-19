import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { parseConvertProbe } from '../convert/probe.ts'
import { measureVideoDuration } from '../shared/videoDuration.ts'
import { hdrTransferOf, type HdrTransfer } from './rules.ts'
import { parseFrameRate } from './rules-collage.ts'

const VIDEO_LINE_PATTERN = /Stream #\d+:\d+[^:]*:\s*Video:\s*([^\n]+)/
const COLOR_TRANSFER_PATTERN = /color_transfer\s*[:=]\s*([a-z0-9_-]+)/i
const HDR_TOKEN_PATTERN = /\b(arib-std-b67|smpte2084)\b/i
const FPS_PATTERN = /(\d+(?:\.\d+)?(?:\/\d+)?)\s+fps\b/i
const TBR_PATTERN = /(\d+(?:\.\d+)?(?:\/\d+)?)\s+tbr\b/i
const RATE_FIELD_PATTERN = /\b(?:avg_frame_rate|r_frame_rate|frame_rate)\s*[:=]\s*([0-9]+(?:\/[0-9]+)?)/i

export interface FrameProbe {
  hasVideo: boolean
  /** 容器时长（秒） */
  duration: number | null
  /** 第一条视频流自身时长（秒） */
  videoDuration: number | null
  videoStartOffset: number
  displayWidth: number | null
  displayHeight: number | null
  colorTransfer: HdrTransfer | null
  frameRate: number | null
}

function parseColorTransfer(log: string): HdrTransfer | null {
  const matched = COLOR_TRANSFER_PATTERN.exec(log)
  if (matched !== null) {
    const hdr = hdrTransferOf(matched[1])
    if (hdr !== null) return hdr
  }
  const token = HDR_TOKEN_PATTERN.exec(log)
  return hdrTransferOf(token?.[1] ?? null)
}

function parseVideoFrameRate(log: string): number | null {
  const field = RATE_FIELD_PATTERN.exec(log)
  if (field !== null) {
    const value = parseFrameRate(field[1])
    if (Number.isFinite(value) && value > 0) return value
  }
  const video = VIDEO_LINE_PATTERN.exec(log)
  if (video === null) return null
  const line = video[1]
  const fps = FPS_PATTERN.exec(line) ?? TBR_PATTERN.exec(line)
  if (fps === null) return null
  const value = parseFrameRate(fps[1])
  return Number.isFinite(value) && value > 0 ? value : null
}

/** 解析 ffmpeg 探测日志里的加壳所需字段（画面尺寸、时长、HDR 传递函数与帧率）。 */
export function parseFrameProbe(log: string): FrameProbe | null {
  const base = parseConvertProbe(log)
  if (base === null) return null
  const hasVideo = base.width !== null && base.height !== null
  return {
    hasVideo,
    duration: base.durationSeconds,
    videoDuration: base.videoDurationSeconds,
    videoStartOffset: base.videoStartOffset,
    displayWidth: base.displayWidth,
    displayHeight: base.displayHeight,
    colorTransfer: hasVideo ? parseColorTransfer(log) : null,
    frameRate: hasVideo ? parseVideoFrameRate(log) : null
  }
}

/** 单视频截断终点：流时长已知时按流起点 + 流时长截断，否则不传 `-t`。 */
export function frameVideoEnd(probe: FrameProbe): number | null {
  return probe.videoDuration === null ? null : probe.videoStartOffset + probe.videoDuration
}

/** 视频拼贴背景时长：优先取各视频流自身时长，没有再回退容器时长，取最长一路。 */
export function frameCollageDuration(probes: readonly FrameProbe[]): number {
  return Math.max(...probes.map((probe) => probe.videoDuration ?? probe.duration ?? 0))
}

export async function probeFrameVideo(
  bridge: Pick<FfmpegBridge, 'run'>,
  input: string,
  signal: AbortSignal
): Promise<FrameProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  const parsed = parseFrameProbe(result.logs)
  if (parsed === null || !parsed.hasVideo || parsed.videoDuration !== null) return parsed
  // 常见 MP4 / MOV 的 `-i` 日志只有容器 Duration、没有流级 DURATION，补跑一次视频流复制取自身时长。
  const measured = await measureVideoDuration(bridge, input, signal)
  if (measured === null) return parsed
  return { ...parsed, videoDuration: measured }
}
