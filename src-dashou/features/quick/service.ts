import { randomUUID } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import {
  QUICK_WAVE_BUCKETS,
  type QuickBlockIndexInput,
  type QuickBootstrap,
  type QuickCollectPathsInput,
  type QuickCutIndexInput,
  type QuickCutInput,
  type QuickJob,
  type QuickResult,
  type QuickSetExportInput,
  type QuickState
} from '../../contracts/quick.ts'
import { conclusionText, errorText } from '../../lib/util.ts'
import { PathAllowlist } from '../convert/safety.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { extractWaveform } from './media.ts'
import {
  defaultQuickExportRoot,
  openQuickSource,
  pickQuickExportDir,
  pickQuickVideo,
  previewRouteFile
} from './open.ts'
import { revealQuickPath } from './reveal.ts'
import { executeQuickRun } from './run.ts'
import {
  normalizeQuickTime,
  quickCutError,
  quickExportError,
  quickKeptSegments,
  toggleQuickBlock,
  withQuickCut,
  withoutQuickCut,
  type QuickSegment,
  type QuickSource
} from './rules.ts'

const EMIT_INTERVAL_MS = 120

/** 快剪服务：单个视频会话 → 数据目录预览副本（经声明式路由供窗口播放）→ 波形与切割分块 → 复用混剪渲染导出。 */
export class QuickService {
  private source: QuickSource | null = null
  private loading = false
  private loadingText = ''
  private waveLoading = false
  private waveform: number[] = []
  private cuts: number[] = []
  private removed: boolean[] = [false]
  private exportDir = ''
  private exportName = ''
  private running = false
  private result: QuickResult | null = null
  private notice = ''
  private readonly jobs: QuickJob[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly active = new Set<Promise<void>>()
  private readonly allowlist = new PathAllowlist()
  private loadController: AbortController | null = null
  private loadToken = 0
  private waveController: AbortController | null = null
  private lastEmit = 0
  private readonly sessionRoot: string

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly capabilities: FfmpegCapabilities,
    private readonly emitState: (state: QuickState) => void
  ) {
    this.sessionRoot = join(ctx.paths.data, 'qingjian-quick')
  }

  async init(): Promise<void> {
    await rm(this.sessionRoot, { recursive: true, force: true }).catch(() => undefined)
  }

  previewRouteFile(): string | null {
    return previewRouteFile(this.ctx.paths.data, this.source?.previewPath ?? null)
  }

  state(): QuickState {
    const source = this.source
    const result = this.result
    return {
      source:
        source === null
          ? null
          : {
              name: source.name,
              duration: source.duration,
              hasAudio: source.hasAudio,
              previewPath: source.previewPath,
              startOffset: source.startOffset
            },
      loading: this.loading,
      loadingText: this.loadingText,
      waveLoading: this.waveLoading,
      waveform: [...this.waveform],
      cuts: [...this.cuts],
      removed: [...this.removed],
      exportDir: this.exportDir,
      exportName: this.exportName,
      running: this.running,
      jobs: this.jobs.map((job) => ({ ...job })),
      result: result === null ? null : { ...result },
      notice: this.notice
    }
  }

  bootstrap(): QuickBootstrap {
    return { state: this.state() }
  }

  async pick(): Promise<boolean> {
    this.assertIdle()
    this.assertNotLoading()
    const picked = await pickQuickVideo(this.ctx)
    if (picked === null) return false
    this.startOpenVideo([picked])
    return true
  }

  collectPaths(input: QuickCollectPathsInput): void {
    this.assertIdle()
    this.assertNotLoading()
    if (!input || typeof input !== 'object' || !Array.isArray(input.paths)) {
      throw new Error('请选择一个视频文件。')
    }
    this.startOpenVideo(input.paths)
  }

  private startOpenVideo(paths: readonly unknown[]): void {
    const token = ++this.loadToken
    this.abortWave()
    this.loadController?.abort()
    const controller = new AbortController()
    this.loadController = controller
    const previousDir = this.source?.sessionDir ?? ''
    this.source = null
    this.waveform = []
    this.waveLoading = false
    this.cuts = []
    this.removed = [false]
    this.result = null
    this.notice = ''
    this.loading = true
    this.loadingText = '正在准备视频…'
    this.emit(true)
    this.track(this.openVideo(paths, token, previousDir, controller))
  }

  private async openVideo(
    paths: readonly unknown[],
    token: number,
    previousDir: string,
    controller: AbortController
  ): Promise<void> {
    try {
      if (previousDir !== '') {
        await rm(previousDir, { recursive: true, force: true }).catch(() => undefined)
      }
      if (token !== this.loadToken || controller.signal.aborted) return
      const prepared = await openQuickSource({
        bridge: this.bridge,
        sessionRoot: this.sessionRoot,
        paths,
        signal: controller.signal,
        setText: (text) => this.setLoadingText(token, text)
      })
      if (prepared === null) return
      if (token !== this.loadToken || controller.signal.aborted) {
        const stale = prepared.source.sessionDir
        await rm(stale, { recursive: true, force: true }).catch(() => undefined)
        return
      }
      const source = prepared.source
      this.source = source
      this.allowlist.rememberSources([source.path])
      this.notice = prepared.notice
      this.waveform = []
      this.waveLoading = source.hasAudio
      this.loading = false
      this.loadingText = ''
      this.loadController = null
      this.emit(true)
      if (source.hasAudio) this.startWave(source, token)
    } catch (error) {
      if (this.loadToken !== token || controller.signal.aborted) return
      this.loadController = null
      this.loading = false
      this.loadingText = ''
      this.notice = conclusionText(error, '视频打不开，请换一个再试。')
      this.emit(true)
      this.ctx.log(`打开快剪视频失败：${errorText(error)}`, 'warn')
    }
  }

  private setLoadingText(token: number, text: string): void {
    if (this.loadToken !== token) return
    this.loadingText = text
    this.emit(true)
  }

  private startWave(source: QuickSource, token: number): void {
    const controller = new AbortController()
    this.waveController = controller
    const run = async (): Promise<void> => {
      try {
        const peaks = await extractWaveform(
          this.bridge,
          source.previewPath,
          source.sessionDir,
          source.startOffset,
          source.duration,
          controller.signal,
          QUICK_WAVE_BUCKETS
        )
        if (controller.signal.aborted || this.loadToken !== token) return
        this.waveform = peaks
      } catch (error) {
        if (controller.signal.aborted || this.loadToken !== token) return
        this.ctx.log(`读取波形失败（${source.name}）：${errorText(error)}`, 'warn')
        this.waveform = []
      } finally {
        if (this.loadToken === token && this.waveController === controller) {
          this.waveController = null
          this.waveLoading = false
          this.emit(true)
        }
      }
    }
    this.track(run())
  }

  private abortWave(): void {
    if (this.waveController !== null) {
      this.waveController.abort()
      this.waveController = null
    }
    this.waveLoading = false
  }

  addCut(input: QuickCutInput): void {
    this.assertIdle()
    const source = this.requireSource()
    if (!input || typeof input !== 'object' || typeof input.time !== 'number') {
      throw new Error('切点位置不对，请重试。')
    }
    const time = normalizeQuickTime(input.time)
    const error = quickCutError(time, source.duration, this.cuts)
    if (error !== null) throw new Error(error)
    const next = withQuickCut(this.cuts, this.removed, time)
    this.cuts = next.cuts
    this.removed = next.removed
    this.emit(true)
  }

  removeCut(input: QuickCutIndexInput): void {
    this.assertIdle()
    this.requireSource()
    if (!input || typeof input !== 'object' || typeof input.index !== 'number') {
      throw new Error('找不到要移除的切点。')
    }
    const next = withoutQuickCut(this.cuts, this.removed, input.index)
    this.cuts = next.cuts
    this.removed = next.removed
    this.emit(true)
  }

  toggleBlock(input: QuickBlockIndexInput): void {
    this.assertIdle()
    this.requireSource()
    if (!input || typeof input !== 'object' || typeof input.index !== 'number') {
      throw new Error('找不到这一段。')
    }
    this.removed = toggleQuickBlock(this.removed, input.index)
    this.emit(true)
  }

  clearCuts(): void {
    this.assertIdle()
    this.requireSource()
    this.cuts = []
    this.removed = [false]
    this.emit(true)
  }

  async pickExport(): Promise<string | null> {
    this.assertIdle()
    this.assertNotLoading()
    const picked = await pickQuickExportDir(this.ctx)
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

  async setExport(input: QuickSetExportInput): Promise<void> {
    this.assertIdle()
    this.assertNotLoading()
    if (!input || typeof input !== 'object') throw new Error('请重新选择保存位置。')
    const requested = input.path
    if (requested === null || requested === undefined || requested === '') {
      this.exportDir = ''
      this.exportName = ''
      this.emit(true)
      return
    }
    if (typeof requested !== 'string' || !this.allowlist.isOutputDir(requested)) {
      throw new Error('请重新选择保存位置。')
    }
    const path = resolve(requested)
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isDirectory()) throw new Error('请重新选择保存位置。')
    this.exportDir = path
    this.exportName = basename(path)
    this.emit(true)
  }

  async run(): Promise<void> {
    this.assertIdle()
    this.assertNotLoading()
    const source = this.requireSource()
    this.running = true
    try {
      if (!this.allowlist.isSource(source.path)) throw new Error('原视频需要重新选择。')
      const info = await stat(source.path).catch(() => null)
      if (info === null || !info.isFile()) throw new Error('原视频找不到了，请重新选择。')
      const segments: QuickSegment[] = quickKeptSegments(
        this.cuts,
        this.removed,
        source.duration
      )
      const exportError = quickExportError(segments)
      if (exportError !== null) throw new Error(exportError)
      let exportRoot: string
      if (this.exportDir !== '') {
        if (!this.allowlist.isOutputDir(this.exportDir)) throw new Error('请重新选择保存位置。')
        exportRoot = this.exportDir
      } else {
        exportRoot = await defaultQuickExportRoot()
      }
      const rootInfo = await stat(exportRoot).catch(() => null)
      if (rootInfo === null || !rootInfo.isDirectory()) {
        throw new Error('保存位置不存在了，请重新选择。')
      }
      const job: QuickJob = {
        id: randomUUID(),
        status: 'running',
        progress: 0,
        message: '正在准备导出…'
      }
      this.jobs.push(job)
      const controller = new AbortController()
      this.controllers.set(job.id, controller)
      this.result = null
      const config = await this.capabilities.ensure().catch(() => this.capabilities.current())
      this.emit(true)
      this.track(
        this.runScheduled(job, { ...source }, segments, exportRoot, config.version, controller.signal)
      )
    } catch (error) {
      this.running = false
      this.emit(true)
      throw error
    }
  }

  private async runScheduled(
    job: QuickJob,
    source: QuickSource,
    segments: readonly QuickSegment[],
    exportRoot: string,
    ffmpegVersion: string,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const { result } = await executeQuickRun({
        ctx: this.ctx,
        bridge: this.bridge,
        job,
        source,
        segments: [...segments],
        exportRoot,
        ffmpegVersion,
        signal,
        onProgress: (_progress, force) => {
          this.emit(force)
        }
      })
      this.result = result
    } catch (error) {
      job.status = 'failed'
      job.message = conclusionText(error, '快剪导出没有成功，请稍后再试。')
      this.result = null
      this.ctx.log(`快剪任务失败：${errorText(error)}`, 'error')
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
    await revealQuickPath(this.ctx, this.result, path)
  }

  private requireSource(): QuickSource {
    if (this.source === null) throw new Error('先选择一个视频。')
    return this.source
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在导出，请稍等。')
  }

  private assertNotLoading(): void {
    if (this.loading) throw new Error('正在打开视频，请稍候。')
  }

  private track(promise: Promise<void>): void {
    const tracked = promise.then(() => undefined, () => undefined)
    this.active.add(tracked)
    void tracked.finally(() => this.active.delete(tracked))
  }

  async shutdown(): Promise<void> {
    this.loadToken += 1
    if (this.loadController !== null) {
      this.loadController.abort()
      this.loadController = null
    }
    this.abortWave()
    this.cancelAll()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
    await rm(this.sessionRoot, { recursive: true, force: true }).catch(() => undefined)
  }

  private emit(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emitState(this.state())
  }
}
