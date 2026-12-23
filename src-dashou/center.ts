import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { FfmpegBridge } from './ffmpeg'
import { JobQueue } from './jobs'
import { MODEL_PACK_IDS, ModelManager } from './model'
import { pickConvertFiles, pickConvertOutputDir, pickFilterFiles, pickOrganizeSource, pickVideos } from './pick'
import { SidecarRunner } from './sidecar'
import { SOUND_ACTIONS, isSoundFile } from './features/sound/rules'
import { FfmpegCapabilities } from './features/convert/capabilities.ts'
import { ConvertQueue } from './features/convert/queue.ts'
import { OrganizeService } from './features/organize/service.ts'
import { FilterService } from './features/filter/service.ts'
import { SplitService } from './features/split/service.ts'
import { MixService } from './features/mix/service.ts'
import { MergeService } from './features/merge/service.ts'
import { mergeCenter, type MergeCenter } from './features/merge/ipc.ts'
import { MERGE_EVENT } from './contracts/merge.ts'
import { CameraService } from './features/camera/service.ts'
import { cameraCenter, type CameraCenter } from './features/camera/ipc.ts'
import { WatermarkService } from './features/watermark/service.ts'
import { watermarkCenter, type WatermarkCenter } from './features/watermark/ipc.ts'
import { WATERMARK_EVENT } from './contracts/watermark.ts'
import { SubtitleService } from './features/subtitle/service.ts'
import { subtitleCenter, type SubtitleCenter } from './features/subtitle/ipc.ts'
import { SUBTITLE_EVENT } from './contracts/subtitle.ts'
import { FrameModule } from './features/frame/module.ts'
import { MotionModule } from './features/motion/module.ts'
import { ReviewModule } from './features/review/module.ts'
import { QuickModule } from './features/quick/module.ts'
import { IslandProgress } from './islandProgress.ts'
import { CONVERT_CAPABILITIES_EVENT } from './contracts/convert.ts'
import {
  ORGANIZE_EVENT,
  type OrganizeBootstrap,
  type OrganizeExecuteInput,
  type OrganizePickSourceResult,
  type OrganizePlanInput,
  type OrganizePlanView,
  type OrganizeReviewInput,
  type OrganizeScanInput,
  type OrganizeUpdatePlanInput
} from './contracts/organize.ts'
import {
  FILTER_EVENT,
  type FilterBootstrap,
  type FilterPatchInput,
  type FilterPatchRemoveInput,
  type FilterPickPatchResult,
  type FilterPreviewInput,
  type FilterPreviewResult,
  type FilterRunInput,
  type FilterScanInput
} from './contracts/filter.ts'
import {
  SPLIT_EVENT,
  type SplitBootstrap,
  type SplitPickResult,
  type SplitSetInput,
  type SplitSetOutputInput,
  type SplitStartInput
} from './contracts/split.ts'
import { CAMERA_EVENT } from './contracts/camera.ts'
import {
  MIX_EVENT,
  type MixBootstrap,
  type MixPickSourceResult,
  type MixSetExportInput,
  type MixSetOptionsInput,
  type MixStartInput
} from './contracts/mix.ts'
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
import {
  type BootstrapState,
  type CompleteFfmpegInput,
  type FfmpegProgressInput,
  type ModelPackId,
  type PickedResult,
  type SeparateMode,
  type SoundAction,
  type StartJobsInput,
  type StartJobsResult
} from './types'

const MODES: SeparateMode[] = ['vocals', 'music', 'both']
export class Center {
  readonly model: ModelManager
  readonly bridge: FfmpegBridge
  readonly queue: JobQueue
  readonly capabilities: FfmpegCapabilities
  readonly convert: ConvertQueue
  readonly organize: OrganizeService
  readonly filter: FilterService
  readonly split: SplitService
  readonly mix: MixService
  readonly merge: MergeService
  readonly mergeIpc: MergeCenter
  readonly camera: CameraService
  readonly cameraIpc: CameraCenter
  readonly watermark: WatermarkService
  readonly watermarkIpc: WatermarkCenter
  readonly subtitle: SubtitleService
  readonly subtitleIpc: SubtitleCenter
  readonly frame: FrameModule
  readonly motion: MotionModule
  readonly review: ReviewModule
  readonly quick: QuickModule

  constructor(private readonly ctx: PluginContext) {
    const island = new IslandProgress(ctx)
    const emit = (name: string, payload: unknown): void => {
      island.observe(name, payload); ctx.event.emit(name, payload)
    }
    this.model = new ModelManager(ctx, emit)
    this.bridge = new FfmpegBridge(emit, (message) => ctx.log(message, 'warn'))
    this.queue = new JobQueue(ctx, this.model, this.bridge)
    this.capabilities = new FfmpegCapabilities(this.bridge, (snapshot) => {
      emit(CONVERT_CAPABILITIES_EVENT, snapshot)
    })
    this.convert = new ConvertQueue(ctx, this.bridge)
    this.organize = new OrganizeService(
      ctx,
      this.bridge,
      new SidecarRunner(ctx),
      this.model,
      (state) => emit(ORGANIZE_EVENT, state)
    )
    this.filter = new FilterService(
      ctx,
      this.bridge,
      new SidecarRunner(ctx),
      this.model,
      this.capabilities,
      (state) => emit(FILTER_EVENT, state)
    )
    this.split = new SplitService(ctx, this.bridge, (state) => emit(SPLIT_EVENT, state))
    this.mix = new MixService(ctx, this.bridge, this.capabilities, (state) => emit(MIX_EVENT, state))
    this.merge = new MergeService(ctx, this.bridge, this.capabilities, (state) => emit(MERGE_EVENT, state))
    this.mergeIpc = mergeCenter(this.merge)
    this.camera = new CameraService(ctx, this.bridge, this.capabilities, (state) => emit(CAMERA_EVENT, state))
    this.cameraIpc = cameraCenter(this.camera)
    this.watermark = new WatermarkService(ctx, this.bridge, this.capabilities, (state) => emit(WATERMARK_EVENT, state))
    this.watermarkIpc = watermarkCenter(this.watermark)
    this.subtitle = new SubtitleService(ctx, this.bridge, new SidecarRunner(ctx), this.model, (state) => emit(SUBTITLE_EVENT, state))
    this.subtitleIpc = subtitleCenter(this.subtitle)
    this.frame = new FrameModule(ctx, this.bridge, emit)
    this.motion = new MotionModule(ctx, this.bridge, emit)
    this.review = new ReviewModule(ctx, this.bridge, this.model, emit)
    this.quick = new QuickModule(ctx, this.bridge, this.capabilities, emit)
  }

  async init(): Promise<void> {
    await this.model.init()
    await this.organize.init()
    this.filter.init()
    await this.watermark.init()
    await this.subtitle.init()
    await this.frame.init(); await this.motion.init(); await this.review.init(); await this.quick.init()
  }

  async bootstrap(): Promise<BootstrapState> {
    const info = await this.ctx.plugin.info()
    const models = this.model.snapshots()
    return {
      version: info.version,
      platform: process.platform,
      model: models.separate,
      models,
      jobs: this.queue.snapshot(),
      convert: this.convertBootstrap(),
      organize: this.organize.bootstrap(),
      filter: this.filter.bootstrap(),
      split: this.split.bootstrap(),
      mix: this.mix.bootstrap(), merge: this.merge.bootstrap(),
      camera: this.camera.bootstrap(),
      watermark: this.watermark.bootstrap(),
      subtitle: this.subtitle.bootstrap(),
      frame: this.frame.bootstrap(), motion: this.motion.bootstrap(), review: this.review.bootstrap(),
      quick: this.quick.bootstrap()
    }
  }

  convertBootstrap(): ConvertBootstrap {
    return {
      jobs: this.convert.snapshot(),
      capabilities: this.capabilities.current()
    }
  }

  probeCapabilities(): Promise<ConvertCapabilities> {
    return this.capabilities.ensure()
  }

  async pickConvert(kind: 'files' | 'folder'): Promise<PickedResult> {
    const result = await pickConvertFiles(this.ctx, kind)
    this.convert.rememberSources(result.files.map((file) => file.path))
    return result
  }

  async pickConvertOutput(): Promise<string | null> {
    const dir = await pickConvertOutputDir(this.ctx)
    this.convert.rememberOutputDir(dir)
    return dir
  }

  convertStart(input: ConvertStartInput): Promise<ConvertStartResult> {
    return this.convert.start(input)
  }

  convertCancelJob(id: string): void {
    if (typeof id === 'string') this.convert.cancelJob(id)
  }

  convertCancelAll(): void { this.convert.cancelAll() }
  convertClearFinished(): void { this.convert.clearFinished() }

  convertRevealPath(path: string): Promise<void> {
    return this.revealPath(path)
  }

  convertReadSource(path: string): Promise<ConvertBinary> {
    return this.convert.readSource(path)
  }

  convertReadChunk(input: ConvertReadChunkInput): Promise<ConvertChunk> {
    return this.convert.readChunk(input.path, input.offset, input.length)
  }

  convertWritePage(input: ConvertWritePageInput): Promise<ConvertWriteResult> {
    return this.convert.writePage(input)
  }

  convertWritePdf(input: ConvertWritePdfInput): Promise<ConvertWriteResult> {
    return this.convert.writePdf(input)
  }

  convertPrepareImage(input: { jobId: string; path: string }): Promise<ConvertPreparedImage> {
    return this.convert.prepareImage(input)
  }

  convertFinishJob(input: ConvertFinishInput): Promise<void> {
    return this.convert.finishJob(input)
  }

  organizeBootstrap(): OrganizeBootstrap {
    return this.organize.bootstrap()
  }

  async organizePickSource(): Promise<OrganizePickSourceResult> {
    const picked = await pickOrganizeSource(this.ctx)
    if (!picked.canceled) await this.organize.rememberSource(picked.root)
    return picked
  }

  organizeScan(input: OrganizeScanInput): Promise<void> {
    return this.organize.startScan(input)
  }

  organizePlan(input: OrganizePlanInput): OrganizePlanView {
    return this.organize.openPlan(input)
  }

  organizeUpdatePlan(input: OrganizeUpdatePlanInput): OrganizePlanView {
    return this.organize.updatePlan(input)
  }

  organizeReview(input: OrganizeReviewInput): Promise<void> {
    return this.organize.reviewPlan(input)
  }

  organizeExecute(input: OrganizeExecuteInput): Promise<void> {
    return this.organize.executePlan(input)
  }

  organizeCancelJob(id: string): void {
    if (typeof id === 'string') this.organize.cancelJob(id)
  }

  organizeCancelAll(): void {
    this.organize.cancelAll()
  }

  organizeClearFinished(): void {
    this.organize.clearFinished()
  }

  organizeRevealPath(path: string): Promise<void> {
    return this.organize.revealPath(path)
  }

  filterBootstrap(): FilterBootstrap {
    return this.filter.bootstrap()
  }

  pickFilter(kind: 'files' | 'folder'): Promise<PickedResult> {
    return pickFilterFiles(this.ctx, kind)
  }

  filterScan(input: FilterScanInput): Promise<void> {
    return this.filter.scan(input)
  }

  filterListen(): Promise<void> {
    return this.filter.listen()
  }

  pickFilterPatch(): Promise<FilterPickPatchResult> {
    return this.filter.pickPatch()
  }

  filterSetPatch(input: FilterPatchInput): Promise<void> {
    return this.filter.setPatch(input)
  }

  filterRemovePatch(input: FilterPatchRemoveInput): Promise<void> {
    return this.filter.removePatch(input)
  }

  filterPreview(input: FilterPreviewInput): Promise<FilterPreviewResult> {
    return this.filter.preview(input)
  }

  filterRun(input: FilterRunInput): Promise<void> {
    return this.filter.run(input)
  }

  filterCancelJob(id: string): void {
    if (typeof id === 'string') this.filter.cancelJob(id)
  }

  filterCancelAll(): void { this.filter.cancelAll() }
  filterClearFinished(): void { this.filter.clearFinished() }

  filterRevealPath(path: string): Promise<void> {
    return this.filter.revealPath(path)
  }

  splitBootstrap(): SplitBootstrap {
    return this.split.bootstrap()
  }

  splitPickInput(kind: 'file' | 'folder'): Promise<SplitPickResult> {
    return this.split.pickInput(kind === 'folder' ? 'folder' : 'file')
  }

  splitSetInput(input: SplitSetInput): Promise<void> {
    return this.split.setInput(input)
  }

  splitPickOutput(): Promise<string | null> {
    return this.split.pickOutput()
  }

  splitSetOutput(input: SplitSetOutputInput): Promise<void> {
    return this.split.setOutputDir(input)
  }

  splitRun(input: SplitStartInput): Promise<void> {
    return this.split.run(input)
  }

  splitCancelJob(id: string): void {
    if (typeof id === 'string') this.split.cancelJob(id)
  }

  splitCancelAll(): void { this.split.cancelAll() }

  splitClearFinished(): void { this.split.clearFinished() }

  splitRevealPath(path: string): Promise<void> {
    return this.split.revealPath(path)
  }

  mixBootstrap(): MixBootstrap {
    return this.mix.bootstrap()
  }

  mixPickSource(): Promise<MixPickSourceResult> {
    return this.mix.pickSource()
  }

  mixPickExport(): Promise<string | null> {
    return this.mix.pickExport()
  }

  mixSetExport(input: MixSetExportInput): Promise<void> {
    return this.mix.setExport(input)
  }

  mixSetOptions(input: MixSetOptionsInput): void {
    this.mix.setOptions(input)
  }

  mixRun(input: MixStartInput): Promise<void> {
    return this.mix.run(input)
  }

  mixCancelJob(id: string): void {
    if (typeof id === 'string') this.mix.cancelJob(id)
  }

  mixCancelAll(): void { this.mix.cancelAll() }

  mixClearFinished(): void { this.mix.clearFinished() }

  mixRevealPath(path: string): Promise<void> {
    return this.mix.revealPath(path)
  }

  downloadModel(pack: ModelPackId): ReturnType<ModelManager['startDownload']> {
    return this.model.startDownload(this.packOf(pack))
  }

  cancelDownloadModel(pack: ModelPackId): ReturnType<ModelManager['cancelDownload']> {
    return this.model.cancelDownload(this.packOf(pack))
  }

  pickVideos(kind: 'files' | 'folder'): Promise<PickedResult> {
    return pickVideos(this.ctx, kind)
  }

  startJobs(input: StartJobsInput): StartJobsResult {
    if (!input || typeof input !== 'object') throw new Error('请选择要做的事。')
    const action: SoundAction | null = SOUND_ACTIONS.includes(input.action) ? input.action : null
    if (action === null) throw new Error('请选择要做的事。')
    const mode = MODES.includes(input.mode) ? input.mode : 'both'
    const mergeVideo = input.mergeVideo === true
    const files = Array.isArray(input.files)
      ? input.files.filter(
          (item) => typeof item === 'string' && isSoundFile(item) && existsSync(item)
        )
      : []
    return this.queue.start(files, action, mode, mergeVideo)
  }

  cancelJob(id: string): void {
    if (typeof id === 'string') this.queue.cancelJob(id)
  }

  cancelAll(): void {
    this.queue.cancelAll()
  }

  clearFinished(): void {
    this.queue.clearFinished()
  }

  async revealPath(path: string): Promise<void> {
    if (typeof path !== 'string' || path.trim() === '') throw new Error('找不到要显示的文件。')
    const target = resolve(path)
    const known =
      this.queue.snapshot().jobs.some((job) =>
        job.outputs.some((output) => resolve(output) === target)
      ) || this.convert.hasOutput(target)
    if (!known) {
      const info = await stat(target).catch(() => null)
      if (info === null || !info.isFile()) throw new Error('找不到要显示的文件。')
    }
    await this.ctx.opener.revealItemInDir(target)
  }

  reportFfmpegProgress(input: FfmpegProgressInput): void {
    if (!input || typeof input.runId !== 'string') return
    this.bridge.progress({
      runId: input.runId,
      percent: typeof input.percent === 'number' ? input.percent : 0
    })
  }
  completeFfmpeg(input: CompleteFfmpegInput): void {
    if (!input || typeof input.runId !== 'string') return
    this.bridge.complete({
      runId: input.runId,
      code: typeof input.code === 'number' ? input.code : -1,
      logs: typeof input.logs === 'string' ? input.logs : ''
    })
  }
  shutdown(): Promise<void> {
    return Promise.all([
      this.queue.shutdown(), this.convert.shutdown(), this.organize.shutdown(), this.filter.shutdown(),
      this.split.shutdown(), this.mix.shutdown(), this.merge.shutdown(), this.camera.shutdown(), this.watermark.shutdown(), this.subtitle.shutdown(), this.frame.shutdown(), this.motion.shutdown(), this.review.shutdown(), this.quick.shutdown()
    ]).then(() => undefined)
  }
  private packOf(pack: ModelPackId): ModelPackId {
    return MODEL_PACK_IDS.includes(pack) ? pack : 'separate'
  }
}
