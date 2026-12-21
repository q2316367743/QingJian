import { MONTAGE_MAX_PIECES_PER_OUTPUT } from './mix.ts'

/**
 * 合并模块的共享契约：窗口与 core 共用的类型、上限与状态。
 * 不依赖 Node 或浏览器专用模块，纯类型与常量。
 */

export const MERGE_EVENT = 'qj:merge'
export const MERGE_FILE_PREFIX = '合并视频'
export const MERGE_MIN_CLIPS = 2
export const MERGE_MAX_CLIPS = MONTAGE_MAX_PIECES_PER_OUTPUT

export interface MergeClipView {
  path: string
  name: string
  duration: number
}

export interface MergeJob {
  id: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'canceled'
  progress: number
  message: string
}

export interface MergeResult {
  output: string
  name: string
  folder: string
  folderName: string
  durationSeconds: number
  clipCount: number
  cpuFallback: boolean
}

export interface MergeState {
  clips: MergeClipView[]
  totalSeconds: number
  adding: boolean
  addDone: number
  addTotal: number
  addNotice: string
  exportDir: string
  exportName: string
  running: boolean
  jobs: MergeJob[]
  result: MergeResult | null
}

export interface MergeBootstrap {
  state: MergeState
}

export interface MergeCollectPathsInput {
  paths: string[]
}

export interface MergeReorderInput {
  paths: string[]
}

export interface MergeRemoveInput {
  path: string
}

export interface MergeSetExportInput {
  path: string | null
}
