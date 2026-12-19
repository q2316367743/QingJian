import { retimeWords, scriptWordsOf } from './align.ts'
import type { Transcript, TranscriptLine, TranscriptWord } from './transcript.ts'
import { AsrWord } from './word.ts'

/** 模型提的一条改动：第 line 句里的 from 改成 to。 */
export interface ProofreadFix {
  line: number
  from: string
  to: string
  why: string
}

/** 一次最多交给模型多少句。 */
export const kProofreadBatchLines = 150

export interface ProofreadMessage {
  role: 'system' | 'user'
  content: string
}

export interface ProofreadApplied {
  line: number
  time: number
  from: string
  to: string
  why: string
  before: string
  after: string
  fix: ProofreadFix
}

export interface RejectedFix {
  fix: ProofreadFix
  reason: string
}

export interface ProofreadOutcome {
  transcript: Transcript
  applied: ProofreadApplied[]
  rejected: RejectedFix[]
}

const SYSTEM_PROMPT = `你是中文口播视频的字幕校对。下面是语音识别出来的逐句字幕，每句前面有编号。请找出识别错的字，交回改动清单。

必须遵守：
1. 说了什么以声音为准。你只改“语音识别听错了”的地方：同音或近音的错字（“店脑板”应为“电脑版”、“他”应为“它”、“的/得/地”）、被拆开或写错的英文和产品名（“deep sike”应为“DeepSeek”、“a i”应为“AI”）、被识别成汉字的专有名词。
2. 不润色、不改写、不改成书面语。口语、重复、语气词（啊、呢、吧、儿）、不通顺但确实这么说的话，都原样保留。
3. 不补没说的话，不删说了的话。改动前后读起来的音节数应当一样（英文和产品名除外）。
4. 数字不改。不要把汉字数字换成阿拉伯数字，也不要反过来。
5. 不加、不删、不换标点和空格，不调整断句。
6. 拿不准的不改。宁可漏掉，也不要把对的改错。
7. 有口播稿时：稿子只用来确认哪个字是对的。说的和稿子不一样（临场改了说法）时，以说的为准，不要按稿子改。
8. 有“常用词”时：这些是这位作者常说的专有名词，字幕里读音相近的写法多半是它们识别错了。

只回 JSON，不要解释，格式：
{"fixes": [{"line": 12, "from": "店脑板", "to": "电脑版", "why": "产品形态，同音"}]}
- line 是句子编号；from 必须是那一句里原样出现的一小段（尽量短，只包住要改的字）；to 是改成什么；why 用几个字说明依据。
- 没有要改的就回 {"fixes": []}。`

/** 交给模型的消息。lines 是这一批要校对的句子；script 是口播稿（选填）；terms 是常用词（选填）。 */
export function proofreadMessages(
  lines: TranscriptLine[],
  options: { script?: string | null; terms?: string[] } = {}
): ProofreadMessage[] {
  const parts: string[] = []
  const terms = options.terms ?? []
  if (terms.length > 0) {
    parts.push('【常用词】')
    parts.push(terms.join('、'))
    parts.push('')
  }
  if (options.script !== undefined && options.script !== null && options.script.trim() !== '') {
    parts.push('【口播稿】')
    parts.push(options.script.trim())
    parts.push('')
  }
  parts.push('【字幕】')
  for (const line of lines) parts.push(`[${line.no}] ${line.text}`)
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: parts.join('\n').trimEnd() }
  ]
}

function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) record[key] = entry
  return record
}

/** 解析模型的回答：取其中从第一个 `{` 到最后一个 `}` 的 JSON；格式不对抛出错误。 */
export function parseProofread(raw: string): ProofreadFix[] {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('模型没有按格式回答')
  let json: unknown
  try {
    json = JSON.parse(raw.slice(start, end + 1))
  } catch {
    throw new Error('模型没有按格式回答')
  }
  const root = recordOf(json)
  if (root === null) throw new Error('模型没有按格式回答')
  const fixesRaw = root.fixes
  if (!Array.isArray(fixesRaw)) throw new Error('模型没有按格式回答')
  const out: ProofreadFix[] = []
  for (const entry of fixesRaw) {
    const record = recordOf(entry)
    if (record === null) continue
    const line = lineNumberOf(record.line)
    const from = record.from
    const to = record.to
    if (line === null || typeof from !== 'string' || typeof to !== 'string') continue
    out.push({
      line,
      from: from.trim(),
      to: to.trim(),
      why: String(record.why ?? '').trim()
    })
  }
  return out
}

function lineNumberOf(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    const parsed = Number(value.trim())
    return Number.isSafeInteger(parsed) ? parsed : null
  }
  return null
}

const CJK_CHAR = /[\u3400-\u9fff]/
const DIGIT_CHAR = /[0-9]/
const LATIN_CHAR = /[A-Za-z]/
const COMPACT_KEEP = /[\u3400-\u9fffA-Za-z0-9.%]/

function compact(text: string): string {
  let out = ''
  for (const char of text) if (COMPACT_KEEP.test(char)) out += char
  return out
}

function cjkCount(text: string): number {
  let count = 0
  for (const char of text) if (CJK_CHAR.test(char)) count += 1
  return count
}

function digitString(text: string): string {
  let out = ''
  for (const char of text) if (DIGIT_CHAR.test(char)) out += char
  return out
}

function replaceFirstLiteral(text: string, from: string, to: string): string {
  const index = text.indexOf(from)
  if (index < 0) return text
  return text.slice(0, index) + to + text.slice(index + from.length)
}

/** 这条改动能不能用；不能用返回原因。 */
export function validateProofreadFix(fix: ProofreadFix, line: TranscriptLine | null, scriptCompact: string): string | null {
  if (line === null) return '没有这一句'
  if (fix.from === '' || fix.to === '') return '不能删字或凭空加字'
  if (!line.text.includes(fix.from)) return `这一句里没有“${fix.from}”`
  const from = compact(fix.from)
  const to = compact(fix.to)
  if (from === '' || to === '') return '只改了标点或空格'
  if (from === to) return '只改了标点或空格'
  if (cjkCount(fix.from) > 8 || fix.from.length > 24) return '改动太长，像是改写'
  const inScript = scriptCompact !== '' && scriptCompact.includes(to.toLowerCase())
  if (digitString(from) !== digitString(to) && !inScript) return '改了数字'
  const latin = LATIN_CHAR.test(from) || LATIN_CHAR.test(to)
  if (!latin) {
    const diff = Math.abs(cjkCount(from) - cjkCount(to))
    if (diff > (inScript ? 1 : 0)) return '字数变了，像是改写'
  } else if (to.length > 32) {
    return '改动太长，像是改写'
  }
  return null
}

interface WordReplacement {
  words: TranscriptWord[]
  time: number
}

function replaceWords(line: TranscriptLine, fix: ProofreadFix): WordReplacement | null {
  if (line.words.length === 0) return { words: [], time: line.start }
  const bounds: [number, number][] = []
  let whole = ''
  for (const word of line.words) {
    const text = compact(word.text)
    bounds.push([whole.length, whole.length + text.length])
    whole += text
  }
  const before = compact(line.text.slice(0, line.text.indexOf(fix.from)))
  const fromCompact = compact(fix.from)
  const at = whole.indexOf(fromCompact, before.length)
  if (at < 0) return null
  const end = at + fromCompact.length
  const first = bounds.findIndex((bound) => bound[0] === at)
  const last = bounds.findIndex((bound) => bound[1] === end)
  if (first < 0 || last < first) return null
  const old = line.words.slice(first, last + 1)
  const fresh = scriptWordsOf(fix.to)
  if (fresh.length === 0) return null
  let replaced: TranscriptWord[]
  if (fresh.length === old.length) {
    replaced = old.map((word, index) => ({ start: word.start, end: word.end, text: fresh[index]!.text }))
  } else {
    const source = old.map((word) => new AsrWord(word.text, word.start, word.end))
    replaced = retimeWords(fresh, source).map((word) => ({ start: word.start, end: word.end, text: word.text }))
  }
  return {
    words: [...line.words.slice(0, first), ...replaced, ...line.words.slice(last + 1)],
    time: old[0]!.start
  }
}

/** 把模型的改动用到逐字稿上：逐条检查，通过的才改；每个字的时间不动。 */
export function applyProofread(
  transcript: Transcript,
  fixes: ProofreadFix[],
  options: { script?: string | null } = {}
): ProofreadOutcome {
  const scriptCompact = options.script === undefined || options.script === null
    ? ''
    : compact(options.script).toLowerCase()
  const lines = [...transcript.lines]
  const applied: ProofreadApplied[] = []
  const rejected: RejectedFix[] = []
  for (const fix of fixes) {
    const index = fix.line - 1
    const line = index >= 0 && index < lines.length ? lines[index]! : null
    const problem = validateProofreadFix(fix, line, scriptCompact)
    if (problem !== null) {
      rejected.push({ fix, reason: problem })
      continue
    }
    const replacement = replaceWords(line!, fix)
    if (replacement === null) {
      rejected.push({ fix, reason: '改动没落在完整的字上' })
      continue
    }
    const before = line!.text
    const after = replaceFirstLiteral(line!.text, fix.from, fix.to)
    lines[index] = {
      no: line!.no,
      start: line!.start,
      end: line!.end,
      text: after,
      punctuated: null,
      words: replacement.words
    }
    applied.push({
      line: fix.line,
      time: replacement.time,
      from: fix.from,
      to: fix.to,
      why: fix.why,
      before,
      after,
      fix
    })
  }
  return { transcript: { lines, duration: transcript.duration }, applied, rejected }
}

export type ProofreadChat = (messages: ProofreadMessage[], signal?: AbortSignal) => Promise<string>

export interface AiProofreadOptions {
  script?: string | null
  terms?: string[]
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) throw new Error('已停止。')
}

/** 逐批把字幕交给模型校对；某一批两次都答不对时跳过，其余照常。联网失败、取消原样抛出。 */
export async function aiProofread(
  transcript: Transcript,
  chat: ProofreadChat,
  options: AiProofreadOptions = {}
): Promise<ProofreadFix[]> {
  const lines = transcript.lines
  const total = lines.length === 0 ? 0 : Math.ceil(lines.length / kProofreadBatchLines)
  const fixes: ProofreadFix[] = []
  for (let batch = 0; batch < total; batch++) {
    throwIfAborted(options.signal)
    options.onProgress?.(batch, total)
    const from = batch * kProofreadBatchLines
    const batchLines = lines.slice(from, Math.min(from + kProofreadBatchLines, lines.length))
    const messages = proofreadMessages(batchLines, { script: options.script, terms: options.terms })
    for (let attempt = 0; attempt < 2; attempt++) {
      throwIfAborted(options.signal)
      const answer = await chat(messages, options.signal)
      throwIfAborted(options.signal)
      try {
        fixes.push(...parseProofread(answer))
        break
      } catch {
        // 重问一次；还不对就跳过这一批
      }
    }
  }
  options.onProgress?.(total, total)
  return fixes
}

/** “校对记录.txt”的内容：按来源分段列出改了哪些字；什么都没改返回 null。 */
export function proofreadRecord(options: {
  wordFixes?: { time: number; from: string; to: string }[]
  scriptFixes?: { time: number; from: string; to: string }[]
  scriptName?: string | null
  aiFixes?: { time: number; from: string; to: string }[]
  aiModel?: string | null
}): string | null {
  const out: string[] = []
  const section = (title: string, fixes: { time: number; from: string; to: string }[]): void => {
    if (fixes.length === 0) return
    out.push(title, '')
    for (const fix of fixes) out.push(`${clock(fix.time)}  ${fix.from} → ${fix.to}`)
    out.push('')
  }
  const wordFixes = options.wordFixes ?? []
  const scriptFixes = options.scriptFixes ?? []
  const aiFixes = options.aiFixes ?? []
  section(`按常用词纠正表改了 ${wordFixes.length} 处：`, wordFixes)
  section(
    `按口播稿${options.scriptName == null ? '' : `《${options.scriptName}》`}改了 ${scriptFixes.length} 处识别错字（读音相同、或英文数字写法不同的地方；说的和稿子不一样的没有动）：`,
    scriptFixes
  )
  section(`AI 校对${options.aiModel == null ? '' : `（${options.aiModel}）`}改了 ${aiFixes.length} 处：`, aiFixes)
  return out.length === 0 ? null : out.join('\n')
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${two(h)}:${two(m)}:${two(s)}`
}
