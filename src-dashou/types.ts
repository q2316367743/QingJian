export type ThemeMode = 'system' | 'light' | 'dark'

/** 密音四张动作卡 */
export type SoundAction = 'extract' | 'loudness' | 'denoise' | 'separate'

/** 人声分离保留哪一份：只要人声 / 只要配乐 / 两份都要 */
export type SeparateMode = 'vocals' | 'music' | 'both'

export type ModelPackId = 'separate' | 'denoise'

export type JobStatus =
  | 'pending'
  | 'measuring'
  | 'decoding'
  | 'adjusting'
  | 'denoising'
  | 'separating'
  | 'extracting'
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
  /** 普通提示（如排队等待），不表示失败；仅冲突返回值带出，包状态保持为空 */
  notice: string
}

export interface ModelEventPayload extends ModelState {
  packId: ModelPackId
}

export interface JobItem {
  id: string
  path: string
  name: string
  action: SoundAction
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
  action: SoundAction
  mode: SeparateMode
}

export interface StartJobsResult {
  jobIds: string[]
  modelReady: boolean
}

export interface BootstrapState {
  version: string
  platform: string
  /** 人声分离模型（兼容旧字段） */
  model: ModelState
  models: Record<ModelPackId, ModelState>
  jobs: JobState
}

export interface CompleteFfmpegInput {
  runId: string
  code: number
  logs: string
}

export interface FfmpegResult {
  code: number
  logs: string
}

export interface FfmpegProgressInput {
  runId: string
  percent: number
}

export interface FfmpegRunPayload {
  runId: string
  args: string[]
  durationSeconds?: number
  maxLogBytes: number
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
  downloadModel: (_ctx: unknown, pack: ModelPackId) => Promise<ModelState>
  cancelDownloadModel: (_ctx: unknown, pack: ModelPackId) => Promise<ModelState>
  reportFfmpegProgress: (_ctx: unknown, input: FfmpegProgressInput) => Promise<void>
  completeFfmpeg: (_ctx: unknown, input: CompleteFfmpegInput) => Promise<void>
}
