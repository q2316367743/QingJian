import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { writeOutput } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError } from '../../lib/util.ts'
import { encoderInfo, type H264Encoder } from '../split/rules.ts'
import { chooseSplitEncoder } from '../split/render.ts'
import { montageArgs, montageFilterComplex, type MontagePiece } from './rules.ts'

/**
 * 混剪渲染：每条成片一次 FFmpeg 命令；滤镜图过长或较新的 FFmpeg 不接受内联时，
 * 写到临时脚本换成 `-/filter_complex` 或 `-filter_complex_script`（对齐过滤模块的做法）。
 * 成片经 writeOutput 先写临时文件再原子落成品；硬件编码失败时自动改用 CPU 重试。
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

export function mixScriptArg(version: string, scriptPath: string): ComplexArg {
  const matched = /(\d+)(?:\.\d+)*/.exec(version)
  const major = matched === null ? 0 : Number(matched[1])
  if (major >= 7) return { kind: 'new', file: scriptPath }
  return { kind: 'old', file: scriptPath }
}

const INLINE_LIMIT = 8000
const OPTION_PROBLEM = /Option .* not found|Unrecognized option|Failed to set value.*filter_complex|filter_complex.*(?:not found|Invalid)/i

export async function chooseMixEncoder(
  bridge: FfmpegBridge,
  signal: AbortSignal
): Promise<H264Encoder> {
  return chooseSplitEncoder(bridge, signal)
}

export interface RenderMontageOptions {
  bridge: FfmpegBridge
  workDir: string
  tag: string
  pieces: readonly MontagePiece[]
  output: string
  width: number
  height: number
  encoder: H264Encoder
  mute?: boolean
  blurFill?: boolean
  ffmpegVersion: string
  signal: AbortSignal
  onProgress?: (percent: number) => void
  failureMessage?: string
  tooComplexMessage?: string
}

function argsFor(
  options: RenderMontageOptions,
  encoder: H264Encoder,
  complex: ComplexArg,
  target: string
): string[] {
  const args = montageArgs({
    pieces: options.pieces,
    output: target,
    width: options.width,
    height: options.height,
    encoder,
    mute: options.mute,
    blurFill: options.blurFill
  })
  const at = args.indexOf('-filter_complex')
  if (at < 0) return args
  return [...args.slice(0, at), ...complexArg(complex), ...args.slice(at + 2)]
}

async function encodeMontage(
  options: RenderMontageOptions,
  encoder: H264Encoder
): Promise<void> {
  const { bridge, workDir, tag, pieces, output, ffmpegVersion, signal, onProgress } = options
  const text = montageFilterComplex(pieces, {
    width: options.width,
    height: options.height,
    mute: options.mute,
    blurFill: options.blurFill
  })
  const scriptPath = join(workDir, `mix-${tag}.txt`)
  await writeFile(scriptPath, text, 'utf8')
  const primary = mixScriptArg(ffmpegVersion, scriptPath)
  const secondary: ComplexArg =
    primary.kind === 'new' ? { kind: 'old', file: scriptPath } : { kind: 'new', file: scriptPath }
  const attempts: ComplexArg[] = [primary, secondary]
  if (text.length <= INLINE_LIMIT) attempts.push({ kind: 'inline', text })
  const durationSeconds = pieces.reduce((sum, piece) => sum + piece.duration, 0)
  await writeOutput(
    output,
    async (tempPath) => {
      let optionProblem = false
      for (const complex of attempts) {
        if (signal.aborted) throw canceledError()
        const result = await bridge.run(
          argsFor(options, encoder, complex, tempPath),
          signal,
          {
            durationSeconds,
            maxLogBytes: 64 * 1024,
            onProgress: (percent) => {
              if (signal.aborted) return
              const safe = Number.isFinite(percent) ? Math.min(1, Math.max(0, percent)) : 0
              onProgress?.(safe)
            }
          }
        )
        if (signal.aborted) throw canceledError()
        if (result.code === 0) return
        optionProblem = OPTION_PROBLEM.test(result.logs)
        if (!optionProblem) break
      }
      if (optionProblem && text.length > INLINE_LIMIT) {
        throw new Error(options.tooComplexMessage ?? '这一条画面拼得太碎，请把单条时长改短再试。')
      }
      throw new Error(options.failureMessage ?? '这一条成片没能生成，请稍后再试。')
    },
    signal
  )
}

/** 生成一条成片；硬件编码器失败（未取消）时自动改用 CPU 重试，并告诉调用方是否发生了回退。 */
export async function renderMontageOutput(
  options: RenderMontageOptions
): Promise<{ fallback: boolean }> {
  try {
    await encodeMontage(options, options.encoder)
    return { fallback: false }
  } catch (error) {
    if (error instanceof CanceledError || options.signal.aborted) throw canceledError()
    if (!encoderInfo(options.encoder).isHardware) throw error
  }
  await encodeMontage(options, 'x264')
  return { fallback: true }
}
