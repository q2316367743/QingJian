import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'

/**
 * 共享帧流：宿主 ffmpeg 通过窗口桥执行，没有原始数据通道，因此分块把 rawvideo 写到临时文件，
 * 每块完成后 core 读入、按帧切给调用方并立刻删掉文件；单块按帧大小与帧率估算，不超过约 8MB。
 * 供分割镜头检测与后续混剪复用。
 */

export const MAX_FRAME_CHUNK_BYTES = 8 * 1024 * 1024
export const MAX_FRAME_CHUNK_SECONDS = 60

export function fmtSeconds(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, '')
}

/** 每块秒数：至少 1 秒、最多 60 秒，按帧字节数与抽帧帧率保证单块不超过 maxBytes。 */
export function frameChunkSeconds(
  frameBytes: number,
  fps: number,
  maxBytes = MAX_FRAME_CHUNK_BYTES
): number {
  const bytesPerFrame = Math.max(1, frameBytes)
  const rate = Math.max(1, fps)
  const frames = Math.max(1, Math.floor(maxBytes / bytesPerFrame))
  return Math.max(1, Math.min(MAX_FRAME_CHUNK_SECONDS, Math.floor(frames / rate)))
}

export function frameChunkCount(duration: number, chunkSeconds: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return Math.max(1, Math.ceil(duration / Math.max(0.001, chunkSeconds)))
}

export interface FrameChunkArgsOptions {
  input: string
  width: number
  height: number
  fps: number
  start: number
  duration: number
  output: string
}

/** 读取一块小图 rawvideo 的 ffmpeg 参数：按块起点定位，限制本块时长，写到临时文件。 */
export function frameStreamArgs(options: FrameChunkArgsOptions): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    ...(options.start > 0 ? ['-ss', fmtSeconds(options.start)] : []),
    '-i',
    options.input,
    '-an',
    '-sn',
    '-dn',
    '-t',
    fmtSeconds(options.duration),
    '-vf',
    `fps=${options.fps.toFixed(4)},scale=${options.width}:${options.height}:flags=area,format=rgb24`,
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
    options.output
  ]
}

export interface FrameStreamOptions {
  bridge: FfmpegBridge
  input: string
  width: number
  height: number
  fps: number
  frameBytes: number
  duration: number
  startOffset?: number
  workDir: string
  signal: AbortSignal
  maxChunkBytes?: number
  onFrame: (frame: Uint8Array) => void
  onProgress?: (percent: number) => void
}

/** 把一段视频的画面按块解码成小图帧流；块完成即删除临时文件。 */
export async function streamFrames(options: FrameStreamOptions): Promise<void> {
  const { bridge, input, width, height, fps, frameBytes, duration, workDir, signal } = options
  const startOffset = options.startOffset ?? 0
  const chunkSeconds = frameChunkSeconds(frameBytes, fps, options.maxChunkBytes)
  const count = frameChunkCount(duration, chunkSeconds)
  if (count === 0) return
  for (let index = 0; index < count; index += 1) {
    if (signal.aborted) throw canceledError()
    const relativeStart = index * chunkSeconds
    const length = Math.min(chunkSeconds, duration - relativeStart)
    if (length <= 0) break
    const filePath = join(workDir, `frames-${index}.rgb`)
    try {
      const result = await bridge.run(
        frameStreamArgs({
          input,
          width,
          height,
          fps,
          start: startOffset + relativeStart,
          duration: length,
          output: filePath
        }),
        signal,
        {
          durationSeconds: length,
          maxLogBytes: 64 * 1024,
          onProgress: (percent) => {
            const safe = Number.isFinite(percent) ? Math.min(1, Math.max(0, percent)) : 0
            options.onProgress?.((index + safe) / count)
          }
        }
      )
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) throw new Error('读取画面没有成功，请重试。')
      const data = await readFile(filePath)
      if (signal.aborted) throw canceledError()
      const frames = Math.floor(data.length / frameBytes)
      for (let frameIndex = 0; frameIndex < frames; frameIndex += 1) {
        const offset = frameIndex * frameBytes
        options.onFrame(data.subarray(offset, offset + frameBytes))
      }
      options.onProgress?.((index + 1) / count)
    } finally {
      await rm(filePath, { force: true }).catch(() => undefined)
    }
  }
}
