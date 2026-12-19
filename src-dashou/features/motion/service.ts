import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import {
  MOTION_IMAGE_EXTS,
  MOTION_VIDEO_EXTS,
  type MotionBootstrap,
  type MotionCollectResult,
  type MotionFileView,
  type MotionFocusInput,
  type MotionFrameData,
  type MotionFrameInput,
  type MotionOptionsInput,
  type MotionPathsInput,
  type MotionPlan,
  type MotionResult,
  type MotionSetOutputInput,
  type MotionState,
  type MotionViewResult
} from '../../contracts/motion.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { writeOutput } from '../../lib/fsUtil.ts'
import { PathAllowlist } from '../convert/safety.ts'
import {
  MOTION_DEFAULT_OPTIONS,
  MOTION_SIDECAR_UNAVAILABLE,
  MOTION_TEMP_DIR,
  motionErrorReason,
  motionInputKind,
  motionOptionsFromInput,
  motionOverallProgress,
  nextMotionOutputPath,
  type MotionOptionSet
} from './rules.ts'
import { MotionSidecar } from './sidecar.ts'
import { MotionSettings } from './settings.ts'
import { MotionPreparer, type MotionInputFile } from './prepare.ts'
import {
  defaultMotionExportRoot,
  pickMotionOutputDir,
  readMotionOutputDir
} from './output.ts'
import { revealMotionPath } from './reveal.ts'

const EMIT_INTERVAL_MS = 120
const PICK_FILTER_EXTS = [...MOTION_IMAGE_EXTS, ...MOTION_VIDEO_EXTS].map((ext) => ext.slice(1))

function fileView(files: readonly MotionInputFile[]): MotionFileView[] {
  return files.map((file) => ({ name: basename(file.path), video: file.video }))
}

/** 运镜服务：拖入截图或录屏 → 取景器预览（6fps 小图 + 每帧镜头）→ 改重点/样式 → 逐条出片与结果。 */
export class MotionService {
  private readonly settings: MotionSettings
  private readonly sidecar: MotionSidecar
  private readonly allowlist = new PathAllowlist()
  private readonly tempRoot: string
  private readonly workDir: string
  private readonly preparer: MotionPreparer
  private options: MotionOptionSet = { ...MOTION_DEFAULT_OPTIONS }
  private files: MotionInputFile[] = []
  private available = false
  private unavailable = ''
  private running = false
  private progress = 0
  private message = ''
  private result: MotionResult | null = null
  private exportDir = ''
  private exportName = ''
  private controller: AbortController | null = null
  private readonly active = new Set<Promise<void>>()
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    bridge: FfmpegBridge,
    private readonly emitState: (state: MotionState) => void
  ) {
    this.tempRoot = join(ctx.paths.temp, MOTION_TEMP_DIR)
    this.workDir = join(this.tempRoot, randomUUID())
    this.settings = new MotionSettings(ctx)
    this.sidecar = new MotionSidecar(ctx)
    this.preparer = new MotionPreparer({
      ctx,
      bridge,
      sidecar: this.sidecar,
      tempRoot: this.tempRoot,
      workDir: this.workDir,
      getOptions: () => ({ ...this.options }),
      notify: (force) => this.emit(force)
    })
  }

  async init(): Promise<void> {
    const [loaded, available] = await Promise.all([this.settings.load(), this.sidecar.probe()])
    this.options = loaded
    this.available = available
    this.unavailable = available ? '' : MOTION_SIDECAR_UNAVAILABLE
    await this.preparer.init()
  }

  state(): MotionState {
    return {
      available: this.available,
      unavailable: this.unavailable,
      style: this.options.style,
      amp: this.options.amp,
      curve: this.options.curve,
      look: this.options.look,
      outputName: this.exportName,
      files: fileView(this.files),
      previewIndex: this.preparer.previewIndex,
      hasPreview: this.preparer.view !== null,
      analyzing: this.preparer.analyzing,
      running: this.running,
      progress: this.progress,
      message: this.message,
      result: this.result
    }
  }

  bootstrap(): MotionBootstrap {
    return {
      state: this.state(),
      view: this.preparer.view,
      viewError: this.preparer.error
    }
  }

  async pick(): Promise<MotionCollectResult> {
    this.assertIdle()
    if (!this.available) return this.collectResult(false, 0, 0, [], 0, null, this.unavailable)
    const picked = await this.ctx.dialog.open({
      title: '选择截图或录屏',
      directory: false,
      multiple: true,
      filters: [{ name: '截图或录屏', extensions: PICK_FILTER_EXTS }]
    })
    if (picked.length === 0) return this.collectResult(true, 0, 0, [], 0, null, '')
    return this.openPaths(picked)
  }

  async collectPaths(input: MotionPathsInput): Promise<MotionCollectResult> {
    this.assertIdle()
    const paths = Array.isArray(input?.paths)
      ? input.paths.filter((path) => typeof path === 'string' && path.trim() !== '')
      : []
    if (paths.length === 0) return this.collectResult(false, 0, 0, [], 0, null, '')
    if (!this.available) return this.collectResult(false, 0, 0, [], 0, null, this.unavailable)
    return this.openPaths(paths)
  }

  async clearFiles(): Promise<void> {
    this.assertIdle()
    await this.preparer.clear()
    this.files = []
    this.result = null
    this.progress = 0
    this.message = ''
    this.emit(true)
  }

  async setOptions(input: MotionOptionsInput): Promise<MotionViewResult> {
    this.assertIdle()
    const previous = this.options
    const next = motionOptionsFromInput(input, previous)
    const changed =
      next.style !== previous.style || next.amp !== previous.amp ||
      next.curve !== previous.curve || next.look !== previous.look
    if (!changed) return { view: this.preparer.view, error: this.preparer.error, changed: false }
    this.options = next
    this.emit(true)
    await this.settings.save(next)
    const needsPreview =
      next.style !== previous.style || next.amp !== previous.amp || next.curve !== previous.curve
    if (needsPreview && this.preparer.plan !== null && this.files.length > 0) {
      return this.preparer.refresh(false)
    }
    return { view: this.preparer.view, error: this.preparer.error, changed: true }
  }

  async toggleFocus(input: MotionFocusInput): Promise<MotionViewResult> {
    this.assertIdle()
    if (this.files.length === 0) return { view: this.preparer.view, error: this.preparer.error, changed: false }
    return this.preparer.toggleFocus(input)
  }

  async frame(input: MotionFrameInput): Promise<MotionFrameData | null> {
    return this.preparer.frame(input)
  }

  async pickOutput(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickMotionOutputDir(this.ctx, this.allowlist)
    if (picked === null) return null
    this.exportDir = picked.path
    this.exportName = picked.name
    this.emit(true)
    return picked.path
  }

  async setOutput(input: MotionSetOutputInput): Promise<void> {
    this.assertIdle()
    const picked = await readMotionOutputDir(this.allowlist, input?.path)
    this.exportDir = picked === null ? '' : picked.path
    this.exportName = picked === null ? '' : picked.name
    this.emit(true)
  }

  run(): Promise<void> {
    this.assertIdle()
    const view = this.preparer.view
    if (!this.available) throw new Error(this.unavailable || MOTION_SIDECAR_UNAVAILABLE)
    if (this.files.length === 0 || view === null) throw new Error('先拖入截图或录屏。')
    const batch = this.files.slice()
    const planIndex = this.preparer.previewIndex
    const plan = this.preparer.plan === null ? null : structuredClone(this.preparer.plan)
    const frozen = { ...this.options }
    const folder = this.exportDir !== '' ? this.exportDir : defaultMotionExportRoot()
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.result = null
    this.progress = 0
    this.message = '正在准备出片…'
    this.emit(true)
    this.track(this.runTask(batch, planIndex, plan, frozen, folder, controller.signal))
    return Promise.resolve()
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

  openPath(path: string): Promise<void> {
    return revealMotionPath(this.ctx, this.result, path, 'open')
  }

  revealPath(path: string): Promise<void> {
    return revealMotionPath(this.ctx, this.result, path, 'reveal')
  }

  private async runTask(
    batch: MotionInputFile[],
    planIndex: number,
    plan: MotionPlan | null,
    frozen: MotionOptionSet,
    folder: string,
    signal: AbortSignal
  ): Promise<void> {
    const shootDir = join(this.workDir, `shoot-${randomUUID()}`)
    const outputs: { name: string; path: string }[] = []
    const errors: { name: string; message: string }[] = []
    const reserved = new Set<string>()
    try {
      await mkdir(shootDir, { recursive: true })
      for (let i = 0; i < batch.length; i += 1) {
        if (signal.aborted) break
        const file = batch[i]
        const label = batch.length === 1 ? '正在出片' : `正在出片 ${i + 1}/${batch.length}`
        const usePlan = i === planIndex && plan !== null
        const videoPhase = !usePlan && file.video
        const report = (part: number): void => {
          if (signal.aborted) return
          this.progress = (i + Math.min(1, Math.max(0, part))) / batch.length
          this.message = label
          this.emit(false)
        }
        report(0)
        const out = nextMotionOutputPath(
          folder, file.path, frozen.style, frozen.look, reserved, (candidate) => existsSync(candidate)
        )
        try {
          await writeOutput(
            out,
            async (tempPath) => {
              const args = ['render', file.path]
              if (usePlan) {
                const planPath = join(shootDir, `plan_${i}.json`)
                await writeFile(planPath, JSON.stringify(plan), 'utf8')
                args.push('--plan', planPath)
              }
              args.push(
                '--out', tempPath, '--style', frozen.style, '--amp', frozen.amp,
                '--curve', frozen.curve, '--look', frozen.look
              )
              const outcome = await this.sidecar.run(args, {
                signal,
                onProgress: (kind, value) => {
                  report(motionOverallProgress(kind, value, videoPhase))
                }
              })
              if (signal.aborted || outcome.aborted) throw canceledError()
              if (outcome.code !== 0) {
                this.ctx.log(`运镜出片失败（${basename(file.path)}）：${outcome.stderr}`, 'warn')
                throw new Error(motionErrorReason(outcome.stderr, file.path))
              }
            },
            signal
          )
          outputs.push({ name: basename(out), path: out })
        } catch (error) {
          if (signal.aborted || error instanceof CanceledError) break
          this.ctx.log(`运镜出片失败（${basename(file.path)}）：${errorText(error)}`, 'warn')
          errors.push({
            name: basename(file.path),
            message: conclusionText(error, '这条没有出片成功，请再试一次。')
          })
        }
      }
      const canceled = signal.aborted
      this.result = {
        outputs, errors,
        folder: outputs.length > 0 ? folder : '',
        folderName: outputs.length > 0 ? basename(folder) : '',
        single: batch.length === 1,
        canceled
      }
      this.progress = 1
      if (canceled) this.message = outputs.length > 0 ? `已停止，先出了 ${outputs.length} 条。` : '已停止'
      else if (outputs.length === 0) this.message = '这次没有生成成品。'
      else if (errors.length > 0) this.message = `出片完成，有 ${errors.length} 个文件没成功。`
      else this.message = '运镜出片完成。'
    } catch (error) {
      if (signal.aborted || error instanceof CanceledError) {
        this.result = {
          outputs, errors,
          folder: outputs.length > 0 ? folder : '',
          folderName: outputs.length > 0 ? basename(folder) : '',
          single: batch.length === 1,
          canceled: true
        }
        this.message = outputs.length > 0 ? `已停止，先出了 ${outputs.length} 条。` : '已停止'
      } else {
        this.result = null
        this.progress = 0
        this.message = conclusionText(error, '运镜出片没有成功，请再试一次。')
        this.ctx.log(`运镜任务失败：${errorText(error)}`, 'error')
      }
    } finally {
      await rm(shootDir, { recursive: true, force: true }).catch(() => undefined)
      this.running = false
      this.controller = null
      this.emit(true)
    }
  }

  private async openPaths(paths: string[]): Promise<MotionCollectResult> {
    let skipped = 0
    const accepted: MotionInputFile[] = []
    for (const raw of paths) {
      const path = resolve(raw)
      const info = await stat(path).catch(() => null)
      const kind = motionInputKind(path)
      if (info === null || !info.isFile() || kind === null) {
        skipped += 1
        continue
      }
      accepted.push({ path, video: kind === 'video' })
    }
    if (accepted.length === 0) {
      await this.preparer.clear()
      this.files = []
      this.result = null
      this.progress = 0
      this.message = ''
      this.emit(true)
      return this.collectResult(
        false, skipped, 0, [], 0, null,
        skipped > 0 ? '这些文件不支持或读不了，请换截图或录屏再试。' : ''
      )
    }
    await this.preparer.clear()
    this.files = accepted
    this.result = null
    this.progress = 0
    this.message = ''
    const opened = await this.preparer.open(accepted)
    this.emit(true)
    return this.collectResult(
      false, skipped, opened.failed, fileView(this.files), this.preparer.previewIndex,
      this.preparer.view, this.preparer.error
    )
  }

  private collectResult(
    canceled: boolean,
    skipped: number,
    failed: number,
    files: MotionFileView[],
    previewIndex: number,
    view: MotionBootstrap['view'],
    error: string
  ): MotionCollectResult {
    return { canceled, skipped, failed, files, previewIndex, view, error }
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在出片，请稍等。')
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
    this.controller?.abort()
    this.preparer.abort()
    await this.sidecar.killAll()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
    await this.settings.flush()
    await this.preparer.dispose()
  }
}
