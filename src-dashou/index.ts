import { definePluginApi, type PluginContext } from '@dashou/core'
import { Center } from './center'
import type {
  ConvertFinishInput,
  ConvertReadChunkInput,
  ConvertStartInput,
  ConvertWritePageInput,
  ConvertWritePdfInput
} from './contracts/convert.ts'
import type {
  OrganizeExecuteInput,
  OrganizePlanInput,
  OrganizeReviewInput,
  OrganizeScanInput,
  OrganizeUpdatePlanInput
} from './contracts/organize.ts'
import type {
  FilterPatchInput,
  FilterPatchRemoveInput,
  FilterPreviewInput,
  FilterRunInput,
  FilterScanInput
} from './contracts/filter.ts'
import type {
  SplitSetInput,
  SplitSetOutputInput,
  SplitStartInput
} from './contracts/split.ts'
import type {
  CameraAnalyzeInput,
  CameraChooseInput,
  CameraDropInput,
  CameraPathsInput,
  CameraPickInput,
  CameraPreviewInput,
  CameraSetOutputInput
} from './contracts/camera.ts'
import type {
  WatermarkModeInput,
  WatermarkOverlayInput,
  WatermarkPathsInput,
  WatermarkPickInput,
  WatermarkPresetNameInput,
  WatermarkPreviewInput,
  WatermarkRunInput,
  WatermarkSetOutputInput,
  WatermarkSetStyleInput,
  WatermarkTextInput
} from './contracts/watermark.ts'
import type {
  MixSetExportInput,
  MixSetOptionsInput,
  MixStartInput
} from './contracts/mix.ts'
import type {
  MergeCollectPathsInput,
  MergeRemoveInput,
  MergeReorderInput,
  MergeSetExportInput
} from './contracts/merge.ts'
import type {
  QuickBlockIndexInput,
  QuickCollectPathsInput,
  QuickCutIndexInput,
  QuickCutInput,
  QuickSetExportInput
} from './contracts/quick.ts'
import type {
  SubtitlePathsInput,
  SubtitleScriptInput,
  SubtitleSetOptionsInput,
  SubtitleSetOutputInput
} from './contracts/subtitle.ts'
import type {
  FrameModeInput,
  FrameModelInput,
  FramePathsInput,
  FramePickInput,
  FrameRunInput,
  FrameSaveFrameInput,
  FrameSetOutputInput
} from './contracts/frame.ts'
import type {
  MotionFocusInput,
  MotionFrameInput,
  MotionOptionsInput,
  MotionPathsInput,
  MotionSetOutputInput
} from './contracts/motion.ts'
import type {
  ReviewPathsInput,
  ReviewRevealInput,
  ReviewSetOutputInput,
  ReviewToggleInput,
  ReviewWordsInput
} from './contracts/review.ts'
import type {
  CompleteFfmpegInput,
  FfmpegProgressInput,
  ModelPackId,
  StartJobsInput
} from './types'

let center: Center | null = null

function getCenter(): Center {
  if (center === null) throw new Error('轻剪还没有准备好，请稍后再试。')
  return center
}

const plugin = definePluginApi({
  routes: {
    '/quick/preview': () => getCenter().quick.previewRoute()
  },

  async onReady(ctx: PluginContext) {
    center = new Center(ctx)
    await center.init()
    ctx.log('轻剪已启动', 'info')
  },

  async onBeforeQuit() {
    await center?.shutdown()
  },

  onError(error: unknown, ctx: PluginContext) {
    ctx.log(`运行出错：${error instanceof Error ? error.message : String(error)}`, 'error')
  },

  api: {
    bootstrap: async () => getCenter().bootstrap(),
    pickVideos: async (_ctx, kind: 'files' | 'folder') =>
      getCenter().pickVideos(kind === 'folder' ? 'folder' : 'files'),
    startJobs: async (_ctx, input: StartJobsInput) => getCenter().startJobs(input),
    cancelJob: async (_ctx, id: string) => {
      getCenter().cancelJob(id)
    },
    cancelAll: async () => {
      getCenter().cancelAll()
    },
    clearFinished: async () => {
      getCenter().clearFinished()
    },
    revealPath: async (_ctx, path: string) => getCenter().revealPath(path),
    downloadModel: async (_ctx, pack: ModelPackId) => getCenter().downloadModel(pack),
    cancelDownloadModel: async (_ctx, pack: ModelPackId) => getCenter().cancelDownloadModel(pack),
    reportFfmpegProgress: async (_ctx, input: FfmpegProgressInput) => {
      getCenter().reportFfmpegProgress(input)
    },
    completeFfmpeg: async (_ctx, input: CompleteFfmpegInput) => {
      getCenter().completeFfmpeg(input)
    },
    convertBootstrap: async () => getCenter().convertBootstrap(),
    convertProbeCapabilities: async () => getCenter().probeCapabilities(),
    convertPick: async (_ctx, kind: 'files' | 'folder') =>
      getCenter().pickConvert(kind === 'folder' ? 'folder' : 'files'),
    convertPickOutput: async () => getCenter().pickConvertOutput(),
    convertStart: async (_ctx, input: ConvertStartInput) => getCenter().convertStart(input),
    convertCancelJob: async (_ctx, id: string) => {
      getCenter().convertCancelJob(id)
    },
    convertCancelAll: async () => {
      getCenter().convertCancelAll()
    },
    convertClearFinished: async () => {
      getCenter().convertClearFinished()
    },
    convertRevealPath: async (_ctx, path: string) => getCenter().convertRevealPath(path),
    convertReadSource: async (_ctx, path: string) => getCenter().convertReadSource(path),
    convertReadChunk: async (_ctx, input: ConvertReadChunkInput) =>
      getCenter().convertReadChunk(input),
    convertWritePage: async (_ctx, input: ConvertWritePageInput) =>
      getCenter().convertWritePage(input),
    convertWritePdf: async (_ctx, input: ConvertWritePdfInput) =>
      getCenter().convertWritePdf(input),
    convertPrepareImage: async (_ctx, input: { jobId: string; path: string }) =>
      getCenter().convertPrepareImage(input),
    convertFinishJob: async (_ctx, input: ConvertFinishInput) =>
      getCenter().convertFinishJob(input),
    organizeBootstrap: async () => getCenter().organizeBootstrap(),
    organizePickSource: async () => getCenter().organizePickSource(),
    organizeScan: async (_ctx, input: OrganizeScanInput) => getCenter().organizeScan(input),
    organizePlan: async (_ctx, input: OrganizePlanInput) => getCenter().organizePlan(input),
    organizeUpdatePlan: async (_ctx, input: OrganizeUpdatePlanInput) =>
      getCenter().organizeUpdatePlan(input),
    organizeReview: async (_ctx, input: OrganizeReviewInput) => getCenter().organizeReview(input),
    organizeExecute: async (_ctx, input: OrganizeExecuteInput) =>
      getCenter().organizeExecute(input),
    organizeCancelJob: async (_ctx, id: string) => {
      getCenter().organizeCancelJob(id)
    },
    organizeCancelAll: async () => {
      getCenter().organizeCancelAll()
    },
    organizeClearFinished: async () => {
      getCenter().organizeClearFinished()
    },
    organizeRevealPath: async (_ctx, path: string) => getCenter().organizeRevealPath(path),
    filterBootstrap: async () => getCenter().filterBootstrap(),
    filterPick: async (_ctx, kind: 'files' | 'folder') =>
      getCenter().pickFilter(kind === 'folder' ? 'folder' : 'files'),
    filterScan: async (_ctx, input: FilterScanInput) => getCenter().filterScan(input),
    filterListen: async () => getCenter().filterListen(),
    filterPickPatch: async () => getCenter().pickFilterPatch(),
    filterSetPatch: async (_ctx, input: FilterPatchInput) => getCenter().filterSetPatch(input),
    filterRemovePatch: async (_ctx, input: FilterPatchRemoveInput) => getCenter().filterRemovePatch(input),
    filterPreview: async (_ctx, input: FilterPreviewInput) => getCenter().filterPreview(input),
    filterRun: async (_ctx, input: FilterRunInput) => getCenter().filterRun(input),
    filterCancelJob: async (_ctx, id: string) => {
      getCenter().filterCancelJob(id)
    },
    filterCancelAll: async () => {
      getCenter().filterCancelAll()
    },
    filterClearFinished: async () => {
      getCenter().filterClearFinished()
    },
    filterRevealPath: async (_ctx, path: string) => getCenter().filterRevealPath(path),
    splitBootstrap: async () => getCenter().splitBootstrap(),
    splitPickInput: async (_ctx, kind: 'file' | 'folder') =>
      getCenter().splitPickInput(kind === 'folder' ? 'folder' : 'file'),
    splitSetInput: async (_ctx, input: SplitSetInput) => getCenter().splitSetInput(input),
    splitPickOutput: async () => getCenter().splitPickOutput(),
    splitSetOutput: async (_ctx, input: SplitSetOutputInput) => getCenter().splitSetOutput(input),
    splitRun: async (_ctx, input: SplitStartInput) => getCenter().splitRun(input),
    splitCancelJob: async (_ctx, id: string) => {
      getCenter().splitCancelJob(id)
    },
    splitCancelAll: async () => {
      getCenter().splitCancelAll()
    },
    splitClearFinished: async () => {
      getCenter().splitClearFinished()
    },
    splitRevealPath: async (_ctx, path: string) => getCenter().splitRevealPath(path),
    mixBootstrap: async () => getCenter().mixBootstrap(),
    mixPickSource: async () => getCenter().mixPickSource(),
    mixPickExport: async () => getCenter().mixPickExport(),
    mixSetExport: async (_ctx, input: MixSetExportInput) => getCenter().mixSetExport(input),
    mixSetOptions: async (_ctx, input: MixSetOptionsInput) => {
      getCenter().mixSetOptions(input)
    },
    mixRun: async (_ctx, input: MixStartInput) => getCenter().mixRun(input),
    mixCancelJob: async (_ctx, id: string) => {
      getCenter().mixCancelJob(id)
    },
    mixCancelAll: async () => {
      getCenter().mixCancelAll()
    },
    mixClearFinished: async () => {
      getCenter().mixClearFinished()
    },
    mixRevealPath: async (_ctx, path: string) => getCenter().mixRevealPath(path),
    mergeBootstrap: async () => getCenter().mergeIpc.mergeBootstrap(),
    mergePick: async () => getCenter().mergeIpc.mergePick(),
    mergeCollectPaths: async (_ctx, input: MergeCollectPathsInput) =>
      getCenter().mergeIpc.mergeCollectPaths(input),
    mergeReorder: async (_ctx, input: MergeReorderInput) => {
      getCenter().mergeIpc.mergeReorder(input)
    },
    mergeRemove: async (_ctx, input: MergeRemoveInput) => {
      getCenter().mergeIpc.mergeRemove(input)
    },
    mergeClear: async () => {
      getCenter().mergeIpc.mergeClear()
    },
    mergePickExport: async () => getCenter().mergeIpc.mergePickExport(),
    mergeSetExport: async (_ctx, input: MergeSetExportInput) =>
      getCenter().mergeIpc.mergeSetExport(input),
    mergeRun: async () => getCenter().mergeIpc.mergeRun(),
    mergeCancelJob: async (_ctx, id: string) => {
      getCenter().mergeIpc.mergeCancelJob(id)
    },
    mergeCancelAll: async () => {
      getCenter().mergeIpc.mergeCancelAll()
    },
    mergeClearFinished: async () => {
      getCenter().mergeIpc.mergeClearFinished()
    },
    mergeRevealPath: async (_ctx, path: string) => getCenter().mergeIpc.mergeRevealPath(path),
    quickBootstrap: async () => getCenter().quick.api.quickBootstrap(),
    quickPick: async () => getCenter().quick.api.quickPick(),
    quickCollectPaths: async (_ctx, input: QuickCollectPathsInput) =>
      getCenter().quick.api.quickCollectPaths(input),
    quickAddCut: async (_ctx, input: QuickCutInput) =>
      getCenter().quick.api.quickAddCut(input),
    quickRemoveCut: async (_ctx, input: QuickCutIndexInput) =>
      getCenter().quick.api.quickRemoveCut(input),
    quickToggleBlock: async (_ctx, input: QuickBlockIndexInput) =>
      getCenter().quick.api.quickToggleBlock(input),
    quickClearCuts: async () => getCenter().quick.api.quickClearCuts(),
    quickPickExport: async () => getCenter().quick.api.quickPickExport(),
    quickSetExport: async (_ctx, input: QuickSetExportInput) =>
      getCenter().quick.api.quickSetExport(input),
    quickRun: async () => getCenter().quick.api.quickRun(),
    quickCancelJob: async (_ctx, id: string) => getCenter().quick.api.quickCancelJob(id),
    quickCancelAll: async () => getCenter().quick.api.quickCancelAll(),
    quickClearFinished: async () => getCenter().quick.api.quickClearFinished(),
    quickRevealPath: async (_ctx, path: string) => getCenter().quick.api.quickRevealPath(path),
    cameraBootstrap: async () => getCenter().cameraIpc.cameraBootstrap(),
    cameraPick: async (_ctx, input: CameraPickInput) => getCenter().cameraIpc.cameraPick(input),
    cameraCollectPaths: async (_ctx, input: CameraPathsInput) => getCenter().cameraIpc.cameraCollectPaths(input),
    cameraAnalyze: async (_ctx, input: CameraAnalyzeInput) => getCenter().cameraIpc.cameraAnalyze(input),
    cameraChoose: async (_ctx, input: CameraChooseInput) => getCenter().cameraIpc.cameraChoose(input),
    cameraDrop: async (_ctx, input: CameraDropInput) => getCenter().cameraIpc.cameraDrop(input),
    cameraPreview: async (_ctx, input: CameraPreviewInput) => getCenter().cameraIpc.cameraPreview(input),
    cameraPickOutput: async () => getCenter().cameraIpc.cameraPickOutput(),
    cameraSetOutput: async (_ctx, input: CameraSetOutputInput) =>
      getCenter().cameraIpc.cameraSetOutput(input),
    cameraRun: async () => getCenter().cameraIpc.cameraRun(),
    cameraCancel: async () => {
      getCenter().cameraIpc.cameraCancel()
    },
    cameraClearResult: async () => {
      getCenter().cameraIpc.cameraClearResult()
    },
    cameraRevealPath: async (_ctx, path: string) => getCenter().cameraIpc.cameraRevealPath(path),
    cameraOpenCheck: async () => getCenter().cameraIpc.cameraOpenCheck(),
    watermarkBootstrap: async () => getCenter().watermarkIpc.watermarkBootstrap(),
    watermarkPick: async (_ctx, input: WatermarkPickInput) => getCenter().watermarkIpc.watermarkPick(input),
    watermarkCollectPaths: async (_ctx, input: WatermarkPathsInput) => getCenter().watermarkIpc.watermarkCollectPaths(input),
    watermarkClearFiles: async () => { getCenter().watermarkIpc.watermarkClearFiles() },
    watermarkSetMode: async (_ctx, input: WatermarkModeInput) => { getCenter().watermarkIpc.watermarkSetMode(input) },
    watermarkSetText: async (_ctx, input: WatermarkTextInput) => { getCenter().watermarkIpc.watermarkSetText(input) },
    watermarkSetStyle: async (_ctx, input: WatermarkSetStyleInput) => getCenter().watermarkIpc.watermarkSetStyle(input),
    watermarkSavePreset: async (_ctx, input: WatermarkPresetNameInput) => getCenter().watermarkIpc.watermarkSavePreset(input),
    watermarkApplyPreset: async (_ctx, input: WatermarkPresetNameInput) => getCenter().watermarkIpc.watermarkApplyPreset(input),
    watermarkDeletePreset: async (_ctx, input: WatermarkPresetNameInput) => getCenter().watermarkIpc.watermarkDeletePreset(input),
    watermarkPickImage: async () => getCenter().watermarkIpc.watermarkPickImage(),
    watermarkImage: async () => getCenter().watermarkIpc.watermarkImage(),
    watermarkPutOverlay: async (_ctx, input: WatermarkOverlayInput) => getCenter().watermarkIpc.watermarkPutOverlay(input),
    watermarkPreview: async (_ctx, input: WatermarkPreviewInput) => getCenter().watermarkIpc.watermarkPreview(input),
    watermarkPickOutput: async () => getCenter().watermarkIpc.watermarkPickOutput(),
    watermarkSetOutput: async (_ctx, input: WatermarkSetOutputInput) => getCenter().watermarkIpc.watermarkSetOutput(input),
    watermarkRun: async (_ctx, input: WatermarkRunInput) => getCenter().watermarkIpc.watermarkRun(input),
    watermarkCancel: async () => { getCenter().watermarkIpc.watermarkCancel() },
    watermarkClearResult: async () => { getCenter().watermarkIpc.watermarkClearResult() },
    watermarkRevealPath: async (_ctx, path: string) => getCenter().watermarkIpc.watermarkRevealPath(path),
    subtitleBootstrap: async () => getCenter().subtitleIpc.subtitleBootstrap(),
    subtitlePick: async () => getCenter().subtitleIpc.subtitlePick(),
    subtitleCollectPaths: async (_ctx, input: SubtitlePathsInput) => getCenter().subtitleIpc.subtitleCollectPaths(input),
    subtitleClearFile: async () => { getCenter().subtitleIpc.subtitleClearFile() },
    subtitlePickScript: async () => getCenter().subtitleIpc.subtitlePickScript(),
    subtitleClearScript: async () => { getCenter().subtitleIpc.subtitleClearScript() },
    subtitleSetScript: async (_ctx, input: SubtitleScriptInput) => { getCenter().subtitleIpc.subtitleSetScript(input) },
    subtitleSetOptions: async (_ctx, input: SubtitleSetOptionsInput) => getCenter().subtitleIpc.subtitleSetOptions(input),
    subtitlePickOutput: async () => getCenter().subtitleIpc.subtitlePickOutput(),
    subtitleSetOutput: async (_ctx, input: SubtitleSetOutputInput) => getCenter().subtitleIpc.subtitleSetOutput(input),
    subtitleRun: async () => getCenter().subtitleIpc.subtitleRun(),
    subtitleCancel: async () => { getCenter().subtitleIpc.subtitleCancel() },
    subtitleClearResult: async () => { getCenter().subtitleIpc.subtitleClearResult() },
    subtitleRevealPath: async (_ctx, path: string) => getCenter().subtitleIpc.subtitleRevealPath(path),
    frameBootstrap: async () => getCenter().frame.api.frameBootstrap(),
    framePick: async (_ctx, input: FramePickInput) => getCenter().frame.api.framePick(input),
    frameCollectPaths: async (_ctx, input: FramePathsInput) =>
      getCenter().frame.api.frameCollectPaths(input),
    frameSetModel: async (_ctx, input: FrameModelInput) =>
      getCenter().frame.api.frameSetModel(input),
    frameSetMode: async (_ctx, input: FrameModeInput) => {
      getCenter().frame.api.frameSetMode(input)
    },
    frameSaveFrame: async (_ctx, input: FrameSaveFrameInput) =>
      getCenter().frame.api.frameSaveFrame(input),
    framePickOutput: async () => getCenter().frame.api.framePickOutput(),
    frameSetOutput: async (_ctx, input: FrameSetOutputInput) =>
      getCenter().frame.api.frameSetOutput(input),
    frameRun: async (_ctx, input: FrameRunInput) => getCenter().frame.api.frameRun(input),
    frameCancel: async () => {
      getCenter().frame.api.frameCancel()
    },
    frameClearResult: async () => {
      getCenter().frame.api.frameClearResult()
    },
    frameRevealPath: async (_ctx, path: string) => getCenter().frame.api.frameRevealPath(path),
    motionBootstrap: async () => getCenter().motion.api.motionBootstrap(),
    motionPick: async () => getCenter().motion.api.motionPick(),
    motionCollectPaths: async (_ctx, input: MotionPathsInput) =>
      getCenter().motion.api.motionCollectPaths(input),
    motionClearFiles: async () => getCenter().motion.api.motionClearFiles(),
    motionSetOptions: async (_ctx, input: MotionOptionsInput) =>
      getCenter().motion.api.motionSetOptions(input),
    motionToggleFocus: async (_ctx, input: MotionFocusInput) =>
      getCenter().motion.api.motionToggleFocus(input),
    motionFrame: async (_ctx, input: MotionFrameInput) =>
      getCenter().motion.api.motionFrame(input),
    motionPickOutput: async () => getCenter().motion.api.motionPickOutput(),
    motionSetOutput: async (_ctx, input: MotionSetOutputInput) =>
      getCenter().motion.api.motionSetOutput(input),
    motionRun: async () => getCenter().motion.api.motionRun(),
    motionCancel: async () => {
      getCenter().motion.api.motionCancel()
    },
    motionClearResult: async () => {
      getCenter().motion.api.motionClearResult()
    },
    motionOpenPath: async (_ctx, path: string) => getCenter().motion.api.motionOpenPath(path),
    motionRevealPath: async (_ctx, path: string) => getCenter().motion.api.motionRevealPath(path),
    reviewBootstrap: async () => getCenter().review.api.reviewBootstrap(),
    reviewPick: async () => getCenter().review.api.reviewPick(),
    reviewCollectPaths: async (_ctx, input: ReviewPathsInput) =>
      getCenter().review.api.reviewCollectPaths(input),
    reviewRun: async () => getCenter().review.api.reviewRun(),
    reviewCancel: async () => {
      getCenter().review.api.reviewCancel()
    },
    reviewClear: async () => {
      getCenter().review.api.reviewClear()
    },
    reviewToggle: async (_ctx, input: ReviewToggleInput) => {
      getCenter().review.api.reviewToggle(input)
    },
    reviewSetWords: async (_ctx, input: ReviewWordsInput) =>
      getCenter().review.api.reviewSetWords(input),
    reviewListenAgain: async () => getCenter().review.api.reviewListenAgain(),
    reviewPickOutput: async () => getCenter().review.api.reviewPickOutput(),
    reviewSetOutput: async (_ctx, input: ReviewSetOutputInput) =>
      getCenter().review.api.reviewSetOutput(input),
    reviewFix: async () => getCenter().review.api.reviewFix(),
    reviewReveal: async (_ctx, input: ReviewRevealInput) =>
      getCenter().review.api.reviewReveal(input)
  }
})

export default plugin
export type Api = typeof plugin.api
