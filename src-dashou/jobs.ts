import { randomUUID } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from './ffmpeg'
import type { ModelManager } from './model'
import { SidecarRunner } from './sidecar'
import { CanceledError, canceledError, conclusionText, errorText } from './lib/util'
import { createUniqueFolder, fileExistsSync, pathKey, removeIfEmpty } from './lib/fsUtil'
import { processSoundJob, type OutputContext } from './features/sound/service'
import { MIYIN_BATCH_FOLDER_PREFIX, timestampedFolderName } from './features/sound/rules'
import {
  EVENTS,
  type JobItem,
  type JobState,
  type SeparateMode,
  type SoundAction,
  type StartJobsResult
} from './types'

const EMIT_INTERVAL_MS = 120

interface BatchState {
  single: boolean
  folder: string | null
  reserved: Set<string>
  remaining: number
}

interface JobMeta {
  batchId: string
}

/** 任务队列：逐个小文件顺序处理；同一次提交的多个文件共用同一个新建输出文件夹。 */
export class JobQueue {
  private readonly jobs: JobItem[] = []
  private readonly meta = new Map<string, JobMeta>()
  private readonly batches = new Map<string, BatchState>()
  private readonly sidecar: SidecarRunner
  private loop: Promise<void> | null = null
  private currentId: string | null = null
  private currentAbort: AbortController | null = null
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly model: ModelManager,
    private readonly bridge: FfmpegBridge
  ) {
    this.sidecar = new SidecarRunner(ctx)
  }

  snapshot(): JobState {
    return {
      jobs: this.jobs.map((job) => ({ ...job, outputs: [...job.outputs] })),
      running: this.loop !== null,
      currentId: this.currentId
    }
  }

  start(
    files: string[],
    action: SoundAction,
    mode: SeparateMode,
    mergeVideo = false
  ): StartJobsResult {
    const pack = action === 'separate' ? 'separate' : action === 'denoise' ? 'denoise' : null
    if (pack !== null && !this.model.isReady(pack)) return { jobIds: [], modelReady: false }
    const accepted: string[] = []
    const seen = new Set<string>()
    for (const path of files) {
      if (typeof path !== 'string' || path === '') continue
      const key = pathKey(path)
      if (seen.has(key)) continue
      seen.add(key)
      accepted.push(path)
    }
    if (accepted.length === 0) throw new Error('没有可以处理的视频或音频。')
    const batchId = randomUUID()
    const batch: BatchState = {
      single: accepted.length === 1,
      folder: null,
      reserved: new Set<string>(),
      remaining: accepted.length
    }
    this.batches.set(batchId, batch)
    const ids: string[] = []
    for (const path of accepted) {
      const id = randomUUID()
      this.jobs.push({
        id,
        path,
        name: basename(path),
        action,
        mode,
        mergeVideo: action === 'separate' && mergeVideo,
        status: 'pending',
        progress: 0,
        message: '',
        outputs: []
      })
      this.meta.set(id, { batchId })
      ids.push(id)
    }
    this.emitJobs(true)
    if (this.loop === null) this.loop = this.runLoop()
    return { jobIds: ids, modelReady: true }
  }

  cancelJob(id: string): void {
    const job = this.jobs.find((item) => item.id === id)
    if (!job) return
    if (job.status === 'pending') {
      job.status = 'canceled'
      job.message = '已取消'
      this.releaseBatch(job.id)
      this.emitJobs(true)
      return
    }
    if (job.id === this.currentId) this.currentAbort?.abort()
  }

  cancelAll(): void {
    let changed = false
    for (const job of this.jobs) {
      if (job.status === 'pending') {
        job.status = 'canceled'
        job.message = '已取消'
        this.releaseBatch(job.id)
        changed = true
      }
    }
    this.currentAbort?.abort()
    if (changed) this.emitJobs(true)
  }

  clearFinished(): void {
    for (let index = this.jobs.length - 1; index >= 0; index -= 1) {
      const job = this.jobs[index]
      if (job.id === this.currentId) continue
      if (job.status === 'done' || job.status === 'failed' || job.status === 'canceled') {
        this.jobs.splice(index, 1)
      }
    }
    this.emitJobs(true)
  }

  async shutdown(): Promise<void> {
    this.cancelAll()
    this.bridge.cancelAll()
    await this.sidecar.killAll()
    if (this.loop) {
      await Promise.race([
        this.loop.catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 3000))
      ])
    }
    this.emitJobs(true)
  }

  private async runLoop(): Promise<void> {
    try {
      for (;;) {
        const next = this.jobs.find((job) => job.status === 'pending')
        if (!next) break
        this.currentId = next.id
        const controller = new AbortController()
        this.currentAbort = controller
        try {
          await this.process(next, controller.signal)
        } finally {
          this.currentId = null
          this.currentAbort = null
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      this.loop = null
      this.currentId = null
      this.currentAbort = null
      this.emitJobs(true)
    }
  }

  private async folderOf(batch: BatchState, job: JobItem): Promise<string> {
    if (batch.folder !== null) return batch.folder
    if (batch.single) {
      batch.folder = dirname(job.path)
      return batch.folder
    }
    const folder = await createUniqueFolder(
      dirname(job.path),
      timestampedFolderName(MIYIN_BATCH_FOLDER_PREFIX, new Date())
    )
    batch.folder = folder
    return folder
  }

  private async process(job: JobItem, signal: AbortSignal): Promise<void> {
    const batch = this.batches.get(this.meta.get(job.id)?.batchId ?? '')
    const jobReserved: string[] = []
    try {
      if (!batch) throw new Error('任务状态丢失，请重新提交。')
      const folder = await this.folderOf(batch, job)
      const out: OutputContext = {
        folder,
        single: batch.single,
        taken: (candidate) =>
          batch.reserved.has(pathKey(candidate)) || fileExistsSync(candidate),
        reserve: (path) => {
          const key = pathKey(path)
          batch.reserved.add(key)
          jobReserved.push(key)
        },
        update: (status, progress, force) => {
          job.status = status
          job.progress = Math.min(1, Math.max(0, progress))
          this.emitJobs(force === true)
        }
      }
      const result = await processSoundJob(
        { ctx: this.ctx, bridge: this.bridge, sidecar: this.sidecar, model: this.model },
        job,
        signal,
        out
      )
      let invalid = false
      for (const path of result.outputs) {
        const info = await stat(path).catch(() => null)
        if (info === null || info.size === 0) invalid = true
      }
      if (invalid) {
        for (const path of result.outputs) await rm(path, { force: true }).catch(() => undefined)
        throw new Error('文件没有保存成功，请重试。')
      }
      if (signal.aborted) {
        for (const path of result.outputs) await rm(path, { force: true }).catch(() => undefined)
        throw canceledError()
      }
      job.outputs = result.outputs
      job.status = 'done'
      job.progress = 1
      job.message = result.message
      this.emitJobs(true)
    } catch (error) {
      if (batch) {
        for (const key of jobReserved) batch.reserved.delete(key)
      }
      if (signal.aborted || error instanceof CanceledError) {
        job.status = 'canceled'
        job.message = '已取消'
        this.emitJobs(true)
      } else {
        this.ctx.log(`处理失败 ${job.name}：${errorText(error)}`, 'error')
        job.status = 'failed'
        job.message = conclusionText(error)
        this.emitJobs(true)
      }
    } finally {
      this.releaseBatch(job.id)
    }
  }

  private releaseBatch(jobId: string): void {
    const meta = this.meta.get(jobId)
    if (!meta) return
    this.meta.delete(jobId)
    const batch = this.batches.get(meta.batchId)
    if (!batch) return
    batch.remaining -= 1
    if (batch.remaining > 0) return
    this.batches.delete(meta.batchId)
    if (!batch.single && batch.folder !== null) {
      void removeIfEmpty(batch.folder).catch(() => undefined)
    }
  }

  private emitJobs(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.ctx.event.emit(EVENTS.JOB, this.snapshot())
  }
}
