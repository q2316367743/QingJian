import { alignScript } from './align.ts'
import { splitAsrLines } from './splitLines.ts'
import type { AsrLineOptions } from './splitLines.ts'
import type { ScriptAlignment, ScriptFix } from './align.ts'
import type { SubtitleLine } from './subtitle.ts'
import { AsrWord } from './word.ts'
import { formatChineseNumbers } from './numberFormat.ts'
import { applyCorrections } from './wordTable.ts'

/** 模型交回的一个 token：一个汉字或一个英文分片（以 @@ 结尾表示和下一个连成一个词）。 */
export interface AsrToken {
  text: string
  start: number
}

/** 一段说话（断句模型切出来的一段），punctuated 是标点模型加过标点的整段文字。 */
export interface AsrSegment {
  start: number
  end: number
  tokens: AsrToken[]
  punctuated?: string
}

const SEGMENT_BREAK = 2
const HARD_PUNCT = '。？！；?!;'
const SOFT_PUNCT = '，、：,:'
const FULL_WIDTH_PUNCT = /[\u3000-\u303f\uff00-\uffef]/

export interface TranscriptWord {
  start: number
  end: number
  text: string
}

export interface TranscriptLine {
  no: number
  start: number
  end: number
  text: string
  punctuated: string | null
  words: TranscriptWord[]
}

export interface Transcript {
  lines: TranscriptLine[]
  duration: number
}

export interface TranscriptFromAsrOptions {
  duration: number
  options?: AsrLineOptions
  script?: string | null
  onAligned?: (alignment: ScriptAlignment) => void
  corrections?: Record<string, string>
  onCorrected?: (fixes: ScriptFix[]) => void
}

/** 轻剪识别 sidecar 输出的单行数据。 */
export interface AsrFileWord {
  start: number
  end: number
  text: string
}

export interface AsrFileLine {
  text: string
  words: AsrFileWord[]
}

/** 把 sidecar 输出的 lines 转成逐段数据：词与标点整段回挂，时间保留。 */
export function asrSegmentsFromFile(lines: AsrFileLine[]): AsrSegment[] {
  const out: AsrSegment[] = []
  for (const line of lines) {
    const words = line.words.filter((word) => word.text.trim() !== '' && Number.isFinite(word.start))
    if (words.length === 0) continue
    const start = words[0]!.start
    const last = words[words.length - 1]!
    const end = Math.max(start, Number.isFinite(last.end) ? last.end : start)
    out.push({
      start,
      end,
      tokens: words.map((word) => ({ text: word.text, start: word.start })),
      punctuated: line.text
    })
  }
  return out
}

function isPunct(char: string): boolean {
  return HARD_PUNCT.includes(char) || SOFT_PUNCT.includes(char) || char === '…' || char === '.'
}

function typicalInterval(ws: AsrWord[]): number {
  if (ws.length < 4) return 0.25
  const diffs: number[] = []
  for (let i = 1; i < ws.length; i++) diffs.push(ws[i]!.start - ws[i - 1]!.start)
  diffs.sort((a, b) => a - b)
  const median = diffs[Math.floor(diffs.length / 2)]!
  return Math.min(0.4, Math.max(0.1, median))
}

function attachPunctuation(words: AsrWord[], punctuated: string): void {
  if (punctuated === '' || words.length === 0) return
  const found = new Array<string>(words.length).fill('')
  let wi = 0
  let pos = 0
  for (const char of punctuated) {
    if (char.trim() === '') continue
    if (isPunct(char) && !(char === '.' && wi < words.length && pos > 0)) {
      const target = pos === 0 ? wi - 1 : wi
      if (target >= 0 && target < words.length) found[target] += char
      continue
    }
    if (wi >= words.length) return
    const word = words[wi]!.text
    if (pos >= word.length || char.toLowerCase() !== word[pos]!.toLowerCase()) return
    pos += 1
    if (pos === word.length) {
      wi += 1
      pos = 0
    }
  }
  if (wi !== words.length) return
  for (let i = 0; i < words.length; i++) {
    const punctuation = found[i]!
    if (punctuation === '') continue
    words[i]!.punct = punctuation.replace(/\./g, '')
    const chars = Array.from(punctuation)
    const strength = chars.some((char) => HARD_PUNCT.includes(char))
      ? 2
      : chars.some((char) => SOFT_PUNCT.includes(char))
        ? 1
        : 0
    words[i]!.breakAfter = Math.max(words[i]!.breakAfter, strength)
  }
}

/** 一段 token → 词：拼回英文分片，算每个词的结束时间，再把标点对上去。 */
export function asrWords(segment: AsrSegment): AsrWord[] {
  const words: AsrWord[] = []
  let pending: string | null = null
  let pendingStart = 0
  for (const token of segment.tokens) {
    let text = token.text.trim()
    if (text === '') continue
    const cont = text.endsWith('@@')
    if (cont) text = text.slice(0, -2)
    if (pending !== null) {
      pending += text
      if (!cont) {
        words.push(new AsrWord(pending, pendingStart, pendingStart))
        pending = null
      }
      continue
    }
    if (cont) {
      pending = text
      pendingStart = token.start
      continue
    }
    words.push(new AsrWord(text, token.start, token.start))
  }
  if (pending !== null) words.push(new AsrWord(pending, pendingStart, pendingStart))

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    const next = i + 1 < words.length ? words[i + 1]!.start : segment.end
    word.end = Math.max(word.start, Math.min(next, word.start + 0.6))
  }
  const typical = typicalInterval(words)
  for (let i = 0; i + 1 < words.length; i++) {
    if (words[i + 1]!.start - words[i]!.start - typical >= 0.6) words[i]!.breakAfter = 1
  }
  attachPunctuation(words, segment.punctuated ?? '')
  return words
}

export function asrLinePunctuated(line: AsrWord[]): string | null {
  if (line.every((word) => word.punct === '')) return null
  let out = ''
  for (let i = 0; i < line.length; i++) {
    const word = line[i]!
    if (i > 0) {
      const prev = line[i - 1]!
      if ((word.isLatin || prev.isLatin) && !FULL_WIDTH_PUNCT.test(prev.punct)) out += ' '
    }
    out += word.text + word.punct
  }
  const normalized = out.replace(/\s+/g, ' ').trim()
  return normalized === '' ? null : normalized
}

/** 一行的文字：中文和数字、英文之间加空格；行内逗号句号换空格，顿号保留；行尾标点去掉。 */
export function asrLineText(line: AsrWord[]): string {
  let out = ''
  for (let i = 0; i < line.length; i++) {
    const word = line[i]!
    if (i > 0) {
      const prev = line[i - 1]!
      const punctuation = prev.punct
      if (punctuation.includes('、')) out += '、'
      else if (punctuation !== '' && !punctuation.includes('“') && !punctuation.includes('”')) out += ' '
      else if (word.isLatin || prev.isLatin) out += ' '
    }
    out += word.text
  }
  return out.replace(/\s+/g, ' ').trim()
}

/** 识别结果 → 逐字稿；按数字规范化、常用词纠正、口播稿对齐、断句的顺序整理。 */
export function transcriptFromAsr(segments: AsrSegment[], options: TranscriptFromAsrOptions): Transcript {
  const words: AsrWord[] = []
  for (const segment of segments) {
    const segWords = asrWords(segment)
    if (segWords.length === 0) continue
    segWords[segWords.length - 1]!.breakAfter = Math.max(segWords[segWords.length - 1]!.breakAfter, SEGMENT_BREAK)
    words.push(...segWords)
  }
  let formatted = formatChineseNumbers(words)
  if (options.corrections !== undefined && Object.keys(options.corrections).length > 0) {
    const corrected = applyCorrections(formatted, options.corrections)
    formatted = corrected.words
    if (corrected.fixes.length > 0) options.onCorrected?.(corrected.fixes)
  }
  if (options.script !== undefined && options.script !== null && options.script.trim() !== '') {
    const aligned = alignScript(formatted, options.script)
    formatted = aligned.words
    options.onAligned?.(aligned)
  }
  const lines = splitAsrLines(formatted, options.options)
  const out: TranscriptLine[] = []
  for (const line of lines) {
    const text = asrLineText(line)
    if (text === '') continue
    out.push({
      no: out.length + 1,
      start: line[0]!.start,
      end: line[line.length - 1]!.end,
      text,
      punctuated: asrLinePunctuated(line),
      words: line.map((word) => ({ start: word.start, end: word.end, text: word.text }))
    })
  }
  const last = out.length === 0 ? 0 : out[out.length - 1]!.end
  return { lines: out, duration: Math.max(options.duration, last) }
}

/** 逐字稿的句子 → 字幕；显示到下一句开始（停顿不超过 holdGap 秒时），最后一句多留 0.3 秒。 */
export function subtitleLinesFromTranscript(transcript: Transcript, holdGap = 1.0): SubtitleLine[] {
  const out: SubtitleLine[] = []
  for (let i = 0; i < transcript.lines.length; i++) {
    const line = transcript.lines[i]!
    let end: number
    if (i + 1 < transcript.lines.length) {
      const next = transcript.lines[i + 1]!.start
      end = next - line.end <= holdGap ? next : Math.min(next, line.end + 0.3)
    } else {
      end = Math.min(transcript.duration, line.end + 0.3)
    }
    out.push({ start: line.start, end: Math.max(end, line.start), text: line.text })
  }
  return out
}
