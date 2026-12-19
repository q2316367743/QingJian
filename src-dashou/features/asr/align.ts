import { formatChineseNumbers } from './numberFormat.ts'
import { AsrWord, samePinyin, spellingSimilarity } from './word.ts'

/** 对稿改了的一处；time 是原片里的时间（秒）。 */
export class ScriptFix {
  time: number
  from: string
  to: string

  constructor(time: number, from: string, to: string) {
    this.time = time
    this.from = from
    this.to = to
  }

  toString(): string {
    return `${this.from} → ${this.to}`
  }
}

export interface ScriptAlignment {
  words: AsrWord[]
  fixes: ScriptFix[]
  coverage: number
}

/** 稿子和视频对得上的最低比例；低于它就不改（多半是拿错了稿子）。 */
export const kScriptMinCoverage = 0.5

const CJK_CHAR = /^[\u3400-\u9fff]$/
const HARD = '。？！；?!;…'
const SOFT = '，、：,:—'
const LATIN_RUN = /[A-Za-z0-9]+(?:[.\-_+][A-Za-z0-9]+)*%?/y
const PARTICLE_CHARS = new Set(Array.from('啊呢吧呀嘛哦哈儿吗啦呗哎嗯'))

/** 口播稿原文 → 纯文字：去掉 Markdown 记号、SRT 序号和时间行、画面说明。 */
export function cleanScript(raw: string): string {
  const out: string[] = []
  for (let line of raw.replace(/\r/g, '').split('\n')) {
    line = line.trim()
    if (line === '') {
      out.push('')
      continue
    }
    if (/^\d+$/.test(line)) continue
    if (/^\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->/.test(line)) continue
    if (/^(---+|===+|```.*)$/.test(line)) continue
    line = line.replace(/^(#{1,6}|>|[-*+]|\d+[.、)])\s+/, '')
    line = line.replace(/\*\*|__|`/g, '')
    line = line.replace(/\[([^\]]*)\]\([^)]*\)/g, (_match, text: string) => text)
    line = line.replace(/【[^】]*】|（(?:画面|镜头|字幕|BGM|音效|停顿|动作)[^）]*）/g, '')
    if (line.trim() !== '') out.push(line.trim())
  }
  return out.join('\n').trim()
}

/** 一段文字切成词：一个汉字一个词，英文数字连着的算一个词；标点记在前一个词上。 */
export function scriptWordsOf(text: string): AsrWord[] {
  const out: AsrWord[] = []
  const mark = (punct: string, level: number): void => {
    if (out.length === 0) return
    const word = out[out.length - 1]!
    if (punct !== '' && !word.punct.includes(punct)) word.punct += punct
    word.breakAfter = Math.max(word.breakAfter, level)
  }
  let i = 0
  while (i < text.length) {
    LATIN_RUN.lastIndex = i
    const match = LATIN_RUN.exec(text)
    if (match !== null) {
      out.push(new AsrWord(match[0], out.length, out.length))
      i = LATIN_RUN.lastIndex
      continue
    }
    const char = text[i]!
    if (CJK_CHAR.test(char)) {
      out.push(new AsrWord(char, out.length, out.length))
    } else if (char === '\n') {
      mark('', 2)
    } else if (HARD.includes(char)) {
      mark(char, 2)
    } else if (SOFT.includes(char)) {
      mark(char, 1)
    }
    i += 1
  }
  return out
}

interface Unit {
  key: string
  from: number
  to: number
  latin: boolean
}

type OpKind = 'equal' | 'change' | 'asrOnly' | 'scriptOnly'

interface Op {
  kind: OpKind
  a: number
  b: number
}

const fromScript = new Set<AsrWord>()

function takePunct(word: AsrWord, script: AsrWord, next: AsrWord | null = null): void {
  if (script.breakAfter > 0) {
    const pause = word.punct === '' ? word.breakAfter : 0
    word.punct = script.punct
    word.breakAfter = Math.max(pause, script.breakAfter)
    fromScript.add(word)
    return
  }
  if (next === null || word.breakAfter === 0) return
  const paused = next.start - word.start >= 0.8
  word.punct = ''
  word.breakAfter = paused ? 1 : 0
}

/** 把稿子上的几个词放到识别结果的这段时间里：按字数分时间，末尾的标点和断开沿用识别结果的。 */
export function retimeWords(script: AsrWord[], asr: AsrWord[]): AsrWord[] {
  if (script.length === 0 || asr.length === 0) return []
  const start = asr[0]!.start
  const end = asr[asr.length - 1]!.end
  const total = script.reduce((sum, word) => sum + word.text.length, 0) || 1
  const out: AsrWord[] = []
  let done = 0
  for (const word of script) {
    const begin = start + ((end - start) * done) / total
    done += word.text.length
    out.push(new AsrWord(word.text, begin, start + ((end - start) * done) / total))
  }
  const last = out[out.length - 1]!
  last.punct = asr[asr.length - 1]!.punct
  last.breakAfter = asr[asr.length - 1]!.breakAfter
  return out
}

function joined(ws: AsrWord[]): string {
  let out = ''
  for (let i = 0; i < ws.length; i++) {
    const word = ws[i]!
    if (i > 0 && (word.isLatin || ws[i - 1]!.isLatin)) out += ' '
    out += word.text
  }
  return out
}

function toUnits(words: AsrWord[]): Unit[] {
  const out: Unit[] = []
  let i = 0
  while (i < words.length) {
    if (!words[i]!.isLatin) {
      out.push({ key: words[i]!.text, from: i, to: i + 1, latin: false })
      i += 1
      continue
    }
    let j = i + 1
    while (j < words.length && words[j]!.isLatin && words[j - 1]!.breakAfter === 0) j += 1
    const key = words
      .slice(i, j)
      .map((word) => word.text.toLowerCase().replace(/[^a-z0-9.%]/g, ''))
      .join('')
    out.push({ key, from: i, to: j, latin: true })
    i = j
  }
  return out
}

function equalRun(ops: Op[], from: number, step: number): number {
  let count = 0
  for (let k = from; k >= 0 && k < ops.length && ops[k]!.kind === 'equal'; k += step) count += 1
  return count
}

function subCost(x: Unit, y: Unit): number {
  if (x.key === y.key) return 0
  if (x.latin || y.latin) return x.latin && y.latin && spellingSimilarity(x.key, y.key) >= 0.6 ? 1 : 3
  return samePinyin(x.key, y.key) ? 1 : 3
}

function alignGap(a: Unit[], b: Unit[], a0: number, a1: number, b0: number, b1: number): Op[] {
  const n = a1 - a0
  const m = b1 - b0
  if (n === 0 || m === 0 || n * m > 4_000_000) {
    const ops: Op[] = []
    for (let i = a0; i < a1; i++) ops.push({ kind: 'asrOnly', a: i, b: -1 })
    for (let j = b0; j < b1; j++) ops.push({ kind: 'scriptOnly', a: -1, b: j })
    return ops
  }
  const w = m + 1
  const cost = new Int32Array((n + 1) * w)
  for (let j = 1; j <= m; j++) cost[j] = j * 2
  for (let i = 1; i <= n; i++) {
    cost[i * w] = i * 2
    const ua = a[a0 + i - 1]!
    for (let j = 1; j <= m; j++) {
      const ub = b[b0 + j - 1]!
      const sub = cost[(i - 1) * w + j - 1]! + subCost(ua, ub)
      const del = cost[(i - 1) * w + j]! + 2
      const ins = cost[i * w + j - 1]! + 2
      cost[i * w + j] = Math.min(sub, del, ins)
    }
  }
  const reversed: Op[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const c = subCost(a[a0 + i - 1]!, b[b0 + j - 1]!)
      if (cost[i * w + j] === cost[(i - 1) * w + j - 1]! + c) {
        reversed.push({
          kind: c === 0 ? 'equal' : 'change',
          a: a0 + i - 1,
          b: b0 + j - 1
        })
        i -= 1
        j -= 1
        continue
      }
    }
    if (i > 0 && cost[i * w + j] === cost[(i - 1) * w + j]! + 2) {
      reversed.push({ kind: 'asrOnly', a: a0 + i - 1, b: -1 })
      i -= 1
    } else {
      reversed.push({ kind: 'scriptOnly', a: -1, b: b0 + j - 1 })
      j -= 1
    }
  }
  return reversed.reverse()
}

function align(a: Unit[], b: Unit[]): Op[] {
  const n = 4
  const grams = (units: Unit[]): Map<string, number> => {
    const seen = new Map<string, number>()
    for (let i = 0; i + n <= units.length; i++) {
      const g = Array.from({ length: n }, (_, k) => units[i + k]!.key).join('\u0001')
      seen.set(g, seen.has(g) ? -1 : i)
    }
    return seen
  }
  const ga = grams(a)
  const gb = grams(b)
  const pairs: [number, number][] = []
  for (const [key, value] of ga) {
    const j = gb.get(key)
    if (value >= 0 && j !== undefined && j >= 0) pairs.push([value, j])
  }
  pairs.sort((x, y) => x[0] - y[0])
  const best = new Int32Array(pairs.length).fill(1)
  const prev = new Int32Array(pairs.length).fill(-1)
  let end = -1
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i]!
    for (let k = Math.max(0, i - 400); k < i; k++) {
      if (pairs[k]![1] < pair[1] && best[k]! + 1 > best[i]!) {
        best[i] = best[k]! + 1
        prev[i] = k
      }
    }
    if (end < 0 || best[i]! > best[end]!) end = i
  }
  const anchors: [number, number][] = []
  for (let k = end; k >= 0; k = prev[k]!) anchors.push(pairs[k]!)
  const ops: Op[] = []
  let ia = 0
  let ib = 0
  for (const [pa, pb] of anchors.reverse()) {
    if (pa < ia || pb < ib) continue
    ops.push(...alignGap(a, b, ia, pa, ib, pb))
    for (let k = 0; k < n; k++) ops.push({ kind: 'equal', a: pa + k, b: pb + k })
    ia = pa + n
    ib = pb + n
  }
  ops.push(...alignGap(a, b, ia, a.length, ib, b.length))
  return ops
}

function termFix(asr: Unit[], script: Unit[]): boolean {
  if (script.filter((u) => u.latin).length !== 1 || script.length > 3 || asr.length > 8) return false
  const term = script.find((u) => u.latin)!.key
  if (/^[0-9.%]+$/.test(term)) return false
  const heard = asr.filter((u) => u.latin).map((u) => u.key).join('')
  if (heard !== '') return spellingSimilarity(heard, term) >= 0.6
  return false
}

/** 拿口播稿和识别结果逐字对齐，只改明显是识别错了的地方；时间不动。 */
export function alignScript(words: AsrWord[], script: string): ScriptAlignment {
  const scriptWords = formatChineseNumbers(scriptWordsOf(cleanScript(script)))
  if (words.length === 0 || scriptWords.length === 0) return { words, fixes: [], coverage: 0 }
  fromScript.clear()
  const a = toUnits(words)
  const b = toUnits(scriptWords)
  const ops = align(a, b)
  const equal = ops.filter((op) => op.kind === 'equal').length
  const coverage = equal / a.length
  if (coverage < kScriptMinCoverage) return { words, fixes: [], coverage }

  const out: AsrWord[] = []
  const fixes: ScriptFix[] = []
  const keep = (unit: Unit): void => {
    out.push(...words.slice(unit.from, unit.to))
  }

  let i = 0
  while (i < ops.length) {
    const op = ops[i]!
    if (op.kind === 'equal') {
      const ua = a[op.a]!
      const ub = b[op.b]!
      const src = words.slice(ua.from, ua.to)
      const dst = scriptWords.slice(ub.from, ub.to)
      if (ua.latin && joined(src) !== joined(dst)) {
        out.push(...retimeWords(dst, src))
        fixes.push(new ScriptFix(src[0]!.start, joined(src), joined(dst)))
      } else {
        keep(ua)
      }
      const contiguous = i + 1 < ops.length && ops[i + 1]!.kind === 'equal' && ua.to < words.length
      takePunct(out[out.length - 1]!, scriptWords[ub.to - 1]!, contiguous ? words[ua.to]! : null)
      i += 1
      continue
    }
    let j = i
    while (j < ops.length && ops[j]!.kind !== 'equal') j += 1
    const hunk = ops.slice(i, j)
    const before = equalRun(ops, i - 1, -1)
    const after = equalRun(ops, j, 1)
    const anchored = (before >= 2 && after >= 2) || before + after >= 4
    const ha = hunk.filter((o) => o.a >= 0).map((o) => a[o.a]!)
    const hb = hunk.filter((o) => o.b >= 0).map((o) => b[o.b]!)
    if (anchored && ha.length > 0 && hb.length > 0 && termFix(ha, hb)) {
      const src = words.slice(ha[0]!.from, ha[ha.length - 1]!.to)
      const dst = scriptWords.slice(hb[0]!.from, hb[hb.length - 1]!.to)
      out.push(...retimeWords(dst, src))
      takePunct(out[out.length - 1]!, dst[dst.length - 1]!)
      fixes.push(new ScriptFix(src[0]!.start, joined(src), joined(dst)))
    } else {
      for (const o of hunk) {
        if (o.a < 0) continue
        const ua = a[o.a]!
        if (
          o.b >= 0 && anchored && !ua.latin && !b[o.b]!.latin &&
          samePinyin(ua.key, b[o.b]!.key)
        ) {
          const w = words[ua.from]!
          const s = scriptWords[b[o.b]!.from]!
          out.push(new AsrWord(s.text, w.start, w.end, { punct: w.punct, breakAfter: w.breakAfter }))
          takePunct(out[out.length - 1]!, s)
          fixes.push(new ScriptFix(w.start, w.text, s.text))
          continue
        }
        keep(ua)
        if (o.b < 0 && out.length >= 2 && PARTICLE_CHARS.has(out[out.length - 1]!.text)) {
          const prev = out[out.length - 2]!
          const w = out[out.length - 1]!
          if (fromScript.has(prev)) {
            if (prev.breakAfter >= w.breakAfter) w.punct = prev.punct
            w.breakAfter = Math.max(w.breakAfter, prev.breakAfter)
            prev.punct = ''
            prev.breakAfter = 0
            fromScript.add(w)
          }
        }
      }
    }
    i = j
  }
  return { words: out, fixes, coverage }
}
