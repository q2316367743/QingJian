import type { MontagePiece } from '../mix/rules.ts'
import {
  QUICK_FILE_PREFIX,
  QUICK_MAX_SEGMENTS,
  QUICK_MIN_GAP,
  QUICK_WAVE_SAMPLE_RATE,
  type QuickBlock
} from '../../contracts/quick.ts'

export interface QuickSegment {
  start: number
  end: number
}

export interface QuickSourceMeta {
  hasAudio: boolean
  startOffset: number
  width?: number
  height?: number
}

export interface QuickSource extends QuickSourceMeta {
  path: string
  name: string
  duration: number
  previewPath: string
  sessionDir: string
}

export interface QuickCutState {
  cuts: number[]
  removed: boolean[]
}

export function normalizeQuickTime(time: number): number {
  return Math.round(time * 1000) / 1000
}

/** 返回切点不能用的原因；能用时返回 null。 */
export function quickCutError(
  time: number,
  duration: number,
  cuts: readonly number[],
  gap = QUICK_MIN_GAP
): string | null {
  if (!Number.isFinite(time)) return '切点位置不对，请重试。'
  if (!Number.isFinite(duration) || duration <= gap * 2) {
    return '这个视频太短，没法再切了。'
  }
  if (time <= 0 || time >= duration) return '这里不能切，请换个位置。'
  if (time < gap || duration - time < gap) return '这里离边缘太近，请换个位置。'
  for (const cut of cuts) {
    if (Math.abs(cut - time) < gap) return '离已有的切点太近了，请换个位置。'
  }
  return null
}

function normalizeRemoved(removed: readonly boolean[], count: number): boolean[] {
  const next: boolean[] = []
  for (let index = 0; index < count; index += 1) {
    next.push(removed[index] === true)
  }
  return next
}

/** 在指定时间插入切点；原分块已删除时，切出来的两段都保持删除。 */
export function withQuickCut(
  cuts: readonly number[],
  removed: readonly boolean[],
  time: number
): QuickCutState {
  let at = 0
  while (at < cuts.length && (cuts[at] ?? 0) < time) at += 1
  const nextCuts = [...cuts]
  nextCuts.splice(at, 0, time)
  const deleting = removed[at] === true
  const nextRemoved = normalizeRemoved(removed, cuts.length + 1)
  nextRemoved.splice(at, 1, deleting, deleting)
  return { cuts: nextCuts, removed: nextRemoved }
}

/** 移除切点并合并两侧分块；只有两侧都删掉时，合并后的分块才仍算删除。 */
export function withoutQuickCut(
  cuts: readonly number[],
  removed: readonly boolean[],
  index: number
): QuickCutState {
  if (!Number.isInteger(index) || index < 0 || index >= cuts.length) {
    throw new Error('找不到要移除的切点。')
  }
  const safeRemoved = normalizeRemoved(removed, cuts.length + 1)
  const merged = safeRemoved[index] === true && safeRemoved[index + 1] === true
  const nextCuts = cuts.filter((_, current) => current !== index)
  safeRemoved.splice(index, 2, merged)
  return { cuts: nextCuts, removed: safeRemoved }
}

export function toggleQuickBlock(removed: readonly boolean[], index: number): boolean[] {
  if (!Number.isInteger(index) || index < 0 || index >= removed.length) {
    throw new Error('找不到这一段。')
  }
  const next = [...removed]
  next[index] = !(next[index] === true)
  return next
}

export function quickBlocks(
  cuts: readonly number[],
  removed: readonly boolean[],
  duration: number
): QuickBlock[] {
  const safeDuration =
    Number.isFinite(duration) && duration > 0 ? duration : 0
  const blocks: QuickBlock[] = []
  let start = 0
  for (let index = 0; index <= cuts.length; index += 1) {
    const rawEnd = index < cuts.length ? (cuts[index] ?? safeDuration) : safeDuration
    const end = Math.min(safeDuration, Math.max(start, rawEnd))
    blocks.push({ index, start, end, removed: removed[index] === true })
    start = end
  }
  return blocks
}

export function quickKeptSegments(
  cuts: readonly number[],
  removed: readonly boolean[],
  duration: number
): QuickSegment[] {
  return quickBlocks(cuts, removed, duration)
    .filter((block) => !block.removed && block.end - block.start > 0.0001)
    .map((block) => ({ start: block.start, end: block.end }))
}

export function quickExportError(segments: readonly QuickSegment[]): string | null {
  if (segments.length === 0) return '至少要保留一段视频。'
  if (segments.length > QUICK_MAX_SEGMENTS) return '保留的片段太多，可以少切几刀再试。'
  return null
}

export function quickSegmentsDuration(segments: readonly QuickSegment[]): number {
  return segments.reduce((sum, segment) => sum + Math.max(0, segment.end - segment.start), 0)
}

export function quickSegmentsToPieces(
  input: string,
  source: QuickSourceMeta,
  segments: readonly QuickSegment[]
): MontagePiece[] {
  const width = source.width !== undefined && source.width > 0 ? source.width : undefined
  const height = source.height !== undefined && source.height > 0 ? source.height : undefined
  return segments.map((segment) => ({
    input,
    start: segment.start,
    duration: segment.end - segment.start,
    hasAudio: source.hasAudio,
    startOffset: source.startOffset,
    width,
    height
  }))
}

function evenDim(value: number): number {
  const rounded = Math.round(value)
  const even = rounded - (rounded % 2)
  return even >= 2 ? even : 2
}

export function quickResolution(source: QuickSourceMeta): [number, number] {
  const width = source.width ?? 0
  const height = source.height ?? 0
  if (width <= 0 || height <= 0) return [1080, 1920]
  return [evenDim(width), evenDim(height)]
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function quickFileName(now: Date): string {
  const date = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
  const time = `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
  return `${QUICK_FILE_PREFIX}_${date}_${time}.mp4`
}

export function quickNameCandidate(base: string, index: number): string {
  if (index <= 0) return base
  const suffix = `_${index + 1}`
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return `${base}${suffix}`
  return `${base.slice(0, dot)}${suffix}${base.slice(dot)}`
}

/** 让 ffmpeg 解码出与视频时间线对齐的单声道 PCM，供 core 计算波形峰值。 */
export function quickWaveArgs(
  input: string,
  output: string,
  startOffset: number,
  duration: number
): string[] {
  const args = ['-y', '-loglevel', 'error']
  if (Number.isFinite(startOffset) && startOffset > 0.001) {
    args.push('-ss', startOffset.toFixed(3))
  }
  if (Number.isFinite(duration) && duration > 0) {
    args.push('-t', duration.toFixed(3))
  }
  args.push(
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    'aresample=async=1:first_pts=0',
    '-vn',
    '-ac',
    '1',
    '-ar',
    String(QUICK_WAVE_SAMPLE_RATE),
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    output
  )
  return args
}

/** 把 16 位小端 PCM 分桶取峰值并相对最大值归一化，输出 0..1。 */
export function pcmPeaks(bytes: Uint8Array, buckets: number): number[] {
  const count = Math.floor(buckets)
  const total = Math.floor(bytes.length / 2)
  if (count <= 0 || total <= 0) return []
  const peaks = new Array<number>(count).fill(0)
  for (let index = 0; index < total; index += 1) {
    const offset = index * 2
    const raw = (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
    const signed = raw >= 0x8000 ? raw - 0x10000 : raw
    const amp = Math.abs(signed) / 32768
    const bucket = Math.min(count - 1, Math.floor((index * count) / total))
    if (amp > (peaks[bucket] ?? 0)) peaks[bucket] = amp
  }
  let max = 0
  for (const value of peaks) {
    if (value > max) max = value
  }
  if (max <= 0) return peaks
  return peaks.map((value) => Math.round((value / max) * 1000) / 1000)
}
