import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { ModelManager } from '../../model'
import type { SidecarRunner } from '../../sidecar'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import type { PickedResult } from '../../types'
import { filterBasePath, filterOutputPath } from './rules.ts'
import { filterOutputExtension } from './rules-complex.ts'
import { patchNeighbors, resolvePatchSpan } from './rules-patch.ts'
import { FilterPatchStore } from './patch-store.ts'
import {
  type FilterBootstrap,
  type FilterJob,
  type FilterJobKind,
  type FilterMode,
  type FilterPatchInput,
  type FilterPatchRemoveInput,
  type FilterPickPatchResult,
  type FilterPreviewInput,
  type FilterPreviewResult,
  type FilterResult,
  type FilterRunInput,
  type FilterScanInput,
  type FilterState,
  isFilterMode
} from '../../contracts/filter.ts'
import { revealFilterPath } from './reveal.ts'
import { renderFilterPreview } from './preview.ts'
import { executeFilterRun } from './run.ts'
import { listenFilterFile } from './asr.ts'
import { normalizeFilterFiles, scanFilterFiles } from './scan.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { pickFilterFiles } from '../../pick.ts'
import { isTakenFilterItem, itemView, retakeView, type FilterPatchWork, type FilterWorkItem } from './work.ts'

const EMIT_INTERVAL_MS = 120

export class FilterService {
  private items: FilterWorkItem[] = []
  private scanBase = ''
  private scanning = false
  private listening = false
  private listenProgress = 0
  private running = false
  private result: FilterResult | null = null
  private readonly jobs: FilterJob[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly active = new Set<Promise<void>>()
  private readonly reserved = new Set<string>()
  private readonly patchStore: FilterPatchStore
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext, private readonly bridge: FfmpegBridge,
    private readonly sidecar: SidecarRunner, private readonly model: ModelManager,
    private readonly capabilities: FfmpegCapabilities,
    private readonly emitState: (state: FilterState) => void
  ) {
    this.patchStore = new FilterPatchStore(this.ctx, this.bridge)
  }

  init(): void {
    // 过滤不依赖缓存；状态由窗口每次启动重新选择文件。
  }

  state(): FilterState {
    const result = this.result
    return {
      items: this.items.map(itemView),
      scanBase: this.scanBase,
      scanning: this.scanning,
      listening: this.listening,
      listenProgress: this.listenProgress,
      running: this.running,
      jobs: this.jobs.map((job) => ({ ...job })),
      result: result === null ? null : {
        ...result,
        results: result.results.map((item) => ({ ...item })),
        errors: result.errors.map((item) => ({ ...item }))
      }
    }
  }

  bootstrap(): FilterBootstrap {
    return { state: this.state() }
  }

  pick(kind: 'files' | 'folder'): Promise<PickedResult> {
    return pickFilterFiles(this.ctx, kind)
  }

  async scan(input: FilterScanInput): Promise<void> {
    if (!input || typeof input !== 'object' || !Array.isArray(input.files)) {
      throw new Error('先选要过滤的视频或音频。')
    }
    this.assertIdle()
    this.scanning = true
    let files: string[]
    try {
      files = await normalizeFilterFiles(input.files)
      if (files.length === 0) throw new Error('先选要过滤的视频或音频。')
    } catch (error) {
      this.scanning = false
      throw error
    }
    const job = this.addJob('scan')
    job.status = 'running'
    job.message = '正在看文件…'
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    this.items = []
    this.result = null
    this.scanBase = ''
    this.listenProgress = 0
    this.reserved.clear()
    await this.patchStore.clear()
    this.emit(true)
    this.track(this.runScan(job, files, controller.signal))
  }

  private async runScan(job: FilterJob, files: string[], signal: AbortSignal): Promise<void> {
    const work = join(this.ctx.paths.temp, `qingjian-filter-scan-${job.id}`)
    try {
      await mkdir(work, { recursive: true }).catch(() => {
        throw new Error('写不了临时文件，请检查磁盘空间。')
      })
      this.scanBase = files.length > 1 ? filterBasePath(files) : dirname(files[0]!)
      await scanFilterFiles({
        ctx: this.ctx,
        bridge: this.bridge,
        files,
        workDir: work,
        signal,
        onProgress: (index, total) => {
          job.message = `正在看第 ${index + 1}/${total} 个文件…`
          job.progress = Math.min(0.99, index / total)
          this.emit(false)
        },
        onItem: (item, index, total) => {
          this.items.push(item)
          job.progress = Math.min(0.99, (index + 1) / total)
          this.emit(false)
        }
      })
      if (signal.aborted) throw canceledError()
      const usable = this.items.filter((item) => item.usable && item.estimates.refined.worth).length
      job.status = 'done'
      job.progress = 1
      job.message = usable > 0 ? `看完了，找到 ${usable} 个可以剪的文件。` : '看完了，没有找到可以剪的停顿。'
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) {
        job.status = 'canceled'
        job.message = '已取消'
      } else {
        job.status = 'failed'
        job.message = conclusionText(error, '看文件没有成功，请重试。')
        this.ctx.log(`过滤扫描失败：${errorText(error)}`, 'error')
      }
      if (this.items.length === 0) this.scanBase = ''
    } finally {
      this.scanning = false
      await rm(work, { recursive: true, force: true }).catch(() => undefined)
      this.controllers.delete(job.id)
      this.emit(true)
    }
  }

  async listen(): Promise<void> {
    this.assertIdle()
    if (!this.model.isReady('asr')) throw new Error('去口误组件还没准备好，请先下载。')
    const targets = this.items.filter((item) => item.usable && !item.silent)
    if (targets.length === 0) throw new Error('先添加有声音的文件，再找口误。')
    const job = this.addJob('listen')
    job.status = 'running'
    job.message = '正在听口误…'
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    this.listening = true
    this.listenProgress = 0
    this.emit(true)
    this.track(this.runListen(job, targets, controller.signal))
  }

  private async runListen(job: FilterJob, targets: FilterWorkItem[], signal: AbortSignal): Promise<void> {
    const work = join(this.ctx.paths.temp, `qingjian-filter-listen-${job.id}`)
    try {
      await mkdir(work, { recursive: true }).catch(() => {
        throw new Error('写不了临时文件，请检查磁盘空间。')
      })
      const paths = this.model.asrPaths()
      if (paths === null) throw new Error('去口误组件还没准备好，请先下载。')
      for (let index = 0; index < targets.length; index += 1) {
        if (signal.aborted) throw canceledError()
        const item = targets[index]!
        job.message = `正在听第 ${index + 1}/${targets.length} 个文件…`
        this.emit(false)
        const retakes = await listenFilterFile({
          bridge: this.bridge,
          sidecar: this.sidecar,
          paths,
          input: item.path,
          workDir: work,
          index,
          signal,
          onProgress: (value) => {
            this.listenProgress = Math.min(0.99, (index + value) / targets.length)
            job.progress = this.listenProgress
            this.emit(false)
          }
        })
        item.retakes = retakes
        item.retakesView = retakes.map(retakeView)
        item.listened = true
        this.listenProgress = (index + 1) / targets.length
      }
      job.status = 'done'
      job.progress = 1
      job.message = '听完了，可以按需要开关去口误。'
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) {
        job.status = 'canceled'
        job.message = '已取消'
      } else {
        for (const item of targets) item.listened = true
        job.status = 'failed'
        job.message = '去口误暂时用不了，已跳过这一遍，仍可正常过滤。'
        this.ctx.log(`过滤去口误失败：${errorText(error)}`, 'warn')
      }
    } finally {
      this.listening = false
      await rm(work, { recursive: true, force: true }).catch(() => undefined)
      this.controllers.delete(job.id)
      this.emit(true)
    }
  }

  async pickPatch(): Promise<FilterPickPatchResult> {
    this.assertIdle()
    return this.patchStore.exclusive(() => this.patchStore.pick())
  }

  async setPatch(input: FilterPatchInput): Promise<void> {
    this.assertIdle()
    return this.patchStore.exclusive(async () => {
      if (!input || typeof input !== 'object' || typeof input.itemPath !== 'string') {
        throw new Error('先选要补录的文件。')
      }
      const item = this.items.find((entry) => entry.path === resolve(input.itemPath))
      if (item === undefined) throw new Error('这个文件已经不在列表里了。')
      const kind = input.kind === 'insert' ? 'insert' : 'replace'
      if (!Number.isFinite(input.start) || !Number.isFinite(input.end)) {
        throw new Error('补录的时间不对，请重新填写。')
      }
      const clamp = (value: number): number => Math.min(item.duration, Math.max(0, value))
      const start = clamp(input.start)
      const end = kind === 'insert' ? start : clamp(input.end)
      if (kind === 'replace' && end - start <= 0.001) {
        throw new Error('补录要替换的时间范围不正确。')
      }
      const prepared = await this.patchStore.commit(input.patchPath)
      try {
        const neighbors = patchNeighbors(item.segments.refined, start, end, item.duration)
        const span = resolvePatchSpan(item.rms, {
          kind,
          start,
          end,
          seconds: prepared.seconds,
          duration: item.duration,
          before: neighbors.before,
          after: neighbors.after
        })
        const patch: FilterPatchWork = {
          id: randomUUID(),
          path: prepared.path,
          name: prepared.name,
          kind,
          start: span.start,
          end: span.end,
          seconds: prepared.seconds
        }
        item.patches.push(patch)
        this.emit(true)
      } catch (error) {
        await this.patchStore.release(prepared.path)
        throw error
      }
    })
  }

  async removePatch(input: FilterPatchRemoveInput): Promise<void> {
    this.assertIdle()
    return this.patchStore.exclusive(async () => {
      if (!input || typeof input !== 'object' || typeof input.itemPath !== 'string') return
      const item = this.items.find((entry) => entry.path === resolve(input.itemPath))
      if (item === undefined) return
      const removed = item.patches.filter((patch) => patch.id === input.id)
      item.patches = item.patches.filter((patch) => patch.id !== input.id)
      for (const patch of removed) await this.patchStore.release(patch.path)
      this.emit(true)
    })
  }

  async preview(input: FilterPreviewInput): Promise<FilterPreviewResult> {
    if (!input || typeof input !== 'object' || typeof input.path !== 'string') {
      throw new Error('找不到要试听的声音。')
    }
    const target = resolve(input.path)
    const known =
      this.items.some(
        (item) => item.path === target || item.patches.some((patch) => patch.path === target)
      ) || this.patchStore.isPicked(target)
    if (!known) throw new Error('找不到要试听的声音，请重新选择。')
    const start = Number.isFinite(input.start) ? Math.max(0, Number(input.start)) : 0
    const duration = Number.isFinite(input.duration) ? Math.min(10, Math.max(0.2, Number(input.duration))) : 3
    const work = join(this.ctx.paths.temp, `qingjian-filter-preview-${randomUUID()}`)
    const out = join(work, 'preview.wav')
    try {
      await mkdir(work, { recursive: true })
      await renderFilterPreview({ bridge: this.bridge, target, start, duration, out })
      const bytes = await readFile(out)
      return { mime: 'audio/wav', dataBase64: bytes.toString('base64') }
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  async run(input: FilterRunInput): Promise<void> {
    if (!input || typeof input !== 'object') throw new Error('请选择过滤方式。')
    const mode: FilterMode | null = input.mode === null ? null : isFilterMode(input.mode) ? input.mode : null
    if (input.mode !== null && !isFilterMode(input.mode)) throw new Error('请选择过滤方式。')
    this.assertIdle()
    if (this.items.length === 0) throw new Error('先添加要过滤的视频或音频。')
    const dropRetakes = input.dropRetakes === true
    const eligible = this.items.some((item) => isTakenFilterItem(item, mode))
    if (!eligible) throw new Error('这些文件现在没有可以剪的停顿或补录。')
    this.running = true
    const config = await this.capabilities.ensure().catch(() => this.capabilities.current())
    const job = this.addJob('run')
    job.status = 'running'
    job.message = '正在过滤…'
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    this.result = null
    this.reserved.clear()
    this.emit(true)
    this.track(this.runItems(job, [...this.items], mode, dropRetakes, config.version, controller.signal))
  }

  private outputPathFor(
    item: FilterWorkItem,
    folder: string,
    multi: boolean,
    mode: FilterMode | null
  ): string {
    const extension = filterOutputExtension(item.path, { video: item.kind === 'video' })
    let dir = folder
    if (multi) {
      const relDir = dirname(item.relative)
      if (relDir !== '.' && relDir !== '') dir = join(folder, relDir)
    }
    return filterOutputPath(item.path, dir, mode, {
      extension,
      taken: (path) => this.reserved.has(path) || existsSync(path) || path === item.path
    })
  }

  private async runItems(
    job: FilterJob,
    items: FilterWorkItem[],
    mode: FilterMode | null,
    dropRetakes: boolean,
    ffmpegVersion: string,
    signal: AbortSignal
  ): Promise<void> {
    this.reserved.clear()
    try {
      this.result = await executeFilterRun({
        ctx: this.ctx,
        bridge: this.bridge,
        items,
        mode,
        dropRetakes,
        ffmpegVersion,
        job,
        signal,
        outputPathFor: (item, folder, multi, targetMode) => this.outputPathFor(item, folder, multi, targetMode),
        reserve: (path) => this.reserved.add(path),
        release: (path) => this.reserved.delete(path),
        onProgress: (progress, force) => {
          job.progress = progress
          this.emit(force)
        }
      })
    } finally {
      this.reserved.clear()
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
      if (job !== undefined && (job.status === 'done' || job.status === 'failed' || job.status === 'canceled')) {
        this.jobs.splice(index, 1)
      }
    }
    this.emit(true)
  }

  async revealPath(path: string): Promise<void> {
    await revealFilterPath(this.ctx, this.result, path)
  }

  private addJob(kind: FilterJobKind): FilterJob {
    const job: FilterJob = {
      id: randomUUID(),
      kind,
      status: 'pending',
      progress: 0,
      message: ''
    }
    this.jobs.push(job)
    return job
  }

  private assertIdle(): void {
    if (this.scanning) throw new Error('正在看文件，请稍等。')
    if (this.listening) throw new Error('正在找口误，请稍等。')
    if (this.running) throw new Error('正在过滤，请稍等。')
    if (this.patchStore.isBusy) throw new Error('正在处理补录，请稍等。')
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
    void this.sidecar.killAll().catch(() => undefined)
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolve) => setTimeout(resolve, 3000))
      ])
    }
    await this.patchStore.clear()
  }

  private emit(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emitState(this.state())
  }
}
