import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import {
  MERGE_MAX_CLIPS,
  type MergeBootstrap,
  type MergeCollectPathsInput,
  type MergeJob,
  type MergeRemoveInput,
  type MergeReorderInput,
  type MergeResult,
  type MergeSetExportInput,
  type MergeState
} from '../../contracts/merge.ts'
import { pathKey } from '../../lib/fsUtil.ts'
import { CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import { pickMergeExportDir, pickMergeVideos } from '../../pick.ts'
import { PathAllowlist } from '../convert/safety.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { probeSplitMedia } from '../split/media.ts'
import { isSplitVideo } from '../split/rules.ts'
import { revealMergePath } from './reveal.ts'
import { executeMergeRun } from './run.ts'
import { mergeStartError, type MergeClip } from './rules.ts'

const EMIT_INTERVAL_MS = 120

function secondsOfProbe(probe: {
  durationSeconds: number
  videoDurationSeconds: number
}): number {
  if (probe.videoDurationSeconds > 0) return probe.videoDurationSeconds
  return probe.durationSeconds
}

/** 合并服务：选 / 拖入多个视频逐个探测 → 排序与增删 → 校验保存位置 → 交给执行器拼成一个视频。 */
export class MergeService {
  private clips: MergeClip[] = []
  private adding = false
  private addDone = 0
  private addTotal = 0
  private addNotice = ''
  private exportDir = ''
  private exportName = ''
  private running = false
  private result: MergeResult | null = null
  private readonly jobs: MergeJob[] = []
  private readonly controllers = new Map<string, AbortController>()
  private readonly active = new Set<Promise<void>>()
  private readonly allowlist = new PathAllowlist()
  private addController: AbortController | null = null
  private addToken = 0
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly capabilities: FfmpegCapabilities,
    private readonly emitState: (state: MergeState) => void
  ) {}

  state(): MergeState {
    const clips = this.clips.map((clip) => ({
      path: clip.path,
      name: clip.name,
      duration: clip.duration
    }))
    const totalSeconds = clips.reduce((sum, clip) => sum + clip.duration, 0)
    const result = this.result
    return {
      clips,
      totalSeconds,
      adding: this.adding,
      addDone: this.addDone,
      addTotal: this.addTotal,
      addNotice: this.addNotice,
      exportDir: this.exportDir,
      exportName: this.exportName,
      running: this.running,
      jobs: this.jobs.map((job) => ({ ...job })),
      result: result === null ? null : { ...result }
    }
  }

  bootstrap(): MergeBootstrap {
    return { state: this.state() }
  }

  async pick(): Promise<boolean> {
    this.assertIdle()
    this.assertNotAdding()
    const picked = await pickMergeVideos(this.ctx)
    if (picked.length === 0) return false
    await this.addPaths(picked)
    return true
  }

  collectPaths(input: MergeCollectPathsInput): Promise<void> {
    this.assertIdle()
    this.assertNotAdding()
    if (!input || typeof input !== 'object' || !Array.isArray(input.paths)) {
      throw new Error('请选择要合并的视频。')
    }
    return this.addPaths(input.paths)
  }

  private async addPaths(paths: readonly unknown[]): Promise<void> {
    let skipped = 0
    const valid: string[] = []
    for (const item of paths) {
      if (typeof item !== 'string' || item.trim() === '') continue
      const path = resolve(item)
      const info = await stat(path).catch(() => null)
      if (info === null || !info.isFile() || !isSplitVideo(path)) {
        skipped += 1
        continue
      }
      valid.push(path)
    }
    const known = new Set(this.clips.map((clip) => pathKey(clip.path)))
    const pending: string[] = []
    let duplicate = 0
    for (const path of valid) {
      const key = pathKey(path)
      if (known.has(key)) {
        duplicate += 1
        continue
      }
      known.add(key)
      pending.push(path)
    }
    const room = Math.max(0, MERGE_MAX_CLIPS - this.clips.length)
    const limited = pending.length > room
    const accepted = limited ? pending.slice(0, room) : pending
    if (accepted.length === 0) {
      const parts: string[] = []
      if (limited) parts.push(`一次最多合并 ${MERGE_MAX_CLIPS} 个视频。`)
      if (skipped > 0) parts.push(`有 ${skipped} 个文件不支持或读不出来，已跳过。`)
      if (duplicate > 0 && parts.length === 0) parts.push('这些视频已经在列表里了。')
      this.addNotice = parts.join(' ')
      this.emit(true)
      return
    }
    const token = ++this.addToken
    const controller = new AbortController()
    this.addController = controller
    this.adding = true
    this.addDone = 0
    this.addTotal = accepted.length
    this.addNotice = ''
    this.emit(true)
    let unreadable = 0
    try {
      for (let index = 0; index < accepted.length; index += 1) {
        if (controller.signal.aborted || this.addToken !== token) return
        const path = accepted[index]!
        const clip = await this.probeClip(path, controller.signal)
        if (controller.signal.aborted || this.addToken !== token) return
        if (clip === null) {
          unreadable += 1
        } else {
          this.clips.push(clip)
          this.allowlist.rememberSources([path])
        }
        this.addDone = index + 1
        this.emit(false)
      }
      const parts: string[] = []
      if (unreadable > 0) parts.push(`有 ${unreadable} 个视频读不出来，已跳过。`)
      if (skipped > 0) parts.push(`有 ${skipped} 个文件不支持或读不出来，已跳过。`)
      if (duplicate > 0) parts.push(`有 ${duplicate} 个视频已经在列表里了。`)
      if (limited) parts.push(`一次最多合并 ${MERGE_MAX_CLIPS} 个视频，多出来的已跳过。`)
      this.addNotice = parts.join(' ')
    } finally {
      if (this.addToken === token) {
        this.adding = false
        this.addController = null
        this.addDone = this.addTotal
        this.emit(true)
      }
    }
  }

  private async probeClip(path: string, signal: AbortSignal): Promise<MergeClip | null> {
    try {
      const probe = await probeSplitMedia(this.bridge, path, signal)
      if (signal.aborted) return null
      const seconds = probe === null ? 0 : secondsOfProbe(probe)
      if (probe === null || !probe.hasVideo || seconds <= 0) return null
      return {
        path,
        name: basename(path),
        duration: seconds,
        hasAudio: probe.hasAudio,
        startOffset: probe.startOffset,
        width: probe.displayWidth > 0 ? probe.displayWidth : undefined,
        height: probe.displayHeight > 0 ? probe.displayHeight : undefined
      }
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) return null
      this.ctx.log(`读取视频失败（${basename(path)}）：${errorText(error)}`, 'warn')
      return null
    }
  }

  reorder(input: MergeReorderInput): void {
    this.assertIdle()
    this.assertNotAdding()
    if (!input || typeof input !== 'object' || !Array.isArray(input.paths)) {
      throw new Error('顺序没有同步好，请重试。')
    }
    const current = new Map(this.clips.map((clip) => [pathKey(clip.path), clip]))
    const seen = new Set<string>()
    const next: MergeClip[] = []
    for (const item of input.paths) {
      if (typeof item !== 'string') throw new Error('顺序没有同步好，请重试。')
      const key = pathKey(resolve(item))
      const clip = current.get(key)
      if (clip === undefined || seen.has(key)) throw new Error('顺序没有同步好，请重试。')
      seen.add(key)
      next.push(clip)
    }
    if (next.length !== this.clips.length) throw new Error('顺序没有同步好，请重试。')
    this.clips = next
    this.emit(true)
  }

  remove(input: MergeRemoveInput): void {
    this.assertIdle()
    this.assertNotAdding()
    if (!input || typeof input !== 'object' || typeof input.path !== 'string') {
      throw new Error('找不到要移除的视频。')
    }
    const key = pathKey(resolve(input.path))
    const next = this.clips.filter((clip) => pathKey(clip.path) !== key)
    if (next.length === this.clips.length) throw new Error('找不到要移除的视频。')
    this.clips = next
    this.emit(true)
  }

  clear(): void {
    this.assertIdle()
    this.cancelAddSilently()
    this.clips = []
    this.addNotice = ''
    this.result = null
    this.emit(true)
  }

  async pickExport(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickMergeExportDir(this.ctx)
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

  async setExport(input: MergeSetExportInput): Promise<void> {
    this.assertIdle()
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
    this.assertNotAdding()
    this.running = true
    try {
      const startError = mergeStartError(this.clips.length)
      if (startError !== null) throw new Error(startError)
      for (const clip of this.clips) {
        if (!this.allowlist.isSource(clip.path)) throw new Error('有视频需要重新添加，请重新选择。')
        const info = await stat(clip.path).catch(() => null)
        if (info === null || !info.isFile()) {
          throw new Error(`找不到「${clip.name}」了，请移除后重新添加。`)
        }
      }
      let exportRoot: string
      if (this.exportDir !== '') {
        if (!this.allowlist.isOutputDir(this.exportDir)) throw new Error('请重新选择保存位置。')
        exportRoot = this.exportDir
      } else {
        exportRoot = await this.defaultExportRoot()
      }
      const rootInfo = await stat(exportRoot).catch(() => null)
      if (rootInfo === null || !rootInfo.isDirectory()) {
        throw new Error('保存位置不存在了，请重新选择。')
      }
      const job: MergeJob = {
        id: randomUUID(),
        status: 'running',
        progress: 0,
        message: '正在准备合并…'
      }
      this.jobs.push(job)
      const controller = new AbortController()
      this.controllers.set(job.id, controller)
      this.result = null
      const config = await this.capabilities
        .ensure()
        .catch(() => this.capabilities.current())
      const version = config.version
      this.emit(true)
      this.track(this.runScheduled(job, exportRoot, version, controller.signal))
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
    job: MergeJob,
    exportRoot: string,
    ffmpegVersion: string,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const clips = this.clips.map((clip) => ({ ...clip }))
      const { result } = await executeMergeRun({
        ctx: this.ctx,
        bridge: this.bridge,
        job,
        clips,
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
      job.message = conclusionText(error, '合并没有成功，请稍后再试。')
      this.result = null
      this.ctx.log(`合并任务失败：${errorText(error)}`, 'error')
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
    await revealMergePath(this.ctx, this.result, path)
  }

  private cancelAddSilently(): void {
    if (this.addController !== null) {
      this.addController.abort()
      this.addController = null
    }
    this.addToken += 1
    this.adding = false
    this.addDone = 0
    this.addTotal = 0
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在合并，请稍等。')
  }

  private assertNotAdding(): void {
    if (this.adding) throw new Error('正在读取视频信息，请稍候。')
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
    this.cancelAddSilently()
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
