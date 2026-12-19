import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type {
  FrameBootstrap,
  FrameCollectResult,
  FrameMode,
  FrameModeInput,
  FrameModelInput,
  FramePathsInput,
  FramePickInput,
  FrameResult,
  FrameRunInput,
  FrameSaveFrameInput,
  FrameSetOutputInput,
  FrameState
} from '../../contracts/frame.ts'
import { PhoneModel } from '../../contracts/frame-phone.ts'
import { CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import { PathAllowlist } from '../convert/safety.ts'
import { collectFramePaths, pickFramePaths } from './collect.ts'
import { defaultFrameExportRoot, pickFrameOutputDir, readFrameOutputDir } from './output.ts'
import { FrameProber, saveFrameShell } from './prepare.ts'
import { revealFramePath } from './reveal.ts'
import { runFrameBatch } from './run.ts'
import { FrameSettings } from './settings.ts'

const EMIT_INTERVAL_MS = 120

interface FramePendingSnapshot {
  images: string[]
  videos: string[]
  model: PhoneModel
  mode: FrameMode
  skipped: number
}

/** 加壳服务：选图/视频 → 窗口准备好壳图 → 单图/批量/拼贴加壳 → 结果清单与再出一张。 */
export class FrameService {
  private readonly settings: FrameSettings
  private readonly allowlist = new PathAllowlist()
  private readonly prober: FrameProber
  private readonly tempDir: string
  private model = PhoneModel.standard()
  private mode: FrameMode = 'single'
  private pending: FramePendingSnapshot | null = null
  private exportDir = ''
  private exportName = ''
  private running = false
  private progress = 0
  private message = ''
  private result: FrameResult | null = null
  private readonly active = new Set<Promise<void>>()
  private controller: AbortController | null = null
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly emitState: (state: FrameState) => void
  ) {
    this.tempDir = join(ctx.paths.temp, 'qingjian-frame')
    this.settings = new FrameSettings(ctx)
    this.prober = new FrameProber(bridge, (message) => ctx.log(message, 'warn'))
  }

  async init(): Promise<void> {
    this.model = await this.settings.load()
  }

  state(): FrameState {
    return {
      modelKey: this.model.key,
      mode: this.mode,
      outputName: this.exportName,
      pending:
        this.pending === null
          ? null
          : {
              images: this.pending.images.length,
              videos: this.pending.videos.length,
              modelKey: this.pending.model.key,
              mode: this.pending.mode
            },
      running: this.running,
      progress: this.progress,
      message: this.message,
      result: this.result
    }
  }

  bootstrap(): FrameBootstrap {
    return { state: this.state() }
  }

  async pick(input: FramePickInput): Promise<FrameCollectResult> {
    this.assertIdle()
    const kind = input?.kind === 'videos' ? 'videos' : input?.kind === 'folder' ? 'folder' : 'images'
    const picked = await pickFramePaths(this.ctx, kind)
    this.assertIdle()
    if (picked.canceled) return this.collectResult(0, 0, 0, false, true, [])
    return this.acceptPaths(picked.images, picked.videos, picked.skipped, picked.paths)
  }

  async collectPaths(input: FramePathsInput): Promise<FrameCollectResult> {
    this.assertIdle()
    const paths = Array.isArray(input?.paths)
      ? input.paths.filter((path) => typeof path === 'string' && path.trim() !== '')
      : []
    if (paths.length === 0) return this.collectResult(0, 0, 0, false, false, [])
    const collected = await collectFramePaths(paths)
    this.assertIdle()
    return this.acceptPaths(collected.images, collected.videos, collected.skipped, paths)
  }

  async setModel(input: FrameModelInput): Promise<void> {
    this.assertIdle()
    const key = typeof input?.key === 'string' ? input.key : ''
    const next = PhoneModel.parse(key)
    this.model = next
    this.emit(true)
    await this.settings.save(next)
  }

  setMode(input: FrameModeInput): void {
    this.assertIdle()
    this.mode = input?.mode === 'collage' ? 'collage' : 'single'
    this.emit(true)
  }

  saveFrame(input: FrameSaveFrameInput): Promise<void> {
    return saveFrameShell(this.ctx, this.ctx.paths.data, input)
  }

  async pickOutput(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickFrameOutputDir(this.ctx, this.allowlist)
    if (picked === null) return null
    this.assertIdle()
    this.exportDir = picked.path
    this.exportName = picked.name
    this.emit(true)
    return picked.path
  }

  async setOutput(input: FrameSetOutputInput): Promise<void> {
    this.assertIdle()
    const picked = await readFrameOutputDir(this.allowlist, input?.path)
    this.assertIdle()
    this.exportDir = picked?.path ?? ''
    this.exportName = picked?.name ?? ''
    this.emit(true)
  }

  run(input: FrameRunInput): Promise<void> {
    this.assertIdle()
    const snapshot = this.pending
    if (
      snapshot === null ||
      (snapshot.images.length === 0 && snapshot.videos.length === 0)
    ) {
      throw new Error('请先拖入图片或视频。')
    }
    const compress = input?.compress === true
    const exportRoot = this.exportDir !== '' ? this.exportDir : defaultFrameExportRoot()
    const now = new Date()
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.result = null
    this.progress = 0
    this.message = '正在准备…'
    this.emit(true)
    this.track(this.runTask(snapshot, compress, exportRoot, now, controller.signal))
    return Promise.resolve()
  }

  private async runTask(
    snapshot: FramePendingSnapshot,
    compress: boolean,
    exportRoot: string,
    now: Date,
    signal: AbortSignal
  ): Promise<void> {
    const workDir = join(this.tempDir, `run-${randomUUID()}`)
    try {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
      await mkdir(workDir, { recursive: true })
      const result = await runFrameBatch({
        dataDir: this.ctx.paths.data,
        bridge: this.bridge,
        images: snapshot.images,
        videos: snapshot.videos,
        model: snapshot.model,
        mode: snapshot.mode,
        compress,
        skipped: snapshot.skipped,
        exportRoot,
        now,
        workDir,
        prober: this.prober,
        log: (message) => this.ctx.log(message, 'warn'),
        signal,
        onProgress: (progress, message) => {
          if (this.progress === progress && this.message === message) return
          this.progress = progress
          this.message = message
          this.emit(false)
        }
      })
      this.result = result
      this.progress = 1
      if (result.outputs.length === 0) {
        this.message = '这次没有生成文件。'
      } else if (result.errors.length > 0) {
        this.message = `处理完成，有 ${result.errors.length} 个文件没成功。`
      } else {
        this.message = '加壳完成。'
      }
      if (this.pending === snapshot) this.pending = null
    } catch (error) {
      this.result = null
      this.progress = 0
      if (signal.aborted || error instanceof CanceledError) {
        this.message = '已停止'
      } else {
        this.message = conclusionText(error, '加壳没有成功，请再试一次。')
        this.ctx.log(`加壳失败：${errorText(error)}`, 'error')
      }
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
      this.running = false
      this.controller = null
      this.emit(true)
    }
  }

  cancel(): void {
    this.controller?.abort()
  }

  clearResult(): void {
    this.assertIdle()
    this.result = null
    this.progress = 0
    this.message = ''
    this.emit(true)
  }

  revealPath(path: string): Promise<void> {
    return revealFramePath(this.ctx, this.result, path)
  }

  private collectResult(
    images: number,
    videos: number,
    skipped: number,
    needsCompress: boolean,
    canceled: boolean,
    paths: string[]
  ): FrameCollectResult {
    return {
      canceled,
      skipped,
      images,
      videos,
      needsCompress,
      modelKey: this.model.key,
      mode: this.mode,
      paths
    }
  }

  private acceptPaths(
    images: string[],
    videos: string[],
    skipped: number,
    sourcePaths: string[]
  ): FrameCollectResult {
    if (images.length === 0 && videos.length === 0) {
      return this.collectResult(0, 0, skipped, false, false, [])
    }
    this.pending = {
      images,
      videos,
      model: this.model,
      mode: this.mode,
      skipped
    }
    this.result = null
    this.progress = 0
    this.message = ''
    this.emit(true)
    return this.collectResult(
      images.length,
      videos.length,
      skipped,
      this.mode === 'collage' && images.length >= 2,
      false,
      sourcePaths.slice()
    )
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在加壳，请稍等。')
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    const tracked = promise.then(() => undefined, () => undefined)
    this.active.add(tracked)
    void tracked.finally(() => this.active.delete(tracked))
    return promise
  }

  private emit(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emitState(this.state())
  }

  async shutdown(): Promise<void> {
    this.cancel()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
    await this.settings.flush()
    await rm(this.tempDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
