/**
 * 整理模块的共享契约：窗口与 core 共用的类型、状态与结论文案。
 * 不依赖 Node 或浏览器专用模块，纯类型与只读常量。
 */

export type TidyKind =
  | 'talk'
  | 'finished'
  | 'screenRec'
  | 'screenshot'
  | 'footage'
  | 'photo'
  | 'image'
  | 'clip'
  | 'audio'

export type TidyMedia = 'video' | 'photo' | 'audio'

export type TidyReviewState = 'none' | 'running' | 'done' | 'failed'

export interface TidyKindOption {
  id: TidyKind
  label: string
}

/** 类型顺序与飞剪 `TidyKind.values` 一致；序号与统计都按这个顺序。 */
export const TIDY_KINDS: TidyKindOption[] = [
  { id: 'talk', label: '口播' },
  { id: 'finished', label: '成片' },
  { id: 'screenRec', label: '录屏' },
  { id: 'screenshot', label: '截图' },
  { id: 'footage', label: '实拍' },
  { id: 'photo', label: '照片' },
  { id: 'image', label: '图片' },
  { id: 'clip', label: '素材' },
  { id: 'audio', label: '录音' }
]

export const TIDY_KIND_LABELS: Record<TidyKind, string> = {
  talk: '口播',
  finished: '成片',
  screenRec: '录屏',
  screenshot: '截图',
  footage: '实拍',
  photo: '照片',
  image: '图片',
  clip: '素材',
  audio: '录音'
}

export function tidyKindLabel(kind: TidyKind): string {
  return TIDY_KIND_LABELS[kind]
}

export interface OrganizeBatchInfo {
  id: string
  start: number
  end: number
  total: number
  counts: Array<{ kind: TidyKind; label: string; count: number }>
  defaultFolder: string
}

export interface OrganizePlanEntry {
  path: string
  name: string
  ext: string
  media: TidyMedia
  kind: TidyKind
  autoKind: TidyKind
  title: string
  autoTitle: string
  outputName: string
  size: number
  width: number | null
  height: number | null
  duration: number
  speech: number | null
  camera: string | null
  when: number
}

export interface OrganizePlanDup {
  filePath: string
  fileName: string
  samePath: string
  sameName: string
}

export interface OrganizePlanPair {
  key: string
  aPath: string
  aName: string
  bPath: string
  bName: string
  distance: number | null
  why: string | null
  keepPath: string | null
  dropPath: string | null
}

export interface OrganizePlanView {
  planId: string
  batchId: string
  folder: string
  defaultFolder: string
  folderFromAi: boolean
  notes: string[]
  kept: OrganizePlanEntry[]
  trashed: OrganizePlanEntry[]
  duplicates: OrganizePlanDup[]
  pairs: OrganizePlanPair[]
  counts: Array<{ kind: TidyKind; label: string; count: number }>
  review: TidyReviewState
  reviewMessage: string
}

/** 方案的一处改动；未给的字段沿用 core 已有的值。 */
export interface OrganizePlanEdits {
  folder?: string
  notes?: string[]
  kindFixes?: Record<string, TidyKind>
  titleOverrides?: Record<string, string>
  /** 配对键 → 留下的文件路径；null 表示两个都留 */
  pairKeeps?: Record<string, string | null>
}

export type OrganizeJobKind = 'scan' | 'review' | 'move'
export type OrganizeJobStatus = 'pending' | 'running' | 'done' | 'failed' | 'canceled'

export interface OrganizeJob {
  id: string
  kind: OrganizeJobKind
  status: OrganizeJobStatus
  progress: number
  message: string
}

export interface OrganizeMoveResult {
  from: string
  to: string
  name: string
  trash: boolean
}

export interface OrganizeFailedMove {
  name: string
  message: string
}

export interface OrganizeResult {
  folderPath: string
  folderName: string
  trashPath: string
  moved: OrganizeMoveResult[]
  trashBytes: number
  failed: OrganizeFailedMove[]
  canceled: boolean
}

export interface OrganizeState {
  root: string
  rootName: string
  scanning: boolean
  scanDone: number
  scanTotal: number
  scanError: string
  batches: OrganizeBatchInfo[]
  plan: OrganizePlanView | null
  result: OrganizeResult | null
  jobs: OrganizeJob[]
  running: boolean
  currentJobId: string | null
  aiAvailable: boolean
  vadReady: boolean
}

export interface OrganizeBootstrap {
  state: OrganizeState
  lastRoot: string
  lastRootName: string
}

export interface OrganizePickSourceResult {
  canceled: boolean
  root: string
  name: string
}

export interface OrganizeScanInput {
  root: string
}

export interface OrganizePlanInput {
  batchId: string
}

export interface OrganizeUpdatePlanInput {
  planId: string
  edits: OrganizePlanEdits
}

export interface OrganizeReviewInput {
  planId: string
  edits?: OrganizePlanEdits
}

export interface OrganizeExecuteInput {
  planId: string
  edits?: OrganizePlanEdits
}

/** 一次扫描读到的文件信息（内部规则用，窗口不直接使用）。 */
export interface OrganizeFileData {
  path: string
  root: string
  size: number
  added: number
  shot: number | null
  width: number | null
  height: number | null
  duration: number
  camera: string | null
  speech: number | null
  quick: string | null
  full: string | null
  prints: string[]
  media: TidyMedia
}

export const ORGANIZE_EVENT = 'qj:organize'
export const ORGANIZE_TRASH_FOLDER = '待删'
export const ORGANIZE_OUTPUT_FOLDER = '整理'
