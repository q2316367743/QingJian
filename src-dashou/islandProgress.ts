import type { IslandSingleProgress, PluginContext } from '@dashou/core'
import { isActiveStatus, type TaskSnapshot, type TaskStatus } from './islandTaskShared.ts'
import { tasksForEvent } from './islandTasks.ts'

const ACTIVITY_ID = 'qingjian-task'
const TITLE_LIMIT = 80
const DETAIL_LIMIT = 160
const MAX_PENDING_RESULTS = 12
const REF_SEPARATOR = '\u0000'

interface ChannelState {
  known: Map<string, TaskStatus>
  active: Map<string, TaskSnapshot>
}

interface ActiveTask {
  ref: string
  task: TaskSnapshot
}

type HostMode = 'none' | 'running' | 'terminal'

type Desired =
  | { kind: 'running' | 'terminal'; progress: IslandSingleProgress }
  | { kind: 'clear' }

function clipText(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function runningProgress(task: TaskSnapshot, total: number): IslandSingleProgress {
  const title = clipText(task.title.trim() || '轻剪处理', TITLE_LIMIT)
  const base = task.detail.trim() || '正在处理…'
  const detail = clipText(
    total > 1 ? `${base} · 另有 ${total - 1} 个任务` : base,
    DETAIL_LIMIT
  )
  const progress: IslandSingleProgress = { type: 'single', title, detail, status: 'running' }
  if (task.percent !== null) progress.percent = task.percent
  return progress
}

function resultProgress(results: TaskSnapshot[]): IslandSingleProgress {
  const done = results.filter((task) => task.status === 'done')
  const failed = results.filter((task) => task.status === 'failed')
  const ok = done.length > 0
  let title = '任务处理失败'
  let detail = `${failed.length} 个任务没有成功`
  if (results.length === 1) {
    const only = results[0]
    if (only) {
      title = only.title.trim() || '轻剪处理'
      detail = only.detail.trim() || (only.status === 'done' ? '处理完成' : '处理失败')
    }
  } else if (ok) {
    title =
      failed.length > 0
        ? `已完成 ${done.length} 个，${failed.length} 个没成功`
        : `已完成 ${results.length} 个任务`
    detail =
      failed.length > 0 ? `共 ${results.length} 个任务处理结束` : `${results.length} 个任务全部完成`
  }
  const progress: IslandSingleProgress = {
    type: 'single',
    title: clipText(title, TITLE_LIMIT),
    detail: clipText(detail, DETAIL_LIMIT),
    status: ok ? 'success' : 'error'
  }
  if (ok) progress.percent = 100
  return progress
}

/** 把各模块状态事件汇总成一条灵动岛进度活动：运行中显示主任务，全部结束后转结果卡 */
export class IslandProgress {
  private readonly channels = new Map<string, ChannelState>()
  private readonly pendingResults: TaskSnapshot[] = []
  private primaryRef: string | null = null
  private desired: Desired | null = null
  private hostMode: HostMode = 'none'
  private lastSignature = ''
  private flushing = false

  constructor(private readonly ctx: PluginContext) {}

  observe(event: string, payload: unknown): void {
    try {
      const tasks = tasksForEvent(event, payload)
      if (!tasks) return
      this.apply(event, tasks)
      this.sync()
    } catch (error) {
      this.warn(`同步灵动岛进度失败：${errorText(error)}`)
    }
  }

  private apply(event: string, tasks: TaskSnapshot[]): void {
    let channel = this.channels.get(event)
    if (!channel) {
      channel = { known: new Map(), active: new Map() }
      this.channels.set(event, channel)
    }
    const seen = new Set<string>()
    for (const task of tasks) {
      if (task.key === '') continue
      seen.add(task.key)
      const previous = channel.known.get(task.key)
      channel.known.set(task.key, task.status)
      if (isActiveStatus(task.status)) {
        channel.active.set(task.key, task)
        continue
      }
      channel.active.delete(task.key)
      if (previous !== undefined && isActiveStatus(previous)) {
        if (task.status === 'done' || task.status === 'failed') this.pushResult(task)
      }
    }
    for (const key of [...channel.active.keys()]) {
      if (!seen.has(key)) channel.active.delete(key)
    }
    for (const key of [...channel.known.keys()]) {
      if (!seen.has(key) && !channel.active.has(key)) channel.known.delete(key)
    }
  }

  private pushResult(task: TaskSnapshot): void {
    this.pendingResults.push(task)
    if (this.pendingResults.length > MAX_PENDING_RESULTS) {
      this.pendingResults.splice(0, this.pendingResults.length - MAX_PENDING_RESULTS)
    }
  }

  private collectActive(): ActiveTask[] {
    const list: ActiveTask[] = []
    for (const [event, channel] of this.channels) {
      for (const [key, task] of channel.active) {
        list.push({ ref: `${event}${REF_SEPARATOR}${key}`, task })
      }
    }
    return list
  }

  private pickPrimary(active: ActiveTask[], fallback: ActiveTask): ActiveTask {
    const current = active.find((item) => item.ref === this.primaryRef)
    if (current) return current
    return active.find((item) => item.task.status === 'running') ?? fallback
  }

  private sync(): void {
    const active = this.collectActive()
    const first = active[0]
    if (first) {
      const primary = this.pickPrimary(active, first)
      this.primaryRef = primary.ref
      this.desired = { kind: 'running', progress: runningProgress(primary.task, active.length) }
      this.scheduleFlush()
      return
    }
    this.primaryRef = null
    if (this.pendingResults.length > 0) {
      const results = this.pendingResults.splice(0)
      this.desired = { kind: 'terminal', progress: resultProgress(results) }
      this.scheduleFlush()
      return
    }
    if (this.hostMode === 'running') {
      this.desired = { kind: 'clear' }
      this.scheduleFlush()
    }
  }

  private scheduleFlush(): void {
    if (this.flushing) return
    void this.flush()
  }

  private async flush(): Promise<void> {
    this.flushing = true
    try {
      while (this.desired) {
        const desired = this.desired
        this.desired = null
        if (desired.kind === 'clear') {
          await this.sendClear()
          continue
        }
        const signature = JSON.stringify(desired.progress)
        if (this.hostMode === desired.kind && this.lastSignature === signature) continue
        await this.send(desired)
      }
    } catch (error) {
      this.warn(`推送灵动岛进度失败：${errorText(error)}`)
    } finally {
      this.flushing = false
    }
  }

  private async send(desired: Exclude<Desired, { kind: 'clear' }>): Promise<void> {
    const progress = desired.progress
    if (this.hostMode === 'running') {
      const updated = await this.ctx.island.update(ACTIVITY_ID, { progress })
      if (updated) {
        this.lastSignature = JSON.stringify(progress)
        this.hostMode = desired.kind
        return
      }
    }
    await this.ctx.island.publish({ id: ACTIVITY_ID, progress })
    this.lastSignature = JSON.stringify(progress)
    this.hostMode = desired.kind
  }

  private async sendClear(): Promise<void> {
    try {
      await this.ctx.island.clear(ACTIVITY_ID)
    } catch (error) {
      this.warn(`收起灵动岛进度失败：${errorText(error)}`)
    } finally {
      this.hostMode = 'none'
      this.lastSignature = ''
    }
  }

  private warn(message: string): void {
    try {
      this.ctx.log(message, 'warn')
    } catch {
      // 日志失败不影响 UI 事件
    }
  }
}
