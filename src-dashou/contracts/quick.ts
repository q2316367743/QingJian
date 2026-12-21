import { MONTAGE_MAX_PIECES_PER_OUTPUT } from './mix.ts'

/**
 * 快速剪模块的共享契约：窗口与 core 共用的类型、上限与状态。
 * 不依赖 Node 或浏览器专用模块，纯类型与常量。
 */

export const QUICK_EVENT = 'qj:quick'
export const QUICK_FILE_PREFIX = '快剪视频'
export const QUICK_MIN_GAP = 0.1
export const QUICK_MAX_SEGMENTS = MONTAGE_MAX_PIECES_PER_OUTPUT
export const QUICK_WAVE_BUCKETS = 600
export const QUICK_WAVE_SAMPLE_RATE = 4000

export interface QuickSourceView {
  name: string
  duration: number
  hasAudio: boolean
  previewPath: string
  startOffset: number
}

export interface QuickBlock {
  index: number
  start: number
  end: number
  removed: boolean
}

export interface QuickJob {
  id: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'canceled'
  progress: number
  message: string
}

export interface QuickResult {
  output: string
  name: string
  folder: string
  folderName: string
  durationSeconds: number
  segmentCount: number
  removedSeconds: number
  cpuFallback: boolean
}

export interface QuickState {
  source: QuickSourceView | null
  loading: boolean
  loadingText: string
  waveLoading: boolean
  waveform: number[]
  cuts: number[]
  removed: boolean[]
  exportDir: string
  exportName: string
  running: boolean
  jobs: QuickJob[]
  result: QuickResult | null
  notice: string
}

export interface QuickBootstrap {
  state: QuickState
}

export interface QuickCollectPathsInput {
  paths: string[]
}

export interface QuickCutInput {
  time: number
}

export interface QuickCutIndexInput {
  index: number
}

export interface QuickBlockIndexInput {
  index: number
}

export interface QuickSetExportInput {
  path: string | null
}
