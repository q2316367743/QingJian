import type {
  ConvertBinary,
  ConvertBootstrap,
  ConvertCapabilities,
  ConvertChunk,
  ConvertFinishInput,
  ConvertPreparedImage,
  ConvertReadChunkInput,
  ConvertStartInput,
  ConvertStartResult,
  ConvertWritePageInput,
  ConvertWritePdfInput,
  ConvertWriteResult
} from './contracts/convert.ts'
import type {
  OrganizeBootstrap,
  OrganizeExecuteInput,
  OrganizePickSourceResult,
  OrganizePlanInput,
  OrganizePlanView,
  OrganizeReviewInput,
  OrganizeScanInput,
  OrganizeUpdatePlanInput
} from './contracts/organize.ts'
import type {
  FilterBootstrap,
  FilterPatchInput,
  FilterPatchRemoveInput,
  FilterPickPatchResult,
  FilterPreviewInput,
  FilterPreviewResult,
  FilterRunInput,
  FilterScanInput
} from './contracts/filter.ts'
import type {
  MixBootstrap,
  MixPickSourceResult,
  MixSetExportInput,
  MixSetOptionsInput,
  MixStartInput
} from './contracts/mix.ts'
import type {
  MergeBootstrap,
  MergeCollectPathsInput,
  MergeRemoveInput,
  MergeReorderInput,
  MergeSetExportInput
} from './contracts/merge.ts'
import type {
  QuickBlockIndexInput,
  QuickBootstrap,
  QuickCollectPathsInput,
  QuickCutIndexInput,
  QuickCutInput,
  QuickSetExportInput
} from './contracts/quick.ts'
import type {
  CameraAnalyzeInput,
  CameraBootstrap,
  CameraChooseInput,
  CameraDropInput,
  CameraPathsInput,
  CameraPickInput,
  CameraPickResult,
  CameraPreviewInput,
  CameraSetOutputInput
} from './contracts/camera.ts'
import type {
  WatermarkBootstrap,
  WatermarkImageData,
  WatermarkImagePickResult,
  WatermarkModeInput,
  WatermarkOverlayInput,
  WatermarkPathsInput,
  WatermarkPickInput,
  WatermarkPickResult,
  WatermarkPresetNameInput,
  WatermarkPreview,
  WatermarkPreviewInput,
  WatermarkRunInput,
  WatermarkSetOutputInput,
  WatermarkSetStyleInput,
  WatermarkTextInput
} from './contracts/watermark.ts'
import type {
  SplitBootstrap,
  SplitPickResult,
  SplitSetInput,
  SplitSetOutputInput,
  SplitStartInput
} from './contracts/split.ts'
import type {
  SubtitleBootstrap,
  SubtitlePathsInput,
  SubtitlePickResult,
  SubtitleScriptInput,
  SubtitleScriptPickResult,
  SubtitleSetOptionsInput,
  SubtitleSetOutputInput
} from './contracts/subtitle.ts'
import type {
  FrameBootstrap,
  FrameCollectResult,
  FrameModeInput,
  FrameModelInput,
  FramePathsInput,
  FramePickInput,
  FrameRunInput,
  FrameSaveFrameInput,
  FrameSetOutputInput
} from './contracts/frame.ts'
import type {
  MotionBootstrap,
  MotionCollectResult,
  MotionFocusInput,
  MotionFrameData,
  MotionFrameInput,
  MotionOptionsInput,
  MotionPathsInput,
  MotionSetOutputInput,
  MotionViewResult
} from './contracts/motion.ts'
import type {
  ReviewBootstrap,
  ReviewCollectResult,
  ReviewPathsInput,
  ReviewRevealInput,
  ReviewSetOutputInput,
  ReviewToggleInput,
  ReviewWordsInput
} from './contracts/review.ts'

export type ThemeMode = 'system' | 'light' | 'dark'

/** 密音四张动作卡 */
export type SoundAction = 'extract' | 'loudness' | 'denoise' | 'separate'

/** 人声分离保留哪一份：只要人声 / 只要配乐 / 两份都要 */
export type SeparateMode = 'vocals' | 'music' | 'both'

export type ModelPackId = 'separate' | 'denoise' | 'vad' | 'asr'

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
  /** 人声分离时是否为视频输入按所选模式额外合成对应音频的视频 */
  mergeVideo: boolean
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
  mergeVideo?: boolean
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
  /** 转换模块的任务与宿主能力 */
  convert: ConvertBootstrap
  /** 整理模块的任务、方案与上次目录 */
  organize: OrganizeBootstrap
  /** 过滤模块的条目、任务与结果 */
  filter: FilterBootstrap
  /** 分割模块的输入、输出位置、任务与结果 */
  split: SplitBootstrap
  /** 混剪模块的素材、选项、任务与结果 */
  mix: MixBootstrap
  /** 合并模块的待合并列表、保存位置、任务与结果 */
  merge: MergeBootstrap
  /** 机位模块的对齐状态与结果 */
  camera: CameraBootstrap
  /** 水印模块的列表、样式、预设与结果 */
  watermark: WatermarkBootstrap
  /** 字幕模块的输入、选项、进度与结果 */
  subtitle: SubtitleBootstrap
  /** 加壳模块的机型、模式、进度与结果 */
  frame: FrameBootstrap
  /** 运镜模块的素材、取景器预览、进度与结果 */
  motion: MotionBootstrap
  /** 审片模块的待审文件、问题与修正结果 */
  review: ReviewBootstrap
  /** 快剪模块的单个视频、切点分块、任务与结果 */
  quick: QuickBootstrap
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
  FFMPEG_CANCEL: 'qj:ffmpeg-cancel',
  ORGANIZE: 'qj:organize',
  FILTER: 'qj:filter',
  SPLIT: 'qj:split',
  MIX: 'qj:mix',
  MERGE: 'qj:merge',
  CAMERA: 'qj:camera',
  WATERMARK: 'qj:watermark',
  SUBTITLE: 'qj:subtitle',
  FRAME: 'qj:frame',
  MOTION: 'qj:motion',
  REVIEW: 'qj:review',
  QUICK: 'qj:quick'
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
  convertBootstrap: () => Promise<ConvertBootstrap>
  convertProbeCapabilities: () => Promise<ConvertCapabilities>
  convertPick: (_ctx: unknown, kind: 'files' | 'folder') => Promise<PickedResult>
  convertPickOutput: (_ctx: unknown) => Promise<string | null>
  convertStart: (_ctx: unknown, input: ConvertStartInput) => Promise<ConvertStartResult>
  convertCancelJob: (_ctx: unknown, id: string) => Promise<void>
  convertCancelAll: () => Promise<void>
  convertClearFinished: () => Promise<void>
  convertRevealPath: (_ctx: unknown, path: string) => Promise<void>
  convertReadSource: (_ctx: unknown, path: string) => Promise<ConvertBinary>
  convertReadChunk: (_ctx: unknown, input: ConvertReadChunkInput) => Promise<ConvertChunk>
  convertWritePage: (_ctx: unknown, input: ConvertWritePageInput) => Promise<ConvertWriteResult>
  convertWritePdf: (_ctx: unknown, input: ConvertWritePdfInput) => Promise<ConvertWriteResult>
  convertPrepareImage: (_ctx: unknown, input: { jobId: string; path: string }) => Promise<ConvertPreparedImage>
  convertFinishJob: (_ctx: unknown, input: ConvertFinishInput) => Promise<void>
  organizeBootstrap: () => Promise<OrganizeBootstrap>
  organizePickSource: (_ctx: unknown) => Promise<OrganizePickSourceResult>
  organizeScan: (_ctx: unknown, input: OrganizeScanInput) => Promise<void>
  organizePlan: (_ctx: unknown, input: OrganizePlanInput) => Promise<OrganizePlanView>
  organizeUpdatePlan: (_ctx: unknown, input: OrganizeUpdatePlanInput) => Promise<OrganizePlanView>
  organizeReview: (_ctx: unknown, input: OrganizeReviewInput) => Promise<void>
  organizeExecute: (_ctx: unknown, input: OrganizeExecuteInput) => Promise<void>
  organizeCancelJob: (_ctx: unknown, id: string) => Promise<void>
  organizeCancelAll: () => Promise<void>
  organizeClearFinished: () => Promise<void>
  organizeRevealPath: (_ctx: unknown, path: string) => Promise<void>
  filterBootstrap: () => Promise<FilterBootstrap>
  filterPick: (_ctx: unknown, kind: 'files' | 'folder') => Promise<PickedResult>
  filterScan: (_ctx: unknown, input: FilterScanInput) => Promise<void>
  filterListen: () => Promise<void>
  filterPickPatch: () => Promise<FilterPickPatchResult>
  filterSetPatch: (_ctx: unknown, input: FilterPatchInput) => Promise<void>
  filterRemovePatch: (_ctx: unknown, input: FilterPatchRemoveInput) => Promise<void>
  filterPreview: (_ctx: unknown, input: FilterPreviewInput) => Promise<FilterPreviewResult>
  filterRun: (_ctx: unknown, input: FilterRunInput) => Promise<void>
  filterCancelJob: (_ctx: unknown, id: string) => Promise<void>
  filterCancelAll: () => Promise<void>
  filterClearFinished: () => Promise<void>
  filterRevealPath: (_ctx: unknown, path: string) => Promise<void>
  splitBootstrap: () => Promise<SplitBootstrap>
  splitPickInput: (_ctx: unknown, kind: 'file' | 'folder') => Promise<SplitPickResult>
  splitSetInput: (_ctx: unknown, input: SplitSetInput) => Promise<void>
  splitPickOutput: (_ctx: unknown) => Promise<string | null>
  splitSetOutput: (_ctx: unknown, input: SplitSetOutputInput) => Promise<void>
  splitRun: (_ctx: unknown, input: SplitStartInput) => Promise<void>
  splitCancelJob: (_ctx: unknown, id: string) => Promise<void>
  splitCancelAll: () => Promise<void>
  splitClearFinished: () => Promise<void>
  splitRevealPath: (_ctx: unknown, path: string) => Promise<void>
  mixBootstrap: () => Promise<MixBootstrap>
  mixPickSource: () => Promise<MixPickSourceResult>
  mixPickExport: () => Promise<string | null>
  mixSetExport: (_ctx: unknown, input: MixSetExportInput) => Promise<void>
  mixSetOptions: (_ctx: unknown, input: MixSetOptionsInput) => Promise<void>
  mixRun: (_ctx: unknown, input: MixStartInput) => Promise<void>
  mixCancelJob: (_ctx: unknown, id: string) => Promise<void>
  mixCancelAll: () => Promise<void>
  mixClearFinished: () => Promise<void>
  mixRevealPath: (_ctx: unknown, path: string) => Promise<void>
  mergeBootstrap: () => Promise<MergeBootstrap>
  mergePick: () => Promise<boolean>
  mergeCollectPaths: (_ctx: unknown, input: MergeCollectPathsInput) => Promise<void>
  mergeReorder: (_ctx: unknown, input: MergeReorderInput) => Promise<void>
  mergeRemove: (_ctx: unknown, input: MergeRemoveInput) => Promise<void>
  mergeClear: () => Promise<void>
  mergePickExport: () => Promise<string | null>
  mergeSetExport: (_ctx: unknown, input: MergeSetExportInput) => Promise<void>
  mergeRun: () => Promise<void>
  mergeCancelJob: (_ctx: unknown, id: string) => Promise<void>
  mergeCancelAll: () => Promise<void>
  mergeClearFinished: () => Promise<void>
  mergeRevealPath: (_ctx: unknown, path: string) => Promise<void>
  quickBootstrap: () => Promise<QuickBootstrap>
  quickPick: () => Promise<boolean>
  quickCollectPaths: (_ctx: unknown, input: QuickCollectPathsInput) => Promise<void>
  quickAddCut: (_ctx: unknown, input: QuickCutInput) => Promise<void>
  quickRemoveCut: (_ctx: unknown, input: QuickCutIndexInput) => Promise<void>
  quickToggleBlock: (_ctx: unknown, input: QuickBlockIndexInput) => Promise<void>
  quickClearCuts: () => Promise<void>
  quickPickExport: () => Promise<string | null>
  quickSetExport: (_ctx: unknown, input: QuickSetExportInput) => Promise<void>
  quickRun: () => Promise<void>
  quickCancelJob: (_ctx: unknown, id: string) => Promise<void>
  quickCancelAll: () => Promise<void>
  quickClearFinished: () => Promise<void>
  quickRevealPath: (_ctx: unknown, path: string) => Promise<void>
  cameraBootstrap: () => Promise<CameraBootstrap>
  cameraPick: (_ctx: unknown, input: CameraPickInput) => Promise<CameraPickResult>
  cameraCollectPaths: (_ctx: unknown, input: CameraPathsInput) => Promise<CameraPickResult>
  cameraAnalyze: (_ctx: unknown, input: CameraAnalyzeInput) => Promise<void>
  cameraChoose: (_ctx: unknown, input: CameraChooseInput) => Promise<void>
  cameraDrop: (_ctx: unknown, input: CameraDropInput) => Promise<void>
  cameraPreview: (_ctx: unknown, input: CameraPreviewInput) => Promise<boolean>
  cameraPickOutput: () => Promise<string | null>
  cameraSetOutput: (_ctx: unknown, input: CameraSetOutputInput) => Promise<void>
  cameraRun: () => Promise<void>
  cameraCancel: () => Promise<void>
  cameraClearResult: () => Promise<void>
  cameraRevealPath: (_ctx: unknown, path: string) => Promise<void>
  cameraOpenCheck: () => Promise<void>
  watermarkBootstrap: () => Promise<WatermarkBootstrap>
  watermarkPick: (_ctx: unknown, input: WatermarkPickInput) => Promise<WatermarkPickResult>
  watermarkCollectPaths: (_ctx: unknown, input: WatermarkPathsInput) => Promise<WatermarkPickResult>
  watermarkClearFiles: () => Promise<void>
  watermarkSetMode: (_ctx: unknown, input: WatermarkModeInput) => Promise<void>
  watermarkSetText: (_ctx: unknown, input: WatermarkTextInput) => Promise<void>
  watermarkSetStyle: (_ctx: unknown, input: WatermarkSetStyleInput) => Promise<void>
  watermarkSavePreset: (_ctx: unknown, input: WatermarkPresetNameInput) => Promise<void>
  watermarkApplyPreset: (_ctx: unknown, input: WatermarkPresetNameInput) => Promise<void>
  watermarkDeletePreset: (_ctx: unknown, input: WatermarkPresetNameInput) => Promise<void>
  watermarkPickImage: () => Promise<WatermarkImagePickResult>
  watermarkImage: () => Promise<WatermarkImageData | null>
  watermarkPutOverlay: (_ctx: unknown, input: WatermarkOverlayInput) => Promise<void>
  watermarkPreview: (_ctx: unknown, input: WatermarkPreviewInput) => Promise<WatermarkPreview>
  watermarkPickOutput: () => Promise<string | null>
  watermarkSetOutput: (_ctx: unknown, input: WatermarkSetOutputInput) => Promise<void>
  watermarkRun: (_ctx: unknown, input: WatermarkRunInput) => Promise<void>
  watermarkCancel: () => Promise<void>
  watermarkClearResult: () => Promise<void>
  watermarkRevealPath: (_ctx: unknown, path: string) => Promise<void>
  subtitleBootstrap: () => Promise<SubtitleBootstrap>
  subtitlePick: () => Promise<SubtitlePickResult>
  subtitleCollectPaths: (_ctx: unknown, input: SubtitlePathsInput) => Promise<SubtitlePickResult>
  subtitleClearFile: () => Promise<void>
  subtitlePickScript: () => Promise<SubtitleScriptPickResult>
  subtitleClearScript: () => Promise<void>
  subtitleSetScript: (_ctx: unknown, input: SubtitleScriptInput) => Promise<void>
  subtitleSetOptions: (_ctx: unknown, input: SubtitleSetOptionsInput) => Promise<void>
  subtitlePickOutput: () => Promise<string | null>
  subtitleSetOutput: (_ctx: unknown, input: SubtitleSetOutputInput) => Promise<void>
  subtitleRun: () => Promise<void>
  subtitleCancel: () => Promise<void>
  subtitleClearResult: () => Promise<void>
  subtitleRevealPath: (_ctx: unknown, path: string) => Promise<void>
  frameBootstrap: () => Promise<FrameBootstrap>
  framePick: (_ctx: unknown, input: FramePickInput) => Promise<FrameCollectResult>
  frameCollectPaths: (_ctx: unknown, input: FramePathsInput) => Promise<FrameCollectResult>
  frameSetModel: (_ctx: unknown, input: FrameModelInput) => Promise<void>
  frameSetMode: (_ctx: unknown, input: FrameModeInput) => Promise<void>
  frameSaveFrame: (_ctx: unknown, input: FrameSaveFrameInput) => Promise<void>
  framePickOutput: () => Promise<string | null>
  frameSetOutput: (_ctx: unknown, input: FrameSetOutputInput) => Promise<void>
  frameRun: (_ctx: unknown, input: FrameRunInput) => Promise<void>
  frameCancel: () => Promise<void>
  frameClearResult: () => Promise<void>
  frameRevealPath: (_ctx: unknown, path: string) => Promise<void>
  motionBootstrap: () => Promise<MotionBootstrap>
  motionPick: () => Promise<MotionCollectResult>
  motionCollectPaths: (_ctx: unknown, input: MotionPathsInput) => Promise<MotionCollectResult>
  motionClearFiles: () => Promise<void>
  motionSetOptions: (_ctx: unknown, input: MotionOptionsInput) => Promise<MotionViewResult>
  motionToggleFocus: (_ctx: unknown, input: MotionFocusInput) => Promise<MotionViewResult>
  motionFrame: (_ctx: unknown, input: MotionFrameInput) => Promise<MotionFrameData | null>
  motionPickOutput: () => Promise<string | null>
  motionSetOutput: (_ctx: unknown, input: MotionSetOutputInput) => Promise<void>
  motionRun: () => Promise<void>
  motionCancel: () => Promise<void>
  motionClearResult: () => Promise<void>
  motionOpenPath: (_ctx: unknown, path: string) => Promise<void>
  motionRevealPath: (_ctx: unknown, path: string) => Promise<void>
  reviewBootstrap: () => Promise<ReviewBootstrap>
  reviewPick: () => Promise<ReviewCollectResult>
  reviewCollectPaths: (_ctx: unknown, input: ReviewPathsInput) => Promise<ReviewCollectResult>
  reviewRun: () => Promise<void>
  reviewCancel: () => Promise<void>
  reviewClear: () => Promise<void>
  reviewToggle: (_ctx: unknown, input: ReviewToggleInput) => Promise<void>
  reviewSetWords: (_ctx: unknown, input: ReviewWordsInput) => Promise<void>
  reviewListenAgain: () => Promise<void>
  reviewPickOutput: () => Promise<string | null>
  reviewSetOutput: (_ctx: unknown, input: ReviewSetOutputInput) => Promise<void>
  reviewFix: () => Promise<void>
  reviewReveal: (_ctx: unknown, input: ReviewRevealInput) => Promise<void>
}
