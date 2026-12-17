import type { PluginContext } from '@dashou/core'
import { FfmpegBridge } from './ffmpeg'
import { JobQueue } from './jobs'
import { ModelManager } from './model'
import { pickVideos } from './pick'
import {
  type BootstrapState,
  type CompleteFfmpegInput,
  type PickedResult,
  type SeparateMode,
  type StartJobsInput,
  type StartJobsResult
} from './types'

const MODES: SeparateMode[] = ['vocals', 'accompaniment', 'both']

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
    return {
      version: info.version,
      platform: process.platform,
      model: this.model.snapshot(),
      jobs: this.queue.snapshot()
    }
  }

  downloadModel(): ReturnType<ModelManager['startDownload']> {
    return this.model.startDownload()
  }

  cancelDownloadModel(): ReturnType<ModelManager['cancelDownload']> {
    return this.model.cancelDownload()
  }

  pickVideos(kind: 'files' | 'folder'): Promise<PickedResult> {
    return pickVideos(this.ctx, kind)
  }

  startJobs(input: StartJobsInput): StartJobsResult {
    const mode = MODES.includes(input?.mode) ? input.mode : null
    if (mode === null) throw new Error('请选择要保留的内容。')
    const files = Array.isArray(input?.files) ? input.files.filter((item) => typeof item === 'string') : []
    return this.queue.start(files, mode)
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
    if (typeof path !== 'string' || path === '') return
    await this.ctx.opener.revealItemInDir(path)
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
}
