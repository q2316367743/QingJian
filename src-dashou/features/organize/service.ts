import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { ModelManager } from '../../model'
import type { SidecarRunner } from '../../sidecar'
import {
  type OrganizeBatchInfo,
  type OrganizeExecuteInput,
  type OrganizeJob,
  type OrganizeJobKind,
  type OrganizePlanEdits,
  type OrganizePlanInput,
  type OrganizePlanView,
  type OrganizeResult,
  type OrganizeReviewInput,
  type OrganizeScanInput,
  type OrganizeState,
  type OrganizeUpdatePlanInput
} from '../../contracts/organize.ts'
import { pathKey } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { detectOrganizeAi, organizeAiOf } from './ai.ts'
import type { OrganizeCacheEntry } from './scanner.ts'
import { tidyBatches, tidyDefaultFolder, type TidyFile } from './rules.ts'
import { parseTidyAdvice, tidyApplyAdvice, tidyPlan, tidyReviewPrompt, type TidyPlan } from './rules-plan.ts'
import { runOrganizeScan } from './scan-run.ts'
import { executeOrganizeMoves } from './move.ts'
import { revealOrganizePath } from './reveal.ts'
import { applyPlanEdits, organizeBatchInfo, planViewOf } from './view.ts'

const LAST_ROOT_KEY = 'organize.lastRoot'
const CACHE_KEY = 'organize.cache.v1'
const EMIT_INTERVAL_MS = 120

interface PlanCache {
  plan: TidyPlan
  root: string
  files: TidyFile[]
  folderEdited: boolean
}

export class OrganizeService {
  private root = ''
  private rootName = ''
  private files: TidyFile[] = []
  private batches: OrganizeBatchInfo[] = []
  private scanning = false
  private scanDone = 0
  private scanTotal = 0
  private scanError = ''
  private result: OrganizeResult | null = null
  private readonly jobs: OrganizeJob[] = []
  private readonly plans = new Map<string, PlanCache>()
  private currentPlanId: string | null = null
  private readonly controllers = new Map<string, AbortController>()
  private lastRoot = ''
  private lastRootName = ''
  private readonly allowedRoots = new Set<string>()
  private readonly cache = new Map<string, OrganizeCacheEntry>()
  private aiAvailable = false
  private readonly active = new Set<Promise<void>>()
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly bridge: FfmpegBridge,
    private readonly sidecar: SidecarRunner,
    private readonly model: ModelManager,
    private readonly emitState: (state: OrganizeState) => void
  ) {}

  async init(): Promise<void> {
    try {
      const saved = await this.ctx.store.get<unknown>(LAST_ROOT_KEY)
      if (typeof saved === 'object' && saved !== null) {
        if (
          'root' in saved &&
          typeof saved.root === 'string' &&
          saved.root !== '' &&
          'name' in saved &&
          typeof saved.name === 'string'
        ) {
          this.lastRoot = saved.root
          this.lastRootName = saved.name
          this.allowedRoots.add(pathKey(saved.root))
        }
      }
    } catch {
      // 读不到上次的目录不影响使用
    }
    try {
      const raw = await this.ctx.store.get<Record<string, OrganizeCacheEntry>>(CACHE_KEY)
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [key, entry] of Object.entries(raw)) {
          if (entry !== null && typeof entry === 'object' && Array.isArray(entry.prints)) {
            this.cache.set(key, entry)
          }
        }
      }
    } catch {
      // 缓存读不到就重新看一遍
    }
    this.aiAvailable = await detectOrganizeAi(this.ctx, (message) => this.ctx.log(message, 'warn'))
  }

  state(): OrganizeState {
    const running = this.jobs.find((job) => job.status === 'pending' || job.status === 'running')
    const cache = this.currentPlanId === null ? undefined : this.plans.get(this.currentPlanId)
    return {
      root: this.root,
      rootName: this.rootName,
      scanning: this.scanning,
      scanDone: this.scanDone,
      scanTotal: this.scanTotal,
      scanError: this.scanError,
      batches: this.batches.map((batch) => ({ ...batch, counts: batch.counts.map((item) => ({ ...item })) })),
      plan: cache === undefined ? null : planViewOf(this.currentPlanId ?? '', cache.plan),
      result:
        this.result === null
          ? null
          : { ...this.result, moved: [...this.result.moved], failed: [...this.result.failed] },
      jobs: this.jobs.map((job) => ({ ...job })),
      running: running !== undefined,
      currentJobId: running?.id ?? null,
      aiAvailable: this.aiAvailable,
      vadReady: this.model.isReady('vad')
    }
  }

  bootstrap(): { state: OrganizeState; lastRoot: string; lastRootName: string } {
    return { state: this.state(), lastRoot: this.lastRoot, lastRootName: this.lastRootName }
  }

  async rememberSource(root: string): Promise<void> {
    const target = resolve(root)
    this.allowedRoots.add(pathKey(target))
    await this.setLastRoot(target, basename(target))
    this.emit(true)
  }

  private async setLastRoot(root: string, name: string): Promise<void> {
    this.lastRoot = root
    this.lastRootName = name
    try {
      await this.ctx.store.set(LAST_ROOT_KEY, { root, name })
    } catch (error) {
      this.ctx.log(`整理：上次的目录没能存下（${errorText(error)}）`, 'warn')
    }
  }

  async startScan(input: OrganizeScanInput): Promise<void> {
    if (!input || typeof input !== 'object' || typeof input.root !== 'string' || input.root.trim() === '') {
      throw new Error('请选择要整理的文件夹。')
    }
    const root = resolve(input.root)
    if (!this.allowedRoots.has(pathKey(root))) throw new Error('请重新选择要整理的文件夹。')
    const info = await stat(root).catch(() => null)
    if (info === null || !info.isDirectory()) throw new Error('找不到这个文件夹，请重新选择。')
    if (this.scanning) throw new Error('正在查看文件，请稍等。')
    const job = this.addJob('scan')
    job.status = 'running'
    job.message = '正在查看文件…'
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    this.root = root
    this.rootName = basename(root)
    this.scanning = true
    this.scanDone = 0
    this.scanTotal = 0
    this.scanError = ''
    this.result = null
    this.files = []
    this.batches = []
    this.plans.clear()
    this.currentPlanId = null
    this.emit(true)
    this.track(
      runOrganizeScan({
        ctx: this.ctx,
        bridge: this.bridge,
        sidecar: this.sidecar,
        model: this.model,
        cache: this.cache,
        job,
        root,
        signal: controller.signal,
        callbacks: {
          onProgress: (done, total) => {
            this.scanDone = done
            this.scanTotal = total
            this.emit(false)
          },
          onDone: async (files, usedKeys) => {
            this.files = files
            this.batches = tidyBatches(files).map(organizeBatchInfo)
            this.root = root
            this.rootName = basename(root)
            this.scanning = false
            this.scanDone = files.length
            this.scanTotal = files.length
            for (const key of [...this.cache.keys()]) if (!usedKeys.has(key)) this.cache.delete(key)
            await this.saveCache()
            await this.setLastRoot(root, basename(root))
          },
          onError: (message) => {
            this.scanning = false
            this.scanError = message
          },
          onCanceled: () => {
            this.scanning = false
            this.scanError = ''
          },
          onEnd: () => {
            this.controllers.delete(job.id)
            this.emit(true)
          }
        }
      })
    )
  }

  private async saveCache(): Promise<void> {
    try {
      await this.ctx.store.set(CACHE_KEY, Object.fromEntries(this.cache))
    } catch (error) {
      this.ctx.log(`整理：缓存没能存下（${errorText(error)}）`, 'warn')
    }
  }

  openPlan(input: OrganizePlanInput): OrganizePlanView {
    if (!input || typeof input !== 'object' || typeof input.batchId !== 'string') {
      throw new Error('请先看一遍文件夹。')
    }
    const batch = tidyBatches(this.files).find((item) => item.id === input.batchId)
    if (batch === undefined) throw new Error('这一批已经不在了，请重新看一下文件夹。')
    const planId = randomUUID()
    const plan = tidyPlan(batch, this.files)
    this.plans.clear()
    this.plans.set(planId, { plan, root: this.root, files: this.files, folderEdited: false })
    this.currentPlanId = planId
    this.emit(true)
    return planViewOf(planId, plan)
  }

  private planOf(planId: string): { planId: string; cache: PlanCache } {
    const cache = this.plans.get(planId)
    if (cache === undefined) throw new Error('方案已经失效，请重新打开这一批。')
    return { planId, cache }
  }

  private applyEdits(cache: PlanCache, edits: OrganizePlanEdits | undefined): void {
    if (edits === undefined) return
    applyPlanEdits(cache.plan, edits)
    if (typeof edits.folder === 'string') {
      cache.folderEdited = cache.plan.folder !== tidyDefaultFolder(cache.plan.batch) && !cache.plan.folderFromAi
    }
  }

  updatePlan(input: OrganizeUpdatePlanInput): OrganizePlanView {
    if (!input || typeof input !== 'object' || typeof input.planId !== 'string') {
      throw new Error('方案已经失效，请重新打开这一批。')
    }
    const { planId, cache } = this.planOf(input.planId)
    if (cache.plan.review === 'running') throw new Error('正在智能复核，请稍等。')
    this.applyEdits(cache, input.edits)
    this.emit(true)
    return planViewOf(planId, cache.plan)
  }

  async reviewPlan(input: OrganizeReviewInput): Promise<void> {
    if (!input || typeof input !== 'object' || typeof input.planId !== 'string') {
      throw new Error('方案已经失效，请重新打开这一批。')
    }
    const { cache } = this.planOf(input.planId)
    if (cache.plan.review === 'running') throw new Error('正在智能复核，请稍等。')
    this.applyEdits(cache, input.edits)
    const plan = cache.plan
    const job = this.addJob('review')
    if (!this.aiAvailable || organizeAiOf(this.ctx) === null) {
      job.status = 'failed'
      job.message = '智能复核暂时用不了，先用这版方案。'
      plan.review = 'failed'
      plan.reviewMessage = job.message
      this.emit(true)
      return
    }
    job.status = 'running'
    job.message = '正在智能复核…'
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    plan.review = 'running'
    plan.reviewMessage = ''
    this.emit(true)
    this.track(this.runReview(job, cache, plan, controller.signal))
  }

  private async runReview(
    job: OrganizeJob,
    cache: PlanCache,
    plan: TidyPlan,
    signal: AbortSignal
  ): Promise<void> {
    try {
      const ai = organizeAiOf(this.ctx)
      if (ai === null) throw new Error('智能复核暂时用不了，先用这版方案。')
      const prompt = tidyReviewPrompt(plan)
      const response = await ai.chat({
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user }
        ]
      })
      if (signal.aborted) throw canceledError()
      const text = typeof response.text === 'string' ? response.text : ''
      const advice = parseTidyAdvice(text)
      if (advice === null) throw new Error('智能复核没有看明白，先用这版方案。')
      if (cache.folderEdited) {
        const keptFolder = plan.folder
        const keptFromAi = plan.folderFromAi
        tidyApplyAdvice(plan, advice)
        plan.folder = keptFolder
        plan.folderFromAi = keptFromAi
      } else {
        tidyApplyAdvice(plan, advice)
      }
      plan.review = 'done'
      plan.reviewMessage = ''
      job.status = 'done'
      job.progress = 1
      job.message = '智能复核完成。'
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) {
        plan.review = 'failed'
        plan.reviewMessage = '智能复核已取消，先用这版方案。'
        job.status = 'canceled'
        job.message = '已取消'
      } else {
        plan.review = 'failed'
        plan.reviewMessage = conclusionText(error, '智能复核没成功，先用这版方案。')
        job.status = 'failed'
        job.message = plan.reviewMessage
        this.ctx.log(`整理智能复核失败：${errorText(error)}`, 'error')
      }
    } finally {
      this.controllers.delete(job.id)
      this.emit(true)
    }
  }

  async executePlan(input: OrganizeExecuteInput): Promise<void> {
    if (!input || typeof input !== 'object' || typeof input.planId !== 'string') {
      throw new Error('方案已经失效，请重新打开这一批。')
    }
    const { planId, cache } = this.planOf(input.planId)
    if (this.jobs.some((job) => job.kind === 'move' && (job.status === 'pending' || job.status === 'running'))) {
      throw new Error('正在移动文件，请稍等。')
    }
    if (cache.plan.review === 'running') throw new Error('正在智能复核，请稍等。')
    this.applyEdits(cache, input.edits)
    const job = this.addJob('move')
    job.status = 'running'
    job.message = '正在整理文件…'
    const controller = new AbortController()
    this.controllers.set(job.id, controller)
    this.result = null
    this.emit(true)
    this.track(this.runMove(job, planId, cache, controller.signal))
  }

  private async runMove(job: OrganizeJob, planId: string, cache: PlanCache, signal: AbortSignal): Promise<void> {
    const plan = cache.plan
    const sizes = new Map<string, number>()
    for (const file of [...cache.files, ...this.files]) sizes.set(file.path, file.size)
    try {
      const result = await executeOrganizeMoves({
        root: cache.root,
        plan,
        sizes,
        signal,
        onProgress: (done, total) => {
          job.progress = total > 0 ? Math.min(0.99, done / total) : 0
          this.emit(false)
        },
        log: (message) => this.ctx.log(message, 'warn')
      })
      const movedFrom = new Set(result.moved.map((item) => item.from))
      this.files = this.files.filter((file) => !movedFrom.has(file.path))
      if (cache.root === this.root) this.batches = tidyBatches(this.files).map(organizeBatchInfo)
      this.plans.delete(planId)
      if (this.currentPlanId === planId) this.currentPlanId = null
      this.result = result
      job.progress = 1
      if (result.canceled) {
        job.status = 'canceled'
        job.message = '已取消'
      } else if (result.moved.length === 0 && result.failed.length > 0) {
        job.status = 'failed'
        job.message = '没有文件移动成功，请看失败原因。'
      } else {
        job.status = 'done'
        job.message =
          result.failed.length > 0
            ? `已整理 ${result.moved.length} 个文件，有 ${result.failed.length} 个没能移动。`
            : `已整理 ${result.moved.length} 个文件。`
      }
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) {
        job.status = 'canceled'
        job.message = '已取消'
      } else {
        const message = conclusionText(error, '整理没有成功，请稍后再试。')
        job.status = 'failed'
        job.message = message
        this.ctx.log(`整理移动失败：${errorText(error)}`, 'error')
      }
    } finally {
      this.controllers.delete(job.id)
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
    controller?.abort()
    if (job.kind === 'review') {
      job.status = 'canceled'
      job.message = '已取消'
      const cache = this.currentPlanId === null ? undefined : this.plans.get(this.currentPlanId)
      if (cache !== undefined && cache.plan.review === 'running') {
        cache.plan.review = 'failed'
        cache.plan.reviewMessage = '智能复核已取消，先用这版方案。'
      }
    }
    if (controller === undefined) {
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

  revealPath(path: string): Promise<void> {
    return revealOrganizePath(this.ctx, this.result, path)
  }

  private addJob(kind: OrganizeJobKind): OrganizeJob {
    const job: OrganizeJob = { id: randomUUID(), kind, status: 'pending', progress: 0, message: '' }
    this.jobs.push(job)
    return job
  }

  private track(promise: Promise<void>): void {
    const tracked = promise.then(() => undefined, () => undefined)
    this.active.add(tracked)
    void tracked.finally(() => this.active.delete(tracked))
  }

  async shutdown(): Promise<void> {
    this.cancelAll()
    void this.sidecar.killAll().catch(() => undefined)
    if (this.active.size === 0) return
    await Promise.race([
      Promise.allSettled([...this.active]),
      new Promise<void>((resolve) => setTimeout(resolve, 3000))
    ])
  }

  private emit(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emitState(this.state())
  }
}
