import { randomUUID } from 'node:crypto'
import { rm, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { writeOutput } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError } from '../../lib/util.ts'
import type { WatermarkStyle } from '../../contracts/watermark.ts'
import { encoderInfo, type H264Encoder } from '../split/rules.ts'
import { watermarkCommandArgs, watermarkFilterGraph, watermarkPreviewFrameArgs } from './rules.ts'

/** 水印渲染：滤镜图写临时脚本并兼容新旧 FFmpeg 参数；成品经 writeOutput 原子落盘；硬件失败回退 CPU。 */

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

export interface RenderWatermarkFileOptions {
  bridge: FfmpegBridge
  workDir: string
  tag: string
  input: string
  overlay: string
  output: string
  encoder: H264Encoder
  seed: number
  style: WatermarkStyle
  copyAudio: boolean
  hasAudio: boolean
  overlayWidth?: number
  overlayHeight?: number
  toSdr?: boolean
  keepHdr?: boolean
  ffmpegVersion: string
  durationSeconds: number
  signal: AbortSignal
  onProgress?: (percent: number) => void
  onDetail?: (detail: string) => void
}

interface FilterAttemptOptions {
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

async function runFilterCommand(options: FilterAttemptOptions): Promise<void> {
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
  await mkdir(workDir, { recursive: true }).catch(() => undefined)
  const scriptPath = join(workDir, `watermark-${tag}-${randomUUID()}.txt`)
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
      throw new Error('这一条滤镜太长，请少选一些视频再试。')
    }
    throw new Error(failureText)
  } finally {
    await rm(scriptPath, { force: true }).catch(() => undefined)
  }
}

async function encodeOnce(
  options: RenderWatermarkFileOptions,
  encoder: H264Encoder,
  copyAudio: boolean
): Promise<void> {
  const { graph } = watermarkFilterGraph({
    style: options.style,
    seed: options.seed,
    overlayWidth: options.overlayWidth,
    overlayHeight: options.overlayHeight,
    toSdr: options.toSdr,
    keepHdr: options.keepHdr
  })
  await writeOutput(
    options.output,
    (tempPath) =>
      runFilterCommand({
        bridge: options.bridge,
        workDir: options.workDir,
        tag: options.tag,
        filterText: graph,
        ffmpegVersion: options.ffmpegVersion,
        durationSeconds: options.durationSeconds,
        signal: options.signal,
        onProgress: options.onProgress,
        onDetail: options.onDetail,
        failureText: '这个视频没能加上水印，请稍后再试。',
        target: tempPath,
        buildArgs: (complex, target) =>
          watermarkCommandArgs({
            input: options.input,
            overlayPng: options.overlay,
            target,
            complex: complexArg(complex),
            encoder,
            copyAudio,
            hasAudio: options.hasAudio
          })
      }),
    options.signal
  )
}

/** 生成一个加水印的视频；音频拷贝失败改用 AAC，硬件编码失败（未取消）改用 CPU 重试。 */
export async function renderWatermarkFile(
  options: RenderWatermarkFileOptions
): Promise<{ fallback: boolean; copyFallback: boolean }> {
  const hardware = encoderInfo(options.encoder).isHardware
  try {
    await encodeOnce(options, options.encoder, options.copyAudio)
    return { fallback: false, copyFallback: false }
  } catch (error) {
    if (error instanceof CanceledError || options.signal.aborted) throw canceledError()
    if (!options.copyAudio) {
      if (!hardware) throw error
    } else {
      try {
        await encodeOnce(options, options.encoder, false)
        return { fallback: false, copyFallback: true }
      } catch (retryError) {
        if (retryError instanceof CanceledError || options.signal.aborted) throw canceledError()
        if (!hardware) throw retryError
      }
    }
  }
  await encodeOnce(options, 'x264', false)
  return { fallback: true, copyFallback: options.copyAudio }
}

export interface RenderWatermarkPreviewOptions {
  bridge: FfmpegBridge
  input: string
  output: string
  seconds: number
  fullSize: boolean
  toSdr: boolean
  signal: AbortSignal
  onDetail?: (detail: string) => void
}

/** 预览抽帧：输出一张 JPEG，失败时给出一句能照做的提示。 */
export async function renderWatermarkPreviewFrame(
  options: RenderWatermarkPreviewOptions
): Promise<void> {
  const result = await options.bridge.run(
    watermarkPreviewFrameArgs({
      input: options.input,
      output: options.output,
      seconds: options.seconds,
      fullSize: options.fullSize,
      toSdr: options.toSdr
    }),
    options.signal,
    { timeoutMs: 60_000, maxLogBytes: 64 * 1024 }
  )
  if (options.signal.aborted) throw canceledError()
  if (result.code !== 0) {
    const detail = tail(result.logs)
    if (detail !== '') options.onDetail?.(detail)
    throw new Error('这一帧没能出预览，点“换一帧”或换个视频试试。')
  }
}
