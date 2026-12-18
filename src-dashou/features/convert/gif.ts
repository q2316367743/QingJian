import { copyFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { canceledError } from '../../lib/util'
import { writeOutput } from '../../lib/fsUtil'
import {
  DEFAULT_GIF_PROFILES,
  FALLBACK_GIF_PROFILES,
  GIF_SIZE_LIMIT_BYTES,
  formatMegabytes,
  gifArgs,
  gifDurationCap,
  gifFallbackProgressBounds,
  gifPaletteArgs,
  gifProfileProgressBounds,
  isWithinGifSizeLimit,
  shrinkGifLimit,
  type GifProfile
} from './rules-gif.ts'
import { measureVideoDuration, type ConvertProbe } from './probe.ts'
import { convertWorkDir, runBridge, type ConvertJobResult, type ConvertOutputContext, type ConvertRuntime } from './runtime.ts'
import type { ConvertJob } from '../../contracts/convert.ts'

interface AttemptContext {
  profile: GifProfile
  limit: number | null
  index: number
  bounds: [number, number]
}

function rangesOverlap(bounds: [number, number]): number {
  return Math.max(1, bounds[1] - bounds[0])
}

/**
 * 视频转 GIF：按默认档位逐档试，体积严格小于 10MB 的第一个结果作为成品；
 * 全部超过时按最后一次体积估算截短时长，继续降档尝试，仍不行就按最小尝试结果报结论。
 */
export async function convertVideoToGif(
  runtime: ConvertRuntime,
  job: ConvertJob,
  probe: ConvertProbe,
  signal: AbortSignal,
  out: ConvertOutputContext,
  finalPath: string,
  maxBytes: number = GIF_SIZE_LIMIT_BYTES
): Promise<ConvertJobResult> {
  const width = probe.width ?? 0
  const height = probe.height ?? 0
  if (width <= 0 || height <= 0) throw new Error('这个视频读不出画面大小，换一个试试。')
  // 对齐飞剪：截短按画面自身时长估算（音轨比画面长时容器时长更长），并带上视频流起始偏移。
  let videoDuration = probe.videoDurationSeconds
  if (videoDuration === null) {
    videoDuration = await measureVideoDuration(runtime.bridge, job.path, signal)
  }
  const duration = videoDuration ?? probe.durationSeconds ?? 0
  const startOffset = Math.max(0, probe.videoStartOffset)
  const alpha = probe.alphaChannel
  const workDir = await convertWorkDir(runtime, job)
  const sizes: number[] = []
  let last = -1
  let saved = finalPath
  const emit = (value: number): void => {
    const clamped = Math.min(100, Math.max(0, value))
    if (clamped <= last) return
    last = clamped
    out.update(clamped / 100)
  }

  const failUneffective = (label: string, result: { code: number; logs: string }): Error => {
    runtime.ctx.log(`GIF ${label}失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
    return new Error('这个视频生成 GIF 失败，请换一个再试。')
  }

  const attempt = async (ctx: AttemptContext): Promise<number> => {
    const { profile, limit, index, bounds } = ctx
    const temp = join(workDir, `attempt_${index}_${profile.label}.gif`)
    const palette = join(workDir, `palette_${index}.png`)
    const effective = limit ?? duration
    const durationSeconds = effective > 0 ? effective : undefined
    const span = rangesOverlap(bounds)
    const report = (fraction: number, from: number, to: number): void => {
      const clamped = Math.min(1, Math.max(0, fraction))
      emit(Math.round(bounds[0] + (from + clamped * (to - from)) * span))
    }
    try {
      const paletteResult = await runBridge(
        runtime,
        gifPaletteArgs({
          input: job.path,
          palette,
          width,
          height,
          profile,
          alpha,
          durationLimit: limit ?? undefined,
          startOffset
        }),
        signal,
        { durationSeconds, maxLogBytes: 128 * 1024, onPercent: (f) => report(f, 0, 0.3) }
      )
      if (paletteResult.code !== 0) throw failUneffective('调色盘', paletteResult)
      const paletteInfo = await stat(palette).catch(() => null)
      if (paletteInfo === null || paletteInfo.size === 0) throw failUneffective('调色盘', paletteResult)
      const gifResult = await runBridge(
        runtime,
        gifArgs({
          input: job.path,
          palette,
          output: temp,
          width,
          height,
          profile,
          alpha,
          durationLimit: limit ?? undefined,
          startOffset
        }),
        signal,
        { durationSeconds, maxLogBytes: 128 * 1024, onPercent: (f) => report(f, 0.3, 1) }
      )
      if (signal.aborted) throw canceledError()
      if (gifResult.code !== 0) throw failUneffective('转码', gifResult)
      const info = await stat(temp).catch(() => null)
      if (info === null || info.size === 0) throw failUneffective('转码', gifResult)
      const size = info.size
      sizes.push(size)
      if (isWithinGifSizeLimit(size, maxBytes)) {
        await writeOutput(finalPath, (tempPath) => copyFile(temp, tempPath), signal)
        saved = finalPath
      }
      return size
    } finally {
      await rm(temp, { force: true }).catch(() => undefined)
      await rm(palette, { force: true }).catch(() => undefined)
    }
  }

  try {
    emit(5)
    let lastSize = 0
    for (let index = 0; index < DEFAULT_GIF_PROFILES.length; index += 1) {
      const profile = DEFAULT_GIF_PROFILES[index]
      const bounds = gifProfileProgressBounds(index + 1)
      lastSize = await attempt({ profile, limit: null, index: index + 1, bounds })
      emit(bounds[1])
      if (isWithinGifSizeLimit(lastSize, maxBytes)) {
        emit(100)
        return { outputs: [saved], message: '已自动压缩到 10MB 内' }
      }
    }
    let limit = gifDurationCap(duration, lastSize, maxBytes)
    let index = DEFAULT_GIF_PROFILES.length + 1
    const totalFallback = FALLBACK_GIF_PROFILES.length * 3
    let attemptIndex = 0
    for (const profile of FALLBACK_GIF_PROFILES) {
      for (let round = 0; round < 3; round += 1) {
        const bounds = gifFallbackProgressBounds(attemptIndex, totalFallback)
        attemptIndex += 1
        const size = await attempt({ profile, limit, index, bounds })
        index += 1
        emit(bounds[1])
        if (isWithinGifSizeLimit(size, maxBytes)) {
          emit(100)
          return {
            outputs: [saved],
            message: `已自动压缩到 10MB 内，只保留了前 ${limit.toFixed(1)} 秒`
          }
        }
        if (limit <= 1.0) break
        limit = shrinkGifLimit(limit)
      }
    }
    const smallest = sizes.length === 0 ? 0 : sizes.reduce((a, b) => (a < b ? a : b))
    throw new Error(
      `无法将 GIF 压缩到小于 ${formatMegabytes(maxBytes)}，最小尝试结果为 ${formatMegabytes(smallest)}。`
    )
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
