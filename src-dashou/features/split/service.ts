import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import {
  SPLIT_DEFAULT_SENSITIVITY,
  isShotSensitivity,
  isSplitMode,
  splitDurationError,
  type SplitBootstrap,
  type SplitInputView,
  type SplitJob,
  type SplitPickResult,
  type SplitResult,
  type SplitSetInput,
  type SplitSetOutputInput,
  type SplitStartInput,
  type SplitState
} from '../../contracts/split.ts'
import { PathAllowlist } from '../convert/safety.ts'
import { conclusionText, errorText } from '../../lib/util.ts'
import { pickSplitFolder, pickSplitOutputDir, pickSplitVideo } from '../../pick.ts'
import { listSplitVideos } from './media.ts'
import { revealSplitPath } from './reveal.ts'
import { executeSplitRun, type SplitBatchOptions } from './run.ts'
import { isSplitVideo } from './rules.ts'

const EMIT_INTERVAL_MS = 120

function buildOptions(input: SplitStartInput): SplitBatchOptions {
  if (!input || typeof input !== 'object') throw new Error('请选择分割方式。')
  if (!isSplitMode(input.mode)) throw new Error('请选择分割方式。')
  const randomSpeed = input.randomSpeed === true
  if (input.mode === 'duration') {
    const min = typeof input.minSeconds === 'number' ? input.minSeconds : Number.NaN
    const max = typeof input.maxSeconds === 'number' ? input.maxSeconds : Number.NaN
    const error = splitDurationError(min, max)
    if (error !== null) throw new Error(error)
    return {
      mode: 'duration',
      minSeconds: min,
      maxSeconds: max,
      sensitivity: SPLIT_DEFAULT_SENSITIVITY,
      randomSpeed
    }
  }
  return {
    mode: 'shot',
    minSeconds: 0,
    maxSeconds: 0,
    sensitivity: isShotSensitivity(input.sensitivity) ? input.sensitivity : SPLIT_DEFAULT_SENSITIVITY,
    randomSpeed
  }
}

function canceledPick(): SplitPickResult {
  return { canceled: true, path: '', name: '', isDir: false }
}

/** 分割服务：选输入/输出 → 校验路径与白名单 → 交给执行器探测、检测与逐段编码。 */
export class SplitService {
  private input: SplitInputView | null = null
  private exportDir = ''
  private exportName = ''
  private running = false
  private result: SplitResult | null = null
  private readonly jobs: SplitJob[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly active = new Set<Promise<void>>()
  private readonly allowlist = new PathAllowlist()
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly emitState: (state: SplitState) => void
  ) {}

  state(): SplitState {
    const input = this.input
    const result = this.result
    return {
      input: input === null ? null : { ...input },
      exportDir: this.exportDir,
      exportName: this.exportName,
      running: this.running,
      jobs: this.jobs.map((job) => ({ ...job })),
      result:
        result === null
          ? null
          : {
              ...result,
              clips: result.clips.map((clip) => ({ ...clip })),
              errors: result.errors.map((item) => ({ ...item })),
              notes: [...result.notes]
            }
    }
  }

  bootstrap(): SplitBootstrap {
    return { state: this.state() }
  }

  async pickInput(kind: 'file' | 'folder'): Promise<SplitPickResult> {
    this.assertIdle()
    if (kind === 'folder') {
      const picked = await pickSplitFolder(this.ctx)
      if (picked === null) return canceledPick()
      const path = resolve(picked)
      const info = await stat(path).catch(() => null)
      if (info === null || !info.isDirectory()) throw new Error('请选择有效的文件夹！')
      this.acceptInput(path, true)
      return { canceled: false, path, name: basename(path), isDir: true }
    }
    const picked = await pickSplitVideo(this.ctx)
    if (picked === null) return canceledPick()
    const path = resolve(picked)
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isFile() || !isSplitVideo(path)) {
      throw new Error('请选择有效的视频文件！')
    }
    this.acceptInput(path, false)
    return { canceled: false, path, name: basename(path), isDir: false }
  }

  async setInput(input: SplitSetInput): Promise<void> {
    this.assertIdle()
    if (
      !input ||
      typeof input !== 'object' ||
      typeof input.path !== 'string' ||
      input.path.trim() === ''
    ) {
      throw new Error('请拖入有效的文件或文件夹！')
    }
    const path = resolve(input.path)
    const info = await stat(path).catch(() => null)
    if (info === null) throw new Error('请拖入有效的文件或文件夹！')
    if (info.isDirectory()) {
      this.acceptInput(path, true)
      return
    }
    if (!info.isFile() || !isSplitVideo(path)) throw new Error('请拖入有效的视频文件！')
    this.acceptInput(path, false)
  }

  private acceptInput(path: string, isDir: boolean): void {
    this.input = { path, name: basename(path), isDir }
    this.allowlist.rememberSources([path])
    this.allowlist.rememberOutputDir(isDir ? path : dirname(path))
    this.emit(true)
  }

  async pickOutput(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickSplitOutputDir(this.ctx)
    if (picked === null) return null
    const path = resolve(picked)
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isDirectory()) throw new Error('请选择有效的文件夹！')
    this.allowlist.rememberOutputDir(path)
    this.exportDir = path
    this.exportName = basename(path)
    this.emit(true)
    return path
  }

  async setOutputDir(input: SplitSetOutputInput): Promise<void> {
    this.assertIdle()
    if (!input || typeof input !== 'object') throw new Error('请重新选择输出文件夹。')
    const requested = input.path
    if (requested === null || requested === undefined || requested === '') {
      this.exportDir = ''
      this.exportName = ''
      this.emit(true)
      return
    }
    if (typeof requested !== 'string' || !this.allowlist.isOutputDir(requested)) {
      throw new Error('请重新选择输出文件夹。')
    }
    const path = resolve(requested)
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isDirectory()) throw new Error('请重新选择输出文件夹。')
    this.exportDir = path
    this.exportName = basename(path)
    this.emit(true)
  }

  async run(input: SplitStartInput): Promise<void> {
    const options = buildOptions(input)
    this.assertIdle()
    this.running = true
    try {
      if (this.input === null) throw new Error('请先选择要分割的视频或文件夹！')
      const inputView: SplitInputView = { ...this.input }
      const info = await stat(inputView.path).catch(() => null)
      if (info === null) throw new Error('选中的文件或文件夹找不到了，请重新选择。')
      if (inputView.isDir && !info.isDirectory()) {
        throw new Error('选中的文件夹找不到了，请重新选择。')
      }
      if (!inputView.isDir && (!info.isFile() || !isSplitVideo(inputView.path))) {
        throw new Error('请选择有效的视频文件！')
      }
      const videos = inputView.isDir
        ? await listSplitVideos(inputView.path, true)
        : [inputView.path]
      if (videos.length === 0) throw new Error('文件夹里没有可分割的视频。')
      let exportRoot: string
      if (this.exportDir !== '') {
        if (!this.allowlist.isOutputDir(this.exportDir)) throw new Error('请重新选择输出文件夹。')
        exportRoot = this.exportDir
      } else {
        exportRoot = inputView.isDir ? inputView.path : dirname(inputView.path)
      }
      const rootInfo = await stat(exportRoot).catch(() => null)
      if (rootInfo === null || !rootInfo.isDirectory()) {
        throw new Error('保存位置不存在了，请重新选择。')
      }
      const job = this.addJob()
      job.status = 'running'
      job.message = '正在准备…'
      job.progress = 0
      const controller = new AbortController()
      this.controllers.set(job.id, controller)
      this.result = null
      this.emit(true)
      this.track(this.runScheduled(job, options, videos, exportRoot, controller.signal))
    } catch (error) {
      this.running = false
      this.emit(true)
      throw error
    }
  }

  private async runScheduled(
    job: SplitJob,
    options: SplitBatchOptions,
    videos: string[],
    exportRoot: string,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const { result } = await executeSplitRun({
        ctx: this.ctx,
        bridge: this.bridge,
        job,
        options,
        videos,
        exportRoot,
        signal,
        onProgress: (_progress, force) => this.emit(force)
      })
      this.result = result
    } catch (error) {
      job.status = 'failed'
      job.message = conclusionText(error, '分割没有成功，请稍后再试。')
      this.result = null
      this.ctx.log(`分割任务失败：${errorText(error)}`, 'error')
    } finally {
      this.controllers.delete(job.id)
      this.running = false
      this.emit(true)
    }
  }

  cancelJob(id: string): void {
    const job = this.jobs.find((item) => item.id === id)
    if (job === undefined) return
    if (job.status === 'pending') {
      job.status = 'canceled'
      job.message = '已取消'
      this.emit(true)
      return
    }
    if (job.status !== 'running') return
    const controller = this.controllers.get(id)
    if (controller !== undefined) controller.abort()
    else {
      job.status = 'canceled'
      job.message = '已取消'
    }
    this.emit(true)
  }

  cancelAll(): void {
    for (const job of [...this.jobs]) {
      if (job.status === 'pending' || job.status === 'running') this.cancelJob(job.id)
    }
  }

  clearFinished(): void {
    for (let index = this.jobs.length - 1; index >= 0; index -= 1) {
      const job = this.jobs[index]
      if (
        job !== undefined &&
        (job.status === 'done' || job.status === 'failed' || job.status === 'canceled')
      ) {
        this.jobs.splice(index, 1)
      }
    }
    this.emit(true)
  }

  async revealPath(path: string): Promise<void> {
    await revealSplitPath(this.ctx, this.result, path)
  }

  private addJob(): SplitJob {
    const job: SplitJob = {
      id: randomUUID(),
      kind: 'run',
      status: 'pending',
      progress: 0,
      message: ''
    }
    this.jobs.push(job)
    return job
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在分割，请稍等。')
  }

  private track(promise: Promise<void>): void {
    const tracked = promise.then(
      () => undefined,
      () => undefined
    )
    this.active.add(tracked)
    void tracked.finally(() => this.active.delete(tracked))
  }

  async shutdown(): Promise<void> {
    this.cancelAll()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
  }

  private emit(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emitState(this.state())
  }
}
