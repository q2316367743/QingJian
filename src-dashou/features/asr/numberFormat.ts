import { AsrWord } from './word.ts'

const DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9
}
const UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }
const BIG_UNITS: Record<string, number> = { 万: 10000, 亿: 100000000 }

const MEASURES = new Set(Array.from(
  '个条位款种次遍张页篇本部集期段句行字秒分小天日周月年岁倍元块台件套家名号帧层步章节轮场首项题颗份组批届代级度点米斤克寸万亿成折辆只支把根间座道门关幅'
))

const DECIMAL_UNITS = new Set(['倍', '万', '亿', '秒', '米', '元', '块', '分', '公', '%'])

function isNumeral(text: string): boolean {
  return DIGITS[text] !== undefined || UNITS[text] !== undefined || BIG_UNITS[text] !== undefined
}

function run(ws: AsrWord[], from: number): AsrWord[] {
  const out: AsrWord[] = []
  for (let k = from; k < ws.length && isNumeral(ws[k]!.text); k++) out.push(ws[k]!)
  return out
}

function isApprox(text: string): boolean {
  for (let k = 0; k + 1 < text.length; k++) {
    const a = text[k]!
    const b = text[k + 1]!
    if (
      DIGITS[a] !== undefined && DIGITS[b] !== undefined &&
      a !== '零' && b !== '零' && a !== '〇' && b !== '〇'
    ) return true
  }
  return false
}

function parseNumber(input: string): number | null {
  if (input.length === 0) return null
  let total = 0
  let section = 0
  let digit: number | null = null
  let lastUnit = 100000
  let lastBig = 1000000000
  for (let k = 0; k < input.length; k++) {
    const char = input[k]!
    const d = DIGITS[char]
    if (d !== undefined) {
      if (digit !== null && d !== 0 && digit !== 0) return null
      digit = d
      continue
    }
    const unit = UNITS[char]
    if (unit !== undefined) {
      if (unit >= lastUnit) return null
      if (digit === null) {
        if (char !== '十' || !(k === 0 || BIG_UNITS[input[k - 1]!] !== undefined)) return null
        digit = 1
      }
      section += digit * unit
      digit = null
      lastUnit = unit
      continue
    }
    const big = BIG_UNITS[char]
    if (big !== undefined) {
      if (big >= lastBig) return null
      section += digit ?? 0
      if (section === 0) return null
      total += section * big
      section = 0
      digit = null
      lastUnit = 100000
      lastBig = big
      continue
    }
    return null
  }
  section += digit ?? 0
  return total + section
}

interface NumberMatch {
  end: number
  text: string
}

function matchNumber(ws: AsrWord[], i: number): NumberMatch | null {
  const at = (k: number): string => (k >= 0 && k < ws.length ? ws[k]!.text : '')
  if (at(i) === '百' && at(i + 1) === '分' && at(i + 2) === '之') {
    const r = run(ws, i + 3)
    if (r.length > 0) {
      const v = parseNumber(r.map((w) => w.text).join(''))
      if (v !== null) return { end: i + 3 + r.length, text: `${v}%` }
    }
    return null
  }
  if (!isNumeral(at(i))) return null
  if (isNumeral(at(i - 1))) return null

  const r = run(ws, i)
  const s = r.map((w) => w.text).join('')
  const end = i + r.length
  const next = at(end)
  const prev = at(i - 1)

  if (next === '点' && isNumeral(at(end + 1))) {
    const frac = run(ws, end + 1)
    const fracText = frac.map((w) => w.text).join('')
    const after = at(end + 1 + frac.length)
    const prevLatin = i > 0 && ws[i - 1]!.isLatin
    const intPart = parseNumber(s)
    const fracValid = Array.from(fracText).every((char) => DIGITS[char] !== undefined && char !== '两')
    if (intPart !== null && fracValid && (prevLatin || DECIMAL_UNITS.has(after))) {
      const f = Array.from(fracText).map((char) => DIGITS[char]).join('')
      return { end: end + 1 + frac.length, text: `${intPart}.${f}` }
    }
    return null
  }

  if (s === '十' && next === '分' && at(end + 1) !== '钟') return null
  if (s.startsWith('千万') || s.startsWith('万') || s === '亿') return null
  if (next === '几' || next === '来' || next === '余' || next === '多') return null
  const allDigits = Array.from(s).every((char) => DIGITS[char] !== undefined)
  if (allDigits && s.length >= 4 && !s.includes('两')) {
    return { end, text: Array.from(s).map((char) => DIGITS[char]).join('') }
  }
  if (isApprox(s)) return null
  if (allDigits) {
    if (s.length > 1) return null
    if (s === '一' || s === '两' || s === '零' || s === '〇') return null
    if (prev === '第' || !MEASURES.has(next)) return null
    return { end, text: String(DIGITS[s]) }
  }

  const v = parseNumber(s)
  if (v === null) return null
  if (s === '十' && !MEASURES.has(next)) return null
  for (const [key, value] of Object.entries(BIG_UNITS)) {
    if (s.endsWith(key) && s.length > 1) {
      const head = parseNumber(s.slice(0, s.length - 1))
      if (head !== null && v === head * value) return { end, text: `${head}${key}` }
    }
  }
  if (prev === '第' || MEASURES.has(next) || v >= 10) return { end, text: String(v) }
  return null
}

/** 识别结果里的汉字数字 → 阿拉伯数字，只转明确是数量的写法；成语、约数保留汉字。 */
export function formatChineseNumbers(words: AsrWord[]): AsrWord[] {
  const out: AsrWord[] = []
  let i = 0
  while (i < words.length) {
    const m = matchNumber(words, i)
    if (m === null) {
      out.push(words[i]!)
      i += 1
      continue
    }
    const first = words[i]!
    const last = words[m.end - 1]!
    out.push(new AsrWord(m.text, first.start, last.end, {
      punct: last.punct, breakAfter: last.breakAfter
    }))
    i = m.end
  }
  return out
}
