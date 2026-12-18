import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { writeOutput } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError } from '../../lib/util.ts'
import type { H264Encoder } from '../split/rules.ts'
import { encoderInfo, h264EncodeArgs } from '../split/rules.ts'
import {
  syncAudioLaneFilter,
  syncCheckFilter,
  syncPreviewArgs,
  syncSegments,
  syncVideoLaneFilter
} from './filters.ts'
import type { CameraItemRecord } from './scan.ts'
import type { SyncPlace } from './rules.ts'

/**
 * 机位渲染：每台设备一条对齐文件、一条拼屏检查；滤镜图写入临时脚本并兼容新旧 FFmpeg 参数，
 * 成品经 writeOutput 原子落盘；硬件编码失败时自动改用 CPU 重试。
 */

type ComplexArg =
  | { kind: 'new'; file: string }
  | { kind: 'old'; file: string }
  | { kind: 'inline'; text: string }

function complexArg(arg: ComplexArg): string[] {
  if (arg.kind === 'new') return ['-/filter_complex', arg.file]
  if (arg.kind === 'old') return ['-filter_complex_script', arg.file]
  return ['-filter_complex', arg.text]
}

function scriptArg(version: string, scriptPath: string): ComplexArg {
  const matched = /(\d+)(?:\.\d+)*/.exec(version)
  const major = matched === null ? 0 : Number(matched[1])
  if (major >= 7) return { kind: 'new', file: scriptPath }
  return { kind: 'old', file: scriptPath }
}

const INLINE_LIMIT = 8000
const OPTION_PROBLEM =
  /Option .* not found|Unrecognized option|Failed to set value.*filter_complex|filter_complex.*(?:not found|Invalid)/i

function tail(log: string): string {
  const text = log.trim()
  return text.length > 400 ? text.slice(text.length - 400) : text
}

interface FilterCommandOptions {
  bridge: FfmpegBridge
  workDir: string
  tag: string
  filterText: string
  ffmpegVersion: string
  durationSeconds: number
  signal: AbortSignal
  onProgress?: (percent: number) => void
  onDetail?: (detail: string) => void
  failureText: string
  target: string
  buildArgs: (complex: ComplexArg, target: string) => string[]
}

/** 写滤镜脚本、按新旧参数与内联依次尝试，成功返回；命令非零时把日志原样交给 onDetail。 */
async function runFilterCommand(options: FilterCommandOptions): Promise<void> {
  const {
    bridge,
    workDir,
    tag,
    filterText,
    ffmpegVersion,
    durationSeconds,
    signal,
    onProgress,
    onDetail,
    failureText,
    target,
    buildArgs
  } = options
  const scriptPath = join(workDir, `camera-${tag}-${randomUUID()}.txt`)
  await writeFile(scriptPath, filterText, 'utf8')
  try {
    const primary = scriptArg(ffmpegVersion, scriptPath)
    const secondary: ComplexArg =
      primary.kind === 'new' ? { kind: 'old', file: scriptPath } : { kind: 'new', file: scriptPath }
    const attempts: ComplexArg[] = [primary, secondary]
    if (filterText.length <= INLINE_LIMIT) attempts.push({ kind: 'inline', text: filterText })
    let optionProblem = false
    let detail = ''
    for (const complex of attempts) {
      if (signal.aborted) throw canceledError()
      const result = await bridge.run(buildArgs(complex, target), signal, {
        durationSeconds,
        maxLogBytes: 64 * 1024,
        onProgress: (percent) => {
          if (signal.aborted) return
          const safe = Number.isFinite(percent) ? Math.min(1, Math.max(0, percent)) : 0
          onProgress?.(safe)
        }
      })
      if (signal.aborted) throw canceledError()
      if (result.code === 0) return
      detail = tail(result.logs)
      optionProblem = OPTION_PROBLEM.test(result.logs)
      if (!optionProblem) break
    }
    if (detail !== '') onDetail?.(detail)
    if (optionProblem && filterText.length > INLINE_LIMIT) {
      throw new Error('这一条拼得太碎，请改成更短的素材再试。')
    }
    throw new Error(failureText)
  } finally {
    await rm(scriptPath, { force: true }).catch(() => undefined)
  }
}

export interface RenderCameraLaneOptions {
  bridge: FfmpegBridge
  workDir: string
  /** 这一行包含的文件（按时间线顺序） */
  items: readonly CameraItemRecord[]
  /** 与 items 对应的位置 */
  places: readonly SyncPlace[]
  laneVideo: boolean
  total: number
  encoder: H264Encoder
  ffmpegVersion: string
  output: string
  signal: AbortSignal
  onProgress?: (percent: number) => void
  onDetail?: (detail: string) => void
}

function evenFloor(dimension: number, fallback: number): number {
  const value = dimension > 0 ? dimension : fallback
  return Math.max(2, Math.floor(value / 2) * 2)
}

async function encodeLane(
  options: RenderCameraLaneOptions,
  encoder: H264Encoder
): Promise<void> {
  const { items, places, laneVideo, total, bridge, workDir, ffmpegVersion, signal } = options
  let filterText: string
  let fps = 30
  if (laneVideo) {
    const first = items[0]!
    const width = evenFloor(first.width, 1920)
    const height = evenFloor(first.height, 1080)
    fps = first.fps
    const segments = syncSegments(
      items.map((item, k) => ({ start: places[k]!.start, duration: item.duration })),
      { fps, total }
    )
    const clips = items.map((item) => ({ hasAudio: item.hasAudio, pre: null, tempo: 1 }))
    filterText = syncVideoLaneFilter(segments, clips, {
      width,
      height,
      fps
    })
  } else {
    const segments = syncSegments(
      items.map((item, k) => ({
        start: places[k]!.start,
        duration: item.duration * places[k]!.scale
      })),
      { fps: 48000, total }
    )
    const clips = items.map((item, k) => ({
      hasAudio: item.hasAudio,
      pre: null,
      tempo: 1 / places[k]!.scale
    }))
    filterText = syncAudioLaneFilter(segments, clips)
  }
  await writeOutput(
    options.output,
    (tempPath) =>
      runFilterCommand({
        bridge,
        workDir,
        tag: laneVideo ? 'lane' : 'sound',
        filterText,
        ffmpegVersion,
        durationSeconds: total,
        signal,
        onProgress: options.onProgress,
        onDetail: options.onDetail,
        failureText: '这一行没能生成，请稍后再试。',
        target: tempPath,
        buildArgs: (complex, target) => {
          const args = [
            '-y',
            '-loglevel',
            'error',
            ...items.flatMap((item) => ['-i', item.path]),
            ...complexArg(complex)
          ]
          if (laneVideo) {
            args.push(
              '-map',
              '[v]',
              '-map',
              '[a]',
              ...h264EncodeArgs(encoder),
              '-c:a',
              'aac',
              '-b:a',
              '256k',
              '-movflags',
              '+faststart'
            )
          } else {
            args.push('-map', '[a]', '-c:a', 'pcm_s24le')
          }
          args.push(target)
          return args
        }
      }),
    signal
  )
}

/** 生成一行对齐文件；硬件编码失败（未取消）时自动改用 CPU 重试。 */
export async function renderCameraLane(options: RenderCameraLaneOptions): Promise<{ fallback: boolean }> {
  try {
    await encodeLane(options, options.encoder)
    return { fallback: false }
  } catch (error) {
    if (error instanceof CanceledError || options.signal.aborted) throw canceledError()
    if (!encoderInfo(options.encoder).isHardware) throw error
  }
  await encodeLane(options, 'x264')
  return { fallback: true }
}

export interface CameraCheckVideo {
  name: string
  output: string
  items: readonly CameraItemRecord[]
  places: readonly SyncPlace[]
}

export interface RenderCameraCheckOptions {
  bridge: FfmpegBridge
  workDir: string
  videos: readonly CameraCheckVideo[]
  soundOutput: string | null
  total: number
  encoder: H264Encoder
  ffmpegVersion: string
  font: string | null
  output: string
  signal: AbortSignal
  onProgress?: (percent: number) => void
  onDetail?: (detail: string) => void
}

async function encodeCheck(
  options: RenderCameraCheckOptions,
  encoder: H264Encoder
): Promise<void> {
  const { bridge, workDir, videos, soundOutput, total, ffmpegVersion, font, signal } = options
  const portraitCount = videos.filter((video) => (video.items[0]?.height ?? 9) > (video.items[0]?.width ?? 16)).length
  const portrait = portraitCount * 2 >= videos.length
  const recording = videos.map((video) =>
    video.items.map((item, k) => {
      const place = video.places[k]!
      return [place.start, place.start + place.scale * item.duration] as [number, number]
    })
  )
  const filterText = syncCheckFilter({
    names: videos.map((video) => video.name),
    recording,
    portrait,
    font
  })
  const audioInput = soundOutput ?? videos[0]!.output
  const audioMapIndex = videos.length
  await writeOutput(
    options.output,
    (tempPath) =>
      runFilterCommand({
        bridge,
        workDir,
        tag: 'check',
        filterText,
        ffmpegVersion,
        durationSeconds: total,
        signal,
        onProgress: options.onProgress,
        onDetail: options.onDetail,
        failureText: '对齐检查没能生成，请稍后再试。',
        target: tempPath,
        buildArgs: (complex, target) => [
          '-y',
          '-loglevel',
          'error',
          ...videos.flatMap((video) => ['-i', video.output]),
          '-i',
          audioInput,
          ...complexArg(complex),
          '-map',
          '[v]',
          '-map',
          `${audioMapIndex}:a:0`,
          ...h264EncodeArgs(encoder),
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          target
        ]
      }),
    signal
  )
}

/** 生成拼屏检查视频；硬件编码失败（未取消）时自动改用 CPU 重试。 */
export async function renderCameraCheck(
  options: RenderCameraCheckOptions
): Promise<{ fallback: boolean }> {
  try {
    await encodeCheck(options, options.encoder)
    return { fallback: false }
  } catch (error) {
    if (error instanceof CanceledError || options.signal.aborted) throw canceledError()
    if (!encoderInfo(options.encoder).isHardware) throw error
  }
  await encodeCheck(options, 'x264')
  return { fallback: true }
}

export interface RenderCameraPreviewOptions {
  bridge: FfmpegBridge
  video: string
  videoFrom: number
  audio: string
  audioFrom: number
  seconds: number
  output: string
  encoder: H264Encoder
  signal: AbortSignal
  onDetail?: (detail: string) => void
}

/** 生成拿不准片段的试听小视频（画面配另一台的声音），由调用方用系统播放器打开。 */
export async function renderCameraPreview(options: RenderCameraPreviewOptions): Promise<void> {
  const { bridge, output, encoder, signal } = options
  const result = await bridge.run(
    syncPreviewArgs({
      video: options.video,
      videoFrom: options.videoFrom,
      audio: options.audio,
      audioFrom: options.audioFrom,
      seconds: options.seconds,
      output,
      encode: h264EncodeArgs(encoder)
    }),
    signal,
    { durationSeconds: options.seconds, maxLogBytes: 32 * 1024 }
  )
  if (signal.aborted) throw canceledError()
  if (result.code !== 0) {
    const detail = tail(result.logs)
    if (detail !== '') options.onDetail?.(detail)
    throw new Error('试听做不出来，请稍后再试。')
  }
}
