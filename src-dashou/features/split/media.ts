import { readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { parseConvertProbe } from '../convert/probe.ts'
import { isSplitVideo, naturalCompare } from './rules.ts'

/**
 * 分割模块的媒体读取与输入整理：探测画面时长、帧率与音轨（按画面时长切），
 * 文件夹输入只取第一层视频并按文件名自然排序。
 */

export interface SplitMediaProbe {
  durationSeconds: number
  videoDurationSeconds: number
  /** 视频流起点相对容器起点的偏移秒数 */
  startOffset: number
  hasVideo: boolean
  hasAudio: boolean
  width: number
  height: number
  /** 按像素宽高比还原、取偶并按旋转转正后的显示宽高（混剪画布用） */
  displayWidth: number
  displayHeight: number
  /** 源帧率字符串（用于镜头检测与帧精确裁剪） */
  frameRate: string
  fps: number
}

const VIDEO_LINE_PATTERN = /Stream #\d+:\d+[^:]*:\s*Video:\s*([^\n]+)/
const FPS_PATTERN = /(\d+(?:\.\d+)?)\s+fps\b/

export function parseSplitProbe(log: string): SplitMediaProbe | null {
  const base = parseConvertProbe(log)
  if (base === null) return null
  const videoMatch = VIDEO_LINE_PATTERN.exec(log)
  const hasVideo = videoMatch !== null || (base.width !== null && base.height !== null)
  const fpsMatch = videoMatch === null ? null : FPS_PATTERN.exec(videoMatch[1] ?? '')
  const parsedFps = fpsMatch === null ? Number.NaN : Number(fpsMatch[1])
  const usableFps = Number.isFinite(parsedFps) && parsedFps >= 1 && parsedFps <= 120
  return {
    durationSeconds: base.durationSeconds ?? 0,
    videoDurationSeconds: base.videoDurationSeconds ?? 0,
    startOffset: base.videoStartOffset ?? 0,
    hasVideo,
    hasAudio: base.hasAudio,
    width: base.width ?? 0,
    height: base.height ?? 0,
    displayWidth: base.displayWidth ?? 0,
    displayHeight: base.displayHeight ?? 0,
    frameRate: usableFps ? (fpsMatch?.[1] ?? '30') : '30',
    fps: usableFps ? parsedFps : 30
  }
}

export async function probeSplitMedia(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<SplitMediaProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseSplitProbe(result.logs)
}

/** 文件夹只取第一层的视频（不跟随子目录），按文件名自然排序。 */
export async function listSplitVideos(inputPath: string, isDir: boolean): Promise<string[]> {
  if (!isDir) return [inputPath]
  const entries = await readdir(inputPath, { withFileTypes: true }).catch(() => [])
  const files: string[] = []
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue
    const full = join(inputPath, entry.name)
    if (isSplitVideo(full)) files.push(full)
  }
  return files.sort((a, b) => naturalCompare(basename(a), basename(b)))
}

/** 准备阶段提示里的时长文案：不足 10 秒保留 1 位小数，其余取整。 */
export function splitSecondsLabel(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  return `${safe.toFixed(safe < 10 ? 1 : 0)} 秒`
}
