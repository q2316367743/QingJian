import { rm, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { canceledError } from '../../lib/util'
import { writeOutput } from '../../lib/fsUtil'
import type { ConvertImageFormat, ConvertJob } from '../../contracts/convert.ts'
import {
  IMAGE_COMPRESS_EDGE,
  icoSizesFor,
  imageArgs,
  imageCompressFormat,
  imageFormatMatches,
  imageOutputPath,
  imageTargetFormat,
  type ImageAction,
  type ImageFormat,
  type ImageQuality
} from './rules-image.ts'
import { probeImage } from './probe.ts'
import {
  runBridge,
  type ConvertJobResult,
  type ConvertOutputContext,
  type ConvertRuntime
} from './runtime.ts'

export interface ImageRunOptions {
  format?: ConvertImageFormat
}

function actionOf(action: ConvertJob['action']): ImageAction {
  if (action === 'image-compress') return 'compress'
  if (action === 'image-ico') return 'ico'
  return 'format'
}

function targetFormat(
  job: ConvertJob,
  hasAlpha: boolean,
  options: ImageRunOptions
): ImageFormat {
  if (job.action === 'image-compress') {
    return imageCompressFormat(job.path, { hasAlpha })
  }
  if (job.action === 'image-ico') return 'ico'
  const requested: ImageFormat = options.format ?? 'jpg'
  return imageTargetFormat(requested, { hasAlpha })
}

function isTiledCandidate(input: string): boolean {
  const ext = extname(input).toLowerCase()
  return ext === '.heic' || ext === '.heif' || ext === '.avif'
}

/** 图片转格式 / 压小 / 转图标；按透明与广色域选目标与参数，压小后没有更小就保留原图。 */
export async function runImage(
  runtime: ConvertRuntime,
  job: ConvertJob,
  signal: AbortSignal,
  out: ConvertOutputContext,
  options: ImageRunOptions
): Promise<ConvertJobResult> {
  out.update(0.02, true)
  const probe = await probeImage(runtime.bridge, job.path, signal)
  if (probe === null || probe.width === null || probe.height === null) {
    throw new Error('这张图片读不了，换一张试试。')
  }
  const format = targetFormat(job, probe.hasAlpha, options)
  if (job.action === 'image-format' && imageFormatMatches(format, extname(job.path))) {
    out.update(1, true)
    return { outputs: [], message: '已经是这种格式了，没有重新转换。' }
  }
  const action = actionOf(job.action)
  const finalPath = imageOutputPath(job.path, out.folder, {
    action,
    format,
    taken: out.taken
  })
  out.reserve(finalPath)
  const longEdge = Math.max(probe.width, probe.height)
  const quality: ImageQuality | undefined = job.action === 'image-compress' ? 'balanced' : undefined
  const maxEdge = job.action === 'image-compress' ? IMAGE_COMPRESS_EDGE : undefined
  const iconSizes = format === 'ico' ? icoSizesFor(longEdge) : undefined
  const run = async (tempPath: string, tileGrid: number | undefined): Promise<void> => {
    const args = imageArgs({
      input: job.path,
      output: tempPath,
      format,
      tileGrid: tileGrid ?? probe.tileGrid,
      hasAlpha: probe.hasAlpha,
      displayP3: probe.displayP3,
      maxEdge,
      quality,
      iconSizes
    })
    const result = await runBridge(runtime, args, signal, {
      maxLogBytes: 64 * 1024,
      onPercent: (percent) => out.update(0.05 + percent * 0.9)
    })
    if (signal.aborted) throw canceledError()
    if (result.code !== 0) {
      if (tileGrid === undefined && probe.tileGrid === undefined && isTiledCandidate(job.path)) {
        return run(tempPath, 0)
      }
      runtime.ctx.log(`图片处理失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
      throw new Error('这张图片没有处理成功，请重试。')
    }
  }
  await writeOutput(finalPath, (tempPath) => run(tempPath, undefined), signal)
  out.update(0.98)
  if (job.action === 'image-compress') {
    const original = await stat(job.path).catch(() => null)
    const compressed = await stat(finalPath).catch(() => null)
    if (original === null || compressed === null || compressed.size >= original.size) {
      await rm(finalPath, { force: true }).catch(() => undefined)
      out.release(finalPath)
      return { outputs: [], message: '这张图片已经很小了，保留原图。' }
    }
  }
  return { outputs: [finalPath], message: '' }
}
