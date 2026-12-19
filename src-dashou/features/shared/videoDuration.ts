import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'

const OUT_TIME_US = /out_time_us=(-?\d+)/g
const OUT_TIME_MS = /out_time_ms=(-?\d+)/g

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
 * 对齐飞剪按画面时长估算 GIF 截短 / 加壳视频流时长；超时或失败返回 null，调用方回退容器时长。
 */
export async function measureVideoDuration(
  bridge: Pick<FfmpegBridge, 'run'>,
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
