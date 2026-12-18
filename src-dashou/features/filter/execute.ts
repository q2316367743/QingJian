import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FilterMode } from '../../contracts/filter.ts'
import type { FfmpegBridge } from '../../ffmpeg'
import { canceledError } from '../../lib/util.ts'
import {
  buildFilterComplex,
  filterAudioArgs,
  filterVideoArgs,
  withPatchInputs,
  type FilterComplexArg
} from './rules-complex.ts'
import {
  buildPatchedFilterComplex,
  estimatePieces,
  patchGainDb,
  patchedPieces,
  referenceLevels,
  type CutPiece,
  type PatchSpan
} from './rules-patch.ts'
import { measurePatchLevels } from './media.ts'
import {
  FILTER_SAMPLE_RATE,
  countRemovedSegments,
  estimateFilteredDuration,
  filterWorth,
  type VoiceSegment
} from './rules.ts'
import { dropRetakes } from './rules-retake.ts'
import type { FilterWorkItem } from './work.ts'

export interface FilterPlan {
  /** 真正用于剪辑与命名的模式；只换补录/分不出停顿时为 null。 */
  mode: FilterMode | null
  worth: boolean
  estimated: number
  removedSegments: number
  segments: VoiceSegment[]
  pieces: CutPiece[] | null
}

export interface FilterPlanOptions {
  mode: FilterMode | null
  dropRetakes: boolean
}

function patchSpansOf(item: FilterWorkItem): PatchSpan[] {
  return item.patches.map((patch) => ({
    start: patch.start,
    end: patch.kind === 'insert' ? patch.start : patch.end,
    seconds: patch.seconds
  }))
}

function copySegments(segments: readonly VoiceSegment[]): VoiceSegment[] {
  const result: VoiceSegment[] = []
  for (const [start, end] of segments) result.push([start, end])
  return result
}

/** 计算单个文件这次要做什么：对齐飞剪 FilterItem._plan；补录/口误必做，没停顿只换补录。 */
export function planFilterItem(item: FilterWorkItem, options: FilterPlanOptions): FilterPlan {
  const duration = item.duration
  const empty: FilterPlan = {
    mode: options.mode,
    worth: false,
    estimated: duration > 0 ? duration : 0,
    removedSegments: 0,
    segments: [],
    pieces: null
  }
  if (!item.usable || duration <= 0 || item.silent) return empty
  const hasPatches = item.patches.length > 0
  if (options.mode === null || item.noPauses) {
    const whole: VoiceSegment[] = [[0, duration]]
    if (!hasPatches) return { ...empty, mode: null, segments: whole }
    const pieces = patchedPieces(whole, patchSpansOf(item), { duration })
    if (pieces.length === 0) return { ...empty, mode: null, segments: whole }
    return {
      mode: null,
      worth: true,
      estimated: estimatePieces(pieces, null),
      removedSegments: 0,
      segments: whole,
      pieces
    }
  }
  const mode = options.mode
  let segments = copySegments(item.segments[mode])
  if (options.dropRetakes && item.retakes.length > 0) {
    segments = dropRetakes(segments, item.retakes, { rms: item.rms, sampleRate: FILTER_SAMPLE_RATE })
  }
  const pieces = hasPatches ? patchedPieces(segments, patchSpansOf(item), { duration }) : null
  const estimated =
    pieces !== null
      ? estimatePieces(pieces, mode)
      : segments.length === 0
        ? duration
        : estimateFilteredDuration(segments, duration, mode)
  const removedSegments = segments.length === 0 ? 0 : countRemovedSegments(segments, duration)
  const retakeWork = options.dropRetakes && item.retakes.length > 0 && segments.length > 0
  const worth = pieces !== null || retakeWork || (segments.length > 0 && filterWorth(duration - estimated, duration))
  return { mode, worth, estimated, removedSegments, segments, pieces }
}

export function scriptArgFor(version: string, scriptPath: string): FilterComplexArg {
  const matched = /(\d+)(?:\.\d+)*/.exec(version)
  const major = matched === null ? 0 : Number(matched[1])
  if (major >= 7) return { kind: 'new', file: scriptPath }
  return { kind: 'old', file: scriptPath }
}

const INLINE_LIMIT = 8000

export interface EncodeFilterOptions {
  bridge: FfmpegBridge
  workDir: string
  tag: string
  item: FilterWorkItem
  plan: FilterPlan
  outputPath: string
  ffmpegVersion: string
  signal: AbortSignal
  onProgress: (value: number) => void
}

async function patchGainsOf(options: EncodeFilterOptions): Promise<number[]> {
  const patches = options.item.patches
  if (patches.length === 0) return []
  const gains: number[] = []
  for (const patch of patches) {
    const reference = referenceLevels(options.item.rms, {
      start: patch.start,
      end: patch.kind === 'insert' ? patch.start : patch.end,
      channels: options.item.channels,
      sampleRate: FILTER_SAMPLE_RATE
    })
    const levels = await measurePatchLevels(
      options.bridge,
      patch.path,
      options.workDir,
      options.signal
    )
    gains.push(patchGainDb(reference, levels))
  }
  return gains
}

async function complexOf(options: EncodeFilterOptions): Promise<string> {
  const { item, plan } = options
  const video = item.kind === 'video'
  let text: string | null = null
  if (plan.pieces !== null) {
    const gains = await patchGainsOf(options)
    text = buildPatchedFilterComplex(plan.pieces, plan.mode, {
      video,
      channels: item.channels === 1 ? 1 : 2,
      sampleRate: 48000,
      frameRate: item.frameRate,
      videoTailPad: item.videoTailPad,
      patchGainsDb: gains
    })
  } else if (plan.mode !== null) {
    text = buildFilterComplex(plan.segments, item.duration, plan.mode, {
      video,
      frameRate: item.frameRate,
      videoTailPad: item.videoTailPad
    })
  }
  if (text === null) throw new Error('没有可以处理的声音，已跳过这个文件。')
  return text
}

function outputArgs(options: EncodeFilterOptions, complex: FilterComplexArg): string[] {
  const { item, plan, outputPath } = options
  const video = item.kind === 'video'
  let args = video
    ? filterVideoArgs(item.path, outputPath, complex)
    : filterAudioArgs(item.path, outputPath, complex, { sourceBits: item.sourceBits })
  if (plan.pieces !== null) {
    args = withPatchInputs(
      args,
      item.patches.map((patch) => patch.path)
    )
  }
  return args
}

export async function encodeFilterItem(options: EncodeFilterOptions): Promise<void> {
  const { bridge, workDir, tag, plan, signal, onProgress } = options
  const complexText = await complexOf(options)
  const scriptPath = join(workDir, `filter-${tag}.txt`)
  await writeFile(scriptPath, complexText, 'utf8')
  const primary = scriptArgFor(options.ffmpegVersion, scriptPath)
  const secondary: FilterComplexArg =
    primary.kind === 'new' ? { kind: 'old', file: scriptPath } : { kind: 'new', file: scriptPath }
  const attempts: FilterComplexArg[] = [primary, secondary]
  if (complexText.length <= INLINE_LIMIT) attempts.push({ kind: 'inline', text: complexText })
  let optionProblem = false
  for (const complex of attempts) {
    if (signal.aborted) throw canceledError()
    const result = await bridge.run(outputArgs(options, complex), signal, {
      durationSeconds: plan.estimated,
      maxLogBytes: 64 * 1024,
      onProgress: (percent) => {
        if (!signal.aborted) onProgress(Math.min(0.99, Math.max(0, percent)))
      }
    })
    if (signal.aborted) throw canceledError()
    if (result.code === 0) return
    optionProblem = /Option .* not found|Unrecognized option|Failed to set value.*filter_complex|filter_complex.*(?:not found|Invalid)/i.test(
      result.logs
    )
    if (!optionProblem) break
  }
  if (optionProblem && complexText.length > INLINE_LIMIT) {
    throw new Error('这一项剪得太碎，滤镜脚本太长，请换一种模式再试。')
  }
  throw new Error('这个文件没能处理成功，请换个模式再试。')
}
