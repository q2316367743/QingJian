import { rm, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { ModelManager } from '../../model.ts'
import { SidecarRunner } from '../../sidecar.ts'
import type {
  ReviewBootstrap,
  ReviewCollectResult,
  ReviewPathsInput,
  ReviewPhase,
  ReviewRevealInput,
  ReviewSetOutputInput,
  ReviewState,
  ReviewToggleInput,
  ReviewWordsInput
} from '../../contracts/review.ts'
import { CanceledError, errorText } from '../../lib/util.ts'
import { PathAllowlist } from '../convert/safety.ts'
import { AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, isSoundFile } from '../sound/rules.ts'
import { checkReviewItem, refreshReviewItem } from './analyze.ts'
import { runReviewFixTask } from './fix-task.ts'
import { runListenTask, type ListenTaskOptions } from './listen-task.ts'
import { pickReviewOutputDir, readReviewOutputDir } from './output.ts'
import { revealReviewOutput } from './reveal.ts'
import { isReviewOutput } from './rules-output.ts'
import { ReviewSettings } from './settings.ts'
import {
  chosenIssues,
  createReviewItem,
  stateView,
  type ReviewItem
} from './state.ts'

const EMIT_INTERVAL_MS = 120
const REVIEW_TEMP_DIR = 'qingjian-review'
const PICK_FILTER_EXTS = [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS].map((ext) => ext.slice(1))
const MISSING_FILE = '这些文件不支持或读不了，请换成视频或音频再试。'

/** 审片服务：拖入视频/音频 → 查声音、开头结尾画面与文件信息 → 可选听口播找敏感说法 → 勾选一键修好并复查。 */
export class ReviewService {
  private readonly settings: ReviewSettings
  private readonly sidecar: SidecarRunner
  private readonly allowlist = new PathAllowlist()
  private readonly tempRoot: string
  private ignored = new Set<string>()
  private wordsOn = true
  private items: ReviewItem[] = []
  private phase: ReviewPhase = 'idle'
  private progress = 0
  private message = ''
  private exportDir = ''
  private exportName = ''
  private running = false
  private controller: AbortController | null = null
  private readonly active = new Set<Promise<void>>()
  private lastEmit = 0
  private nextId = 1

  private readonly ctx: PluginContext
  private readonly bridge: FfmpegBridge
  private readonly model: ModelManager
  private readonly emitState: (state: ReviewState) => void

  constructor(
    ctx: PluginContext,
    bridge: FfmpegBridge,
    model: ModelManager,
    emitState: (state: ReviewState) => void
  ) {
    this.ctx = ctx
    this.bridge = bridge
    this.model = model
    this.emitState = emitState
    this.settings = new ReviewSettings(ctx)
    this.sidecar = new SidecarRunner(ctx)
    this.tempRoot = join(ctx.paths.temp, REVIEW_TEMP_DIR)
  }

  async init(): Promise<void> {
    const loaded = await this.settings.load()
    this.ignored = loaded.ignored
    this.wordsOn = loaded.wordsOn
  }

  state(): ReviewState {
    return stateView(
      this.phase,
      this.running,
      this.progress,
      this.message,
      this.exportName,
      this.wordsOn,
      this.ignored,
      this.items
    )
  }

  bootstrap(): ReviewBootstrap {
    return { state: this.state() }
  }

  async pick(): Promise<ReviewCollectResult> {
    this.assertIdle()
    const picked = await this.ctx.dialog.open({
      title: '选择视频或音频',
      directory: false,
      multiple: true,
      filters: [{ name: '视频和音频', extensions: PICK_FILTER_EXTS }]
    })
    if (picked.length === 0) return this.collectResult(true, 0, 0, '')
    return this.collectAndStart(picked)
  }

  async collectPaths(input: ReviewPathsInput): Promise<ReviewCollectResult> {
    this.assertIdle()
    const paths = Array.isArray(input?.paths)
      ? input.paths.filter((path) => typeof path === 'string' && path.trim() !== '')
      : []
    if (paths.length === 0) return this.collectResult(false, 0, 0, '')
    return this.collectAndStart(paths)
  }

  /** 开始（或重新开始）审当前这批文件。拖入时会自动调用。 */
  run(): Promise<void> {
    this.assertIdle()
    if (this.items.length === 0) throw new Error('先选择视频或音频。')
    const batch = this.freshBatch(this.items.map((item) => item.path))
    this.items = batch
    this.startReviewTask(batch)
    return Promise.resolve()
  }

  cancel(): void {
    this.controller?.abort()
  }

  clear(): void {
    this.assertIdle()
    this.items = []
    this.phase = 'idle'
    this.progress = 0
    this.message = ''
    this.emit(true)
  }

  toggle(input: ReviewToggleInput): void {
    this.assertIdle()
    const kind = input?.kind
    if (typeof kind !== 'string') throw new Error('找不到这项。')
    const item = this.items.find((entry) => entry.id === input?.id)
    if (item === undefined) throw new Error('找不到这个文件。')
    if (!item.issues.some((issue) => issue.kind === kind && issue.level === 'fix')) {
      throw new Error('这项不用修。')
    }
    if (item.off.has(kind)) item.off.delete(kind)
    else item.off.add(kind)
    refreshReviewItem(item, this.ignored, this.wordsOn)
    this.emit(true)
  }

  async setWords(input: ReviewWordsInput): Promise<void> {
    this.assertIdle()
    let changed = false
    let enabledTurnedOn = false
    let turnedOff = false
    if (typeof input?.enabled === 'boolean' && input.enabled !== this.wordsOn) {
      enabledTurnedOn = this.wordsOn === false && input.enabled === true
      turnedOff = this.wordsOn === true && input.enabled === false
      this.wordsOn = input.enabled
      changed = true
      await this.settings.saveWordsOn(this.wordsOn)
    }
    if (Array.isArray(input?.ignored)) {
      const next = new Set<string>()
      for (const raw of input.ignored) {
        if (typeof raw !== 'string') continue
        const word = raw.trim()
        if (word !== '') next.add(word)
      }
      if (next.size !== this.ignored.size || [...next].some((word) => !this.ignored.has(word))) {
        this.ignored = next
        changed = true
        await this.settings.saveIgnored(this.ignored)
      }
    }
    if (!changed) return
    if (turnedOff) {
      for (const item of this.items) {
        if (item.words === 'noModel' || item.words === 'failed') {
          item.words = 'none'
          item.stage = 'done'
          item.progress = 0
        }
      }
    }
    for (const item of this.items) refreshReviewItem(item, this.ignored, this.wordsOn)
    const pending: ReviewItem[] = []
    if (enabledTurnedOn) {
      for (const item of this.items) {
        if (
          item.stage === 'done' &&
          item.error === '' &&
          item.words === 'none' &&
          item.media?.hasAudio === true &&
          !item.silent
        ) {
          item.words = 'pending'
          item.stage = 'listening'
          item.progress = 0
          pending.push(item)
        }
      }
    }
    this.emit(true)
    if (pending.length > 0) this.startListenTask(pending, 0, 1)
  }

  /** 识别模型下载好了：把没听的补听一遍。 */
  listenAgain(): Promise<void> {
    if (!this.wordsOn) return Promise.resolve()
    if (this.running || this.phase === 'reviewing' || this.phase === 'fixing') return Promise.resolve()
    const todo = this.items.filter((item) => item.words === 'noModel')
    if (todo.length === 0) return Promise.resolve()
    for (const item of todo) {
      item.words = 'pending'
      item.stage = 'listening'
      item.progress = 0
    }
    this.progress = 0
    this.emit(true)
    this.startListenTask(todo, 0, 1)
    return Promise.resolve()
  }

  async pickOutput(): Promise<string | null> {
    this.assertIdle()
    const picked = await pickReviewOutputDir(this.ctx, this.allowlist)
    if (picked === null) return null
    this.exportDir = picked.path
    this.exportName = picked.name
    this.emit(true)
    return picked.path
  }

  async setOutput(input: ReviewSetOutputInput): Promise<void> {
    this.assertIdle()
    const picked = await readReviewOutputDir(this.allowlist, input?.path)
    this.exportDir = picked === null ? '' : picked.path
    this.exportName = picked === null ? '' : picked.name
    this.emit(true)
  }

  reveal(input: ReviewRevealInput): Promise<void> {
    return revealReviewOutput(this.ctx, this.items, input)
  }

  fix(): Promise<void> {
    if (this.running || this.phase === 'reviewing' || this.phase === 'fixing') {
      return Promise.resolve()
    }
    const todo = this.items.filter((item) => chosenIssues(item).length > 0)
    if (todo.length === 0) return Promise.resolve()
    this.phase = 'fixing'
    for (const item of todo) {
      item.fixStage = 'waiting'
      item.fixProgress = 0
      item.fixError = ''
    }
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.progress = 0
    this.message = ''
    this.emit(true)
    const task = runReviewFixTask({
      bridge: this.bridge,
      tempRoot: this.tempRoot,
      exportDir: this.exportDir,
      todo,
      signal: controller.signal,
      log: (message, level) => this.ctx.log(message, level),
      onProgress: (progress, message) => {
        this.progress = progress
        this.message = message
        this.emit(false)
      },
      onEmit: (force) => this.emit(force)
    })
      .then((outcome) => {
        if (this.controller !== controller) return
        this.phase = outcome === 'canceled' ? 'reviewed' : 'fixed'
        this.progress = 1
        this.message = ''
      })
      .catch((error) => {
        if (this.controller === controller) this.phase = 'reviewed'
        this.ctx.log(`审片修正任务失败：${errorText(error)}`, 'error')
      })
      .finally(() => {
        if (this.controller === controller) this.controller = null
        this.running = false
        this.emit(true)
      })
    this.track(task)
    return Promise.resolve()
  }

  private async collectAndStart(rawPaths: readonly string[]): Promise<ReviewCollectResult> {
    let skipped = 0
    const accepted: string[] = []
    const seen = new Set<string>()
    for (const raw of rawPaths) {
      const path = resolve(raw.trim())
      if (seen.has(path)) {
        skipped += 1
        continue
      }
      const info = await stat(path).catch(() => null)
      if (
        info === null ||
        !info.isFile() ||
        !isSoundFile(path) ||
        isReviewOutput(path)
      ) {
        skipped += 1
        continue
      }
      seen.add(path)
      accepted.push(path)
    }
    if (accepted.length === 0) {
      return this.collectResult(false, skipped, 0, skipped > 0 ? MISSING_FILE : '')
    }
    this.items = this.freshBatch(accepted)
    this.outputCleared()
    this.emit(true)
    this.startReviewTask(this.items.slice())
    return this.collectResult(false, skipped, accepted.length, '')
  }

  private freshBatch(paths: readonly string[]): ReviewItem[] {
    return paths.map((path) => {
      const item = createReviewItem(`ri-${this.nextId}`, path, basename(path))
      this.nextId += 1
      return item
    })
  }

  private outputCleared(): void {
    // 新一批文件开始前把旧结果和临时状态清掉。
    this.items.forEach((item) => {
      item.after = null
      item.fixStage = 'none'
      item.fixProgress = 0
      item.fixError = ''
      item.output = null
    })
  }

  private collectResult(
    canceled: boolean,
    skipped: number,
    added: number,
    error: string
  ): ReviewCollectResult {
    return { canceled, skipped, added, error, state: this.state() }
  }

  private startReviewTask(batch: readonly ReviewItem[]): void {
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.phase = 'reviewing'
    this.progress = 0
    this.message = ''
    this.emit(true)
    const task = this.reviewTask(batch, controller.signal)
      .catch((error) => {
        if (!(error instanceof CanceledError) && !controller.signal.aborted) {
          this.ctx.log(`审片失败：${errorText(error)}`, 'error')
        }
      })
      .finally(() => {
        if (this.controller === controller) this.controller = null
        this.running = false
        this.emit(true)
      })
    this.track(task)
  }

  private async reviewTask(batch: readonly ReviewItem[], signal: AbortSignal): Promise<void> {
    try {
      const total = batch.length
      for (let i = 0; i < total; i += 1) {
        if (signal.aborted) break
        this.progress = total === 0 ? 0 : (i / total) * 0.4
        this.message = `正在审片 ${i + 1}/${total}`
        this.emit(false)
        await checkReviewItem(this.bridge, batch[i], this.ignored, this.wordsOn, signal)
        if (signal.aborted) break
        this.progress = ((i + 1) / total) * 0.4
        this.emit(false)
      }
      if (!signal.aborted) {
        const pending = batch.filter(
          (item) => item.words === 'pending' && item.stage === 'listening'
        )
        if (pending.length > 0) {
          await runListenTask(this.listenOptions(), pending, signal, 0.4, 0.6)
        }
      }
    } finally {
      if (signal.aborted) {
        this.phase = 'idle'
        this.items = []
        this.progress = 0
        this.message = ''
      } else {
        this.phase = 'reviewed'
        this.progress = 1
        this.message = ''
      }
    }
  }

  private listenOptions(): ListenTaskOptions {
    return {
      bridge: this.bridge,
      sidecar: this.sidecar,
      model: this.model,
      tempRoot: this.tempRoot,
      ignored: this.ignored,
      wordsOn: this.wordsOn,
      log: (message, level) => this.ctx.log(message, level),
      setProgress: (progress, message) => {
        this.progress = progress
        if (message !== '') this.message = message
      },
      emit: (force) => this.emit(force)
    }
  }

  private startListenTask(todo: readonly ReviewItem[], base: number, span: number): void {
    const controller = new AbortController()
    this.controller = controller
    this.running = true
    this.emit(true)
    const task = runListenTask(this.listenOptions(), todo, controller.signal, base, span)
      .catch((error) => {
        if (!(error instanceof CanceledError) && !controller.signal.aborted) {
          this.ctx.log(`审片听口播失败：${errorText(error)}`, 'error')
        }
      })
      .finally(() => {
        if (this.controller === controller) this.controller = null
        this.running = false
        this.emit(true)
      })
    this.track(task)
  }

  private assertIdle(): void {
    if (this.running) throw new Error('正在审片，请稍等。')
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
    await this.sidecar.killAll()
    if (this.active.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolveWait) => setTimeout(resolveWait, 3000))
      ])
    }
    await this.settings.flush()
    await rm(this.tempRoot, { recursive: true, force: true }).catch(() => undefined)
  }
}
