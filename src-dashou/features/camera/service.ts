import { existsSync } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type {
  CameraAnalyzeInput,
  CameraAnalyzeStage,
  CameraBootstrap,
  CameraChooseInput,
  CameraDropInput,
  CameraInputFile,
  CameraPickInput,
  CameraPickResult,
  CameraPathsInput,
  CameraPreviewInput,
  CameraResult,
  CameraSetOutputInput,
  CameraState
} from '../../contracts/camera.ts'
import { conclusionText, errorText, CanceledError } from '../../lib/util.ts'
import { pickCamera } from '../../pick.ts'
import { PathAllowlist } from '../convert/safety.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { chooseSplitEncoder } from '../split/render.ts'
import type { H264Encoder } from '../split/rules.ts'
import { analyzeCameraFiles, cameraTempRoot } from './analyze.ts'
import { collectCamera } from './collect.ts'
import { FilePcmAudio } from './pcm.ts'
import { syncPlace } from './rules.ts'
import { cameraScanView, usableIndices, lanesOf, type CameraItemRecord, type CameraScanRecord } from './scan.ts'
import { previewCameraPiece } from './preview.ts'
import { defaultCameraExportRoot, pickCameraOutputDir, readCameraOutputDir } from './output.ts'
import { openCameraCheck, revealCameraPath } from './reveal.ts'
import { runCamera } from './run.ts'

const EMIT_INTERVAL_MS = 120

function cloneResult(result: CameraResult | null): CameraResult | null {
  if (result === null) return null
  return {
    ...result,
    outputs: result.outputs.map((item) => ({ ...item })),
    errors: result.errors.map((item) => ({ ...item }))
  }
}

/** 机位服务：收集同一场多路视频/录音 → 读声音比对挂时间线 → 拿不准处试听/改选 → 出对齐好的文件。 */
export class CameraService {
  private analyzing = false
  private analyzeStage: CameraAnalyzeStage = ''
  private analyzeDone = 0
  private analyzeTotal = 0
  private analyzeProgress = 0
  private analyzeText = ''
  private records: CameraItemRecord[] = []
  private scan: CameraScanRecord | null = null
  private exportDir = ''
  private exportName = ''
  private running = false
  private progress = 0
  private message = ''
  private result: CameraResult | null = null
  private tempDir = ''
  private encoder: H264Encoder | null = null
  private controller: AbortController | null = null
  private readonly previewControllers = new Set<AbortController>()
  private readonly active = new Set<Promise<void>>()
  private readonly allowlist = new PathAllowlist()
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly capabilities: FfmpegCapabilities,
    private readonly emitState: (state: CameraState) => void
  ) {}

  state(): CameraState {
    return {
      analyzing: this.analyzing,
      analyzeStage: this.analyzeStage,
      analyzeDone: this.analyzeDone,
      analyzeTotal: this.analyzeTotal,
      analyzeProgress: this.analyzeProgress,
      analyzeText: this.analyzeText,
      items: this.records.map((item, index) => ({
        item: index,
        name: item.name,
        video: item.video,
        duration: item.duration,
        problem: item.problem
      })),
      scan: this.scan === null ? null : cameraScanView(this.scan),
      exportDir: this.exportDir,
      exportName: this.exportName,
      running: this.running,
      progress: this.progress,
      message: this.message,
      result: cloneResult(this.result)
    }
  }

  bootstrap(): CameraBootstrap {
    return { state: this.state() }
  }

  async pick(input: CameraPickInput): Promise<CameraPickResult> {
    this.assertIdle()
    const kind = input?.kind === 'folder' ? 'folder' : 'files'
    const picked = await pickCamera(this.ctx, kind)
    if (!picked.canceled && picked.files.length > 0) {
      this.allowlist.rememberSources(picked.files.map((file) => file.path))
    }
    return picked
  }

  async collectPaths(input: CameraPathsInput): Promise<CameraPickResult> {
    this.assertIdle()
    const paths = Array.isArray(input?.paths)
      ? input.paths.filter((path) => typeof path === 'string' && path.trim() !== '')
      : []
    if (paths.length === 0) return { canceled: false, files: [], skipped: 0 }
    const collected = await collectCamera(paths)
    if (collected.files.length > 0) {
      this.allowlist.rememberSources(collected.files.map((file) => file.path))
    }
    return { canceled: false, files: collected.files, skipped: collected.skipped }
  }

  async analyze(input: CameraAnalyzeInput): Promise<void> {
    this.assertIdle()
    if (!input || !Array.isArray(input.files)) throw new Error('请选择同一场录的视频或录音！')
    const files: CameraInputFile[] = []
    for (const raw of input.files) {
      if (!raw || typeof raw.path !== 'string' || raw.path.trim() === '' || !this.allowlist.isSource(raw.path)) {
        throw new Error('请重新选择要处理的文件。')
      }
      const folder = typeof raw.folder === 'string' && raw.folder !== '' ? raw.folder : null
      files.push({ path: resolve(raw.path), folder })
    }
    if (files.length === 0) throw new Error('请选择同一场录的视频或录音！')
    this.records = []
    this.scan = null
    this.result = null
    this.analyzing = true
    this.analyzeStage = ''
    this.analyzeDone = 0
    this.analyzeTotal = files.length
    this.analyzeProgress = 0
    this.analyzeText = `正在读声音 1/${files.length}`
    this.progress = 0
    this.message = ''
    const controller = new AbortController()
    this.controller = controller
    this.emit(true)
    this.track(this.analyzeTask(files, controller.signal))
  }

  private async analyzeTask(files: CameraInputFile[], signal: AbortSignal): Promise<void> {
    const tempRoot = cameraTempRoot(this.ctx)
    const previous = this.tempDir
    this.tempDir = ''
    try {
      if (previous !== '') await rm(previous, { recursive: true, force: true }).catch(() => undefined)
      const scan = await analyzeCameraFiles({
        ctx: this.ctx,
        bridge: this.bridge,
        files,
        tempRoot,
        signal,
        onProgress: (stage, progress, text) => {
          const changed = this.analyzeStage !== stage || this.analyzeText !== text
          this.analyzeStage = stage
          this.analyzeProgress = progress
          this.analyzeText = text
          this.analyzeDone = Math.min(
            this.analyzeTotal,
            Math.floor((progress / 90) * this.analyzeTotal)
          )
          this.emit(changed)
        },
        onItems: (records) => {
          this.records = records
          this.emit(false)
        }
      })
      if (signal.aborted) throw new CanceledError()
      this.tempDir = tempRoot
      this.scan = scan
      this.records = scan.items
      this.analyzeProgress = 100
      this.analyzeDone = this.analyzeTotal
      this.analyzeText =
        usableIndices(scan).length < 2
          ? '对不了：有声音的文件不到两个，没法按声音对齐'
          : ''
      this.emit(true)
    } catch (error) {
      await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined)
      if (signal.aborted || error instanceof CanceledError) {
        this.scan = null
        this.records = []
        this.analyzeProgress = 0
        this.analyzeText = ''
      } else {
        this.scan = null
        this.records = []
        this.analyzeProgress = 0
        this.analyzeText = conclusionText(error, '读声音时出错了，请重试。')
        this.ctx.log(`机位读声音失败：${errorText(error)}`, 'error')
      }
    } finally {
      this.analyzing = false
      this.analyzeStage = ''
      this.controller = null
      this.emit(true)
    }
  }

  private assertScan(): CameraScanRecord {
    if (this.scan === null) throw new Error('请先选好要对齐的文件。')
    return this.scan
  }

  /** 拿不准的文件改用第 choice 处；重新按用户选择布局。 */
  async choose(input: CameraChooseInput): Promise<void> {
    this.assertIdle()
    const scan = this.assertScan()
    if (!input || !Number.isInteger(input.item) || !Number.isInteger(input.choice)) {
      throw new Error('请选择一处位置。')
    }
    const item = input.item
    if (item < 0 || item >= scan.items.length || input.choice < 0 || input.choice > 1) {
      throw new Error('请选择一处位置。')
    }
    const usable = usableIndices(scan)
    const k = usable.indexOf(item)
    if (k < 0) throw new Error('这个文件没有对齐，不能选择位置。')
    scan.choices.set(k, input.choice)
    this.rebuildLayout(scan)
    this.emit(true)
  }

  /** 这个文件不要了；重新布局。 */
  async drop(input: CameraDropInput): Promise<void> {
    this.assertIdle()
    const scan = this.assertScan()
    if (!input || !Number.isInteger(input.item)) throw new Error('请选择要放弃的片段。')
    const usable = usableIndices(scan)
    const k = usable.indexOf(input.item)
    if (k < 0) throw new Error('这个文件没有对齐。')
    scan.dropped.add(k)
    this.rebuildLayout(scan)
    this.emit(true)
  }

  private rebuildLayout(scan: CameraScanRecord): void {
    const usable = usableIndices(scan)
    const audio = usable.map((index) => new FilePcmAudio(scan.items[index]!.pcm))
    try {
      scan.layout = syncPlace(
        audio,
        usable.map((index) => scan.items[index]!.video),
        scan.edges,
        { choices: scan.choices, dropped: scan.dropped }
      )
    } catch (error) {
      this.ctx.log(`机位重新排时间线失败：${errorText(error)}`, 'error')
      throw new Error('重新排时间线没成功，请重新对齐。')
    } finally {
      for (const item of audio) item.close()
    }
  }

  /** 试听拿不准的一段放在某处：它的画面配上挂靠那台的声音，用系统播放器打开。 */
  async preview(input: CameraPreviewInput): Promise<boolean> {
    this.assertIdle()
    const scan = this.assertScan()
    if (!input || !Number.isInteger(input.item) || !Number.isInteger(input.choice)) {
      throw new Error('请选择要试听的位置。')
    }
    const controller = new AbortController()
    this.previewControllers.add(controller)
    try {
      return await previewCameraPiece({
        ctx: this.ctx,
        bridge: this.bridge,
        scan,
        tempDir: this.tempDir,
        item: input.item,
        choice: input.choice,
        ensureEncoder: (signal) => this.ensureEncoder(signal),
        signal: controller.signal,
        onDetail: (detail) => this.ctx.log(`机位试听失败：${detail}`, 'error')
      })
    } catch (error) {
      if (error instanceof CanceledError) throw new Error('已停止试听。')
      throw error
    } finally {
      this.previewControllers.delete(controller)
    }
  }

  private async ensureEncoder(signal: AbortSignal): Promise<H264Encoder> {
    if (this.encoder !== null) return this.encoder
    const chosen = await chooseSplitEncoder(this.bridge, signal)
    if (signal.aborted) throw new CanceledError()
    this.encoder = chosen
    return chosen
  }

  async pickOutput(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickCameraOutputDir(this.ctx, this.allowlist)
    if (picked === null) return null
    this.setOutputDir(picked.path, picked.name)
    return picked.path
  }

  async setOutput(input: CameraSetOutputInput): Promise<void> {
    this.assertIdle()
    if (!input || typeof input !== 'object') throw new Error('请重新选择保存位置。')
    const picked = await readCameraOutputDir(this.allowlist, input.path)
    this.setOutputDir(picked?.path ?? '', picked?.name ?? '')
  }

  private setOutputDir(path: string, name: string): void {
    this.exportDir = path
    this.exportName = name
    this.emit(true)
  }

  async run(): Promise<void> {
    this.assertIdle()
    this.running = true
    this.result = null
    this.progress = 0
    this.message = '正在准备出文件…'
    try {
      const scan = this.assertScan()
      if (this.tempDir === '' || !existsSync(this.tempDir)) throw new Error('请重新对齐。')
      const lanes = lanesOf(scan)
      if (lanes.length === 0) throw new Error('没有对上的文件。')
      for (const lane of lanes) {
        for (const index of lane.files) {
          const item = scan.items[index]!
          if (!this.allowlist.isSource(item.path)) throw new Error('请重新选择文件。')
          if (!existsSync(item.path)) throw new Error('选中的文件找不到了，请重新选择。')
        }
      }
      let exportRoot: string
      if (this.exportDir !== '') {
        if (!this.allowlist.isOutputDir(this.exportDir)) throw new Error('请重新选择保存位置。')
        exportRoot = this.exportDir
      } else {
        exportRoot = await defaultCameraExportRoot()
      }
      const rootInfo = await stat(exportRoot).catch(() => null)
      if (rootInfo === null || !rootInfo.isDirectory()) {
        throw new Error('保存位置不存在了，请重新选择。')
      }
      const controller = new AbortController()
      this.controller = controller
      const snapshot: CameraScanRecord = {
        items: [...scan.items],
        edges: [...scan.edges],
        layout: scan.layout,
        choices: new Map(scan.choices),
        dropped: new Set(scan.dropped)
      }
      this.emit(true)
      this.track(this.runTask(snapshot, exportRoot, controller.signal))
    } catch (error) {
      this.running = false
      this.progress = 0
      this.message = ''
      this.emit(true)
      throw error
    }
  }

  private async runTask(
    scan: CameraScanRecord,
    exportRoot: string,
    signal: AbortSignal
  ): Promise<void> {
    let lastMessage = this.message
    try {
      const result = await runCamera({
        ctx: this.ctx,
        bridge: this.bridge,
        capabilities: this.capabilities,
        scan,
        exportRoot,
        tempDir: this.tempDir,
        now: new Date(),
        signal,
        onState: (progress, message) => {
          const changed = message !== lastMessage
          lastMessage = message
          this.progress = progress
          this.message = message
          this.emit(changed)
        },
        onLog: (message) => this.ctx.log(message, 'error')
      })
      this.result = result
      this.progress = result.outputs.length > 0 ? 1 : 0
      this.message =
        result.outputs.length > 0
          ? result.errors.length > 0
            ? `有 ${result.errors.length} 个没出来`
            : '对齐好了'
          : result.errors[0]?.message ?? ''
    } catch (error) {
      this.result = null
      this.progress = 0
      if (error instanceof CanceledError || signal.aborted) {
        this.message = '已停止'
      } else {
        this.message = conclusionText(error, '机位处理没有成功，请稍后再试。')
        this.ctx.log(`机位任务失败：${errorText(error)}`, 'error')
      }
    } finally {
      this.running = false
      this.controller = null
      this.emit(true)
    }
  }

  cancel(): void {
    this.controller?.abort()
    for (const controller of [...this.previewControllers]) controller.abort()
  }

  clearResult(): void {
    if (this.running || this.analyzing) throw new Error('正在处理，请稍等。')
    this.result = null
    this.message = ''
    this.progress = 0
    this.emit(true)
  }

  revealPath(path: string): Promise<void> {
    return revealCameraPath(this.ctx, this.result, path)
  }

  openCheck(): Promise<void> {
    return openCameraCheck(this.ctx, this.result)
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在出文件，请稍等。')
    if (this.analyzing) throw new Error('正在读声音，请稍等。')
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
    this.cancel()
    for (const controller of [...this.previewControllers]) controller.abort()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
    const temp = this.tempDir
    this.tempDir = ''
    if (temp !== '') await rm(temp, { recursive: true, force: true }).catch(() => undefined)
  }

  private emit(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emitState(this.state())
  }
}
