import type { FilterMode } from '../../contracts/filter.ts'
import {
  FILTER_MODE_PARAMS,
  FILTER_SAMPLE_RATE,
  filterHopLength,
  filterLevels,
  FilterLevels,
  quietestFrame,
  type VoiceSegment
} from './rules.ts'

/**
 * 补录纯规则：把一段新录的 WAV 替换原片某句或插在两句之间。
 * 对齐飞剪 `filter.dart` 的 PatchSpan/CutPiece/patchCut/insertCut/patchedPieces/
 * buildPatchedFilterComplex；响度对齐沿用 `take.dart` 的 referenceLevels/matchGainDb。
 */

export interface PatchSpan {
  start: number
  end: number
  seconds: number
}

export function patchIsInsert(span: PatchSpan): boolean {
  return span.end <= span.start
}

export interface SourcePiece {
  kind: 'source'
  start: number
  end: number
  seconds: number
}

export interface PatchPiece {
  kind: 'patch'
  patch: number
  seconds: number
  from: number
  to: number
  still: boolean
}

export type CutPiece = SourcePiece | PatchPiece

const PATCH_REACH = 0.25
const PATCH_INTO = 0.04

/** 对齐 patchCut：在前后停顿里找最安静的剪口，挪动不足 0.1s 就当原样。 */
export function patchCut(
  rms: readonly number[],
  options: {
    start: number
    end: number
    before: number
    after: number
    sampleRate?: number
  }
): { start: number; end: number } {
  const sampleRate = options.sampleRate ?? FILTER_SAMPLE_RATE
  const hop = filterHopLength(sampleRate) / sampleRate
  const lo = Math.max(
    options.start - PATCH_REACH,
    (Math.min(options.before, options.start) + options.start) / 2
  )
  const hi = Math.min(
    options.end + PATCH_REACH,
    (Math.max(options.after, options.end) + options.end) / 2
  )
  const a = quietestFrame(rms, hop, lo, options.start + PATCH_INTO, options.start)
  const b = quietestFrame(rms, hop, options.end - PATCH_INTO, hi, options.end)
  return b - a < 0.1
    ? { start: options.start, end: options.end }
    : { start: Math.max(0, a), end: b }
}

/** 对齐 insertCut：插入点附近 0.2 秒最安静的一帧。 */
export function insertCut(rms: readonly number[], at: number, sampleRate = FILTER_SAMPLE_RATE): number {
  const hop = filterHopLength(sampleRate) / sampleRate
  return quietestFrame(rms, hop, Math.max(0, at - 0.2), at + 0.2, at)
}

/** 对齐 patchedPieces：补录优先于去口误/去停顿，扣掉被替换区间并保持顺序。 */
export function patchedPieces(
  segments: readonly VoiceSegment[],
  patches: readonly PatchSpan[],
  options: { duration: number }
): CutPiece[] {
  const duration = options.duration
  const sliver = 0.12
  const order = patches.map((_, index) => index)
  const replaced = patches.filter((span) => !patchIsInsert(span))

  const place = (span: PatchSpan): number => {
    if (!patchIsInsert(span)) return span.start
    for (const target of replaced) {
      if (span.start > target.start && span.start < target.end) {
        return span.start - target.start < target.end - span.start ? target.start : target.end
      }
    }
    return span.start
  }

  order.sort((a, b) => {
    const left = patches[a]!
    const right = patches[b]!
    const diff = place(left) - place(right)
    if (diff !== 0) return diff
    if (patchIsInsert(left) !== patchIsInsert(right)) return patchIsInsert(left) ? -1 : 1
    return a - b
  })

  let kept: VoiceSegment[] = []
  for (const [s, e] of segments) {
    if (Math.min(e, duration) - Math.max(0, s) >= 0.03) {
      kept.push([Math.max(0, s), Math.min(e, duration)])
    }
  }
  for (const span of patches) {
    const from = patchIsInsert(span) ? place(span) : span.start
    const to = patchIsInsert(span) ? place(span) : span.end
    const next: VoiceSegment[] = []
    for (const [a, b] of kept) {
      if (b <= from || a >= to) next.push([a, b])
      else {
        if (from - a >= sliver) next.push([a, from])
        if (b - to >= sliver) next.push([to, b])
      }
    }
    kept = next
  }

  const out: CutPiece[] = []
  let next = 0
  for (const index of order) {
    const span = patches[index]!
    const at = place(span)
    while (next < kept.length && kept[next]![0] < at) {
      const [a, b] = kept[next]!
      out.push({ kind: 'source', start: a, end: b, seconds: b - a })
      next += 1
    }
    if (patchIsInsert(span)) {
      const last = out[out.length - 1]
      const still =
        last === undefined
          ? next < kept.length
            ? kept[next]![0]
            : at
          : last.kind === 'source'
            ? last.end
            : Math.max(last.from, last.to)
      out.push({ kind: 'patch', patch: index, seconds: span.seconds, from: still, to: still, still: true })
    } else {
      out.push({
        kind: 'patch',
        patch: index,
        seconds: span.seconds,
        from: Math.max(0, span.start),
        to: Math.min(duration, span.end),
        still: false
      })
    }
  }
  for (const [a, b] of kept.slice(next)) {
    out.push({ kind: 'source', start: a, end: b, seconds: b - a })
  }
  return out
}

/** 对齐 _gapAfter：只有两段原片之间确实剪掉过东西才留间隔。 */
export function patchGapAfter(pieces: readonly CutPiece[], index: number, gapKeep: number): number {
  if (index + 1 >= pieces.length) return 0
  const a = pieces[index]!
  const b = pieces[index + 1]!
  return a.kind === 'source' && b.kind === 'source' && b.start - a.end > 0.001 ? gapKeep : 0
}

/** 对齐 estimatePieces：成片时长；mode 为 null 表示只换补录。 */
export function estimatePieces(pieces: readonly CutPiece[], mode: FilterMode | null): number {
  const gapKeep = mode === null ? 0 : FILTER_MODE_PARAMS[mode].gapKeep
  let total = 0
  for (let i = 0; i < pieces.length; i += 1) {
    total += pieces[i]!.seconds + patchGapAfter(pieces, i, gapKeep)
  }
  return total
}

/** 对齐 evenGainDb：自由录音没有原片可对齐时统一到 -16 LUFS，差不到 0.5dB 不调。 */
export function evenGainDb(
  stats: { integrated: number; silent?: boolean } | null,
  target = -16
): number {
  if (stats === null || stats.silent === true) return 0
  const gain = Math.min(24, Math.max(-24, target - stats.integrated))
  return Math.abs(gain) < 0.5 ? 0 : Math.round(gain * 10) / 10
}

/** 补录参照位置前后各取这么多秒的原片：整条音量会被别处的大声、小声带偏。 */
export const PATCH_REFERENCE_SECONDS = 15

export interface ReferenceLevelsOptions {
  start: number
  end: number
  channels?: number
  sampleRate?: number
}

/**
 * 对齐 take.dart 的 referenceLevels：原片 [start,end] 前后各 15 秒的语音电平；
 * 附近没人说话退回整条；单声道原片检测时转双声道少 3dB，补回 3.01dB。
 */
export function referenceLevels(rms: readonly number[], options: ReferenceLevelsOptions): FilterLevels {
  const sampleRate = options.sampleRate ?? FILTER_SAMPLE_RATE
  const hop = filterHopLength(sampleRate) / sampleRate
  const from = Math.min(rms.length, Math.max(0, Math.floor((options.start - PATCH_REFERENCE_SECONDS) / hop)))
  const to = Math.min(rms.length, Math.max(from, Math.ceil((options.end + PATCH_REFERENCE_SECONDS) / hop)))
  const near = filterLevels(rms.slice(from, to))
  const levels = near.silent ? filterLevels(rms) : near
  const lost = (options.channels ?? 2) === 1 ? 3.01 : 0
  return new FilterLevels(levels.speechDb + lost, levels.floorDb + lost)
}

/** 对齐 take.dart 的 matchGainDb：按语音电平差值调补录，任一方太安静或无效则不调，限幅 ±24dB。 */
export function matchGainDb(referenceSpeechDb: number, takeSpeechDb: number): number {
  if (!Number.isFinite(referenceSpeechDb) || !Number.isFinite(takeSpeechDb)) return 0
  if (referenceSpeechDb < -60 || takeSpeechDb < -60) return 0
  const gain = Math.min(24, Math.max(-24, referenceSpeechDb - takeSpeechDb))
  return Math.round(gain * 10) / 10
}

export interface SpeechLevel {
  speechDb: number
}

/** 补录对齐原片附近：目标为原片局部语音电平，补录电平须在 pan 成最终声道后测量。 */
export function patchGainDb(
  source: SpeechLevel | null,
  patch: SpeechLevel | null
): number {
  if (source === null || patch === null) return 0
  return matchGainDb(source.speechDb, patch.speechDb)
}

export interface PatchNeighbors {
  before: number
  after: number
}

/** 补录附近原片边界：前一段收尾与后一段开头，没有则用整段首尾。 */
export function patchNeighbors(
  segments: readonly VoiceSegment[],
  start: number,
  end: number,
  duration: number
): PatchNeighbors {
  let before = 0
  let after = duration
  for (const [s, e] of segments) {
    if (e <= start + 0.001) before = Math.max(before, e)
    if (s >= end - 0.001) {
      after = Math.min(after, s)
      break
    }
  }
  return {
    before: Math.max(0, Math.min(before, start)),
    after: Math.max(end, Math.min(after, duration))
  }
}

export interface PatchSpanInput {
  kind: 'replace' | 'insert'
  start: number
  end: number
  seconds: number
  duration: number
  before?: number
  after?: number
  sampleRate?: number
}

/** 把补录请求落到规则切口：替换走 patchCut、插入走 insertCut。 */
export function resolvePatchSpan(rms: readonly number[], input: PatchSpanInput): PatchSpan {
  if (input.kind === 'insert') {
    const at = Math.min(input.duration, Math.max(0, input.start))
    const cut = insertCut(rms, at, input.sampleRate)
    return { start: cut, end: cut, seconds: input.seconds }
  }
  const cut = patchCut(rms, {
    start: input.start,
    end: input.end,
    before: input.before ?? 0,
    after: input.after ?? input.duration,
    sampleRate: input.sampleRate
  })
  return { start: cut.start, end: cut.end, seconds: input.seconds }
}

export interface PatchedComplexOptions {
  video: boolean
  channels: number
  sampleRate?: number
  frameRate?: number
  videoTailPad?: number
  /** 每个补录的对齐增益（dB，同 matchGainDb），按补录序号索引。 */
  patchGainsDb?: readonly number[]
}

/** 对齐 buildPatchedFilterComplex：原片重采样 48k，补录替换段变速、插入段冻结末帧。 */
export function buildPatchedFilterComplex(
  pieces: readonly CutPiece[],
  mode: FilterMode | null,
  options: PatchedComplexOptions
): string | null {
  if (pieces.length === 0) return null
  const sampleRate = options.sampleRate ?? 48000
  const rawFps = options.frameRate ?? 30
  const fps = Number.isFinite(rawFps) && rawFps >= 1 && rawFps <= 120 ? Math.min(rawFps, 60) : 30
  const fpsText = fps === Math.round(fps) ? fps.toFixed(0) : fps.toFixed(6)
  const video = options.video === true
  const mono = options.channels === 1
  const layout = mono ? 'mono' : 'stereo'
  const shape = `aresample=${sampleRate},aformat=sample_fmts=fltp:channel_layouts=${layout}`
  const n = pieces.length
  const sources = pieces.flatMap((piece, index) => (piece.kind === 'source' ? [index] : []))
  const t = (value: number): string => value.toFixed(6)
  const gapKeep = mode === null ? 0 : FILTER_MODE_PARAMS[mode].gapKeep
  const fadeMs = mode === null ? 6 : FILTER_MODE_PARAMS[mode].fadeMs
  const parts: string[] = []

  if (video) {
    const tailPad = options.videoTailPad ?? 0
    const tail = tailPad > 0 ? `,tpad=stop_mode=clone:stop_duration=${t(tailPad)}` : ''
    const splits = Array.from({ length: n }, (_, i) => `[vs${i}]`).join('')
    parts.push(`[0:V:0]fps=${fpsText}:start_time=0${tail},split=${n}${splits}`)
  }
  if (sources.length > 0) {
    const asplits = sources.map((i) => `[as${i}]`).join('')
    parts.push(`[0:a:0]aresample=async=1:first_pts=0,${shape},asplit=${sources.length}${asplits}`)
  }

  for (let i = 0; i < n; i += 1) {
    const piece = pieces[i]!
    const length = Math.max(0.001, piece.seconds)
    const pad = patchGapAfter(pieces, i, gapKeep)
    const vpad = pad > 0 ? `,tpad=stop_mode=clone:stop_duration=${t(pad)}` : ''
    const apad = pad > 0 ? `,apad=pad_dur=${t(pad)}` : ''
    if (piece.kind === 'source') {
      if (video) {
        parts.push(
          `[vs${i}]trim=start=${t(piece.start)}:end=${t(piece.end)},setpts=PTS-STARTPTS${vpad}[v${i}]`
        )
      }
      const fade = Math.min(fadeMs / 1000, Math.max(0.001, length / 2))
      parts.push(
        `[as${i}]atrim=start=${t(piece.start)}:end=${t(piece.end)},asetpts=PTS-STARTPTS,` +
          `afade=t=in:st=0:d=${fade.toFixed(4)},` +
          `afade=t=out:st=${t(Math.max(0, length - fade))}:d=${fade.toFixed(4)}${apad}[a${i}]`
      )
      continue
    }
    if (video) {
      const hold = `,tpad=stop_mode=clone:stop_duration=${t(length + 0.2)},trim=duration=${t(length)}`
      if (piece.still) {
        const head = piece.from - 2.05 / fps <= 0
        const start = Math.max(0, piece.from - 2.05 / fps)
        parts.push(
          `[vs${i}]trim=start=${t(start)}:end=${t(start + 2.05 / fps)},setpts=PTS-STARTPTS,` +
            `${head ? '' : 'reverse,'}trim=end_frame=1,setpts=PTS-STARTPTS,fps=${fpsText}${hold},` +
            `setpts=PTS-STARTPTS[v${i}]`
        )
      } else {
        const speed = (length / (piece.to - piece.from)).toFixed(8)
        parts.push(
          `[vs${i}]trim=start=${t(piece.from)}:end=${t(piece.to)},setpts=(PTS-STARTPTS)*${speed},` +
            `fps=${fpsText}${hold},setpts=PTS-STARTPTS[v${i}]`
        )
      }
    }
    const spread = mono ? '' : ',pan=stereo|c0=c0|c1=c0'
    const gainDb = options.patchGainsDb?.[piece.patch] ?? 0
    const gain =
      Number.isFinite(gainDb) && Math.abs(gainDb) >= 0.05
        ? `,volume=${gainDb.toFixed(1)}dB${gainDb > 0 ? ',alimiter=limit=0.841:attack=2:release=60:level=false' : ''}`
        : ''
    parts.push(
      `[${piece.patch + 1}:a:0]aresample=${sampleRate}${spread},` +
        `aformat=sample_fmts=fltp:channel_layouts=${layout}${gain},` +
        `apad,atrim=duration=${t(length)},asetpts=PTS-STARTPTS[a${i}]`
    )
  }

  if (video) {
    const ins = Array.from({ length: n }, (_, i) => `[v${i}][a${i}]`).join('')
    parts.push(`${ins}concat=n=${n}:v=1:a=1[vcat]${mono ? '[acat]' : '[aout]'}`)
    parts.push('[vcat]scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1[vout]')
    if (mono) parts.push('[acat]pan=stereo|c0=c0|c1=c0[aout]')
  } else {
    const ins = Array.from({ length: n }, (_, i) => `[a${i}]`).join('')
    parts.push(`${ins}concat=n=${n}:v=0:a=1[aout]`)
  }
  return parts.join(';')
}
