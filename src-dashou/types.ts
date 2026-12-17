export type ThemeMode = 'system' | 'light' | 'dark'

export type SeparateMode = 'vocals' | 'accompaniment' | 'both'

export type JobStatus =
  | 'pending'
  | 'decoding'
  | 'separating'
  | 'encoding'
  | 'done'
  | 'failed'
  | 'canceled'

export interface ModelState {
  ready: boolean
  downloading: boolean
  progress: number
  received: number
  total: number
  error: string
}

export interface JobItem {
  id: string
  path: string
  name: string
  mode: SeparateMode
  status: JobStatus
  progress: number
  message: string
  outputs: string[]
}

export interface JobState {
  jobs: JobItem[]
  running: boolean
  currentId: string | null
}

export interface PickedVideo {
  path: string
  name: string
  size: number
}

export interface PickedResult {
  files: PickedVideo[]
  skipped: number
  canceled: boolean
}

export interface StartJobsInput {
  files: string[]
  mode: SeparateMode
}

export interface StartJobsResult {
  jobIds: string[]
  modelReady: boolean
}

export interface BootstrapState {
  version: string
  platform: string
  model: ModelState
  jobs: JobState
}

export interface CompleteFfmpegInput {
  runId: string
  code: number
  logs: string
}

export const EVENTS = {
  MODEL: 'qj:model',
  JOB: 'qj:job',
  FFMPEG_RUN: 'qj:ffmpeg-run',
  FFMPEG_CANCEL: 'qj:ffmpeg-cancel'
} as const

/** 与 core 端 definePluginApi 的处理器签名同形（首参为 ctx），窗口侧由 useApi 自动去掉首参 */
export type Api = {
  bootstrap: () => Promise<BootstrapState>
  pickVideos: (_ctx: unknown, kind: 'files' | 'folder') => Promise<PickedResult>
  startJobs: (_ctx: unknown, input: StartJobsInput) => Promise<StartJobsResult>
  cancelJob: (_ctx: unknown, id: string) => Promise<void>
  cancelAll: () => Promise<void>
  clearFinished: () => Promise<void>
  revealPath: (_ctx: unknown, path: string) => Promise<void>
  downloadModel: () => Promise<ModelState>
  cancelDownloadModel: () => Promise<ModelState>
  completeFfmpeg: (_ctx: unknown, input: CompleteFfmpegInput) => Promise<void>
}
