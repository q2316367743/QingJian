import { COMMON_WORDS_THREE, COMMON_WORDS_TWO } from './common-words-data.ts'
import { AsrWord, displayWidth } from './word.ts'

const NO_LINE_START = new Set(Array.from('的地得了着过们吗呢吧啊呀嘛啦呗么儿个些'))
const NO_LINE_END = new Set(Array.from('在把被对给和跟与从向往让比用得很最更太第每这那一两几哪'))
const GOOD_LINE_START = new Set(Array.from('和跟与再还就也都又才而但并或把被让从然所因如只先比像每最'))
const GOOD_LINE_END = new Set(Array.from('的了着过们吧呢啊吗嘛呀后时里上中'))
const SUFFIX_WORDS = new Set(['左右', '以上', '以下', '以内', '之内', '之间', '之后', '之前', '以后', '以前', '的话', '而已', '似的'])
const STARTERS = new Set([
  '那么', '所以', '然后', '但是', '而且', '因为', '其实', '你看', '比如', '如果', '就是', '首先', '最后', '接着',
  '同时', '另外', '当然', '哎', '嗯', '那', '好'
])

/** 断句参数。长度按显示宽度算：汉字 1，数字、英文、空白 0.5。 */
export interface AsrLineOptions {
  target?: number
  max?: number
  min?: number
}

interface ResolvedLineOptions {
  target: number
  max: number
  min: number
}

function lineOptions(options: AsrLineOptions = {}): ResolvedLineOptions {
  return {
    target: options.target ?? 10,
    max: options.max ?? 14,
    min: options.min ?? 4
  }
}

function typicalInterval(ws: AsrWord[]): number {
  if (ws.length < 4) return 0.25
  const diffs: number[] = []
  for (let i = 1; i < ws.length; i++) diffs.push(ws[i]!.start - ws[i - 1]!.start)
  diffs.sort((a, b) => a - b)
  const median = diffs[Math.floor(diffs.length / 2)]!
  return Math.min(0.4, Math.max(0.1, median))
}

function width(ws: AsrWord[]): number {
  let total = 0
  for (let i = 0; i < ws.length; i++) {
    const word = ws[i]!
    total += displayWidth(word.text)
    if (i > 0 && (word.isLatin || ws[i - 1]!.isLatin)) total += 0.5
  }
  return total
}

function startsWithSuffix(ws: AsrWord[], i: number): boolean {
  return i + 1 < ws.length && !ws[i]!.isLatin && SUFFIX_WORDS.has(ws[i]!.text + ws[i + 1]!.text)
}

function isNumberWord(text: string): boolean {
  return /^[0-9.%万亿]+$/.test(text) || /^[零一二两三四五六七八九十百千]+$/.test(text)
}

function insideWord(ws: AsrWord[], i: number): number {
  const at = (k: number): string => {
    if (k < 0 || k >= ws.length) return '\u0000'
    const word = ws[k]!
    return word.text.length === 1 && !word.isLatin ? word.text : '\u0000'
  }
  const a = at(i - 2)
  const b = at(i - 1)
  const c = at(i)
  const d = at(i + 1)
  if (COMMON_WORDS_THREE.includes(a + b + c) || COMMON_WORDS_THREE.includes(b + c + d)) return 7
  if (!COMMON_WORDS_TWO.includes(b + c)) return 0
  return COMMON_WORDS_TWO.includes(a + b) && COMMON_WORDS_TWO.includes(c + d) ? 2 : 7
}

function splitAt(ws: AsrWord[], o: ResolvedLineOptions, minSide: number): AsrWord[][] | null {
  let best = -1
  let bestScore = Number.NEGATIVE_INFINITY
  const typical = typicalInterval(ws)
  for (let i = 1; i < ws.length; i++) {
    const left = ws.slice(0, i)
    const right = ws.slice(i)
    const lw = width(left)
    const rw = width(right)
    if (lw < minSide || rw < minSide) continue
    let score = 0
    const gap = ws[i]!.start - ws[i - 1]!.start - typical
    score += Math.min(0.5, Math.max(0, gap)) * 20
    score -= (Math.abs(lw - o.target) + Math.abs(rw - o.target)) * 0.6
    if (lw > o.max) score -= (lw - o.max) * 2
    if (rw > o.max) score -= (rw - o.max) * 2
    if (NO_LINE_START.has(ws[i]!.text)) score -= 8
    if (startsWithSuffix(ws, i) || startsWithSuffix(ws, i - 1)) score -= 14
    if (NO_LINE_END.has(ws[i - 1]!.text)) score -= 6
    if (ws[i]!.isLatin && ws[i - 1]!.isLatin) score -= 4
    if (GOOD_LINE_START.has(ws[i]!.text)) score += 4
    if (GOOD_LINE_END.has(ws[i - 1]!.text)) score += 4
    if (
      i >= 2 && isNumberWord(ws[i - 2]!.text) && ws[i - 1]!.text.length === 1 &&
      !GOOD_LINE_END.has(ws[i - 1]!.text)
    ) score -= 6
    if (isNumberWord(ws[i - 1]!.text)) score -= 6
    score -= insideWord(ws, i)
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  if (best < 0) return null
  return [...splitLong(ws.slice(0, best), o), ...splitLong(ws.slice(best), o)]
}

function splitLong(ws: AsrWord[], o: ResolvedLineOptions): AsrWord[][] {
  const total = width(ws)
  if (total <= o.max || ws.length < 2) return [ws]
  return splitAt(ws, o, o.min) ?? splitAt(ws, o, 2) ?? [ws]
}

function canMerge(a: AsrWord[], b: AsrWord[], o: ResolvedLineOptions): boolean {
  if (a[a.length - 1]!.breakAfter >= 2) return false
  const w = width(a) + width(b)
  if (w <= o.target) return true
  if (w > o.max) return false
  return a[a.length - 1]!.punct.includes('、') || width(a) < o.min || width(b) < o.min
}

/** 先按句号和段落分大句，大句里按逗号/停顿分小句；太长的小句在最合适的地方再切，太短的并进相邻的。 */
export function splitAsrLines(words: AsrWord[], options: AsrLineOptions = {}): AsrWord[][] {
  if (words.length === 0) return []
  const o = lineOptions(options)
  const clauses: AsrWord[][] = []
  let current: AsrWord[] = []
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!
    current.push(word)
    if (word.breakAfter === 1 && startsWithSuffix(words, i + 1)) continue
    if (word.breakAfter > 0) {
      clauses.push(current)
      current = []
    }
  }
  if (current.length > 0) clauses.push(current)

  const pieces: AsrWord[][] = []
  for (const clause of clauses) pieces.push(...splitLong(clause, o))

  const lines: AsrWord[][] = []
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!
    const next = i + 1 < pieces.length ? pieces[i + 1]! : null
    const last = piece[piece.length - 1]!
    const isStarter = STARTERS.has(piece.map((w) => w.text).join(''))
    if (isStarter && next !== null && last.breakAfter < 2 && width(piece) + width(next) <= o.max) {
      pieces[i + 1] = [...piece, ...next]
      continue
    }
    if (width(piece) < o.min && next !== null && last.breakAfter < 2 && width(piece) + width(next) <= o.max) {
      const previous = lines[lines.length - 1]
      const before = previous === undefined ? 3 : previous[previous.length - 1]!.breakAfter
      const after = last.breakAfter
      const gapBefore = previous === undefined ? 9.0 : piece[0]!.start - previous[previous.length - 1]!.end
      const gapAfter = next[0]!.start - last.end
      if (before > after || (before === after && gapBefore >= gapAfter)) {
        pieces[i + 1] = [...piece, ...next]
        continue
      }
    }
    const previous = lines[lines.length - 1]
    if (previous !== undefined && canMerge(previous, piece, o)) {
      lines[lines.length - 1] = [...previous, ...piece]
      continue
    }
    lines.push(piece)
  }
  return lines
}

export { width as lineWidth }
