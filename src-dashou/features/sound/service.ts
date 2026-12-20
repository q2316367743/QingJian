import { availableParallelism } from 'node:os'
import { mkdir, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { ModelManager } from '../../model'
import type { SidecarRunner } from '../../sidecar'
import { canceledError } from '../../lib/util'
import { copyOutput, writeOutput } from '../../lib/fsUtil'
import type { FfmpegResult, JobItem, JobStatus } from '../../types'
import {
  audioFormatExtension,
  denoiseChannels,
  denoiseDecodeArgs,
  denoiseEncodeArgs,
  denoiseSidecarArgs,
  extractAudioArgs,
  extractOutputPath,
  isAlreadyThere,
  isSilent,
  isVideoFile,
  keepsMusic,
  keepsVocals,
  loudnessApplyArgs,
  loudnessMeasureArgs,
  parseLoudness,
  separateDecodeArgs,
  separateEncodeArgs,
  separateMergeArgs,
  separateOutputPaths,
  soundOutputFor,
  soundOutputPath
} from './rules'
import { probeMedia } from './probe'

export interface SoundRuntime {
  ctx: PluginContext
  bridge: FfmpegBridge
  sidecar: SidecarRunner
  model: ModelManager
}

export interface OutputContext {
  folder: string
  single: boolean
  taken: (candidate: string) => boolean
  reserve: (path: string) => void
  update: (status: JobStatus, progress: number, force?: boolean) => void
}

export interface JobResult {
  outputs: string[]
  message: string
}

interface MediaInfo {
  durationSeconds: number | null
  hasAudio: boolean
  channels: number | null
  sampleRate: number | null
  bits: number | null
}

function workerThreads(): number {
  return Math.min(12, Math.max(2, availableParallelism() - 2))
}

async function runBridge(
  runtime: SoundRuntime,
  args: string[],
  signal: AbortSignal,
  durationSeconds: number | null,
  onPercent?: (percent: number) => void,
  maxLogBytes?: number
): Promise<FfmpegResult> {
  const result = await runtime.bridge.run(args, signal, {
    durationSeconds: durationSeconds === null ? undefined : durationSeconds,
    maxLogBytes,
    onProgress: (percent) => {
      if (!signal.aborted) onPercent?.(percent)
    }
  })
  if (signal.aborted) throw canceledError()
  return result
}

async function decodeThen(
  runtime: SoundRuntime,
  info: MediaInfo,
  signal: AbortSignal,
  args: string[],
  onPercent: (percent: number) => void
): Promise<FfmpegResult> {
  const result = await runBridge(runtime, args, signal, info.durationSeconds, onPercent)
  if (result.code !== 0) throw new Error('无法读取这个文件，可能已损坏。')
  return result
}

async function workDirOf(runtime: SoundRuntime, job: JobItem): Promise<string> {
  const dir = join(runtime.ctx.paths.temp, `qingjian-${job.action}-${job.id}`)
  await mkdir(dir, { recursive: true }).catch(() => {
    throw new Error('写不了文件，请检查磁盘空间或权限。')
  })
  return dir
}

async function runExtract(
  runtime: SoundRuntime,
  job: JobItem,
  info: MediaInfo,
  signal: AbortSignal,
  out: OutputContext
): Promise<JobResult> {
  const finalPath = extractOutputPath(job.path, out.folder, {
    extension: audioFormatExtension(null),
    taken: out.taken
  })
  out.reserve(finalPath)
  await writeOutput(
    finalPath,
    async (tempPath) => {
      out.update('extracting', 0.02, true)
      await decodeThen(
        runtime,
        info,
        signal,
        extractAudioArgs({ input: job.path, output: tempPath }),
        (percent) => out.update('extracting', 0.02 + percent * 0.97)
      )
    },
    signal
  )
  return { outputs: [finalPath], message: '' }
}

async function runLoudness(
  runtime: SoundRuntime,
  job: JobItem,
  info: MediaInfo,
  signal: AbortSignal,
  out: OutputContext
): Promise<JobResult> {
  const format = soundOutputFor(job.path, { bits: info.bits ?? undefined })
  out.update('measuring', 0.03, true)
  const measured = await runBridge(
    runtime,
    loudnessMeasureArgs(job.path),
    signal,
    info.durationSeconds,
    (percent) => out.update('measuring', 0.03 + percent * 0.42),
    128 * 1024
  )
  const stats = parseLoudness(measured.logs)
  if (measured.code !== 0 || stats === null) {
    throw new Error('量不出音量（文件可能已损坏）')
  }
  if (isSilent(stats)) return { outputs: [], message: '没有声音，已跳过。' }
  if (isAlreadyThere(stats)) {
    if (out.single) return { outputs: [], message: '已经够标准，没有重新处理。' }
    const copyPath = soundOutputPath(job.path, out.folder, {
      action: 'loudness',
      extension: extname(job.path),
      taken: out.taken
    })
    out.reserve(copyPath)
    await copyOutput(job.path, copyPath, signal)
    return { outputs: [copyPath], message: '' }
  }
  const finalPath = soundOutputPath(job.path, out.folder, {
    action: 'loudness',
    extension: format.extension,
    taken: out.taken
  })
  out.reserve(finalPath)
  await writeOutput(
    finalPath,
    async (tempPath) => {
      out.update('adjusting', 0.45, true)
      const applied = await runBridge(
        runtime,
        loudnessApplyArgs({
          input: job.path,
          output: tempPath,
          stats,
          format,
          sampleRate: info.sampleRate
        }),
        signal,
        info.durationSeconds,
        (percent) => out.update('adjusting', 0.45 + percent * 0.55)
      )
      if (applied.code !== 0) throw new Error('音量调整失败，请重试。')
    },
    signal
  )
  return { outputs: [finalPath], message: '' }
}

async function runDenoise(
  runtime: SoundRuntime,
  job: JobItem,
  info: MediaInfo,
  signal: AbortSignal,
  out: OutputContext
): Promise<JobResult> {
  if (!runtime.model.isReady('denoise')) throw new Error('缺少降噪模型，请先下载。')
  const channels = denoiseChannels(info.channels)
  const format = soundOutputFor(job.path, { bits: info.bits ?? undefined })
  const workDir = await workDirOf(runtime, job)
  const raw = join(workDir, 'in.f32')
  const clean = join(workDir, 'out.f32')
  try {
    out.update('decoding', 0.01, true)
    await decodeThen(
      runtime,
      info,
      signal,
      denoiseDecodeArgs({ input: job.path, output: raw, channels }),
      (percent) => out.update('decoding', 0.01 + percent * 0.04)
    )
    const rawInfo = await stat(raw).catch(() => null)
    if (rawInfo === null || rawInfo.size === 0) {
      throw new Error('这个文件里没有声音，无法处理。')
    }
    out.update('denoising', 0.05, true)
    const outcome = await runtime.sidecar.run(
      denoiseSidecarArgs({
        input: raw,
        model: runtime.model.pathOf('denoise'),
        output: clean,
        threads: workerThreads(),
        channels
      }),
      {
        signal,
        onProgress: (value) => {
          if (!signal.aborted) out.update('denoising', 0.05 + value * 0.85)
        }
      }
    )
    if (signal.aborted || outcome.aborted) throw canceledError()
    if (outcome.stderr !== '') runtime.ctx.log(`降噪组件输出：${outcome.stderr.slice(0, 800)}`, 'warn')
    if (outcome.code !== 0) throw new Error('降噪失败，请重试。')
    const cleanInfo = await stat(clean).catch(() => null)
    if (cleanInfo === null || cleanInfo.size === 0) throw new Error('降噪失败，请重试。')
    const finalPath = soundOutputPath(job.path, out.folder, {
      action: 'denoise',
      extension: format.extension,
      taken: out.taken
    })
    out.reserve(finalPath)
    await writeOutput(
      finalPath,
      async (tempPath) => {
        out.update('encoding', 0.9, true)
        const encoded = await runBridge(
          runtime,
          denoiseEncodeArgs({ source: job.path, pcm: clean, output: tempPath, channels, format }),
          signal,
          info.durationSeconds,
          (percent) => out.update('encoding', 0.9 + percent * 0.1)
        )
        if (encoded.code !== 0) throw new Error('降噪失败，请重试。')
      },
      signal
    )
    return { outputs: [finalPath], message: '' }
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function runSeparate(
  runtime: SoundRuntime,
  job: JobItem,
  info: MediaInfo,
  signal: AbortSignal,
  out: OutputContext
): Promise<JobResult> {
  if (!runtime.model.isReady('separate')) throw new Error('缺少人声分离模型，请先下载。')
  const mode = job.mode
  const mergeVideo = job.mergeVideo === true && isVideoFile(job.path)
  const videoFormat = mergeVideo ? soundOutputFor(job.path) : null
  const paths = separateOutputPaths(job.path, out.folder, {
    taken: out.taken,
    mode,
    videoExtension: videoFormat?.extension
  })
  const keepVocals = keepsVocals(mode)
  const keepMusic = keepsMusic(mode)
  if (keepVocals) out.reserve(paths.vocals)
  if (keepMusic) out.reserve(paths.music)
  if (paths.videoVocals !== null) out.reserve(paths.videoVocals)
  if (paths.videoMusic !== null) out.reserve(paths.videoMusic)
  const workDir = await workDirOf(runtime, job)
  const raw = join(workDir, 'in.f32')
  const stemsDir = join(workDir, 'stems')
  const made: string[] = []
  let ok = false
  try {
    await mkdir(stemsDir, { recursive: true }).catch(() => {
      throw new Error('写不了文件，请检查磁盘空间或权限。')
    })
    out.update('decoding', 0.01, true)
    await decodeThen(
      runtime,
      info,
      signal,
      separateDecodeArgs({ input: job.path, output: raw }),
      (percent) => out.update('decoding', 0.01 + percent * 0.01)
    )
    const rawInfo = await stat(raw).catch(() => null)
    if (rawInfo === null || rawInfo.size === 0) {
      throw new Error('这个文件里没有声音，无法处理。')
    }
    out.update('separating', 0.02, true)
    const modeArg = mode === 'music' ? 'accompaniment' : mode
    const outcome = await runtime.sidecar.run(
      [raw, runtime.model.pathOf('separate'), stemsDir, modeArg, String(workerThreads())],
      {
        signal,
        onProgress: (value) => {
          if (!signal.aborted) out.update('separating', 0.02 + value * 0.94)
        }
      }
    )
    if (signal.aborted || outcome.aborted) throw canceledError()
    if (outcome.stderr !== '') runtime.ctx.log(`分离组件输出：${outcome.stderr.slice(0, 800)}`, 'warn')
    if (outcome.code !== 0) throw new Error('人声分离失败，请重试。')

    const jobs: Array<{ pcm: string; output: string }> = []
    if (keepVocals) jobs.push({ pcm: join(stemsDir, 'vocals.f32'), output: paths.vocals })
    if (keepMusic) jobs.push({ pcm: join(stemsDir, 'accompaniment.f32'), output: paths.music })
    for (const item of jobs) {
      const stemInfo = await stat(item.pcm).catch(() => null)
      if (stemInfo === null || stemInfo.size < 8) throw new Error('人声分离失败，请重试。')
    }

    out.update('encoding', 0.96, true)
    const merges: Array<{ audio: string; output: string }> = []
    if (paths.videoVocals !== null) merges.push({ audio: paths.vocals, output: paths.videoVocals })
    if (paths.videoMusic !== null) merges.push({ audio: paths.music, output: paths.videoMusic })
    const totalSteps = jobs.length + merges.length
    for (let index = 0; index < jobs.length; index += 1) {
      const item = jobs[index]
      await writeOutput(
        item.output,
        async (tempPath) => {
          const encoded = await runBridge(
            runtime,
            separateEncodeArgs({ pcm: item.pcm, output: tempPath }),
            signal,
            info.durationSeconds,
            (percent) =>
              out.update('encoding', 0.96 + ((index + percent) * 0.04) / totalSteps)
          )
          if (encoded.code !== 0) throw new Error('人声分离失败，请重试。')
        },
        signal
      )
      made.push(item.output)
    }
    for (let index = 0; index < merges.length; index += 1) {
      const item = merges[index]
      const step = jobs.length + index
      await writeOutput(
        item.output,
        async (tempPath) => {
          const merged = await runBridge(
            runtime,
            separateMergeArgs({ source: job.path, audio: item.audio, output: tempPath }),
            signal,
            info.durationSeconds,
            (percent) =>
              out.update('encoding', 0.96 + ((step + percent) * 0.04) / totalSteps)
          )
          if (merged.code !== 0) throw new Error('人声分离失败，请重试。')
        },
        signal
      )
      made.push(item.output)
    }
    ok = true
    return { outputs: [...made], message: '' }
  } finally {
    if (!ok) {
      for (const path of made) await rm(path, { force: true }).catch(() => undefined)
    }
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** 按动作执行单个文件的任务；失败只抛结论式文案，ffmpeg 细节已记入运行日志。 */
export async function processSoundJob(
  runtime: SoundRuntime,
  job: JobItem,
  signal: AbortSignal,
  out: OutputContext
): Promise<JobResult> {
  out.update('decoding', 0.01, true)
  const media = await probeMedia(runtime.bridge, job.path, signal)
  if (media === null) throw new Error('无法读取这个文件，可能已损坏。')
  if (!media.hasAudio) throw new Error('这个文件里没有声音，无法处理。')
  switch (job.action) {
    case 'extract':
      return runExtract(runtime, job, media, signal, out)
    case 'loudness':
      return runLoudness(runtime, job, media, signal, out)
    case 'denoise':
      return runDenoise(runtime, job, media, signal, out)
    case 'separate':
      return runSeparate(runtime, job, media, signal, out)
  }
}
