import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { parseConvertProbe } from '../convert/probe.ts'

export interface WatermarkMediaProbe {
  duration: number
  width: number
  height: number
  hasAudio: boolean
  audioCodec: string | null
  fps: number
  hdr: boolean
}

export interface WatermarkFileRecord extends WatermarkMediaProbe {
  id: number
  path: string
  name: string
  size: number
}

const AUDIO_LINE = /Stream #\d+:\d+[^:]*:\s*Audio:\s*([^\n]+)/
const VIDEO_LINE = /Stream #\d+:\d+[^:]*:\s*Video:\s*([^\n]+)/
const FPS_PATTERN = /(\d+(?:\.\d+)?)\s+fps\b/
const HDR_PATTERN = /\b(?:smpte2084|arib-std-b67|bt2020|bt2020nc|bt2020c|smpte432)\b/i

/** 解析视频探测日志：显示宽高、时长、音轨与编码、帧率、HDR 线索。 */
export function parseWatermarkProbe(log: string): WatermarkMediaProbe | null {
  const base = parseConvertProbe(log)
  if (base === null) return null
  const width = base.displayWidth ?? base.width
  const height = base.displayHeight ?? base.height
  if (width === null || height === null || width <= 0 || height <= 0) return null
  const audioLine = AUDIO_LINE.exec(log)
  let audioCodec: string | null = null
  if (base.hasAudio && audioLine !== null) {
    const token = audioLine[1].trim().split(/\s+/)[0]?.toLowerCase() ?? ''
    audioCodec = token !== '' && token !== 'none' ? token : null
  }
  const videoLine = VIDEO_LINE.exec(log)?.[1] ?? ''
  const fpsMatch = FPS_PATTERN.exec(videoLine) ?? FPS_PATTERN.exec(log)
  const fpsRaw = fpsMatch === null ? 0 : Number(fpsMatch[1])
  const fps = Number.isFinite(fpsRaw) && fpsRaw > 0 ? fpsRaw : 0
  const hdr = HDR_PATTERN.test(log)
  return {
    duration: base.durationSeconds ?? 0,
    width: Math.max(2, Math.floor(width / 2) * 2),
    height: Math.max(2, Math.floor(height / 2) * 2),
    hasAudio: base.hasAudio,
    audioCodec,
    fps,
    hdr
  }
}

export async function probeWatermarkMedia(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<WatermarkMediaProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseWatermarkProbe(result.logs)
}

export interface WatermarkImageProbe {
  width: number
  height: number
}

export async function probeWatermarkImage(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<WatermarkImageProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  const base = parseConvertProbe(result.logs)
  if (base === null) return null
  const width = base.displayWidth ?? base.width
  const height = base.displayHeight ?? base.height
  if (width === null || height === null || width <= 0 || height <= 0) return null
  return { width, height }
}
