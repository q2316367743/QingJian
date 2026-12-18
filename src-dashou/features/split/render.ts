import type { FfmpegBridge } from '../../ffmpeg.ts'
import { writeOutput } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError } from '../../lib/util.ts'
import {
  encoderInfo,
  encoderTestArgs,
  hardwareEncoderCandidates,
  subclipArgs,
  type H264Encoder,
  type Segment
} from './rules.ts'

/**
 * 分割渲染：先用宿主 ffmpeg 试一下平台硬件编码器，可用就用，否则用 CPU；
 * 每个片段经 writeOutput 先写临时文件再原子落成品，失败或取消不留半成品。
 */

export async function chooseSplitEncoder(
  bridge: FfmpegBridge,
  signal: AbortSignal
): Promise<H264Encoder> {
  const candidates = hardwareEncoderCandidates({
    isWindows: process.platform === 'win32',
    isMacOS: process.platform === 'darwin'
  })
  for (const candidate of candidates) {
    if (signal.aborted) throw canceledError()
    try {
      const result = await bridge.run(encoderTestArgs(candidate), signal, {
        timeoutMs: 15_000,
        maxLogBytes: 8 * 1024
      })
      if (signal.aborted) throw canceledError()
      if (result.code === 0) return candidate
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) throw canceledError()
      // 试不通就换下一个候选，最终回退 CPU 编码。
    }
  }
  return 'x264'
}

export interface RenderSplitClipOptions {
  bridge: FfmpegBridge
  input: string
  segment: Segment
  output: string
  encoder: H264Encoder
  speed: number
  hasAudio: boolean
  fps: number
  startOffset: number
  durationSeconds: number
  signal: AbortSignal
  onProgress?: (percent: number) => void
}

async function encodeClip(
  options: RenderSplitClipOptions,
  encoder: H264Encoder
): Promise<void> {
  const { bridge, input, segment, output, speed, hasAudio, fps, startOffset, signal } = options
  await writeOutput(
    output,
    async (tempPath) => {
      const result = await bridge.run(
        subclipArgs({
          input,
          segment,
          output: tempPath,
          encoder,
          speed,
          hasAudio,
          fps,
          startOffset
        }),
        signal,
        {
          durationSeconds: options.durationSeconds,
          maxLogBytes: 64 * 1024,
          onProgress: options.onProgress
        }
      )
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) throw new Error('这个片段没能生成，请重试。')
    },
    signal
  )
}

/** 生成一个片段；硬件编码器失败（未取消）时自动改用 CPU 重试，并告诉调用方是否发生了回退。 */
export async function renderSplitClip(
  options: RenderSplitClipOptions
): Promise<{ fallback: boolean }> {
  try {
    await encodeClip(options, options.encoder)
    return { fallback: false }
  } catch (error) {
    if (error instanceof CanceledError || options.signal.aborted) throw canceledError()
    if (!encoderInfo(options.encoder).isHardware) throw error
  }
  await encodeClip(options, 'x264')
  return { fallback: true }
}
