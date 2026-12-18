import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { FfmpegBridge } from './ffmpeg'
import { JobQueue } from './jobs'
import { MODEL_PACK_IDS, ModelManager } from './model'
import { pickVideos } from './pick'
import { SOUND_ACTIONS, isSoundFile } from './features/sound/rules'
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

  constructor(private readonly ctx: PluginContext) {
    const emit = (name: string, payload: unknown): void => {
      ctx.event.emit(name, payload)
    }
    this.model = new ModelManager(ctx, emit)
    this.bridge = new FfmpegBridge(emit, (message) => ctx.log(message, 'warn'))
    this.queue = new JobQueue(ctx, this.model, this.bridge)
  }

  async init(): Promise<void> {
    await this.model.init()
  }

  async bootstrap(): Promise<BootstrapState> {
    const info = await this.ctx.plugin.info()
    const models = this.model.snapshots()
    return {
      version: info.version,
      platform: process.platform,
      model: models.separate,
      models,
      jobs: this.queue.snapshot()
    }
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
    const files = Array.isArray(input.files)
      ? input.files.filter(
          (item) => typeof item === 'string' && isSoundFile(item) && existsSync(item)
        )
      : []
    return this.queue.start(files, action, mode)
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
    const known = this.queue.snapshot().jobs.some((job) =>
      job.outputs.some((output) => resolve(output) === target)
    )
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
    return this.queue.shutdown()
  }

  private packOf(pack: ModelPackId): ModelPackId {
    return MODEL_PACK_IDS.includes(pack) ? pack : 'separate'
  }
}
