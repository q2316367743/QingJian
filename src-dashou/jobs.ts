import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { availableParallelism } from 'node:os'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from './ffmpeg'
import type { ModelManager } from './model'
import { SidecarRunner } from './sidecar'
import { CanceledError, canceledError, errorText } from './lib/util'
import {
  EVENTS,
  type JobItem,
  type JobState,
  type SeparateMode,
  type StartJobsResult
} from './types'

const SAMPLE_RATE = '44100'
const FFMPEG_TIMEOUT_MS = 15 * 60_000
const EMIT_INTERVAL_MS = 120
const STEM_LABELS: Record<'vocals' | 'accompaniment', string> = {
  vocals: '人声',
  accompaniment: '环境音'
}

type Stem = 'vocals' | 'accompaniment'

function stemsOf(mode: SeparateMode): Stem[] {
  if (mode === 'vocals') return ['vocals']
  if (mode === 'accompaniment') return ['accompaniment']
  return ['vocals', 'accompaniment']
}

function decodeArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-i',
    input,
    '-vn',
    '-sn',
    '-dn',
    '-af',
    'aresample=async=1:first_pts=0',
    '-ac',
    '2',
    '-ar',
    SAMPLE_RATE,
    '-f',
    'f32le',
    '-c:a',
    'pcm_f32le',
    output
  ]
}

function encodeArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-f',
    'f32le',
    '-ar',
    SAMPLE_RATE,
    '-ac',
    '2',
    '-i',
    input,
    '-c:a',
    'pcm_s16le',
    '-rf64',
    'auto',
    output
  ]
}

function workerThreads(): number {
  return Math.min(12, Math.max(2, availableParallelism() - 2))
}

export class JobQueue {
  private readonly jobs: JobItem[] = []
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

  start(files: string[], mode: SeparateMode): StartJobsResult {
    if (!this.model.isReady()) return { jobIds: [], modelReady: false }
    const ids: string[] = []
    for (const path of files) {
      if (typeof path !== 'string' || path === '' || typeof mode !== 'string') continue
      ids.push(this.enqueue(path, mode))
    }
    if (ids.length === 0) throw new Error('没有可处理的视频。')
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

  private enqueue(path: string, mode: SeparateMode): string {
    const id = randomUUID()
    const job: JobItem = {
      id,
      path,
      name: basename(path),
      mode,
      status: 'pending',
      progress: 0,
      message: '',
      outputs: []
    }
    this.jobs.push(job)
    return id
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

  private async process(job: JobItem, signal: AbortSignal): Promise<void> {
    const workDir = join(this.ctx.paths.temp, `qingjian-${job.id}`)
    const inputF32 = join(workDir, 'input.f32')
    const stemsDir = join(workDir, 'stems')
    try {
      await mkdir(stemsDir, { recursive: true })
      this.setStage(job, 'decoding', 0.04)
      await this.bridge.run(decodeArgs(job.path, inputF32), signal, FFMPEG_TIMEOUT_MS)
      const decoded = await stat(inputF32).catch(() => null)
      if (signal.aborted) throw canceledError()
      if (!decoded || decoded.size < 8) throw new Error('无法读取这个视频，请换一个文件试试。')

      this.setStage(job, 'separating', 0.08)
      const stems = stemsOf(job.mode)
      const modeArg = job.mode === 'both' ? 'both' : job.mode
      const outcome = await this.sidecar.run(
        [inputF32, this.model.filePath, stemsDir, modeArg, String(workerThreads())],
        {
          signal,
          onProgress: (value) => {
            if (signal.aborted) return
            job.progress = Math.min(0.9, 0.08 + value * 0.82)
            this.emitJobs(false)
          }
        }
      )
      if (signal.aborted || outcome.aborted) throw canceledError()
      if (outcome.stderr !== '') this.ctx.log(`分离器输出：${outcome.stderr.slice(0, 800)}`, 'warn')
      if (outcome.code !== 0) throw new Error('人声分离失败，请重试。')

      const stemFiles: Array<{ stem: Stem; path: string }> = []
      for (const stem of stems) {
        const stemPath = join(stemsDir, `${stem}.f32`)
        const info = await stat(stemPath).catch(() => null)
        if (!info || info.size < 8) throw new Error('人声分离失败，请重试。')
        stemFiles.push({ stem, path: stemPath })
      }

      this.setStage(job, 'encoding', 0.92)
      for (let index = 0; index < stemFiles.length; index += 1) {
        const item = stemFiles[index]
        const outputPath = await this.uniqueOutputPath(job.path, STEM_LABELS[item.stem])
        try {
          await this.bridge.run(encodeArgs(item.path, outputPath), signal, FFMPEG_TIMEOUT_MS)
          const info = await stat(outputPath).catch(() => null)
          if (!info || info.size === 0) throw new Error('视频处理失败，请重试。')
          job.outputs = [...job.outputs, outputPath]
          job.progress = 0.92 + (0.08 * (index + 1)) / stemFiles.length
          this.emitJobs(false)
        } catch (error) {
          await rm(outputPath, { force: true }).catch(() => undefined)
          throw error
        }
      }

      job.status = 'done'
      job.progress = 1
      job.message = ''
      this.emitJobs(true)
    } catch (error) {
      if (signal.aborted || error instanceof CanceledError) {
        job.status = 'canceled'
        job.message = '已取消'
        this.emitJobs(true)
      } else {
        this.ctx.log(`处理失败 ${job.name}：${errorText(error)}`, 'error')
        job.status = 'failed'
        job.message = errorText(error) || '处理失败，请重试。'
        this.emitJobs(true)
      }
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private setStage(job: JobItem, status: JobItem['status'], progress: number): void {
    job.status = status
    job.progress = progress
    this.emitJobs(true)
  }

  private async uniqueOutputPath(sourcePath: string, label: string): Promise<string> {
    const dir = dirname(sourcePath)
    const rawName = basename(sourcePath)
    const dot = rawName.lastIndexOf('.')
    const base = dot > 0 ? rawName.slice(0, dot) : rawName
    for (let index = 0; index < 1000; index += 1) {
      const suffix = index === 0 ? `_${label}.wav` : `_${label}_${index}.wav`
      const candidate = join(dir, `${base}${suffix}`)
      if (candidate === sourcePath) continue
      const exists = await stat(candidate).then(() => true).catch(() => false)
      if (!exists) return candidate
    }
    throw new Error('同一目录下同名文件太多，无法保存结果。')
  }

  private emitJobs(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.ctx.event.emit(EVENTS.JOB, this.snapshot())
  }
}
