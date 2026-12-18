import { join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import {
  defaultWatermarkStyle, watermarkPresetsWith, watermarkPresetName, watermarkStyleFromJson,
  type WatermarkBootstrap, type WatermarkImageData, type WatermarkImagePickResult,
  type WatermarkModeInput, type WatermarkOverlayInput, type WatermarkPathsInput,
  type WatermarkPickInput, type WatermarkPickResult, type WatermarkPresetNameInput,
  type WatermarkPreview, type WatermarkPreviewInput, type WatermarkResult,
  type WatermarkRunInput, type WatermarkSetOutputInput, type WatermarkSetStyleInput,
  type WatermarkState, type WatermarkStyle, type WatermarkTextInput
} from '../../contracts/watermark.ts'
import type { WatermarkPreset } from '../../contracts/watermark-style.ts'
import { CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import { executeWatermarkRun } from './execute.ts'
import { collectWatermarkPaths, pickWatermarkImage, pickWatermarkVideos } from '../../pick.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { PathAllowlist } from '../convert/safety.ts'
import { inspectWatermarkImageFile, readWatermarkImageData } from './image.ts'
import { pickWatermarkOutputDir, readWatermarkOutputDir } from './output.ts'
import { clearWatermarkTemp, storeWatermarkOverlay } from './overlay.ts'
import { prepareWatermarkRun, type WatermarkRunPlan } from './prepare.ts'
import { runWatermarkPreview } from './preview.ts'
import type { WatermarkFileRecord } from './probe.ts'
import { revealWatermarkPath } from './reveal.ts'
import { runWatermarkScan } from './scan.ts'
import { WatermarkSettings } from './settings.ts'
import { watermarkStateView } from './view.ts'

const EMIT_INTERVAL_MS = 120

function skippedNotice(skipped: number): string {
  return skipped > 0 ? `有 ${skipped} 个文件不是支持的视频，已跳过。` : '未找到支持的视频文件。'
}

/** 水印服务：收集视频 → 预览与样式/预设 → 窗口生成水印图 → 逐文件加水印出成片。 */
export class WatermarkService {
  private readonly settings: WatermarkSettings
  private records: WatermarkFileRecord[] = []
  private scanning = false
  private scanDone = 0
  private scanTotal = 0
  private scanText = ''
  private scanNotice = ''
  private scanId = 0
  private scanController: AbortController | null = null
  private text = ''
  private mode: 'text' | 'image' = 'text'
  private style: WatermarkStyle = defaultWatermarkStyle()
  private presets: WatermarkPreset[] = []
  private imagePath = ''
  private imageName = ''
  private imageWidth = 0
  private imageHeight = 0
  private imageVersion = 0
  private exportDir = ''
  private exportName = ''
  private running = false
  private progress = 0
  private message = ''
  private result: WatermarkResult | null = null
  private readonly tempDir: string
  private readonly overlayDir: string
  private readonly overlays = new Map<string, string>()
  private readonly allowlist = new PathAllowlist()
  private readonly active = new Set<Promise<void>>()
  private readonly probes = new Set<AbortController>()
  private controller: AbortController | null = null
  private previewController: AbortController | null = null
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext, private readonly bridge: FfmpegBridge,
    private readonly capabilities: FfmpegCapabilities, private readonly emitState: (state: WatermarkState) => void
  ) {
    this.tempDir = join(ctx.paths.temp, 'qingjian-watermark')
    this.overlayDir = join(this.tempDir, 'overlays')
    this.settings = new WatermarkSettings(ctx)
  }

  async init(): Promise<void> {
    const loaded = await this.settings.load()
    this.style = loaded.style
    this.presets = loaded.presets
    this.imagePath = loaded.imagePath
    this.imageName = loaded.imageName
    this.imageWidth = loaded.imageWidth
    this.imageHeight = loaded.imageHeight
    if (loaded.imagePath !== '') {
      this.imageVersion = 1
      this.mode = 'image'
    }
  }

  state(): WatermarkState {
    const { records, scanning, scanDone, scanTotal, scanText, scanNotice, text, mode, style } = this
    const { presets, imagePath, imageName, imageWidth, imageHeight, imageVersion } = this
    const { exportDir, exportName, running, progress, message, result } = this
    return watermarkStateView({
      records, scanning, scanDone, scanTotal, scanText, scanNotice, text, mode, style,
      presets, imagePath, imageName, imageWidth, imageHeight, imageVersion,
      exportDir, exportName, running, progress, message, result
    })
  }

  bootstrap(): WatermarkBootstrap {
    return { state: this.state() }
  }

  async pick(input: WatermarkPickInput): Promise<WatermarkPickResult> {
    this.assertIdle()
    const kind = input?.kind === 'folder' ? 'folder' : 'files'
    const picked = await pickWatermarkVideos(this.ctx, kind)
    if (picked.canceled) return { canceled: true, skipped: 0 }
    if (picked.paths.length === 0) {
      this.scanNotice = skippedNotice(picked.skipped)
      this.emit(true)
      return { canceled: false, skipped: picked.skipped }
    }
    this.allowlist.rememberSources(picked.paths)
    this.startScan(picked.paths, picked.skipped)
    return { canceled: false, skipped: picked.skipped }
  }

  async collectPaths(input: WatermarkPathsInput): Promise<WatermarkPickResult> {
    this.assertIdle()
    const paths = Array.isArray(input?.paths)
      ? input.paths.filter((path) => typeof path === 'string' && path.trim() !== '')
      : []
    if (paths.length === 0) return { canceled: false, skipped: 0 }
    const collected = await collectWatermarkPaths(paths)
    if (collected.paths.length === 0) {
      this.scanNotice = skippedNotice(collected.skipped)
      this.emit(true)
      return { canceled: false, skipped: collected.skipped }
    }
    this.allowlist.rememberSources(collected.paths)
    this.startScan(collected.paths, collected.skipped)
    return { canceled: false, skipped: collected.skipped }
  }

  private startScan(paths: string[], skipped: number): void {
    this.scanController?.abort()
    const controller = new AbortController()
    this.scanController = controller
    const token = ++this.scanId
    this.scanning = true
    this.scanDone = 0
    this.scanTotal = paths.length
    this.scanText = '正在读取视频信息'
    this.records = []
    this.result = null
    this.progress = 0
    this.message = ''
    this.scanNotice = skipped > 0 ? `有 ${skipped} 个文件不是支持的视频，已跳过。` : ''
    this.emit(true)
    this.track(this.scanTask(paths, skipped, token, controller.signal))
  }

  private async scanTask(
    paths: string[],
    skipped: number,
    token: number,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const scanned = await runWatermarkScan({
        bridge: this.bridge,
        paths,
        skipped,
        signal,
        onProgress: (done, total) => {
          if (token !== this.scanId) return
          this.scanDone = done
          this.scanTotal = total
          this.emit(false)
        }
      })
      if (token !== this.scanId) return
      this.records = scanned.records
      this.scanDone = paths.length
      this.scanNotice = scanned.notice
    } catch (error) {
      if (token !== this.scanId) return
      if (!signal.aborted && !(error instanceof CanceledError)) {
        this.scanNotice = conclusionText(error, '读取视频信息没有成功，请重新选择。')
        this.ctx.log(`水印读取视频失败：${errorText(error)}`, 'error')
      }
    } finally {
      if (token === this.scanId) {
        this.scanning = false
        this.scanText = ''
        this.scanController = null
        this.emit(true)
      }
    }
  }

  clearFiles(): void {
    if (this.running) throw new Error('正在处理，请稍等。')
    this.scanId += 1
    this.scanController?.abort()
    this.scanController = null
    this.scanning = false
    this.records = []
    this.scanDone = 0
    this.scanTotal = 0
    this.scanText = ''
    this.scanNotice = ''
    this.result = null
    this.progress = 0
    this.message = ''
    this.emit(true)
  }

  setMode(input: WatermarkModeInput): void {
    if (this.running) throw new Error('正在处理，请稍等。')
    this.mode = input?.mode === 'image' ? 'image' : 'text'
    this.emit(true)
  }

  setText(input: WatermarkTextInput): void {
    if (this.running) throw new Error('正在处理，请稍等。')
    this.text = typeof input?.text === 'string' ? input.text : ''
    this.emit(true)
  }

  async setStyle(input: WatermarkSetStyleInput): Promise<void> {
    if (!input || typeof input.style !== 'object' || input.style === null) {
      throw new Error('样式没有保存成功，请再试一次。')
    }
    this.style = watermarkStyleFromJson(input.style)
    this.emit(true)
    await this.settings.saveStyle(this.style)
  }

  async savePreset(input: WatermarkPresetNameInput): Promise<void> {
    const name = watermarkPresetName(typeof input?.name === 'string' ? input.name : '')
    if (name === '') throw new Error('给这套样式起个名字。')
    const next = watermarkPresetsWith(this.presets, { name, style: { ...this.style } })
    if (next === null) throw new Error('预设最多存 12 套，先删掉不用的。')
    this.presets = next
    this.emit(true)
    await this.settings.savePresets(this.presets)
  }

  async applyPreset(input: WatermarkPresetNameInput): Promise<void> {
    const name = typeof input?.name === 'string' ? input.name : ''
    const preset = this.presets.find((item) => item.name === name)
    if (preset === undefined) throw new Error('找不到这套预设。')
    this.style = watermarkStyleFromJson(preset.style)
    this.emit(true)
    await this.settings.saveStyle(this.style)
  }

  async deletePreset(input: WatermarkPresetNameInput): Promise<void> {
    const name = watermarkPresetName(typeof input?.name === 'string' ? input.name : '')
    if (name === '' || !this.presets.some((item) => item.name === name)) return
    this.presets = this.presets.filter((item) => item.name !== name)
    this.emit(true)
    await this.settings.savePresets(this.presets)
  }

  async pickImage(): Promise<WatermarkImagePickResult> {
    this.assertNotRunning()
    const picked = await pickWatermarkImage(this.ctx)
    if (picked === null) return { canceled: true, image: null }
    const controller = new AbortController()
    this.probes.add(controller)
    try {
      const next = await inspectWatermarkImageFile(this.bridge, picked, controller.signal)
      this.assertNotRunning()
      this.imagePath = next.path
      this.imageName = next.name
      this.imageWidth = next.width
      this.imageHeight = next.height
      this.imageVersion += 1
      this.mode = 'image'
      this.emit(true)
      await this.settings.saveImage(this.imagePath, this.imageWidth, this.imageHeight)
      const image = await readWatermarkImageData(this.imagePath, this.imageWidth, this.imageHeight)
      return { canceled: false, image }
    } catch (error) {
      if (controller.signal.aborted) throw new Error('选图没有完成，请再试一次。')
      throw error
    } finally {
      this.probes.delete(controller)
    }
  }

  private async readyImage(stopped = '已停止预览。'): Promise<void> {
    if (this.imagePath === '' || (this.imageWidth > 0 && this.imageHeight > 0)) return
    const controller = new AbortController()
    this.probes.add(controller)
    try {
      const info = await inspectWatermarkImageFile(this.bridge, this.imagePath, controller.signal)
      Object.assign(this, {
        imagePath: info.path, imageName: info.name, imageWidth: info.width, imageHeight: info.height
      })
      await this.settings.saveImage(info.path, info.width, info.height)
      this.emit(true)
    } catch (error) {
      if (controller.signal.aborted) throw new Error(stopped)
      throw error
    } finally {
      this.probes.delete(controller)
    }
  }

  async image(): Promise<WatermarkImageData | null> {
    await this.readyImage()
    return readWatermarkImageData(this.imagePath, this.imageWidth, this.imageHeight)
  }

  async putOverlay(input: WatermarkOverlayInput): Promise<void> {
    if (this.running) throw new Error('正在处理，请稍等。')
    await storeWatermarkOverlay(this.overlayDir, this.overlays, input)
  }

  async preview(input: WatermarkPreviewInput): Promise<WatermarkPreview> {
    this.assertNotRunning()
    if (this.mode === 'image') await this.readyImage()
    const controller = new AbortController()
    this.previewController?.abort()
    this.previewController = controller
    return this.track(this.runPreview(input, controller))
  }

  private async runPreview(
    input: WatermarkPreviewInput,
    controller: AbortController
  ): Promise<WatermarkPreview> {
    try {
      return await runWatermarkPreview({
        bridge: this.bridge,
        records: this.records,
        allowlist: this.allowlist,
        mode: this.mode,
        imagePath: this.imagePath,
        imageWidth: this.imageWidth,
        imageHeight: this.imageHeight,
        style: this.style,
        capabilities: this.capabilities,
        tempDir: this.tempDir,
        input,
        controller,
        onDetail: (detail) => this.ctx.log(`水印预览失败：${detail}`, 'error')
      })
    } catch (error) {
      if (error instanceof CanceledError || controller.signal.aborted) {
        throw new Error('已停止预览。')
      }
      throw error
    } finally {
      if (this.previewController === controller) this.previewController = null
    }
  }

  async pickOutput(): Promise<string | null> {
    this.assertNotRunning()
    const picked = await pickWatermarkOutputDir(this.ctx, this.allowlist)
    if (picked === null) return null
    this.setOutputDir(picked.path, picked.name)
    return picked.path
  }

  async setOutput(input: WatermarkSetOutputInput): Promise<void> {
    this.assertNotRunning()
    if (!input || typeof input !== 'object') throw new Error('请重新选择保存位置。')
    const picked = await readWatermarkOutputDir(this.allowlist, input.path)
    this.setOutputDir(picked?.path ?? '', picked?.name ?? '')
  }

  private setOutputDir(path: string, name: string): void {
    this.exportDir = path
    this.exportName = name
    this.emit(true)
  }

  async run(input: WatermarkRunInput): Promise<void> {
    this.assertIdle()
    if (this.records.length === 0) throw new Error('请先选择要加水印的视频。')
    const controller = new AbortController()
    Object.assign(this, {
      controller, running: true, result: null, progress: 0, message: '正在准备出文件…'
    })
    this.emit(true)
    try {
      if (this.mode === 'image') await this.readyImage('已停止')
      const snapshot = await prepareWatermarkRun({
        records: this.records,
        mode: this.mode,
        text: this.text,
        style: this.style,
        imagePath: this.imagePath,
        imageWidth: this.imageWidth,
        imageHeight: this.imageHeight,
        exportDir: this.exportDir,
        allowlist: this.allowlist,
        overlays: this.overlays,
        overlayRefs: input?.overlays,
        tempDir: this.tempDir
      })
      this.track(this.runTask(snapshot, controller.signal))
    } catch (error) {
      await clearWatermarkTemp(this.tempDir, this.overlays)
      Object.assign(this, { running: false, progress: 0, message: '', controller: null })
      this.emit(true)
      throw error
    }
  }

  private async runTask(snapshot: WatermarkRunPlan, signal: AbortSignal): Promise<void> {
    try {
      const outcome = await executeWatermarkRun({
        ctx: this.ctx,
        bridge: this.bridge,
        capabilities: this.capabilities,
        plan: snapshot,
        tempDir: this.tempDir,
        signal,
        onState: (progress, message) => {
          if (this.progress === progress && this.message === message) return
          this.progress = progress
          this.message = message
          this.emit(false)
        }
      })
      this.result = outcome.result
      this.progress = outcome.progress
      this.message = outcome.message
    } catch (error) {
      Object.assign(this, {
        result: null, progress: 0, message: conclusionText(error, '加水印没有成功，请稍后再试。')
      })
    } finally {
      await clearWatermarkTemp(this.tempDir, this.overlays)
      this.running = false
      this.controller = null
      this.emit(true)
    }
  }

  cancel(): void {
    this.controller?.abort()
    this.previewController?.abort()
    for (const controller of [...this.probes]) controller.abort()
  }

  clearResult(): void {
    if (this.running) throw new Error('正在处理，请稍等。')
    this.result = null
    this.message = ''
    this.progress = 0
    this.emit(true)
  }

  revealPath(path: string): Promise<void> {
    return revealWatermarkPath(this.ctx, this.result, path)
  }

  private assertNotRunning(): void {
    if (this.running) throw new Error('正在处理，等这一批结束再换水印。')
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在处理，请稍等。')
    if (this.scanning) throw new Error('正在整理文件，请稍等。')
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
    this.scanId += 1
    this.scanController?.abort()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
    await this.settings.flush()
    await clearWatermarkTemp(this.tempDir, this.overlays)
  }
}
