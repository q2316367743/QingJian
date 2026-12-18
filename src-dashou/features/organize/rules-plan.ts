import { basename, extname, join } from 'node:path'
import { TIDY_KINDS, tidyKindLabel, type TidyKind, type TidyReviewState } from '../../contracts/organize.ts'
import {
  TIDY_TRASH_FOLDER,
  tidyAlike,
  tidyCleanFolder,
  tidyCustomTitle,
  tidyDefaultFolder,
  tidyExtOf,
  tidyKindByLabel,
  tidyKindOf,
  tidySame,
  tidyStem,
  tidyTitle,
  tidyTwo,
  tidyWhen,
  type TidyBatch,
  type TidyFile
} from './rules.ts'

export interface TidyPair {
  key: string
  a: TidyFile
  b: TidyFile
  distance: number | null
  why: string | null
  keepPath: string | null
}

export interface TidyDup {
  file: TidyFile
  same: TidyFile
}

export function tidyPairKey(a: TidyFile, b: TidyFile): string {
  return `${a.path}\u0000${b.path}`
}

export interface TidyPlan {
  batch: TidyBatch
  folder: string
  folderFromAi: boolean
  dups: TidyDup[]
  pairs: TidyPair[]
  notes: string[]
  kindFixes: Record<string, TidyKind>
  titleOverrides: Record<string, string>
  review: TidyReviewState
  reviewMessage: string
}

export function tidyKindInPlan(plan: TidyPlan, f: TidyFile): TidyKind {
  return plan.kindFixes[f.path] ?? tidyKindOf(f)
}

export function tidyPairDrop(pair: TidyPair): TidyFile | null {
  if (pair.keepPath === pair.a.path) return pair.b
  if (pair.keepPath === pair.b.path) return pair.a
  return null
}

/** 要进待删的：一模一样的，加上很像里没留的。 */
export function tidyTrashed(plan: TidyPlan): TidyFile[] {
  const out: TidyFile[] = plan.dups.map((dup) => dup.file)
  for (const pair of plan.pairs) {
    const drop = tidyPairDrop(pair)
    if (drop !== null) out.push(drop)
  }
  return out
}

/** 理进文件夹的（按拍摄时间排）。 */
export function tidyKept(plan: TidyPlan): TidyFile[] {
  const gone = new Set(tidyTrashed(plan).map((f) => f.path))
  return plan.batch.files.filter((f) => !gone.has(f.path)).sort((a, b) => tidyWhen(a) - tidyWhen(b))
}

/** 新名字：类型 + 序号 + 原标题里有意思的字（或手改标题）；序号按类型各自从 01。 */
export function tidyPlanNames(plan: TidyPlan): Record<string, string> {
  const seq = new Map<TidyKind, number>()
  const out: Record<string, string> = {}
  for (const f of tidyKept(plan)) {
    const kind = tidyKindInPlan(plan, f)
    const n = (seq.get(kind) ?? 0) + 1
    seq.set(kind, n)
    const custom = plan.titleOverrides[f.path]
    const title = custom !== undefined && custom.trim() !== '' ? tidyCustomTitle(custom) : tidyTitle(basename(f.path))
    out[f.path] = `${tidyKindLabel(kind)} ${tidyTwo(n)}${title === '' ? '' : ` ${title}`}${tidyExtOf(f.path)}`
  }
  return out
}

/** 这一批里每种几个（用改过的类型）。 */
export function tidyPlanCounts(plan: TidyPlan): Map<TidyKind, number> {
  const counts = new Map<TidyKind, number>()
  for (const f of plan.batch.files) {
    const kind = tidyKindInPlan(plan, f)
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  const out = new Map<TidyKind, number>()
  for (const k of TIDY_KINDS) if (counts.has(k.id)) out.set(k.id, counts.get(k.id) ?? 0)
  return out
}

/** 名字像存了第二份的：“IMG_4001 2.JPG”“视频 (1).mp4”“截图 副本.png”“a copy.mov”。 */
function looksCopy(name: string): boolean {
  return /(\s\d{1,2}|\s?\(\d+\)|\s?副本\d*|\scopy(\s\d+)?)$/i.test(tidyStem(name))
}

/** 定出一批的方案：一模一样进待删，很像的配成对。others 是扫到的所有文件（含子文件夹里的）。 */
export function tidyPlan(batch: TidyBatch, others: Iterable<TidyFile>): TidyPlan {
  const otherList = [...others]
  const dups: TidyDup[] = []
  const gone = new Set<string>()
  const files = [...batch.files].sort((a, b) => a.added - b.added)
  const inBatch = new Set(files.map((f) => f.path))
  for (const f of files) {
    const same = otherList.find((o) => !inBatch.has(o.path) && tidySame(f, o))
    if (same !== undefined) {
      dups.push({ file: f, same })
      gone.add(f.path)
    }
  }
  const order = [...files].sort((a, b) => {
    const c = (looksCopy(a.path) ? 1 : 0) - (looksCopy(b.path) ? 1 : 0)
    return c !== 0 ? c : a.added - b.added
  })
  for (let i = 0; i < order.length; i += 1) {
    const left = order[i]
    if (left === undefined || gone.has(left.path)) continue
    for (let j = i + 1; j < order.length; j += 1) {
      const right = order[j]
      if (right === undefined || gone.has(right.path)) continue
      if (tidySame(left, right)) {
        dups.push({ file: right, same: left })
        gone.add(right.path)
      }
    }
  }
  const pairs: TidyPair[] = []
  const paired = new Set<string>()
  const remaining = files.filter((f) => !gone.has(f.path))
  const candidates: Array<{ d: number; a: TidyFile; b: TidyFile }> = []
  for (let i = 0; i < remaining.length; i += 1) {
    const a = remaining[i]
    if (a === undefined) continue
    for (let j = i + 1; j < remaining.length; j += 1) {
      const b = remaining[j]
      if (b === undefined) continue
      const d = tidyAlike(a, b)
      if (d !== null) candidates.push({ d, a, b })
    }
  }
  candidates.sort((x, y) => x.d - y.d)
  for (const candidate of candidates) {
    if (paired.has(candidate.a.path) || paired.has(candidate.b.path)) continue
    paired.add(candidate.a.path)
    paired.add(candidate.b.path)
    pairs.push({
      key: tidyPairKey(candidate.a, candidate.b),
      a: candidate.a,
      b: candidate.b,
      distance: candidate.d,
      why: null,
      keepPath: null
    })
  }
  return {
    batch,
    folder: tidyDefaultFolder(batch),
    folderFromAi: false,
    dups,
    pairs,
    notes: [],
    kindFixes: {},
    titleOverrides: {},
    review: 'none',
    reviewMessage: ''
  }
}

export interface TidyMove {
  from: string
  to: string
}

/** dir 里给 name 找个没人用的位置：被占了就在后面加“ 2”“ 3”。 */
export function tidyFreePath(dir: string, name: string, taken: (path: string) => boolean): string {
  const stem = tidyStem(name)
  const ext = extname(name)
  for (let n = 1; ; n += 1) {
    const candidate = join(dir, n === 1 ? name : `${stem} ${n}${ext}`)
    if (!taken(candidate)) return candidate
  }
}

/** 算出要挪哪些文件：理进 folder（默认 dest/<方案文件夹名>），待删的进 dest/待删。重名大小写不敏感加“ 2”。 */
export function tidyMoves(
  plan: TidyPlan,
  dest: string,
  options: { exists: (path: string) => boolean; folder?: string }
): TidyMove[] {
  const taken = new Set<string>()
  const free = (dir: string, name: string): string => {
    const candidate = tidyFreePath(dir, name, (c) => taken.has(c.toLowerCase()) || options.exists(c))
    taken.add(candidate.toLowerCase())
    return candidate
  }
  const clean = tidyCleanFolder(plan.folder)
  const folder = options.folder ?? join(dest, clean === '' ? tidyDefaultFolder(plan.batch) : clean)
  const names = tidyPlanNames(plan)
  const moves: TidyMove[] = []
  for (const f of tidyKept(plan)) {
    const name = names[f.path]
    if (name !== undefined) moves.push({ from: f.path, to: free(folder, name) })
  }
  const trashDir = join(dest, TIDY_TRASH_FOLDER)
  for (const f of tidyTrashed(plan)) {
    moves.push({ from: f.path, to: free(trashDir, basename(f.path)) })
  }
  return moves
}

export function tidyClock(seconds: number): string {
  if (!(seconds > 0)) return ''
  return `${Math.floor(seconds / 60)}:${tidyTwo(Math.round(seconds) % 60)}`
}

/** 给大模型复核的文字摘要：只发文件名、类型、时长、尺寸、说话占比、配对，不发图片、不传原文件。 */
export function tidyReviewPrompt(plan: TidyPlan): { system: string; user: string } {
  const b = plan.batch
  const t = (ms: number): string => {
    const d = new Date(ms)
    return `${tidyTwo(d.getMonth() + 1)}-${tidyTwo(d.getDate())} ${tidyTwo(d.getHours())}:${tidyTwo(d.getMinutes())}`
  }
  const lines = b.files.map((f) => {
    const size = f.width !== null ? ` ${f.width}x${f.height}` : ''
    const speech = f.speech !== null ? ` | 说话占比 ${Math.round(f.speech * 100)}%` : ''
    const cam = f.camera !== null ? ` | ${f.camera}` : ''
    return `- ${basename(f.path)} | ${tidyKindLabel(tidyKindOf(f))} | ${f.media}${f.duration > 0 ? ` ${tidyClock(f.duration)}` : ''}${size}${speech} | 拍摄 ${t(tidyWhen(f))}${cam}`
  })
  const pairs = plan.pairs.map((pr) => `- ${basename(pr.a.path)} 和 ${basename(pr.b.path)}`)
  const dups = plan.dups.map((d) => `- ${basename(d.file.path)}（和 ${basename(d.same.path)} 一模一样）`)
  const system =
    '你在帮一位自媒体创作者整理刚传到电脑上的一批素材。本地脚本已经认出了类型、找出了重复，你只做复核，回答必须是一个 JSON 对象，不要别的文字。'
  const user =
    `这一批是 ${t(b.start)} 到 ${t(b.end)} 传到「${basename(b.root)}」的 ${b.files.length} 个文件：\n` +
    `${lines.join('\n')}\n` +
    `${pairs.length === 0 ? '' : `\n脚本觉得很像、要用户挑留哪个的：\n${pairs.join('\n')}\n`}` +
    `${dups.length === 0 ? '' : `\n脚本认定一模一样、要进待删的：\n${dups.join('\n')}\n`}` +
    `\n类型只能是：${TIDY_KINDS.map((k) => k.label).join('、')}。口播是原始录的人说话视频，成片是剪好导出的。\n` +
    `\n请回 JSON：\n` +
    `{\n` +
    `  "folder": "给这一批起的文件夹名，6～14 个字，说清是什么内容（看文件名猜；看不出就用“几月几日 + 类型”，不要编）",\n` +
    `  "notes": ["最多 2 句、每句 30 字以内，只写真正有用的发现，例如“口播和后面的截图、录屏是一套”；没有就空数组"],\n` +
    `  "pairs": [{"a": "文件名", "b": "文件名", "keep": "留哪个的文件名", "why": "20 字以内的理由"}],\n` +
    `  "kinds": [{"file": "文件名", "kind": "改成的类型", "why": "理由"}]\n` +
    `}\n` +
    `pairs 写两种：脚本挑出的很像的，看文件名、时长说一句留哪个更好；脚本漏掉的、明显是同一段录了两遍或同一张改了两版的（例如名字只差一个“2”、时长接近）。没有就空数组。\n` +
    `kinds 只写脚本明显认错的，没有就空数组。`
  return { system, user }
}

export interface TidyAdvice {
  folder: string | null
  notes: string[]
  pairs: Array<[string, string, string | null, string]>
  kinds: Record<string, TidyKind>
}

function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) out[key] = item
  return out
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** 解析 AI 的回答（容忍前后多了字、包了 ```json）。解析不了返回 null。 */
export function parseTidyAdvice(text: string): TidyAdvice | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
  const json = recordOf(parsed)
  if (json === null) return null
  const pairs: TidyAdvice['pairs'] = []
  const rawPairs = Array.isArray(json.pairs) ? json.pairs : []
  for (const item of rawPairs) {
    const e = recordOf(item)
    if (e === null) continue
    const a = textOf(e.a)
    const b = textOf(e.b)
    if (a === null || b === null || a === b) continue
    pairs.push([a, b, textOf(e.keep), textOf(e.why) ?? ''])
  }
  const kinds: Record<string, TidyKind> = {}
  const rawKinds = Array.isArray(json.kinds) ? json.kinds : []
  for (const item of rawKinds) {
    const e = recordOf(item)
    if (e === null) continue
    const file = textOf(e.file)
    const kind = tidyKindByLabel(textOf(e.kind) ?? '')
    if (file !== null && kind !== null) kinds[file] = kind
  }
  const notes: string[] = []
  const rawNotes = Array.isArray(json.notes) ? json.notes : []
  for (const item of rawNotes) {
    const note = textOf(item)
    if (note !== null) notes.push(note)
  }
  const folderText = textOf(json.folder)
  return {
    folder: folderText === null ? null : tidyCleanFolder(folderText),
    notes: notes.slice(0, 2),
    pairs,
    kinds
  }
}

/** 把 AI 的建议放进方案：只改文件夹名、备注、补配对与分类，不改 keep。 */
export function tidyApplyAdvice(plan: TidyPlan, advice: TidyAdvice): void {
  const byName = new Map<string, TidyFile>()
  for (const f of plan.batch.files) byName.set(basename(f.path), f)
  const trashed = new Set(plan.dups.map((d) => d.file.path))
  if (advice.folder !== null && advice.folder !== '') {
    plan.folder = advice.folder
    plan.folderFromAi = true
  }
  plan.notes = [...advice.notes]
  const paired = new Set<string>()
  for (const pr of plan.pairs) {
    paired.add(pr.a.path)
    paired.add(pr.b.path)
  }
  const added: TidyPair[] = []
  for (const [a, b, keep, why] of advice.pairs) {
    const fa = byName.get(a)
    const fb = byName.get(b)
    if (fa === undefined || fb === undefined || fa.media !== fb.media) continue
    const existing = plan.pairs.find(
      (pr) =>
        (pr.a.path === fa.path && pr.b.path === fb.path) ||
        (pr.a.path === fb.path && pr.b.path === fa.path)
    )
    if (existing !== undefined) {
      if (why !== '') existing.why = why
      continue
    }
    if (paired.has(fa.path) || paired.has(fb.path) || trashed.has(fa.path) || trashed.has(fb.path)) continue
    paired.add(fa.path)
    paired.add(fb.path)
    const hint = keep === a ? `（AI 建议留 ${a}）` : keep === b ? `（AI 建议留 ${b}）` : ''
    const reason = `${why}${hint}`
    added.push({
      key: tidyPairKey(fa, fb),
      a: fa,
      b: fb,
      distance: null,
      why: reason === '' ? null : reason,
      keepPath: null
    })
  }
  plan.pairs = [...plan.pairs, ...added]
  const fixes: Record<string, TidyKind> = {}
  for (const [name, kind] of Object.entries(advice.kinds)) {
    const f = byName.get(name)
    if (f !== undefined) fixes[f.path] = kind
  }
  plan.kindFixes = fixes
}
