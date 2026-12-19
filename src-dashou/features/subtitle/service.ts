import { existsSync } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { SidecarRunner } from '../../sidecar.ts'
import type { ModelManager } from '../../model.ts'
import type {
  SubtitleBootstrap,
  SubtitleOptions,
  SubtitlePathsInput,
  SubtitlePickResult,
  SubtitleResult,
  SubtitleScriptInput,
  SubtitleScriptPickResult,
  SubtitleScriptView,
  SubtitleSetOptionsInput,
  SubtitleSetOutputInput,
  SubtitleState
} from '../../contracts/subtitle.ts'
import { defaultSubtitleOptions } from '../../contracts/subtitle.ts'
import { CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import type { AsrPaths } from '../shared/asrClient.ts'
import { collectSubtitlePaths, pickSubtitleScript, pickSubtitleSource } from '../../pick.ts'
import { isSubtitleSource } from '../asr/subtitle.ts'
import { PathAllowlist } from '../convert/safety.ts'
import {
  defaultSubtitleExportRoot,
  pickSubtitleOutputDir,
  readSubtitleOutputDir
} from './output.ts'
import { prepareSubtitleAudio } from './prepare.ts'
import { executeSubtitleRun, type SubtitleRunOutcome } from './run.ts'
import { revealSubtitlePath } from './reveal.ts'
import { readSubtitleScriptFile } from './script.ts'
import { SubtitleSettings } from './settings.ts'
import { subtitleStateView } from './view.ts'

const EMIT_INTERVAL_MS = 120
const MODEL_NOT_READY = '识别组件还没准备好，请先下载。'

interface SubtitleRunSnapshot {
  input: string
  script: SubtitleScriptView | null
  options: SubtitleOptions
  paths: AsrPaths
  exportRoot: string
}

function errorDetail(error: unknown): string {
  if (error instanceof Error && error.cause !== undefined) {
    return `${error.message}（${errorText(error.cause)}）`
  }
  return errorText(error)
}

/** 字幕服务：选一个视频/音频与可选口播稿 → 识别整理 → 可选智能校对 → 导出 SRT/TXT 与校对记录。 */
export class SubtitleService {
  private readonly settings: SubtitleSettings
  private filePath = ''
  private fileName = ''
  private fileSize = 0
  private script: SubtitleScriptView | null = null
  private options: SubtitleOptions = defaultSubtitleOptions()
  private exportDir = ''
  private exportName = ''
  private running = false
  private progress = 0
  private message = ''
  private result: SubtitleResult | null = null
  private readonly allowlist = new PathAllowlist()
  private readonly tempDir: string
  private readonly active = new Set<Promise<void>>()
  private controller: AbortController | null = null
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly sidecar: SidecarRunner,
    private readonly model: ModelManager,
    private readonly emitState: (state: SubtitleState) => void
  ) {
    this.tempDir = join(ctx.paths.temp, 'qingjian-subtitle')
    this.settings = new SubtitleSettings(ctx)
  }

  async init(): Promise<void> {
    this.options = await this.settings.load()
  }

  state(): SubtitleState {
    return subtitleStateView({
      filePath: this.filePath,
      fileName: this.fileName,
      fileSize: this.fileSize,
      script: this.script,
      options: this.options,
      outputName: this.exportName,
      running: this.running,
      progress: this.progress,
      message: this.message,
      result: this.result
    })
  }

  bootstrap(): SubtitleBootstrap {
    return { state: this.state() }
  }

  async pick(): Promise<SubtitlePickResult> {
    this.assertIdle()
    const picked = await pickSubtitleSource(this.ctx)
    if (picked === null) return { canceled: true, skipped: 0 }
    this.assertIdle()
    const ok = await this.applySource(picked)
    this.emit(true)
    return { canceled: false, skipped: ok ? 0 : 1 }
  }

  async collectPaths(input: SubtitlePathsInput): Promise<SubtitlePickResult> {
    this.assertIdle()
    const paths = Array.isArray(input?.paths)
      ? input.paths.filter((path) => typeof path === 'string' && path.trim() !== '')
      : []
    if (paths.length === 0) return { canceled: false, skipped: 0 }
    const collected = await collectSubtitlePaths(paths)
    this.assertIdle()
    let skipped = collected.skipped
    if (collected.sources.length > 0) {
      const ok = await this.applySource(collected.sources[0]!)
      this.assertIdle()
      if (!ok) skipped += 1
      skipped += Math.max(0, collected.sources.length - 1)
    }
    if (collected.scripts.length > 0) {
      let script: SubtitleScriptView | null = null
      try {
        script = await readSubtitleScriptFile(collected.scripts[0]!)
      } catch (error) {
        this.ctx.log(`字幕导入口播稿失败：${errorDetail(error)}`, 'error')
        skipped += 1
      }
      this.assertIdle()
      if (script !== null) this.script = script
      skipped += Math.max(0, collected.scripts.length - 1)
    }
    this.emit(true)
    return { canceled: false, skipped }
  }

  clearFile(): void {
    this.assertIdle()
    this.filePath = ''
    this.fileName = ''
    this.fileSize = 0
    this.result = null
    this.progress = 0
    this.message = ''
    this.emit(true)
  }

  async pickScript(): Promise<SubtitleScriptPickResult> {
    this.assertIdle()
    const picked = await pickSubtitleScript(this.ctx)
    if (picked === null) return { canceled: true }
    this.assertIdle()
    let script: SubtitleScriptView
    try {
      script = await readSubtitleScriptFile(picked)
    } catch (error) {
      this.ctx.log(`字幕导入口播稿失败：${errorDetail(error)}`, 'error')
      throw error
    }
    this.assertIdle()
    this.script = script
    this.emit(true)
    return { canceled: false }
  }

  clearScript(): void {
    this.assertIdle()
    this.script = null
    this.emit(true)
  }

  setScript(input: SubtitleScriptInput): void {
    this.assertIdle()
    const text = typeof input?.text === 'string' ? input.text : ''
    if (text.trim() === '') {
      this.script = null
    } else {
      const name = typeof input?.name === 'string' ? input.name : ''
      this.script = { name, text }
    }
    this.emit(true)
  }

  async setOptions(input: SubtitleSetOptionsInput): Promise<void> {
    this.assertIdle()
    const next: SubtitleOptions = { ...this.options }
    if (typeof input?.aiProofread === 'boolean') next.aiProofread = input.aiProofread
    if (typeof input?.words === 'string') next.words = input.words
    this.options = next
    this.emit(true)
    await this.settings.save(this.options)
  }

  async pickOutput(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickSubtitleOutputDir(this.ctx)
    if (picked === null) return null
    this.assertIdle()
    this.allowlist.rememberOutputDir(picked.path)
    this.exportDir = picked.path
    this.exportName = picked.name
    this.emit(true)
    return picked.path
  }

  async setOutput(input: SubtitleSetOutputInput): Promise<void> {
    this.assertIdle()
    const picked = await readSubtitleOutputDir(this.allowlist, input?.path)
    this.assertIdle()
    this.exportDir = picked?.path ?? ''
    this.exportName = picked?.name ?? ''
    this.emit(true)
  }

  async run(): Promise<void> {
    this.assertIdle()
    if (this.filePath === '') throw new Error('请先选择要识别的视频或音频。')
    if (!existsSync(this.filePath)) throw new Error('找不到这个文件，请重新选择。')
    const paths = this.model.asrPaths()
    if (paths === null) throw new Error(MODEL_NOT_READY)
    const snapshot: SubtitleRunSnapshot = {
      input: this.filePath,
      script: this.script === null ? null : { ...this.script },
      options: { ...this.options },
      paths,
      exportRoot: this.exportDir !== '' ? this.exportDir : defaultSubtitleExportRoot()
    }
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.result = null
    this.progress = 0
    this.message = '正在准备…'
    this.emit(true)
    this.track(this.runTask(snapshot, controller.signal))
  }

  private async runTask(snapshot: SubtitleRunSnapshot, signal: AbortSignal): Promise<void> {
    const workDir = join(this.tempDir, 'work')
    try {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
      await mkdir(workDir, { recursive: true })
      const audio = await prepareSubtitleAudio({
        bridge: this.bridge,
        input: snapshot.input,
        pcmPath: join(workDir, 'voice.pcm'),
        signal
      })
      this.progress = 30
      this.message = '正在识别声音…'
      this.emit(true)
      const outcome: SubtitleRunOutcome = await executeSubtitleRun({
        ctx: this.ctx,
        bridge: this.bridge,
        sidecar: this.sidecar,
        paths: snapshot.paths,
        input: snapshot.input,
        audio,
        script: snapshot.script,
        options: snapshot.options,
        workDir,
        exportRoot: snapshot.exportRoot,
        signal,
        onProgress: (progress, message) => {
          if (this.progress === progress && this.message === message) return
          this.progress = progress
          this.message = message
          this.emit(false)
        }
      })
      this.result = outcome.result
      this.progress = 100
      this.message =
        outcome.result.totalFixes > 0
          ? `处理完成，改了 ${outcome.result.totalFixes} 处错字`
          : '处理完成'
      if (outcome.scriptUsed && this.scriptMatches(this.script, snapshot.script)) {
        this.script = null
      }
    } catch (error) {
      this.result = null
      this.progress = 0
      if (signal.aborted || error instanceof CanceledError) {
        this.message = '已停止'
      } else {
        this.message = conclusionText(error, '识别没有成功，请再试一次。')
        this.ctx.log(`字幕识别失败：${errorText(error)}`, 'error')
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
    return revealSubtitlePath(this.ctx, this.result, path)
  }

  private async applySource(path: string): Promise<boolean> {
    const target = resolve(path)
    const info = await stat(target).catch(() => null)
    this.assertIdle()
    if (info === null || !info.isFile() || !isSubtitleSource(target)) return false
    this.allowlist.rememberSources([target])
    this.filePath = target
    this.fileName = basename(target)
    this.fileSize = info.size
    this.result = null
    this.progress = 0
    this.message = ''
    return true
  }

  private scriptMatches(current: SubtitleScriptView | null, snapshot: SubtitleScriptView | null): boolean {
    if (current === null || snapshot === null) return current === snapshot
    return current.name === snapshot.name && current.text === snapshot.text
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在识别，请稍等。')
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
