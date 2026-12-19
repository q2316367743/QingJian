import { AsrWord, isLatinText } from './word.ts'
import { retimeWords, scriptWordsOf, ScriptFix } from './align.ts'

export interface WordTable {
  corrections: Record<string, string>
  terms: string[]
}

export interface CorrectionResult {
  words: AsrWord[]
  fixes: ScriptFix[]
}

const ARROW = /\s*(?:=>|->|＝|=|→)\s*/
const LIST_SEP = /[、,，|/]/
const KEEP = /[\u3400-\u9fffA-Za-z0-9]/

/** 比较用：去掉空格和标点，英文不分大小写。 */
export function wordTableKey(text: string): string {
  let out = ''
  for (const char of text) if (KEEP.test(char)) out += char
  return out.toLowerCase()
}

/**
 * 常用词表：一行一条 `识别错写法=正确写法`，多种错法用顿号/逗号/竖线隔开；
 * 只写一个词表示“常说的词”，不做替换，只在 AI 校对时告诉模型。
 */
export function parseWordTable(text: string): WordTable {
  const corrections: Record<string, string> = {}
  const terms = new Set<string>()
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const parts = line.split(ARROW)
    if (parts.length === 1) {
      for (const term of line.split(LIST_SEP)) {
        const value = term.trim()
        if (value !== '') terms.add(value)
      }
      continue
    }
    const right = parts[parts.length - 1]!.trim()
    if (right === '' || parts[0]!.trim() === '') continue
    terms.add(right)
    for (const wrongRaw of parts[0]!.split(LIST_SEP)) {
      const wrong = wrongRaw.trim()
      if (wordTableKey(wrong).length < 2 || wrong === right) continue
      corrections[wrong] = right
    }
  }
  return { corrections, terms: [...terms] }
}

/** 按纠正表替换识别出的词；只在完整的词上替换，长写法优先，替换后的字平分原时间。 */
export function applyCorrections(words: AsrWord[], corrections: Record<string, string>): CorrectionResult {
  const rules = Object.entries(corrections)
    .map(([wrong, right]): [string, string] => [wordTableKey(wrong), right])
    .filter(([key]) => key.length >= 2)
    .sort((a, b) => b[0].length - a[0].length)
  if (rules.length === 0 || words.length === 0) return { words, fixes: [] }

  const keys = words.map((word) => wordTableKey(word.text))
  const out: AsrWord[] = []
  const fixes: ScriptFix[] = []
  let i = 0
  while (i < words.length) {
    let matched = false
    for (const [wrong, right] of rules) {
      let j = i
      let at = 0
      while (j < words.length && at < wrong.length && keys[j]!.length > 0 && wrong.startsWith(keys[j]!, at)) {
        at += keys[j]!.length
        j += 1
      }
      if (at !== wrong.length) continue
      const src = words.slice(i, j)
      if (src.slice(0, -1).some((word) => word.punct !== '' || word.breakAfter > 0)) continue
      const fresh = scriptWordsOf(right)
      if (fresh.length === 0) continue
      const from = src.map((word) => word.text).join(src.some((word) => isLatinText(word.text)) ? ' ' : '')
      if (fresh.map((word) => word.text).join('') !== src.map((word) => word.text).join('')) {
        fixes.push(new ScriptFix(src[0]!.start, from, right))
      }
      out.push(...retimeWords(fresh, src))
      i = j
      matched = true
      break
    }
    if (!matched) out.push(words[i++]!)
  }
  return { words: out, fixes }
}
