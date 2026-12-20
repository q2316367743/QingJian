import { canceledError } from '../../lib/util'
import { writeOutput } from '../../lib/fsUtil'
import {
  IMAGE_FORMAT_OPTIONS,
  type ConvertJob,
  type ConvertVideoCodec
} from '../../contracts/convert.ts'
import { audioConvertArgs, audioConvertOutputPath, isAllowedAudioFormat } from './rules-audio.ts'
import {
  VIDEO_SIZES_LIST,
  gaihuaOutputPath,
  isAllowedVideoCodec,
  isAllowedVideoFormat,
  resizeArgs,
  convertArgs,
  videoSizeFor
} from './rules-video.ts'
import { convertVideoToGif } from './gif.ts'
import { runImage } from './image.ts'
import { probeConvertMedia } from './probe.ts'
import {
  runBridge,
  type ConvertJobResult,
  type ConvertOutputContext,
  type ConvertRuntime
} from './runtime.ts'

export interface ConvertRunOptions {
  format?: string
  codec?: ConvertVideoCodec
  ratio?: string
}

async function runVideoResize(
  runtime: ConvertRuntime,
  job: ConvertJob,
  signal: AbortSignal,
  out: ConvertOutputContext,
  options: ConvertRunOptions
): Promise<ConvertJobResult> {
  out.update(0.02, true)
  const probe = await probeConvertMedia(runtime.bridge, job.path, signal)
  if (probe === null) throw new Error('这个视频读不了，换一个试试。')
  const size = videoSizeFor(options.ratio ?? '') ?? VIDEO_SIZES_LIST[0]
  if (size === undefined) throw new Error('请选择目标尺寸。')
  const finalPath = gaihuaOutputPath(job.path, out.folder, { ratio: size.ratio, taken: out.taken })
  out.reserve(finalPath)
  await writeOutput(
    finalPath,
    async (tempPath) => {
      const base = {
        input: job.path,
        output: tempPath,
        width: size.width,
        height: size.height
      }
      const bridgeOptions = {
        durationSeconds: probe.durationSeconds,
        maxLogBytes: 64 * 1024,
        onPercent: (percent: number) => out.update(0.05 + percent * 0.9)
      }
      let result = await runBridge(runtime, resizeArgs(base), signal, bridgeOptions)
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) {
        result = await runBridge(runtime, resizeArgs({ ...base, copyAudio: false }), signal, bridgeOptions)
        if (signal.aborted) throw canceledError()
      }
      if (result.code !== 0) {
        runtime.ctx.log(`视频改尺寸失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
        throw new Error('这个视频改尺寸没有成功，请重试。')
      }
    },
    signal
  )
  return { outputs: [finalPath], message: '' }
}

async function runVideoFormat(
  runtime: ConvertRuntime,
  job: ConvertJob,
  signal: AbortSignal,
  out: ConvertOutputContext,
  options: ConvertRunOptions
): Promise<ConvertJobResult> {
  const format = options.format !== undefined && isAllowedVideoFormat(options.format) ? options.format : '.mp4'
  out.update(0.02, true)
  const probe = await probeConvertMedia(runtime.bridge, job.path, signal)
  if (probe === null) throw new Error('这个视频读不了，换一个试试。')
  if (format === '.gif') {
    const gifPath = gaihuaOutputPath(job.path, out.folder, { format: '.gif', taken: out.taken })
    out.reserve(gifPath)
    return convertVideoToGif(runtime, job, probe, signal, out, gifPath)
  }
  const rawCodec = typeof options.codec === 'string' ? options.codec : 'h264'
  const codec: ConvertVideoCodec = isAllowedVideoCodec(rawCodec) ? rawCodec : 'h264'
  const finalPath = gaihuaOutputPath(job.path, out.folder, { format, taken: out.taken })
  out.reserve(finalPath)
  await writeOutput(
    finalPath,
    async (tempPath) => {
      const result = await runBridge(
        runtime,
        convertArgs({ input: job.path, output: tempPath, codec }),
        signal,
        {
          durationSeconds: probe.durationSeconds,
          maxLogBytes: 64 * 1024,
          onPercent: (percent) => out.update(0.05 + percent * 0.9)
        }
      )
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) {
        runtime.ctx.log(`视频转格式失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
        throw new Error('这个视频转换没有成功，请重试。')
      }
    },
    signal
  )
  return { outputs: [finalPath], message: '' }
}

async function runVideoGif(
  runtime: ConvertRuntime,
  job: ConvertJob,
  signal: AbortSignal,
  out: ConvertOutputContext
): Promise<ConvertJobResult> {
  out.update(0.02, true)
  const probe = await probeConvertMedia(runtime.bridge, job.path, signal)
  if (probe === null) throw new Error('这个视频读不了，换一个试试。')
  const finalPath = gaihuaOutputPath(job.path, out.folder, { format: '.gif', taken: out.taken })
  out.reserve(finalPath)
  return convertVideoToGif(runtime, job, probe, signal, out, finalPath)
}

async function runAudioConvert(
  runtime: ConvertRuntime,
  job: ConvertJob,
  signal: AbortSignal,
  out: ConvertOutputContext,
  options: ConvertRunOptions
): Promise<ConvertJobResult> {
  const format = options.format !== undefined && isAllowedAudioFormat(options.format) ? options.format : 'mp3'
  out.update(0.02, true)
  const probe = await probeConvertMedia(runtime.bridge, job.path, signal)
  const finalPath = audioConvertOutputPath(job.path, out.folder, { format, taken: out.taken })
  out.reserve(finalPath)
  await writeOutput(
    finalPath,
    async (tempPath) => {
      const result = await runBridge(
        runtime,
        audioConvertArgs({
          input: job.path,
          output: tempPath,
          format,
          sourceBits: probe?.bits ?? undefined
        }),
        signal,
        {
          durationSeconds: probe?.durationSeconds ?? null,
          maxLogBytes: 64 * 1024,
          onPercent: (percent) => out.update(0.05 + percent * 0.9)
        }
      )
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) {
        runtime.ctx.log(`音频转换失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
        throw new Error('这个音频转换没有成功，请重试。')
      }
    },
    signal
  )
  return { outputs: [finalPath], message: '' }
}

/** 按动作执行单个转换任务；失败只抛结论式文案，ffmpeg 细节写入运行日志。 */
export async function processConvertJob(
  runtime: ConvertRuntime,
  job: ConvertJob,
  signal: AbortSignal,
  out: ConvertOutputContext,
  options: ConvertRunOptions
): Promise<ConvertJobResult> {
  switch (job.action) {
    case 'video-resize':
      return runVideoResize(runtime, job, signal, out, options)
    case 'video-format':
      return runVideoFormat(runtime, job, signal, out, options)
    case 'video-gif':
      return runVideoGif(runtime, job, signal, out)
    case 'audio-convert':
      return runAudioConvert(runtime, job, signal, out, options)
    case 'image-format':
    case 'image-compress':
    case 'image-ico': {
      const matched = IMAGE_FORMAT_OPTIONS.find((item) => item.format === options.format)
      return runImage(runtime, job, signal, out, { format: matched?.format ?? 'jpg' })
    }
    default:
      throw new Error('不支持的处理方式。')
  }
}
