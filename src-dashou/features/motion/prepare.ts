import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type {
  MotionFocusInput,
  MotionFrameData,
  MotionFrameInput,
  MotionPlan,
  MotionPreview,
  MotionPreviewView,
  MotionViewResult
} from '../../contracts/motion.ts'
import { canceledError, CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import type { MotionSidecar } from './sidecar.ts'
import {
  MOTION_FRAME_FPS,
  MOTION_FRAME_WIDTH,
  motionErrorReason,
  motionFrameFile,
  motionPreviewFromJson,
  motionStillScaleFilter,
  toggleMotionFocus,
  type MotionOptionSet
} from './rules.ts'

const STALE_MS = 24 * 60 * 60 * 1000

export interface MotionInputFile {
  path: string
  video: boolean
}

export interface MotionPrepareHost {
  ctx: PluginContext
  bridge: FfmpegBridge
  sidecar: MotionSidecar
  tempRoot: string
  workDir: string
  getOptions: () => MotionOptionSet
  notify: (force: boolean) => void
}

export interface MotionOpenResult {
  previewIndex: number
  failed: number
  error: string
}

/** 取景器预览：方案（plan）、6fps 小图、截图摆正画面与逐帧预览数据。 */
export class MotionPreparer {
  private planValue: MotionPlan | null = null
  private viewValue: MotionPreviewView | null = null
  private errorValue = ''
  private generation = 0
  private viewSerial = 0
  private previewIndexValue = 0
  private framesDir = ''
  private frameCount = 0
  private analyzingValue: number | null = null
  private previewController: AbortController | null = null
  private framesController: AbortController | null = null
  private fileList: MotionInputFile[] = []
  private openToken = 0

  constructor(private readonly host: MotionPrepareHost) {}

  get plan(): MotionPlan | null {
    return this.planValue
  }

  get view(): MotionPreviewView | null {
    return this.viewValue
  }

  get error(): string {
    return this.errorValue
  }

  get previewIndex(): number {
    return this.previewIndexValue
  }

  get analyzing(): number | null {
    return this.analyzingValue
  }

  async init(): Promise<void> {
    await this.sweepStale()
    await mkdir(this.host.workDir, { recursive: true }).catch(() => undefined)
  }

  async clear(): Promise<void> {
    this.openToken += 1
    this.abortPreview()
    this.framesController?.abort()
    this.framesController = null
    this.viewSerial += 1
    const old = this.framesDir
    this.framesDir = ''
    this.frameCount = 0
    if (old !== '') await rm(old, { recursive: true, force: true }).catch(() => undefined)
    this.planValue = null
    this.viewValue = null
    this.errorValue = ''
    this.analyzingValue = null
    this.fileList = []
  }

  /**
   * 只同步准备排在前面的截图（很快）；一旦遇到录屏就先返回，
   * 分析和抽帧放后台继续，避免 pick 调用等满宿主 30 秒超时。
   * 后台结果经 state 事件（hasPreview / analyzing）通知窗口来拉取。
   */
  async open(files: readonly MotionInputFile[]): Promise<MotionOpenResult> {
    await this.clear()
    this.fileList = files.slice()
    this.previewIndexValue = 0
    let failed = 0
    let firstError = ''
    for (let i = 0; i < files.length; i += 1) {
      this.previewIndexValue = i
      this.viewValue = null
      this.planValue = null
      this.errorValue = ''
      if (files[i].video) {
        const token = this.openToken
        void this.prepareRemaining(files, i, firstError, token).catch((error) => {
          this.host.ctx.log(`运镜预览准备失败：${errorText(error)}`, 'error')
        })
        return { previewIndex: i, failed: 0, error: '' }
      }
      await this.prepareInput(files[i])
      if (this.viewValue !== null) break
      failed += 1
      if (firstError === '') firstError = this.errorValue || '读不了这个文件'
    }
    this.finishOpen(files.length, firstError)
    this.host.notify(true)
    return { previewIndex: this.previewIndexValue, failed, error: this.errorValue }
  }

  private async prepareRemaining(
    files: readonly MotionInputFile[],
    start: number,
    firstErrorBefore: string,
    token: number
  ): Promise<void> {
    let firstError = firstErrorBefore
    for (let i = start; i < files.length; i += 1) {
      if (token !== this.openToken) return
      this.previewIndexValue = i
      this.viewValue = null
      this.planValue = null
      this.errorValue = ''
      await this.prepareInput(files[i])
      if (token !== this.openToken) return
      if (this.viewValue !== null) break
      if (firstError === '') firstError = this.errorValue || '读不了这个文件'
    }
    if (token !== this.openToken) return
    this.finishOpen(files.length, firstError)
    this.host.notify(true)
  }

  private finishOpen(total: number, firstError: string): void {
    if (this.viewValue === null) {
      this.errorValue = total > 1 ? `这 ${total} 个都读不了：${firstError}` : firstError
    } else {
      this.errorValue = ''
    }
  }

  async refresh(retime: boolean): Promise<MotionViewResult> {
    const plan = this.planValue
    const file = this.currentFile()
    if (plan === null || file === undefined) return this.currentResult(false)
    this.abortPreview()
    const serial = ++this.viewSerial
    const controller = new AbortController()
    this.previewController = controller
    try {
      await mkdir(this.host.workDir, { recursive: true })
      const planPath = join(this.host.workDir, `edit_${serial}.json`)
      await writeFile(planPath, JSON.stringify(plan), 'utf8')
      const preview = await this.fetchPreview(file.path, planPath, null, retime, controller.signal)
      if (serial !== this.viewSerial) return this.currentResult(false)
      this.planValue = preview.plan
      this.generation += 1
      const previous = this.viewValue
      this.viewValue = {
        preview,
        frameFps: MOTION_FRAME_FPS,
        frameCount: previous?.frameCount ?? this.frameCount,
        still: previous?.still ?? null,
        video: file.video,
        generation: this.generation
      }
      this.frameCount = this.viewValue.frameCount
      this.errorValue = ''
      this.host.notify(true)
      return { view: this.viewValue, error: '', changed: true }
    } catch (error) {
      if (serial !== this.viewSerial) return this.currentResult(false)
      if (controller.signal.aborted || error instanceof CanceledError) return this.currentResult(false)
      this.errorValue = conclusionText(error, '预览没做出来，请再试一次。')
      this.host.ctx.log(`运镜预览失败：${errorText(error)}`, 'warn')
      this.host.notify(true)
      return this.currentResult(false)
    }
  }

  async toggleFocus(input: MotionFocusInput): Promise<MotionViewResult> {
    const plan = this.planValue
    if (plan === null || plan.kind !== 'image' || this.viewValue === null) {
      return this.currentResult(false)
    }
    const toggled = toggleMotionFocus(plan, input)
    if (!toggled.changed) return this.currentResult(false)
    this.planValue = toggled.plan
    const result = await this.refresh(true)
    if (!result.changed && this.planValue === toggled.plan) {
      // 预览没重出来：把方案改回取景器当前显示的那份，下一次点击仍基于同一份方案
      this.planValue = plan
    }
    return result
  }

  async frame(input: MotionFrameInput): Promise<MotionFrameData | null> {
    const view = this.viewValue
    if (view === null || !view.video || view.frameCount <= 0 || this.framesDir === '') return null
    if (typeof input?.generation === 'number' && input.generation !== view.generation) return null
    const index = Math.floor(Number(input?.index))
    if (!Number.isFinite(index) || index < 0 || index >= view.frameCount) return null
    try {
      const data = await readFile(motionFrameFile(this.framesDir, index))
      return { data: data.toString('base64'), mime: 'image/jpeg' }
    } catch {
      return null
    }
  }

  abort(): void {
    this.openToken += 1
    this.abortPreview()
    this.framesController?.abort()
    this.framesController = null
    this.viewSerial += 1
  }

  async dispose(): Promise<void> {
    this.abort()
    await rm(this.host.workDir, { recursive: true, force: true }).catch(() => undefined)
  }

  private currentFile(): MotionInputFile | undefined {
    return this.fileList[this.previewIndexValue]
  }

  private currentResult(changed: boolean): MotionViewResult {
    return { view: this.viewValue, error: this.errorValue, changed }
  }

  private async prepareInput(file: MotionInputFile): Promise<void> {
    this.abortPreview()
    const serial = ++this.viewSerial
    const controller = new AbortController()
    this.previewController = controller
    this.errorValue = ''
    this.analyzingValue = file.video ? 0 : null
    this.host.notify(false)
    let framesJob: Promise<number> | null = null
    try {
      await mkdir(this.host.workDir, { recursive: true })
      if (file.video) framesJob = this.extractFrames(file.path, serial)
      let preview: MotionPreview
      if (file.video) {
        const planPath = join(this.host.workDir, `plan_${serial}.json`)
        const outcome = await this.host.sidecar.run(['plan', file.path, '--out', planPath], {
          signal: controller.signal,
          onProgress: (kind, value) => {
            if (kind !== '分析') return
            this.analyzingValue = value
            this.host.notify(false)
          }
        })
        if (serial !== this.viewSerial) return
        if (outcome.code !== 0) throw new Error(motionErrorReason(outcome.stderr, file.path))
        preview = await this.fetchPreview(file.path, planPath, null, false, controller.signal)
      } else {
        const stillPath = join(this.host.workDir, `still_${serial}.png`)
        preview = await this.fetchPreview(file.path, file.path, stillPath, false, controller.signal)
      }
      if (serial !== this.viewSerial) return
      const still = file.video
        ? null
        : await this.readStill(file.path, join(this.host.workDir, `still_${serial}.png`), controller.signal)
      const frames = framesJob === null ? 0 : await framesJob
      if (serial !== this.viewSerial) return
      this.planValue = preview.plan
      this.generation += 1
      this.frameCount = frames
      this.viewValue = {
        preview,
        frameFps: MOTION_FRAME_FPS,
        frameCount: frames,
        still,
        video: file.video,
        generation: this.generation
      }
      this.errorValue = ''
    } catch (error) {
      if (serial !== this.viewSerial) return
      this.viewValue = null
      this.planValue = null
      this.errorValue = controller.signal.aborted
        ? ''
        : conclusionText(error, '这个文件读不了，请换一个试试。')
    } finally {
      if (framesJob !== null) await framesJob.catch(() => 0)
      if (serial === this.viewSerial) {
        this.analyzingValue = null
        this.host.notify(true)
      }
    }
  }

  private async fetchPreview(
    inputPath: string,
    input: string,
    stillPath: string | null,
    retime: boolean,
    signal: AbortSignal
  ): Promise<MotionPreview> {
    const options = this.host.getOptions()
    const args = [
      'preview', input,
      '--style', options.style,
      '--amp', options.amp,
      '--curve', options.curve,
      '--fps', String(MOTION_FRAME_FPS)
    ]
    if (retime) args.push('--retime', 'yes')
    if (stillPath !== null) args.push('--still', stillPath)
    const outcome = await this.host.sidecar.run(args, { signal })
    if (signal.aborted || outcome.aborted) throw canceledError()
    if (outcome.code !== 0) throw new Error(motionErrorReason(outcome.stderr, inputPath))
    return motionPreviewFromJson(outcome.stdout)
  }

  private async extractFrames(path: string, serial: number): Promise<number> {
    this.framesController?.abort()
    const controller = new AbortController()
    this.framesController = controller
    const dir = join(this.host.workDir, `frames_${serial}`)
    try {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
      await mkdir(dir, { recursive: true })
      const outcome = await this.host.bridge.run(
        ['-y', '-i', path, '-vf', `fps=${MOTION_FRAME_FPS},scale=${MOTION_FRAME_WIDTH}:-2`, '-q:v', '5', join(dir, '%05d.jpg')],
        controller.signal
      )
      if (controller.signal.aborted || outcome.code !== 0) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined)
        return 0
      }
      const names = await readdir(dir).catch(() => [])
      const count = names.filter((name) => name.toLowerCase().endsWith('.jpg')).length
      if (serial !== this.viewSerial) {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined)
        return 0
      }
      const old = this.framesDir
      this.framesDir = dir
      if (old !== '' && old !== dir) await rm(old, { recursive: true, force: true }).catch(() => undefined)
      return count
    } catch {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
      return 0
    }
  }

  private async readStill(
    source: string,
    stillPath: string,
    signal: AbortSignal
  ): Promise<{ data: string; mime: string } | null> {
    const stillInfo = await stat(stillPath).catch(() => null)
    if (stillInfo !== null && stillInfo.isFile()) {
      const data = await readFile(stillPath).catch(() => null)
      await rm(stillPath, { force: true }).catch(() => undefined)
      if (data !== null) return { data: data.toString('base64'), mime: 'image/png' }
    }
    if (signal.aborted) return null
    const out = join(this.host.workDir, `still_src_${randomUUID()}.png`)
    try {
      const outcome = await this.host.bridge.run(
        ['-y', '-i', source, '-frames:v', '1', '-vf', motionStillScaleFilter(), out],
        signal
      )
      if (signal.aborted || outcome.code !== 0) return null
      const data = await readFile(out).catch(() => null)
      if (data !== null) return { data: data.toString('base64'), mime: 'image/png' }
      return null
    } catch {
      return null
    } finally {
      await rm(out, { force: true }).catch(() => undefined)
    }
  }

  private abortPreview(): void {
    this.previewController?.abort()
    this.previewController = null
  }

  private async sweepStale(): Promise<void> {
    const entries = await readdir(this.host.tempRoot, { withFileTypes: true }).catch(() => null)
    if (entries === null) return
    const now = Date.now()
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const dir = join(this.host.tempRoot, entry.name)
      if (dir === this.host.workDir) continue
      const info = await stat(dir).catch(() => null)
      if (info === null || now - info.mtimeMs <= STALE_MS) continue
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}
