import {
  K_MONTAGE_MIN_PIECE,
  K_MONTAGE_SHOT_INSET,
  mixPaceOption,
  montageCount,
  type MixPace
} from '../../contracts/mix.ts'
import { naturalCompare } from '../split/rules.ts'
import { createMixRng, type MixRng, type MontageClip, type MontagePiece } from './rules.ts'

/**
 * 穿插混剪规则（从飞剪 smart_montage.dart 移植）：
 * 区间扣除、镜头分段、可用范围、废片检测（黑场与定格）与穿插规划。
 * 纯计算，不读写文件、不启动进程。
 */

export interface MixRange {
  start: number
  end: number
}

function us(seconds: number): number {
  return Math.round(seconds * 1e6)
}

/** 从一段时间里去掉若干区间，返回剩下的部分（按时间排序）。 */
export function subtractRanges(range: MixRange, remove: readonly MixRange[]): MixRange[] {
  const sorted = remove.map((item) => ({ ...item }))
  sorted.sort((a, b) => a.start - b.start)
  const out: MixRange[] = []
  let cursor = range.start
  for (const r of sorted) {
    if (r.end <= cursor) continue
    if (r.start >= range.end) break
    if (r.start > cursor) out.push({ start: cursor, end: Math.min(r.start, range.end) })
    cursor = Math.max(cursor, r.end)
    if (cursor >= range.end) break
  }
  if (cursor < range.end) out.push({ start: cursor, end: range.end })
  return out
}

/**
 * 把检测到的切换点（秒）变成一个个镜头。每个切点都算（分割页会合并 1.5 秒内的切点，
 * 混剪不合并：合并了的话取出来的一段里可能夹着一次切换）。
 */
export function shotsFromCuts(cuts: readonly number[], duration: number): MixRange[] {
  if (duration <= 0) return []
  const unique = Array.from(new Set(cuts.filter((t) => t > 0 && t < duration)))
  unique.sort((a, b) => a - b)
  const points = [0, ...unique, duration]
  const out: MixRange[] = []
  for (let i = 0; i + 1 < points.length; i += 1) {
    out.push({ start: points[i]!, end: points[i + 1]! })
  }
  return out
}

/**
 * 一个素材里能用的范围：每个镜头在切换点那一头让出 inset 秒，再去掉废片段，
 * 短于 minSeconds 的不要。shots 为空表示没检测到镜头切换，整个素材算一个镜头；
 * 素材自己的开头、结尾不用让。
 */
export function usableRanges(options: {
  duration: number
  shots?: readonly MixRange[]
  waste?: readonly MixRange[]
  inset?: number
  minSeconds?: number
}): MixRange[] {
  const { duration } = options
  if (duration <= 0) return []
  const shots = options.shots ?? []
  const waste = options.waste ?? []
  const inset = options.inset ?? K_MONTAGE_SHOT_INSET
  const minSeconds = options.minSeconds ?? K_MONTAGE_MIN_PIECE
  const all: readonly MixRange[] = shots.length === 0 ? [{ start: 0, end: duration }] : shots
  const out: MixRange[] = []
  for (const shot of all) {
    const start = Math.max(0, shot.start)
    const end = Math.min(duration, shot.end)
    // 先让出切换点，再去废片段：废片段正好压在切换点上时，让出的距离也不会少。
    const s = start + (start > 0 ? inset : 0)
    const e = end - (end < duration ? inset : 0)
    if (e <= s) continue
    for (const part of subtractRanges({ start: s, end: e }, waste)) {
      // 按微秒比较，2.8 - 2.0 这种浮点误差不会把正好够长的范围丢掉。
      if (us(part.end) - us(part.start) >= us(minSeconds)) out.push(part)
    }
  }
  return out
}

/** 一个素材和它能用的范围。 */
export interface MontageSource {
  clip: MontageClip
  ranges: MixRange[]
  usableSeconds: number
}

export function createMontageSource(
  clip: MontageClip,
  ranges: readonly MixRange[]
): MontageSource {
  const copied = ranges.map((item) => ({ ...item }))
  const usableSeconds = copied.reduce((sum, item) => sum + (item.end - item.start), 0)
  return { clip, ranges: copied, usableSeconds }
}

/** 穿插混剪大约能出几条（切小段时会有零头用不上，实际可能少一两条）。 */
export function smartMontageCount(sources: readonly MontageSource[], target: number): number {
  return montageCount(
    sources.reduce((sum, source) => sum + source.usableSeconds, 0),
    target
  )
}

interface Slice {
  clipIndex: number
  startUs: number
  lengthUs: number
}

function sliceEnd(slice: Slice): number {
  return slice.startUs + slice.lengthUs
}

/**
 * 把一个范围切成长度在 minUs～maxUs 之间的小段；最后剩下的零头并进最后一段
 * （不超过 1.25 倍上限），再多的不用。
 * 范围本身比 minUs 短、但不短于 floorUs 时整段留作一小段：节奏是偏好，
 * 不能因为它把快切素材全扔掉。
 */
function sliceRange(
  clipIndex: number,
  range: MixRange,
  minUs: number,
  maxUs: number,
  floorUs: number,
  rnd: MixRng
): Slice[] {
  const out: Slice[] = []
  let cursor = us(range.start)
  const end = us(range.end)
  if (end - cursor < minUs) {
    if (end - cursor >= floorUs) out.push({ clipIndex, startUs: cursor, lengthUs: end - cursor })
    return out
  }
  while (end - cursor >= minUs) {
    let length = minUs + (maxUs > minUs ? rnd.nextInt(maxUs - minUs + 1) : 0)
    const left = end - cursor - length
    if (left < 0) {
      length = end - cursor
    } else if (left < minUs && length + left <= Math.floor((maxUs * 5) / 4)) {
      length += left
    }
    out.push({ clipIndex, startUs: cursor, lengthUs: length })
    cursor += length
  }
  return out
}

export interface PlanSmartMontageOptions {
  pace?: MixPace
  random?: MixRng
  maxCount?: number
}

/**
 * 规划穿插混剪：返回每条成片由哪些片段组成；一条都凑不出来时返回空列表。
 * maxCount 不为空时最多出这么多条。成片时长正好是 target 秒（按微秒整数分配）。
 */
export function planSmartMontage(
  sources: readonly MontageSource[],
  target: number,
  options: PlanSmartMontageOptions = {}
): MontagePiece[][] {
  const pace = options.pace ?? 'medium'
  const rnd = options.random ?? createMixRng()
  const maxCount = options.maxCount
  if (!Number.isFinite(target) || target <= 0) return []
  const targetUs = us(target)
  if (targetUs <= 0) return []
  const paceSeconds = mixPaceOption(pace)
  // 单条时长比一小段还短时，小段跟着缩短。
  const floorUs = Math.min(us(K_MONTAGE_MIN_PIECE), targetUs)
  const minUs = Math.min(
    us(paceSeconds.minSeconds),
    Math.max(floorUs, Math.floor(targetUs / 2))
  )
  const maxUs = Math.max(minUs, Math.min(us(paceSeconds.maxSeconds), targetUs))

  const ordered = sources.map((source) => ({ ...source }))
  ordered.sort((a, b) => naturalCompare(a.clip.relativePath, b.clip.relativePath))
  const pools: Slice[][] = ordered.map((source, clipIndex) => {
    const out: Slice[] = []
    for (const range of source.ranges) {
      out.push(...sliceRange(clipIndex, range, minUs, maxUs, floorUs, rnd))
    }
    return out
  })
  const left = (clipIndex: number): number =>
    pools[clipIndex]!.reduce((sum, item) => sum + item.lengthUs, 0)

  const result: MontagePiece[][] = []
  while (maxCount === undefined || result.length < maxCount) {
    const taken: Slice[] = []
    let remaining = targetUs
    let last: Slice | null = null
    while (remaining > 0) {
      // 候选素材：还有小段的；有别的可选时不连着用同一个素材。
      const candidates: number[] = []
      for (let i = 0; i < pools.length; i += 1) {
        if (pools[i]!.length > 0) candidates.push(i)
      }
      if (candidates.length === 0) break
      const others =
        last === null ? candidates : candidates.filter((i) => i !== last!.clipIndex)
      const pick = others.length === 0 ? candidates : others
      // 按剩余时长加权：剩得多的素材多出镜，各个素材差不多同时用完。
      // 用小数抽签：剩余微秒数加起来会超过 Random.nextInt 的上限（2^32，约 71 分钟）。
      const weights = pick.map((i) => left(i))
      let roll = rnd.nextDouble() * weights.reduce((sum, value) => sum + value, 0)
      let clipIndex = pick[pick.length - 1]!
      for (let k = 0; k < weights.length; k += 1) {
        if (roll < weights[k]!) {
          clipIndex = pick[k]!
          break
        }
        roll -= weights[k]!
      }
      let pool = pools[clipIndex]!
      // 还是同一个素材时，尽量不接着上一段往后取（否则看起来没有剪）。
      const previous = last
      const apart =
        previous !== null && previous.clipIndex === clipIndex
          ? pool.filter((item) => item.startUs !== sliceEnd(previous))
          : pool
      const from = apart.length === 0 ? pool : apart
      let slice = from[rnd.nextInt(from.length)]!

      // 这一段取多长：不让成片结尾留下一闪而过的碎片（每段至少 floorUs，实在凑不出时对半分）。
      let use: number
      if (slice.lengthUs >= remaining) {
        use = remaining
      } else if (remaining - slice.lengthUs >= floorUs) {
        use = slice.lengthUs
      } else if (remaining - floorUs >= floorUs) {
        // 这段用完只剩一点点：这段少用一些，给最后一段留够最短长度。
        use = remaining - floorUs
      } else {
        // 剩下的不到两段最短长度，这一小段又不够一次凑满：换一段够长的一次凑满，没有就对半分。
        let enough: Slice | null = null
        for (const i of candidates) {
          for (const item of pools[i]!) {
            if (item.lengthUs < remaining) continue
            // 有得选时优先换一个素材。
            if (
              enough === null ||
              (enough.clipIndex === previous?.clipIndex && i !== previous?.clipIndex)
            ) {
              enough = item
            }
          }
        }
        if (enough !== null) {
          slice = enough
          clipIndex = enough.clipIndex
          pool = pools[clipIndex]!
          use = remaining
        } else {
          use = Math.min(slice.lengthUs, Math.floor(remaining / 2))
        }
      }
      const removed = pool.indexOf(slice)
      if (removed >= 0) pool.splice(removed, 1)
      // 没用完的部分够长就放回去，以后还能用。
      if (slice.lengthUs - use >= floorUs) {
        pool.push({ clipIndex, startUs: slice.startUs + use, lengthUs: slice.lengthUs - use })
      }
      const piece: Slice = { clipIndex, startUs: slice.startUs, lengthUs: use }
      taken.push(piece)
      last = piece
      remaining -= use
    }
    if (remaining > 0) break // 剩下的凑不满一条
    result.push(
      taken.map((item) => {
        const source = ordered[item.clipIndex]!
        return {
          input: source.clip.path,
          start: item.startUs / 1e6,
          duration: item.lengthUs / 1e6,
          hasAudio: source.clip.hasAudio,
          startOffset: source.clip.startOffset,
          width: source.clip.width,
          height: source.clip.height
        }
      })
    )
  }
  return result
}

export interface WasteDetectorOptions {
  width: number
  height: number
  fps: number
  blackLuma?: number
  brightLuma?: number
  maxBrightFraction?: number
  changedLuma?: number
  maxChangedFraction?: number
  minBlackSeconds?: number
  minStillSeconds?: number
}

/**
 * 找黑场和定格画面（与镜头检测共用同一批小图）：逐帧看亮度、和上一帧差多少。
 * 判得很保守，宁可漏掉也不误删：
 * 黑场：平均亮度低于 blackLuma，而且几乎没有亮的像素（黑底上有字幕、标题的不算）；
 * 定格：整幅画面几乎没有一个像素在变，连续 minStillSeconds 秒以上。
 * 连续不到 minBlackSeconds 的黑帧不算（转场里的一两帧黑）。
 */
export class WasteDetector {
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly blackLuma: number
  readonly brightLuma: number
  readonly maxBrightFraction: number
  readonly changedLuma: number
  readonly maxChangedFraction: number
  readonly minBlackSeconds: number
  readonly minStillSeconds: number
  private readonly prev: Uint8Array
  private readonly blackFlags: boolean[] = []
  private readonly stillFlags: boolean[] = []

  constructor(options: WasteDetectorOptions) {
    this.width = options.width
    this.height = options.height
    this.fps = options.fps
    this.blackLuma = options.blackLuma ?? 16
    this.brightLuma = options.brightLuma ?? 48
    this.maxBrightFraction = options.maxBrightFraction ?? 0.003
    this.changedLuma = options.changedLuma ?? 4
    this.maxChangedFraction = options.maxChangedFraction ?? 0.002
    this.minBlackSeconds = options.minBlackSeconds ?? 0.3
    this.minStillSeconds = options.minStillSeconds ?? 3.0
    this.prev = new Uint8Array(this.width * this.height)
  }

  get frameCount(): number {
    return this.blackFlags.length
  }

  /** 加入一帧 RGB24（长度 width×height×3）。 */
  addFrame(rgb: Uint8Array): void {
    const pixels = this.width * this.height
    let sum = 0
    let bright = 0
    let changed = 0
    for (let i = 0, j = 0; i < pixels; i += 1, j += 3) {
      // 整数近似的亮度（BT.601）。
      const y = (rgb[j]! * 77 + rgb[j + 1]! * 150 + rgb[j + 2]! * 29) >> 8
      sum += y
      if (y >= this.brightLuma) bright += 1
      if (Math.abs(y - this.prev[i]!) >= this.changedLuma) changed += 1
      this.prev[i] = y
    }
    this.blackFlags.push(
      sum / pixels < this.blackLuma && bright <= pixels * this.maxBrightFraction
    )
    this.stillFlags.push(
      this.blackFlags.length > 1 && changed <= pixels * this.maxChangedFraction
    )
  }

  /** 所有该去掉的区间（秒），按时间排序、相连的合并。 */
  finish(): MixRange[] {
    const out: MixRange[] = []
    const runs = (flags: readonly boolean[], minSeconds: number, includePrevious: boolean): void => {
      let start = -1
      for (let i = 0; i <= flags.length; i += 1) {
        const on = i < flags.length && flags[i] === true
        if (on && start < 0) start = i
        if (!on && start >= 0) {
          // 静止标在“和上一帧一样”的那一帧上，区间要从上一帧算起。
          const from = includePrevious ? start - 1 : start
          if ((i - from) / this.fps >= minSeconds) {
            out.push({ start: from / this.fps, end: i / this.fps })
          }
          start = -1
        }
      }
    }
    runs(this.blackFlags, this.minBlackSeconds, false)
    runs(this.stillFlags, this.minStillSeconds, true)
    out.sort((a, b) => a.start - b.start)
    const merged: MixRange[] = []
    for (const item of out) {
      const last = merged[merged.length - 1]
      if (last !== undefined && item.start <= last.end) {
        last.end = Math.max(last.end, item.end)
      } else {
        merged.push(item)
      }
    }
    return merged
  }
}
