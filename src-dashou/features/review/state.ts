import { basename } from 'node:path'
import type {
  ReviewCheck,
  ReviewItemView,
  ReviewKind,
  ReviewState
} from '../../contracts/review.ts'
import { reviewCounts, reviewMediaView } from './rules.ts'
import { emptyReviewSignals, type ReviewMedia, type ReviewSignals } from './rules-signals.ts'
import type { ReviewProbe } from './probe.ts'

/** 后台运行用的文件对象；只有对外展示的字段才序列化进窗口。 */
export interface ReviewItem {
  id: string
  path: string
  name: string
  stage: ReviewItemView['stage']
  progress: number
  error: string
  probe: ReviewProbe | null
  media: ReviewMedia | null
  sound: ReviewSignals
  head: ReviewSignals
  tail: ReviewSignals
  missed: Set<ReviewCheck>
  afterMissed: Set<ReviewCheck>
  lines: [number, string][]
  words: ReviewItemView['words']
  silent: boolean
  issues: ReviewItemView['issues']
  after: ReviewItemView['issues'] | null
  off: Set<ReviewKind>
  fixStage: ReviewItemView['fixStage']
  fixProgress: number
  fixError: string
  output: string | null
}

export function createReviewItem(id: string, path: string, name: string): ReviewItem {
  return {
    id,
    path,
    name,
    stage: 'waiting',
    progress: 0,
    error: '',
    probe: null,
    media: null,
    sound: emptyReviewSignals(),
    head: emptyReviewSignals(),
    tail: emptyReviewSignals(),
    missed: new Set(),
    afterMissed: new Set(),
    lines: [],
    words: 'pending',
    silent: false,
    issues: [],
    after: null,
    off: new Set(),
    fixStage: 'none',
    fixProgress: 0,
    fixError: '',
    output: null
  }
}

/** 勾选要修的项（初次检查里能修的、且没被取消勾选，同类别只取一次）。 */
export function chosenIssues(item: ReviewItem): ReviewItem['issues'] {
  const seen = new Set<ReviewKind>()
  const out: ReviewItem['issues'] = []
  for (const issue of item.issues) {
    if (issue.level !== 'fix' || item.off.has(issue.kind) || seen.has(issue.kind)) continue
    seen.add(issue.kind)
    out.push(issue)
  }
  return out
}

export function currentIssues(item: ReviewItem): ReviewItem['issues'] {
  return item.after ?? item.issues
}

export function uncheckedChecks(item: ReviewItem): ReviewCheck[] {
  const set = item.after !== null ? item.afterMissed : item.missed
  const order: ReviewCheck[] = ['sound', 'head', 'tail']
  return order.filter((check) => set.has(check))
}

export function wordsChecked(item: ReviewItem): boolean {
  return item.words === 'done' || item.words === 'none'
}

export function isRecheckMissing(item: ReviewItem): boolean {
  return item.fixStage === 'done' && item.after === null
}

export function isPublishable(item: ReviewItem): boolean {
  if (item.stage !== 'done' || item.error !== '') return false
  if (!wordsChecked(item)) return false
  if (isRecheckMissing(item)) return false
  if (uncheckedChecks(item).length > 0) return false
  return reviewCounts(currentIssues(item)).clean
}

export function itemView(item: ReviewItem): ReviewItemView {
  const chosen = chosenIssues(item)
  return {
    id: item.id,
    name: item.name,
    stage: item.stage,
    progress: item.progress,
    error: item.error,
    media: item.media === null ? null : reviewMediaView(item.media),
    words: item.words,
    issues: item.issues,
    after: item.after,
    off: [...item.off],
    chosenKinds: chosen.map((issue) => issue.kind),
    unchecked: uncheckedChecks(item),
    recheckMissing: isRecheckMissing(item),
    wordsChecked: wordsChecked(item),
    publishable: isPublishable(item),
    fixStage: item.fixStage,
    fixProgress: item.fixProgress,
    fixError: item.fixError,
    outputName: item.output === null ? '' : basename(item.output),
    fixedCount: chosen.length
  }
}

export function stateView(
  phase: ReviewState['phase'],
  running: boolean,
  progress: number,
  message: string,
  outputName: string,
  wordsOn: boolean,
  ignored: ReadonlySet<string>,
  items: readonly ReviewItem[]
): ReviewState {
  return {
    phase,
    running,
    progress: Math.min(1, Math.max(0, progress)),
    message,
    outputName,
    wordsOn,
    ignored: [...ignored],
    items: items.map(itemView)
  }
}
