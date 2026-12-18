import type {
  FilterItemView,
  FilterModeEstimate,
  FilterPatchKind,
  FilterPatchView,
  FilterRetakeView
} from '../../contracts/filter.ts'
import type { FilterMode } from '../../contracts/filter.ts'
import {
  countRemovedSegments,
  estimateFilteredDuration,
  filterWorth,
  type FilterLevels,
  type VoiceSegment
} from './rules.ts'
import type { Retake } from './rules-retake.ts'

/** 过滤工作的内部条目：界面视图之外的 RMS、分段与口误重说原始数据。 */
export interface FilterPatchWork {
  id: string
  path: string
  name: string
  kind: FilterPatchKind
  start: number
  end: number
  seconds: number
}

export interface FilterWorkItem {
  path: string
  name: string
  relative: string
  kind: 'video' | 'audio'
  size: number
  duration: number
  usable: boolean
  problem: string
  noPauses: boolean
  silent: boolean
  levels: FilterLevels | null
  rms: number[]
  totalSamples: number
  segments: Record<FilterMode, VoiceSegment[]>
  estimates: Record<FilterMode, FilterModeEstimate>
  retakes: Retake[]
  retakesView: FilterRetakeView[]
  listened: boolean
  patches: FilterPatchWork[]
  channels: number
  frameRate: number
  videoTailPad: number
  sourceBits: number | null
}

export function emptySegments(): Record<FilterMode, VoiceSegment[]> {
  return { steady: [], refined: [], compact: [] }
}

export function estimateView(segments: readonly VoiceSegment[], duration: number, mode: FilterMode): FilterModeEstimate {
  if (duration <= 0 || segments.length === 0) {
    return { seconds: duration, removed: 0, removedSegments: 0, worth: false }
  }
  const seconds = estimateFilteredDuration(segments, duration, mode)
  const removed = Math.max(0, duration - seconds)
  return {
    seconds,
    removed,
    removedSegments: countRemovedSegments(segments, duration),
    worth: filterWorth(removed, duration)
  }
}

export function buildEstimates(
  segments: Record<FilterMode, VoiceSegment[]>,
  duration: number
): Record<FilterMode, FilterModeEstimate> {
  const result = {
    steady: estimateView(segments.steady, duration, 'steady'),
    refined: estimateView(segments.refined, duration, 'refined'),
    compact: estimateView(segments.compact, duration, 'compact')
  }
  return result
}

export function retakeView(retake: Retake): FilterRetakeView {
  return {
    start: retake.start,
    end: retake.end,
    seconds: retake.seconds,
    before: retake.before,
    lastDropped: retake.lastDropped,
    dropped: retake.dropped,
    kept: retake.kept
  }
}

export function patchView(patch: FilterPatchWork): FilterPatchView {
  return { ...patch }
}

/** 本次选中模式真正要处理的文件：分不出停顿的只在有补录时处理；只换补录只取有补录的。 */
export function isTakenFilterItem(item: FilterWorkItem, mode: FilterMode | null): boolean {
  if (!item.usable || item.silent) return false
  return (mode !== null && !item.noPauses) || item.patches.length > 0
}

/** 把内部条目转成界面视图，数组与对象做浅拷贝避免窗口侧误改。 */
export function itemView(item: FilterWorkItem): FilterItemView {
  return {
    path: item.path,
    name: item.name,
    relative: item.relative,
    kind: item.kind,
    size: item.size,
    duration: item.duration,
    usable: item.usable,
    problem: item.problem,
    noPauses: item.noPauses,
    silent: item.silent,
    estimates: {
      steady: { ...item.estimates.steady },
      refined: { ...item.estimates.refined },
      compact: { ...item.estimates.compact }
    },
    retakes: item.retakesView.map((retake) => ({ ...retake })),
    listened: item.listened,
    patches: item.patches.map(patchView)
  }
}
