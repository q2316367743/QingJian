import {
  REVIEW_WORD_LABELS,
  type ReviewCheck,
  type ReviewIssue,
  type ReviewItemView,
  type ReviewKind,
  type ReviewState,
  type ReviewWordHit
} from '../../../src-dashou/contracts/review'

/** 把异常转成给人看的一句话；core 已给结论时直接沿用。 */
export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

/** 去掉可能夹带的技术细节；没有可读结论时退回默认文案。 */
export function plainText(text: string, fallback: string): string {
  const value = typeof text === 'string' ? text.trim() : ''
  return value !== '' && /[\u3400-\u9fff]/.test(value) ? value : fallback
}

/** 时长写法：`5:05`、`1:02:03`。 */
export function reviewClock(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const two = (value: number): string => value.toString().padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`
}

/** 没查成的几项怎么说：“声音、结尾画面”。 */
export function reviewCheckNames(checks: readonly ReviewCheck[]): string {
  const head = checks.includes('head')
  const tail = checks.includes('tail')
  const names: string[] = []
  if (checks.includes('sound')) names.push('声音')
  if (head && tail) names.push('开头和结尾的画面')
  else if (head) names.push('开头的画面')
  else if (tail) names.push('结尾的画面')
  return names.join('、')
}

export function currentIssues(item: ReviewItemView): ReviewIssue[] {
  return item.after ?? item.issues
}

export interface ReviewIssueCounts {
  fix: number
  look: number
  info: number
  clean: boolean
}

export function issueCounts(issues: readonly ReviewIssue[]): ReviewIssueCounts {
  let fix = 0
  let look = 0
  let info = 0
  for (const issue of issues) {
    if (issue.level === 'fix') fix += 1
    else if (issue.level === 'look') look += 1
    else info += 1
  }
  return { fix, look, info, clean: fix === 0 && look === 0 }
}

export function reviewFixable(state: ReviewState): number {
  return state.items.reduce((sum, item) => sum + issueCounts(item.issues).fix, 0)
}

export function reviewFixCount(state: ReviewState): number {
  return state.items.reduce((sum, item) => sum + item.chosenKinds.length, 0)
}

export function reviewLookCount(state: ReviewState): number {
  return state.items.reduce((sum, item) => sum + issueCounts(currentIssues(item)).look, 0)
}

export function reviewDoneCount(state: ReviewState): number {
  return state.items.filter((item) => item.stage === 'done' || item.stage === 'failed').length
}

export function reviewMissingModel(state: ReviewState): boolean {
  return state.items.some((item) => item.words === 'noModel')
}

/** 标题旁边那句小字：“8 处能修 · 4 处要你看”。 */
export function reviewSummary(state: ReviewState, after = false): string {
  const failed = state.items.filter((item) => item.error !== '').length
  const parts: string[] = []
  if (after) {
    const clean = state.items.filter((item) => item.publishable).length
    const left = state.items.filter(
      (item) => !item.recheckMissing && issueCounts(currentIssues(item)).fix > 0
    ).length
    const look = state.items.filter(
      (item) => !item.recheckMissing && issueCounts(currentIssues(item)).look > 0
    ).length
    const unchecked = state.items.filter((item) => item.recheckMissing).length
    if (clean > 0) parts.push(`${clean} 条可以发`)
    if (left > 0) parts.push(`${left} 条还有没修的`)
    if (look > 0) parts.push(`${look} 条要你看`)
    if (unchecked > 0) parts.push(`${unchecked} 条修好了没复查`)
  } else {
    const fix = reviewFixable(state)
    const look = reviewLookCount(state)
    if (fix > 0) parts.push(`${fix} 处能修`)
    if (look > 0) parts.push(`${look} 处要你看`)
    if (state.items.length > 0 && state.items.every((item) => item.publishable)) parts.push('都可以发')
  }
  const deaf = state.items.filter((item) => item.words === 'failed').length
  const partial = state.items.filter(
    (item) => !item.recheckMissing && item.unchecked.length > 0
  ).length
  if (failed > 0) parts.push(`${failed} 条读不了`)
  if (partial > 0) parts.push(`${partial} 条没查全`)
  if (reviewMissingModel(state)) parts.push('口播没查')
  if (deaf > 0) parts.push(`${deaf} 条口播没听成`)
  return parts.join(' · ')
}

/** 列表标题与副标题，对应审片各阶段。 */
export function reviewListHead(state: ReviewState): { title: string; sub: string } {
  const n = state.items.length
  if (state.phase === 'reviewing' || state.phase === 'idle') {
    return { title: '正在审片', sub: `${reviewDoneCount(state)} / ${n}` }
  }
  if (state.phase === 'fixing') {
    const done = state.items.filter((item) => item.fixStage === 'done').length
    const todo = state.items.filter((item) => item.fixStage !== 'none').length
    return { title: '正在修', sub: `${done} / ${todo}` }
  }
  if (state.phase === 'reviewed') return { title: `${n} 条审完了`, sub: reviewSummary(state) }
  const fixed = state.items.filter((item) => item.fixStage === 'done').length
  return { title: `修好了 ${fixed} 条`, sub: reviewSummary(state, true) }
}

/** 列表进度：审片或修正时有值，其他阶段没有。 */
export function reviewListProgress(state: ReviewState): number | null {
  if (state.phase === 'reviewing' || state.phase === 'idle') {
    if (state.items.length === 0) return 0
    const total = state.items.reduce((sum, item) => {
      if (item.stage === 'waiting') return sum
      if (item.stage === 'checking') return sum + 0.2
      if (item.stage === 'listening') return sum + 0.3 + 0.7 * item.progress
      return sum + 1
    }, 0)
    return total / state.items.length
  }
  if (state.phase === 'fixing') {
    const todo = state.items.filter((item) => item.fixStage !== 'none')
    if (todo.length === 0) return 0
    const total = todo.reduce((sum, item) => {
      if (item.fixStage === 'fixing') return sum + item.fixProgress
      if (item.fixStage === 'done' || item.fixStage === 'failed') return sum + 1
      return sum
    }, 0)
    return total / todo.length
  }
  return null
}

/** 单条进度：修正时看修正进度，否则按检查/听口播阶段折算。 */
export function reviewItemProgress(item: ReviewItemView, fixing: boolean): number {
  if (fixing) return item.fixProgress
  if (item.stage === 'waiting') return 0
  if (item.stage === 'checking') return 0.2
  if (item.stage === 'listening') return 0.3 + 0.7 * item.progress
  return 1
}

/** 时长与横竖屏一句话：“竖屏 · 5:05”。 */
export function reviewMeta(item: ReviewItemView): string {
  const media = item.media
  if (media === null) return ''
  const shape = !media.hasVideo
    ? '音频'
    : media.width !== null && media.height !== null && media.height > media.width
      ? '竖屏'
      : media.width !== null && media.height !== null && media.width === media.height
        ? '方形'
        : '横屏'
  return `${shape} · ${reviewClock(media.duration)}`
}

export type ReviewTone = 'ok' | 'muted' | 'fix' | 'look'

export interface ReviewChip {
  text: string
  tone: ReviewTone
}

/** 列表右边的结论小签。 */
export function reviewVerdicts(item: ReviewItemView): ReviewChip[] {
  if (item.error !== '' || item.stage === 'waiting' || item.stage === 'checking') {
    return item.stage === 'waiting' ? [{ text: '排队', tone: 'muted' }] : []
  }
  if (item.publishable) return [{ text: '✓ 可以发', tone: 'ok' }]
  if (item.recheckMissing) return [{ text: '修好了，没复查', tone: 'muted' }]
  const counts = issueCounts(currentIssues(item))
  const fixed = item.fixStage === 'done'
  if (counts.fix === 0 && counts.look === 0) {
    if (item.unchecked.length > 0) return [{ text: '没查全', tone: 'look' }]
    if (item.words === 'noModel') return [{ text: '口播没查', tone: 'muted' }]
    if (item.words === 'failed') return [{ text: '口播没听成', tone: 'look' }]
    return []
  }
  const chips: ReviewChip[] = []
  if (counts.fix > 0) {
    chips.push({ text: fixed ? `还有 ${counts.fix} 处没修` : `能修 ${counts.fix}`, tone: 'fix' })
  }
  if (counts.look > 0) chips.push({ text: `要你看 ${counts.look}`, tone: 'look' })
  return chips
}

export interface ReviewRowStatus {
  text: string
  tone: '' | 'ok' | 'danger' | 'warning'
  spin: boolean
}

/** 名字下面那句：排队、在查、在听口播 62%、竖屏 · 5:05、已修好 → 名字_审过.mov。 */
export function reviewRowStatus(item: ReviewItemView): ReviewRowStatus {
  if (item.fixStage === 'waiting') return { text: '等着修', tone: '', spin: false }
  if (item.fixStage === 'fixing') {
    return { text: `正在修 … ${Math.round(item.fixProgress * 100)}%`, tone: '', spin: true }
  }
  if (item.fixStage === 'done') {
    const counts = issueCounts(currentIssues(item))
    const rest = counts.fix + counts.look
    const name = item.outputName === '' ? '修好的文件' : item.outputName
    if (item.recheckMissing) return { text: `已修好 → ${name}（没能再查一遍）`, tone: '', spin: false }
    if (rest > 0) return { text: `已修好 ${item.fixedCount} 处 · 还剩 ${rest} 处`, tone: '', spin: false }
    if (item.unchecked.length > 0) return { text: `已修好 → ${name}（没能再查全）`, tone: '', spin: false }
    return { text: `已修好 → ${name}`, tone: 'ok', spin: false }
  }
  if (item.fixStage === 'failed') {
    return { text: plainText(item.fixError, '没修成'), tone: 'danger', spin: false }
  }
  if (item.stage === 'waiting') return { text: '排队', tone: '', spin: false }
  if (item.stage === 'checking') return { text: '在查声音和画面…', tone: '', spin: true }
  if (item.stage === 'listening') {
    if (item.progress > 0) {
      return { text: `在听口播 … ${Math.round(item.progress * 100)}%`, tone: '', spin: true }
    }
    return { text: '等着听口播', tone: '', spin: false }
  }
  if (item.stage === 'failed') return { text: plainText(item.error, '读不了'), tone: 'warning', spin: false }
  return { text: reviewMeta(item), tone: '', spin: false }
}

/** 没问题的收成一行：“✓ 声音、开头结尾、画面、文件信息都没问题”。 */
export function reviewPassedText(item: ReviewItemView): string {
  const kinds = new Set<ReviewKind>()
  for (const issue of currentIssues(item)) {
    if (issue.level !== 'info') kinds.add(issue.kind)
  }
  const none = (list: readonly ReviewKind[]): boolean => list.every((kind) => !kinds.has(kind))
  const media = item.media
  const ok: string[] = []
  if (
    media !== null &&
    media.hasAudio &&
    !item.unchecked.includes('sound') &&
    none(['loud', 'quiet', 'peak', 'uneven', 'noSound'])
  ) {
    ok.push('声音')
  }
  if (
    item.unchecked.length === 0 &&
    none(['headSilence', 'earlyPause', 'headBlack', 'headFreeze', 'tailBlack', 'tailFreeze'])
  ) {
    ok.push('开头结尾')
  }
  if (media !== null && media.hasVideo && none(['hdr', 'lowQuality', 'lowFps'])) ok.push('画面')
  if (none(['platformMark', 'location'])) ok.push('文件信息')
  if (item.words === 'done' && none(['words'])) ok.push('口播')
  if (ok.length === 0) return ''
  const all = item.publishable
  return all ? `✓ ${ok.join('、')}都没问题，可以发` : `✓ ${ok.join('、')}没问题`
}

export interface ReviewQuote {
  before: string
  match: string
  after: string
  label: string
}

/** 原话里标出命中的词，后面跟是哪一类。 */
export function reviewQuote(hit: ReviewWordHit): ReviewQuote {
  const sentence = hit.sentence.replace(/[，。、；：,.;:]+$/, '')
  const index = sentence.toLowerCase().indexOf(hit.word.toLowerCase())
  const label = REVIEW_WORD_LABELS[hit.kind] ?? ''
  if (index < 0) return { before: sentence, match: '', after: '', label }
  return {
    before: sentence.slice(0, index),
    match: sentence.slice(index, index + hit.word.length),
    after: sentence.slice(index + hit.word.length),
    label
  }
}

export function reviewOutputText(outputName: string, fixCount: number, phase: string): string {
  const target = outputName.trim() === '' ? '默认存到桌面' : `存进「${outputName.trim()}」`
  const note = phase === 'reviewed' && fixCount > 0 ? '，原视频不动，另存一份' : ''
  return `${target}${note}`
}
