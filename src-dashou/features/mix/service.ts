import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import {
  MIX_DEFAULT_OPTIONS,
  mergeMixOptions,
  mixTargetError,
  montageCount,
  type MixBootstrap,
  type MixJob,
  type MixOptions,
  type MixPickSourceResult,
  type MixResult,
  type MixSetExportInput,
  type MixSetOptionsInput,
  type MixStartInput,
  type MixState
} from '../../contracts/mix.ts'
import { conclusionText, errorText } from '../../lib/util.ts'
import { pickMixExportDir, pickMixSourceDir } from '../../pick.ts'
import { PathAllowlist } from '../convert/safety.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { revealMixPath } from './reveal.ts'
import { executeMixRun, scanMixSource, type MixAnalysis } from './run.ts'
import { shotsFromCuts, usableRanges } from './rules-smart.ts'
import type { MontageClip } from './rules.ts'

const EMIT_INTERVAL_MS = 120

function canceledPick(): MixPickSourceResult {
  return { canceled: true, path: '', name: '' }
}

/** 混剪服务：选素材/导出目录 → 扫描素材时长 → 校验参数与白名单 → 交给执行器分析、规划与逐条编码。 */
export class MixService {
  private source = ''
  private sourceName = ''
  private scanning = false
  private scanDone = 0
  private scanTotal = 0
  private scanNotice = ''
  private clips: MontageClip[] = []
  private readonly analysis = new Map<string, MixAnalysis>()
  private exportDir = ''
  private exportName = ''
  private options: MixOptions = { ...MIX_DEFAULT_OPTIONS }
  private running = false
  private result: MixResult | null = null
  private readonly jobs: MixJob[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly active = new Set<Promise<void>>()
  private readonly allowlist = new PathAllowlist()
  private scanController: AbortController | null = null
  private scanToken = 0
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly capabilities: FfmpegCapabilities,
    private readonly emitState: (state: MixState) => void
  ) {}

  state(): MixState {
    const clips = this.clips.map((clip) => {
      const found = this.analysis.get(clip.path)
      const usableSeconds =
        found === undefined
          ? null
          : usableRanges({
              duration: clip.duration,
              shots: shotsFromCuts(found.cuts, clip.duration),
              waste: this.options.skipWaste ? found.waste : []
            }).reduce((sum, range) => sum + (range.end - range.start), 0)
      const parts = clip.relativePath.split('/')
      return {
        relative: clip.relativePath,
        name: parts[parts.length - 1] ?? clip.relativePath,
        duration: clip.duration,
        usableSeconds
      }
    })
    const totalSeconds = clips.reduce((sum, clip) => sum + clip.duration, 0)
    const usableSeconds = clips.reduce(
      (sum, clip) => sum + (clip.usableSeconds ?? clip.duration),
      0
    )
    const analyzedAll = clips.length > 0 && clips.every((clip) => clip.usableSeconds !== null)
    const result = this.result
    return {
      source: this.source,
      sourceName: this.sourceName,
      scanning: this.scanning,
      scanDone: this.scanDone,
      scanTotal: this.scanTotal,
      scanNotice: this.scanNotice,
      clips: clips.map((clip) => ({ ...clip })),
      totalSeconds,
      usableSeconds,
      analyzedAll,
      exportDir: this.exportDir,
      exportName: this.exportName,
      options: { ...this.options },
      running: this.running,
      jobs: this.jobs.map((job) => ({ ...job })),
      result:
        result === null
          ? null
          : {
              ...result,
              outputs: result.outputs.map((item) => ({ ...item })),
              errors: result.errors.map((item) => ({ ...item }))
            }
    }
  }

  bootstrap(): MixBootstrap {
    return { state: this.state() }
  }

  async pickSource(): Promise<MixPickSourceResult> {
    this.assertIdle()
    const picked = await pickMixSourceDir(this.ctx)
    if (picked === null) return canceledPick()
    const path = resolve(picked)
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isDirectory()) throw new Error('请选择有效的文件夹！')
    this.acceptSource(path)
    return { canceled: false, path, name: basename(path) }
  }

  private acceptSource(path: string): void {
    this.cancelScanSilently()
    this.source = path
    this.sourceName = basename(path)
    this.allowlist.rememberSources([path])
    this.clips = []
    this.analysis.clear()
    this.result = null
    this.scanning = true
    this.scanDone = 0
    this.scanTotal = 0
    this.scanNotice = ''
    const token = ++this.scanToken
    const controller = new AbortController()
    this.scanController = controller
    this.emit(true)
    this.track(this.scanTask(token, path, controller.signal))
  }

  private async scanTask(token: number, root: string, signal: AbortSignal): Promise<void> {
    try {
      const { clips, notice } = await scanMixSource({
        ctx: this.ctx,
        bridge: this.bridge,
        root,
        signal,
        onProgress: (done, total) => {
          if (this.scanToken !== token) return
          this.scanDone = done
          this.scanTotal = total
          this.emit(false)
        }
      })
      if (this.scanToken !== token || signal.aborted) return
      this.analysis.clear()
      if (clips.length === 0) {
        this.source = ''
        this.sourceName = ''
        this.clips = []
      } else {
        this.clips = clips
      }
      this.scanNotice = notice
      this.scanDone = this.scanTotal
    } catch (error) {
      if (this.scanToken !== token || signal.aborted) return
      this.source = ''
      this.sourceName = ''
      this.clips = []
      this.analysis.clear()
      this.scanNotice = conclusionText(error, '素材目录读取失败，请重新选择。')
      this.ctx.log(`扫描素材目录失败：${errorText(error)}`, 'error')
    } finally {
      if (this.scanToken === token) {
        this.scanning = false
        this.scanController = null
        this.emit(true)
      }
    }
  }

  private cancelScanSilently(): void {
    if (this.scanController !== null) {
      this.scanController.abort()
      this.scanController = null
    }
    this.scanToken += 1
    this.scanning = false
  }

  async pickExport(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickMixExportDir(this.ctx)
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

  async setExport(input: MixSetExportInput): Promise<void> {
    this.assertIdle()
    if (!input || typeof input !== 'object') throw new Error('请重新选择导出文件夹。')
    const requested = input.path
    if (requested === null || requested === undefined || requested === '') {
      this.exportDir = ''
      this.exportName = ''
      this.emit(true)
      return
    }
    if (typeof requested !== 'string' || !this.allowlist.isOutputDir(requested)) {
      throw new Error('请重新选择导出文件夹。')
    }
    const path = resolve(requested)
    const info = await stat(path).catch(() => null)
    if (info === null || !info.isDirectory()) throw new Error('请重新选择导出文件夹。')
    this.exportDir = path
    this.exportName = basename(path)
    this.emit(true)
  }

  setOptions(input: MixSetOptionsInput): void {
    this.assertIdle()
    if (!input || typeof input !== 'object') throw new Error('请重新设置合成参数。')
    this.options = mergeMixOptions(this.options, input.options)
    this.emit(true)
  }

  async run(input: MixStartInput): Promise<void> {
    this.assertIdle()
    this.running = true
    try {
      if (!input || typeof input !== 'object') throw new Error('请填写单个合成时长！')
      if (this.source === '') throw new Error('请选择素材目录！')
      const target =
        typeof input.targetSeconds === 'number' ? input.targetSeconds : Number.NaN
      const targetError = mixTargetError(target)
      if (targetError !== null) throw new Error(targetError)
      if (this.scanning) throw new Error('正在读取素材时长，请稍候。')
      if (this.clips.length === 0) throw new Error('素材目录里没有可用的视频。')
      const total = this.clips.reduce((sum, clip) => sum + clip.duration, 0)
      if (montageCount(total, target) === 0) throw new Error('视频总时长不足。')
      if (!this.allowlist.isSource(this.source)) throw new Error('请重新选择素材目录。')
      const sourceInfo = await stat(this.source).catch(() => null)
      if (sourceInfo === null || !sourceInfo.isDirectory()) {
        throw new Error('选中的素材目录找不到了，请重新选择。')
      }
      let exportRoot: string
      if (this.exportDir !== '') {
        if (!this.allowlist.isOutputDir(this.exportDir)) throw new Error('请重新选择导出文件夹。')
        exportRoot = this.exportDir
      } else {
        exportRoot = await this.defaultExportRoot()
      }
      const rootInfo = await stat(exportRoot).catch(() => null)
      if (rootInfo === null || !rootInfo.isDirectory()) {
        throw new Error('保存位置不存在了，请重新选择。')
      }
      const options = mergeMixOptions(this.options, input.options)
      this.options = options
      const job = this.addJob()
      job.status = 'running'
      job.phase = options.mode === 'smart' ? 'analyze' : 'encode'
      job.message = '正在准备…'
      job.progress = 0
      const controller = new AbortController()
      this.controllers.set(job.id, controller)
      this.result = null
      const config = await this.capabilities
        .ensure()
        .catch(() => this.capabilities.current())
      const version = config.version
      this.emit(true)
      this.track(
        this.runScheduled(job, options, target, exportRoot, version, controller.signal)
      )
    } catch (error) {
      this.running = false
      this.emit(true)
      throw error
    }
  }

  private async defaultExportRoot(): Promise<string> {
    const desktop = join(homedir(), 'Desktop')
    const info = await stat(desktop).catch(() => null)
    if (info !== null && info.isDirectory()) return desktop
    return homedir()
  }

  private async runScheduled(
    job: MixJob,
    options: MixOptions,
    targetSeconds: number,
    exportRoot: string,
    ffmpegVersion: string,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const clips = this.clips.map((clip) => ({ ...clip }))
      const { result } = await executeMixRun({
        ctx: this.ctx,
        bridge: this.bridge,
        job,
        clips,
        exportRoot,
        targetSeconds,
        options,
        analysis: this.analysis,
        ffmpegVersion,
        signal,
        onProgress: (_progress, force) => {
          this.emit(force)
        }
      })
      this.result = result
    } catch (error) {
      job.status = 'failed'
      job.phase = ''
      job.message = conclusionText(error, '混剪没有成功，请稍后再试。')
      this.result = null
      this.ctx.log(`混剪任务失败：${errorText(error)}`, 'error')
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
    await revealMixPath(this.ctx, this.result, path)
  }

  private addJob(): MixJob {
    const job: MixJob = {
      id: randomUUID(),
      kind: 'run',
      phase: '',
      status: 'pending',
      progress: 0,
      message: ''
    }
    this.jobs.push(job)
    return job
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在混剪，请稍等。')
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
    this.cancelScanSilently()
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
