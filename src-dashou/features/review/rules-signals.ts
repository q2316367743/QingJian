import type { ReviewSpan } from '../../contracts/review.ts'

/** 开头、结尾各看多少秒的画面。 */
export const REVIEW_EDGE_SECONDS = 12
/** 声音统一到的响度与峰值上限。 */
export const REVIEW_LOUDNESS = -16
export const REVIEW_PEAK = -1.5
/** 低于它算太小、高于它算太响（LUFS）。 */
export const REVIEW_QUIET = -19
export const REVIEW_LOUD = -11
/** 峰值高于它算有爆音风险（dBTP）。 */
export const REVIEW_PEAK_RISK = -0.5
/** 忽大忽小：响度范围超过它（LU）。 */
export const REVIEW_UNEVEN = 15
/** 前几秒里停顿超过它（秒）算太长。 */
export const REVIEW_EARLY_WINDOW = 8
export const REVIEW_EARLY_PAUSE = 1.5
/** 剪开头、结尾、停顿时两边留一点。 */
export const REVIEW_PAD = 0.15

export interface ReviewMedia {
  duration: number
  hasVideo: boolean
  hasAudio: boolean
  width?: number | null
  height?: number | null
  fps?: number | null
  videoBitRate?: number | null
  videoCodec?: string | null
  colorTransfer?: string | null
  /** 文件说明信息（format tags，键名小写） */
  tags?: Record<string, string>
}

export interface ReviewSignals {
  loudness: number | null
  range: number | null
  truePeak: number | null
  silences: ReviewSpan[]
  blacks: ReviewSpan[]
  freezes: ReviewSpan[]
}

export function emptyReviewSignals(): ReviewSignals {
  return { loudness: null, range: null, truePeak: null, silences: [], blacks: [], freezes: [] }
}

export function mergeReviewSignals(first: ReviewSignals, other: ReviewSignals): ReviewSignals {
  return {
    loudness: first.loudness ?? other.loudness,
    range: first.range ?? other.range,
    truePeak: first.truePeak ?? other.truePeak,
    silences: [...first.silences, ...other.silences],
    blacks: [...first.blacks, ...other.blacks],
    freezes: [...first.freezes, ...other.freezes]
  }
}

export function reviewSoundArgs(input: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    'ebur128=peak=true:framelog=quiet,silencedetect=n=-45dB:d=0.4',
    '-f',
    'null',
    '-'
  ]
}

export function reviewPictureArgs(
  input: string,
  options: { from?: number; seconds?: number } = {}
): string[] {
  const from = options.from ?? 0
  const seconds = options.seconds ?? REVIEW_EDGE_SECONDS
  return [
    '-hide_banner',
    '-nostats',
    ...(from > 0 ? ['-ss', from.toFixed(3)] : []),
    '-t',
    seconds.toFixed(3),
    '-i',
    input,
    '-map',
    '0:v:0',
    '-vf',
    'scale=240:-2,blackdetect=d=0.2:pix_th=0.10,freezedetect=n=0.003:d=1',
    '-an',
    '-f',
    'null',
    '-'
  ]
}

const NUM = '(-?\\d+(?:\\.\\d+)?|-?inf)'
const SILENCE_START = new RegExp(`silence_start: ${NUM}`)
const SILENCE_END = new RegExp(`silence_end: ${NUM}`)
const BLACK_SPAN = new RegExp(`black_start:${NUM} black_end:${NUM}`)
const FREEZE_START = new RegExp(`freeze_start: ${NUM}`)
const FREEZE_END = new RegExp(`freeze_end: ${NUM}`)
const SUMMARY_VALUE = new RegExp(`^\\s*(I|LRA|Peak):\\s+${NUM}`)

function parseNumber(value: string): number | null {
  if (value.endsWith('inf')) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** 读声音检查日志；[duration] 是视频多长（结尾一直没声音时日志里只有开始）。 */
export function parseReviewSound(log: string, options: { duration: number }): ReviewSignals {
  const silences: ReviewSpan[] = []
  let open: number | null = null
  let loudness: number | null = null
  let range: number | null = null
  let peak: number | null = null
  let summary = false
  for (const line of log.split(/\r?\n/)) {
    const start = SILENCE_START.exec(line)
    if (start !== null) open = Math.max(0, parseNumber(start[1] ?? '') ?? 0)
    const end = SILENCE_END.exec(line)
    if (end !== null && open !== null) {
      silences.push([open, parseNumber(end[1] ?? '') ?? options.duration])
      open = null
    }
    if (line.includes('Summary:')) summary = true
    if (!summary) continue
    const matched = SUMMARY_VALUE.exec(line)
    if (matched === null) continue
    const value = parseNumber(matched[2] ?? '')
    if (matched[1] === 'I') loudness = loudness ?? value
    else if (matched[1] === 'LRA') range = range ?? value
    else if (matched[1] === 'Peak') peak = peak ?? value
  }
  if (open !== null && options.duration > open) silences.push([open, options.duration])
  // 完全没声音时 ebur128 写 -70，算没有。
  if (loudness !== null && loudness <= -69) loudness = null
  return {
    loudness,
    range,
    truePeak: peak,
    silences: joinReviewSpans(silences),
    blacks: [],
    freezes: []
  }
}

/** 读画面检查日志，时间加上 [offset]（看的是结尾那段时）；[end] 是这段在哪结束。 */
export function parseReviewPicture(
  log: string,
  options: { offset?: number; end: number }
): ReviewSignals {
  const offset = options.offset ?? 0
  const blacks: ReviewSpan[] = []
  const freezes: ReviewSpan[] = []
  let freezeOpen: number | null = null
  for (const line of log.split(/\r?\n/)) {
    const black = BLACK_SPAN.exec(line)
    if (black !== null) {
      blacks.push([
        offset + (parseNumber(black[1] ?? '') ?? 0),
        offset + (parseNumber(black[2] ?? '') ?? 0)
      ])
    }
    const start = FREEZE_START.exec(line)
    if (start !== null) freezeOpen = offset + (parseNumber(start[1] ?? '') ?? 0)
    const end = FREEZE_END.exec(line)
    if (end !== null && freezeOpen !== null) {
      freezes.push([freezeOpen, offset + (parseNumber(end[1] ?? '') ?? 0)])
      freezeOpen = null
    }
  }
  if (freezeOpen !== null && options.end > freezeOpen) freezes.push([freezeOpen, options.end])
  return {
    loudness: null,
    range: null,
    truePeak: null,
    silences: [],
    blacks: joinReviewSpans(blacks),
    freezes: joinReviewSpans(freezes)
  }
}

/** 按时间排好，挨着的（间隔不到 0.05 秒）连成一段；丢弃结束不晚于开始的段。 */
export function joinReviewSpans(spans: readonly ReviewSpan[]): ReviewSpan[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0])
  const out: ReviewSpan[] = []
  for (const span of sorted) {
    if (span[1] <= span[0]) continue
    const last = out[out.length - 1]
    if (last !== undefined && span[0] - last[1] < 0.05) {
      last[1] = Math.max(last[1], span[1])
    } else {
      out.push([span[0], span[1]])
    }
  }
  return out
}
