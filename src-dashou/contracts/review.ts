/** 审片模块事件名；状态快照经窗口同步到审片页。 */
export const REVIEW_EVENT = 'qj:review'

/** 敏感说法分类（顺序即展示顺序）。 */
export const REVIEW_WORD_KINDS = ['extreme', 'promise', 'traffic', 'swear', 'bait'] as const
export type ReviewWordKind = (typeof REVIEW_WORD_KINDS)[number]

export const REVIEW_WORD_LABELS: Record<ReviewWordKind, string> = {
  extreme: '极限用语',
  promise: '效果承诺',
  traffic: '引流',
  swear: '粗口',
  bait: '诱导互动'
}

/** 问题级别：能一键修、要你看看、知道就行。 */
export type ReviewLevel = 'fix' | 'look' | 'info'

export type ReviewKind =
  | 'loud'
  | 'quiet'
  | 'peak'
  | 'uneven'
  | 'headSilence'
  | 'earlyPause'
  | 'headBlack'
  | 'headFreeze'
  | 'tailBlack'
  | 'tailFreeze'
  | 'platformMark'
  | 'location'
  | 'hdr'
  | 'noSound'
  | 'lowQuality'
  | 'lowFps'
  | 'words'
  | 'landscape'

/** 一段时间：[开始, 结束]（秒）。 */
export type ReviewSpan = [number, number]

export interface ReviewWordHit {
  /** 这句话从第几秒开始 */
  at: number
  /** 命中的词（原样，用来在句子里标出来） */
  word: string
  kind: ReviewWordKind
  /** 整句话（带标点） */
  sentence: string
}

export interface ReviewIssue {
  kind: ReviewKind
  level: ReviewLevel
  title: string
  detail: string
  action: string | null
  cut: ReviewSpan | null
  hits: ReviewWordHit[]
  gain: number | null
}

/** 展示给窗口的文件基础信息（不暴露路径与标签细节）。 */
export interface ReviewMediaView {
  duration: number
  hasVideo: boolean
  hasAudio: boolean
  width: number | null
  height: number | null
  fps: number | null
}

export type ReviewStage = 'waiting' | 'checking' | 'listening' | 'done' | 'failed'
export type ReviewWords = 'pending' | 'done' | 'noModel' | 'none' | 'failed'
export type ReviewCheck = 'sound' | 'head' | 'tail'
export type ReviewFixStage = 'none' | 'waiting' | 'fixing' | 'done' | 'failed'
export type ReviewPhase = 'idle' | 'reviewing' | 'reviewed' | 'fixing' | 'fixed'

export interface ReviewItemView {
  id: string
  name: string
  stage: ReviewStage
  /** 听口播 0..1 */
  progress: number
  error: string
  media: ReviewMediaView | null
  words: ReviewWords
  /** 初次检查出的问题（勾选与分组依据） */
  issues: ReviewIssue[]
  /** 修好并复查后的问题；还没修或没复查时为 null */
  after: ReviewIssue[] | null
  /** 用户取消勾选的问题类别 */
  off: ReviewKind[]
  /** 勾选要修的类别（去重） */
  chosenKinds: ReviewKind[]
  /** 修好之后复查没能完成的检查项 */
  unchecked: ReviewCheck[]
  recheckMissing: boolean
  wordsChecked: boolean
  publishable: boolean
  fixStage: ReviewFixStage
  fixProgress: number
  fixError: string
  outputName: string
  fixedCount: number
}

export interface ReviewState {
  phase: ReviewPhase
  /** 后台是否正在审片、修片或补听口播 */
  running: boolean
  /** 0..1（审片或修正时） */
  progress: number
  message: string
  /** 用户单独挑的保存位置名；空串表示默认桌面 */
  outputName: string
  /** 口播敏感词总开关 */
  wordsOn: boolean
  /** 用户点过“不算”或手动加进来的忽略词 */
  ignored: string[]
  items: ReviewItemView[]
}

export interface ReviewBootstrap {
  state: ReviewState
}

export interface ReviewPathsInput {
  paths: string[]
}

export interface ReviewCollectResult {
  canceled: boolean
  skipped: number
  added: number
  error: string
  state: ReviewState | null
}

export interface ReviewToggleInput {
  id: string
  kind: ReviewKind
}

export interface ReviewWordsInput {
  enabled?: boolean
  ignored?: string[]
}

export interface ReviewSetOutputInput {
  path?: string | null
}

export interface ReviewRevealInput {
  /** 指定某条修好的文件；不传则按全部成品决定打开文件或文件夹 */
  id?: string
}
