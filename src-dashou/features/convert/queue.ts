import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import {
  CONVERT_EVENT,
  type ConvertAction,
  type ConvertBinary,
  type ConvertChunk,
  type ConvertFinishInput,
  type ConvertJob,
  type ConvertJobState,
  type ConvertPreparedImage,
  type ConvertStartInput,
  type ConvertStartResult,
  type ConvertWritePageInput,
  type ConvertWritePdfInput,
  type ConvertWriteResult
} from '../../contracts/convert.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { createUniqueFolder, fileExistsSync, pathKey, removeIfEmpty } from '../../lib/fsUtil.ts'
import { processConvertJob, type ConvertRunOptions } from './service.ts'
import type { ConvertOutputContext, ConvertRuntime } from './runtime.ts'
import { planConvertStart } from './plan.ts'
import { allowedPathKey, matchesAnyPath, PathAllowlist } from './safety.ts'
import {
  commitManualOutput,
  prepareImageForPdf,
  readChunkFile,
  readSourceFile,
  writePdfDocument,
  writePdfPage,
  type PdfWriteContext
} from './pdfIO.ts'

interface BatchState {
  single: boolean
  folder: string
  cleanupFolder: boolean
  reserved: Set<string>
  remaining: number
}

interface JobMeta {
  batchId: string
  manual: boolean
  active: boolean
  abort: AbortController | null
  files: string[]
  options: ConvertRunOptions
}

/** 转换任务队列：ffmpeg 任务逐个顺序处理；PDF/图片合成 PDF 由窗口调用 lib 后经 core 接口写入与收尾。 */
export class ConvertQueue {
  private readonly jobs: ConvertJob[] = []
  private readonly meta = new Map<string, JobMeta>()
  private readonly batches = new Map<string, BatchState>()
  private readonly allowed = new PathAllowlist()
  private loop: Promise<void> | null = null
  private currentId: string | null = null
  private currentAbort: AbortController | null = null
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge
  ) {}

  private runtime(): ConvertRuntime {
    return { ctx: this.ctx, bridge: this.bridge }
  }

  snapshot(): ConvertJobState {
    const manual = this.jobs.find(
      (job) => job.status === 'running' && this.meta.get(job.id)?.manual === true
    )
    return {
      jobs: this.jobs.map((job) => ({ ...job, outputs: [...job.outputs] })),
      running: this.loop !== null || manual !== undefined,
      currentId: this.currentId ?? manual?.id ?? null
    }
  }

  hasOutput(path: string): boolean {
    const target = resolve(path)
    return this.jobs.some((job) => job.outputs.some((output) => resolve(output) === target))
  }

  /** 记录 convertPick 得到的来源文件与输出目录（规范化路径白名单）。 */
  rememberSources(paths: readonly unknown[]): void {
    this.allowed.rememberSources(paths)
  }

  rememberOutputDir(dir: unknown): void {
    this.allowed.rememberOutputDir(dir)
  }

  private isKnownSource(path: unknown): boolean {
    if (this.allowed.isSource(path)) return true
    const key = allowedPathKey(path)
    if (key === null) return false
    return this.jobs.some((job) => {
      const meta = this.meta.get(job.id)
      return allowedPathKey(job.path) === key || matchesAnyPath(path, meta?.files ?? [])
    })
  }

  private isTaskFile(job: ConvertJob, meta: JobMeta, path: unknown): boolean {
    return matchesAnyPath(path, [job.path, ...meta.files])
  }

  async start(input: ConvertStartInput): Promise<ConvertStartResult> {
    const requestedDir = input && typeof input === 'object' ? input.outputDir : undefined
    if (
      typeof requestedDir === 'string' &&
      requestedDir.trim() !== '' &&
      !this.allowed.isOutputDir(requestedDir)
    ) {
      throw new Error('请重新选择输出文件夹。')
    }
    const plan = planConvertStart(input, (path) => this.allowed.isSource(path))
    if (plan.explicitDir) {
      await mkdir(plan.baseDir, { recursive: true }).catch(() => {
        throw new Error('写不了文件，请检查磁盘空间或权限。')
      })
    }
    const folder =
      plan.prefix !== null ? await createUniqueFolder(plan.baseDir, plan.prefix) : plan.baseDir
    const batchId = randomUUID()
    const batch: BatchState = {
      single: plan.prefix === null,
      folder,
      cleanupFolder: plan.prefix !== null,
      reserved: new Set<string>(),
      remaining: plan.entries.length
    }
    this.batches.set(batchId, batch)
    const jobIds: string[] = []
    for (const entry of plan.entries) {
      const id = randomUUID()
      const job: ConvertJob = {
        id,
        path: entry.path,
        name: entry.name,
        action: plan.action,
        status: plan.manual ? 'running' : 'pending',
        progress: 0,
        message: '',
        outputs: []
      }
      this.jobs.push(job)
      this.meta.set(id, {
        batchId,
        manual: plan.manual,
        active: plan.manual,
        abort: plan.manual ? new AbortController() : null,
        files: entry.files,
        options: { format: plan.format, codec: plan.codec, ratio: plan.ratio }
      })
      jobIds.push(id)
    }
    this.emitJobs(true)
    if (!plan.manual && this.loop === null) this.loop = this.runLoop()
    return { jobIds, folder }
  }

  cancelJob(id: string): void {
    const job = this.jobs.find((item) => item.id === id)
    if (!job) return
    const meta = this.meta.get(job.id)
    if (job.status === 'pending') {
      job.status = 'canceled'
      job.message = '已取消'
      this.releaseBatch(job.id)
      this.emitJobs(true)
      return
    }
    if (meta?.manual === true && meta.active && job.status === 'running') {
      meta.abort?.abort()
      meta.active = false
      meta.abort = null
      job.status = 'canceled'
      job.message = '已取消'
      const outputs = [...job.outputs]
      job.outputs = []
      const batch = this.batches.get(meta.batchId)
      for (const output of outputs) {
        if (batch) batch.reserved.delete(pathKey(output))
      }
      void (async () => {
        for (const output of outputs) await rm(output, { force: true }).catch(() => undefined)
        this.releaseBatch(job.id)
        this.emitJobs(true)
      })()
      this.emitJobs(true)
      return
    }
    if (job.id === this.currentId) this.currentAbort?.abort()
  }

  cancelAll(): void {
    for (const job of [...this.jobs]) {
      if (job.status === 'pending') this.cancelJob(job.id)
      else if (job.status === 'running' && this.meta.get(job.id)?.manual === true) this.cancelJob(job.id)
    }
    this.currentAbort?.abort()
  }

  clearFinished(): void {
    for (let index = this.jobs.length - 1; index >= 0; index -= 1) {
      const job = this.jobs[index]
      if (job.id === this.currentId) continue
      if (this.meta.get(job.id)?.active === true) continue
      if (job.status === 'done' || job.status === 'failed' || job.status === 'canceled') {
        this.jobs.splice(index, 1)
      }
    }
    this.emitJobs(true)
  }

  async shutdown(): Promise<void> {
    this.cancelAll()
    if (this.loop) {
      await Promise.race([
        this.loop.catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 3000))
      ])
    }
    this.emitJobs(true)
  }

  readSource(path: string): Promise<ConvertBinary> {
    if (!this.isKnownSource(path)) return Promise.reject(new Error('读不了这个文件。'))
    return readSourceFile(path)
  }

  readChunk(path: string, offset: number, length: number): Promise<ConvertChunk> {
    if (!this.isKnownSource(path)) return Promise.reject(new Error('读不了这个文件。'))
    return readChunkFile(path, offset, length)
  }

  async writePage(input: ConvertWritePageInput): Promise<ConvertWriteResult> {
    if (!input || typeof input !== 'object') throw new Error('页面内容为空。')
    const { job, batch, meta } = this.manualJob(input.jobId, ['pdf-to-jpg', 'pdf-to-png'])
    const signal = this.manualSignal(meta)
    const pdfCtx = this.pdfContext(batch)
    const path = await writePdfPage(this.runtime(), job, input, pdfCtx, signal)
    await commitManualOutput(path, pdfCtx, this.manualState(job, meta, signal))
    job.outputs.push(path)
    const total = Number(input.totalPages)
    const page = Number(input.page)
    const progress =
      Number.isFinite(total) && total > 1 && Number.isFinite(page) ? Math.min(0.99, page / total) : 0.5
    job.progress = Math.max(job.progress, progress)
    this.emitJobs(true)
    return { path }
  }

  async writePdf(input: ConvertWritePdfInput): Promise<ConvertWriteResult> {
    if (!input || typeof input !== 'object') throw new Error('PDF 内容为空。')
    const { job, batch, meta } = this.manualJob(input.jobId, ['pdf-split', 'pdf-merge', 'image-pdf'])
    const signal = this.manualSignal(meta)
    const pdfCtx = this.pdfContext(batch)
    const path = await writePdfDocument(job, meta.files, input, pdfCtx, signal)
    await commitManualOutput(path, pdfCtx, this.manualState(job, meta, signal))
    job.outputs.push(path)
    const total = Number(input.totalPages)
    const page = Number(input.page)
    const progress =
      Number.isFinite(total) && total > 1 && Number.isFinite(page) ? Math.min(0.99, page / total) : 0.5
    job.progress = Math.max(job.progress, progress)
    this.emitJobs(true)
    return { path }
  }

  async prepareImage(input: { jobId: string; path: string }): Promise<ConvertPreparedImage> {
    if (!input || typeof input !== 'object') throw new Error('读不了这张图片。')
    const { job, meta } = this.manualJob(input.jobId, ['image-pdf'])
    if (typeof input.path !== 'string' || input.path.trim() === '') throw new Error('读不了这张图片。')
    if (!this.isTaskFile(job, meta, input.path)) throw new Error('读不了这张图片。')
    const signal = this.manualSignal(meta)
    const prepared = await prepareImageForPdf(this.runtime(), input.path, signal)
    job.progress = Math.max(job.progress, 0.1)
    this.emitJobs(false)
    return prepared
  }

  async finishJob(input: ConvertFinishInput): Promise<void> {
    if (!input || typeof input.jobId !== 'string') throw new Error('任务状态丢失，请重新提交。')
    const job = this.jobs.find((item) => item.id === input.jobId)
    const meta = this.meta.get(input.jobId)
    if (!job || !meta || !meta.manual) throw new Error('任务状态丢失，请重新提交。')
    if (job.status !== 'running') return
    meta.active = false
    meta.abort = null
    const batch = this.batches.get(meta.batchId)
    try {
      const errorMessage = typeof input.error === 'string' && input.error.trim() !== '' ? input.error.trim() : ''
      if (errorMessage !== '') {
        await this.removeManualOutputs(job, batch)
        job.status = 'failed'
        job.message = conclusionText(new Error(errorMessage), '处理没有成功，请重试。')
        return
      }
      if (job.outputs.length === 0 && (typeof input.message !== 'string' || input.message === '')) {
        job.status = 'failed'
        job.message = '没有生成任何文件。'
        return
      }
      for (const path of job.outputs) {
        const info = await stat(path).catch(() => null)
        if (info === null || info.size === 0) {
          await this.removeManualOutputs(job, batch)
          job.status = 'failed'
          job.message = '文件没有保存成功，请重试。'
          return
        }
      }
      job.status = 'done'
      job.progress = 1
      job.message = typeof input.message === 'string' ? input.message : ''
    } finally {
      this.releaseBatch(job.id)
      this.emitJobs(true)
    }
  }

  private async removeManualOutputs(job: ConvertJob, batch: BatchState | undefined): Promise<void> {
    const outputs = [...job.outputs]
    job.outputs = []
    for (const output of outputs) {
      await rm(output, { force: true }).catch(() => undefined)
      if (batch) batch.reserved.delete(pathKey(output))
    }
  }

  private manualJob(
    jobId: unknown,
    actions: readonly ConvertAction[]
  ): { job: ConvertJob; batch: BatchState; meta: JobMeta } {
    if (typeof jobId !== 'string' || jobId === '') throw new Error('任务状态丢失，请重新提交。')
    const job = this.jobs.find((item) => item.id === jobId)
    const meta = this.meta.get(jobId)
    if (!job || !meta || !meta.manual) throw new Error('任务状态丢失，请重新提交。')
    if (!actions.some((action) => action === job.action)) throw new Error('当前任务不需要处理这个文件。')
    if (job.status !== 'running') throw new Error('任务已经结束。')
    const batch = this.batches.get(meta.batchId)
    if (!batch) throw new Error('任务状态丢失，请重新提交。')
    return { job, batch, meta }
  }

  private manualSignal(meta: JobMeta): AbortSignal {
    if (meta.abort === null) throw new Error('任务已经结束。')
    if (meta.abort.signal.aborted) throw canceledError()
    return meta.abort.signal
  }

  private manualState(
    job: ConvertJob,
    meta: JobMeta,
    signal: AbortSignal
  ): { aborted: boolean; jobStatus: string; taskActive: boolean } {
    return { aborted: signal.aborted, jobStatus: job.status, taskActive: meta.active }
  }

  private pdfContext(batch: BatchState): PdfWriteContext {
    const keys: string[] = []
    return {
      folder: batch.folder,
      taken: (candidate) => batch.reserved.has(pathKey(candidate)) || fileExistsSync(candidate),
      reserve: (path) => {
        const key = pathKey(path)
        batch.reserved.add(key)
        keys.push(key)
      },
      release: (path) => {
        const key = pathKey(path)
        batch.reserved.delete(key)
        const at = keys.indexOf(key)
        if (at >= 0) keys.splice(at, 1)
      }
    }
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

  private async process(job: ConvertJob, signal: AbortSignal): Promise<void> {
    const meta = this.meta.get(job.id)
    const batch = this.batches.get(meta?.batchId ?? '')
    const reserved: string[] = []
    try {
      if (!meta || !batch) throw new Error('任务状态丢失，请重新提交。')
      job.status = 'running'
      job.progress = 0
      this.emitJobs(true)
      const out: ConvertOutputContext = {
        folder: batch.folder,
        single: batch.single,
        taken: (candidate) => batch.reserved.has(pathKey(candidate)) || fileExistsSync(candidate),
        reserve: (path) => {
          const key = pathKey(path)
          batch.reserved.add(key)
          reserved.push(key)
        },
        release: (path) => {
          const key = pathKey(path)
          batch.reserved.delete(key)
          const at = reserved.indexOf(key)
          if (at >= 0) reserved.splice(at, 1)
        },
        update: (progress, force) => {
          job.progress = Math.min(1, Math.max(0, progress))
          this.emitJobs(force === true)
        }
      }
      const result = await processConvertJob(this.runtime(), job, signal, out, meta.options)
      if (signal.aborted) {
        for (const path of result.outputs) await rm(path, { force: true }).catch(() => undefined)
        throw canceledError()
      }
      let invalid = false
      for (const path of result.outputs) {
        const info = await stat(path).catch(() => null)
        if (info === null || info.size === 0) invalid = true
      }
      if (invalid) {
        for (const path of result.outputs) await rm(path, { force: true }).catch(() => undefined)
        throw new Error('文件没有保存成功，请重试。')
      }
      if (result.outputs.length === 0 && result.message === '') {
        throw new Error('没有生成任何文件。')
      }
      job.outputs = result.outputs
      job.status = 'done'
      job.progress = 1
      job.message = result.message
      this.emitJobs(true)
    } catch (error) {
      if (batch) {
        for (const key of reserved) batch.reserved.delete(key)
      }
      if (signal.aborted || error instanceof CanceledError) {
        job.status = 'canceled'
        job.message = '已取消'
        this.emitJobs(true)
      } else {
        this.ctx.log(`转换失败 ${job.name}：${errorText(error)}`, 'error')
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
    if (batch.cleanupFolder) {
      void removeIfEmpty(batch.folder).catch(() => undefined)
    }
  }

  private emitJobs(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < 120) return
    this.lastEmit = now
    this.ctx.event.emit(CONVERT_EVENT, this.snapshot())
  }
}
