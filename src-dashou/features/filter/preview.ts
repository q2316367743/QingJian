import type { FfmpegBridge } from '../../ffmpeg'
import { runFilterFfmpeg } from './media.ts'

/** 用单声道 16k WAV 渲染一段短试听，供界面读取字节播放。 */
export async function renderFilterPreview(options: {
  bridge: FfmpegBridge
  target: string
  start: number
  duration: number
  out: string
}): Promise<void> {
  const { bridge, target, start, duration, out } = options
  const args = [
    '-y',
    '-loglevel',
    'error',
    ...(start > 0 ? ['-ss', start.toFixed(3)] : []),
    '-i',
    target,
    '-t',
    duration.toFixed(3),
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-f',
    'wav',
    out
  ]
  await runFilterFfmpeg(bridge, args, new AbortController().signal, {
    durationSeconds: duration,
    maxLogBytes: 32 * 1024,
    timeoutMs: 30_000
  })
}
