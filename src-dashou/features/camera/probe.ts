import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { parseSplitProbe } from '../split/media.ts'

/** 机位探测：文件时长、画面尺寸（已按旋转与实际显示方向）、帧率、是否有声音、机型标签。 */
export interface CameraProbe {
  durationSeconds: number
  hasVideo: boolean
  hasAudio: boolean
  /** 实际显示宽高（旋转、像素宽高比都算进去了） */
  width: number
  height: number
  fps: number
  frameRate: string
  /** 机型 / 厂商标签（键名统一小写） */
  tags: Record<string, string>
}

const TAG_PATTERN = /^\s+([A-Za-z0-9_.:@-]+)\s*:\s*(.+?)\s*$/gm

/** 从 `ffmpeg -i` 日志里读元数据标签（QuickTime、Android 的 make/model 等）。 */
export function parseMetadataTags(log: string): Record<string, string> {
  const tags: Record<string, string> = {}
  for (const matched of log.matchAll(TAG_PATTERN)) {
    const key = (matched[1] ?? '').toLowerCase()
    const value = (matched[2] ?? '').trim()
    if (key === '' || value === '' || key in tags) continue
    tags[key] = value
  }
  return tags
}

export function parseCameraProbe(log: string): CameraProbe | null {
  const base = parseSplitProbe(log)
  if (base === null) return null
  return {
    durationSeconds: Math.max(0, base.durationSeconds),
    hasVideo: base.hasVideo,
    hasAudio: base.hasAudio,
    width: base.displayWidth > 0 ? base.displayWidth : base.width,
    height: base.displayHeight > 0 ? base.displayHeight : base.height,
    fps: base.fps,
    frameRate: base.frameRate,
    tags: parseMetadataTags(log)
  }
}

export async function probeCameraMedia(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<CameraProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseCameraProbe(result.logs)
}
