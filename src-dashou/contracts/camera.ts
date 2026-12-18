/**
 * 机位模块的共享契约：窗口与 core 共用的类型与状态。
 * 不依赖 Node 或浏览器专用模块，纯类型定义。
 */

export const CAMERA_EVENT = 'qj:camera'

export type CameraPickKind = 'files' | 'folder'
export type CameraAnalyzeStage = '' | 'reading' | 'matching' | 'placing'

export interface CameraPickInput {
  kind: CameraPickKind
}

export interface CameraPathsInput {
  paths: string[]
}

export interface CameraInputFile {
  path: string
  /** 从文件夹选择时，按文件夹归组得到的设备目录名；直接选文件时为 null。 */
  folder: string | null
}

export interface CameraPickResult {
  canceled: boolean
  files: CameraInputFile[]
  skipped: number
}

export interface CameraAnalyzeInput {
  files: CameraInputFile[]
}

export interface CameraChooseInput {
  item: number
  choice: number
}

export interface CameraDropInput {
  item: number
}

export interface CameraPreviewInput {
  item: number
  choice: number
}

export interface CameraSetOutputInput {
  path: string | null
}

export interface CameraItemView {
  /** 输入文件里的序号（从 0 开始，不跳号） */
  item: number
  name: string
  video: boolean
  duration: number
  /** 读不了、没有声音、太短等结论；能对齐为空串 */
  problem: string
}

export interface CameraPieceView {
  item: number
  name: string
  video: boolean
  start: number
  end: number
  duration: number
  /** 拿不准的两处时间线起点；其他片段为空数组 */
  choices: number[]
  /** 当前采用第几处（0 或 1） */
  chosen: number
  unsure: boolean
}

export interface CameraLaneView {
  name: string
  video: boolean
  pieces: CameraPieceView[]
}

export interface CameraProblemView {
  name: string
  reason: string
}

export interface CameraScanView {
  totalSeconds: number
  placedCount: number
  usableCount: number
  unsureCount: number
  lanes: CameraLaneView[]
  problems: CameraProblemView[]
  unmatched: CameraProblemView[]
}

export interface CameraOutputView {
  name: string
  path: string
}

export interface CameraFailedView {
  name: string
  message: string
}

export interface CameraResult {
  folder: string
  folderName: string
  outputs: CameraOutputView[]
  /** 拼屏检查视频的路径；只有录音、没有视频时为空串 */
  check: string
  errors: CameraFailedView[]
  seconds: number
}

export interface CameraState {
  analyzing: boolean
  analyzeStage: CameraAnalyzeStage
  analyzeDone: number
  analyzeTotal: number
  analyzeProgress: number
  analyzeText: string
  items: CameraItemView[]
  scan: CameraScanView | null
  exportDir: string
  exportName: string
  running: boolean
  progress: number
  message: string
  result: CameraResult | null
}

export interface CameraBootstrap {
  state: CameraState
}
