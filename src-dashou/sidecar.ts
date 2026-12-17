import type { PluginContext } from '@dashou/core'
import { canceledError } from './lib/util'

export const SIDECAR_PROGRAM = 'binaries/qingjian-separate'

export interface SidecarOutcome {
  code: number | null
  signal: number | null
  stderr: string
  aborted: boolean
}

export interface SidecarRunOptions {
  signal: AbortSignal
  onProgress: (value: number) => void
  onSpawn?: (pid: number) => void
}

interface ShellDataEvent {
  pid?: unknown
  data?: unknown
}

interface ShellExitEvent {
  pid?: unknown
  code?: unknown
  signal?: unknown
}

interface ActiveRun {
  onProgress: (value: number) => void
  stderr: string
  resolve: (outcome: SidecarOutcome) => void
  cleanup: () => void
}

type BufferedEvent =
  | { kind: 'stdout' | 'stderr'; pid: number; data: string }
  | { kind: 'exit'; pid: number; payload: ShellExitEvent }

const MAX_STDERR_BYTES = 8 * 1024
const MAX_BUFFERED_EVENTS = 64

/**
 * 随包人声分离程序：core 启动后按 pid 收集 stdout 进度行、stderr 日志与退出事件。
 * 宿主给 core 起进程时事件里的 runId 是空串，所以这里一律按 pid 匹配。
 */
export class SidecarRunner {
  private readonly runs = new Map<number, ActiveRun>()
  private buffered: BufferedEvent[] = []

  constructor(private readonly ctx: PluginContext) {
    ctx.event.listen<ShellDataEvent>('shell:stdout', (payload) => this.onData('stdout', payload))
    ctx.event.listen<ShellDataEvent>('shell:stderr', (payload) => this.onData('stderr', payload))
    ctx.event.listen<ShellExitEvent>('shell:exit', (payload) => this.onExit(payload))
  }

  async run(args: string[], options: SidecarRunOptions): Promise<SidecarOutcome> {
    if (options.signal.aborted) throw canceledError()
    let pid: number
    try {
      pid = await this.ctx.shell.spawn(SIDECAR_PROGRAM, args, {})
    } catch (error) {
      this.ctx.log(
        `人声分离程序启动失败：${error instanceof Error ? error.message : String(error)}`,
        'error'
      )
      throw new Error('分离组件不可用，请重新安装轻剪。')
    }

    return new Promise<SidecarOutcome>((resolve) => {
      const onAbort = (): void => {
        if (this.runs.has(pid)) void this.ctx.shell.kill(pid, { force: true }).catch(() => false)
      }
      const active: ActiveRun = {
        onProgress: options.onProgress,
        stderr: '',
        resolve,
        cleanup: () => options.signal.removeEventListener('abort', onAbort)
      }
      this.runs.set(pid, active)
      options.onSpawn?.(pid)
      if (options.signal.aborted) onAbort()
      else options.signal.addEventListener('abort', onAbort, { once: true })

      const early = this.buffered.filter((entry) => entry.pid === pid)
      this.buffered = this.buffered.filter((entry) => entry.pid !== pid)
      for (const entry of early) {
        if (!this.runs.has(pid)) break
        if (entry.kind === 'exit') this.finishRun(pid, entry.payload)
        else this.applyData(pid, entry.kind, entry.data)
      }
    })
  }

  async killAll(): Promise<void> {
    const pids = [...this.runs.keys()]
    await Promise.all(pids.map((pid) => this.ctx.shell.kill(pid, { force: true }).catch(() => false)))
  }

  private onData(kind: 'stdout' | 'stderr', payload: ShellDataEvent): void {
    const pid = pidOf(payload)
    if (pid === null) return
    const data = typeof payload.data === 'string' ? payload.data : ''
    if (this.runs.has(pid)) {
      this.applyData(pid, kind, data)
      return
    }
    this.buffer({ kind, pid, data })
  }

  private applyData(pid: number, kind: 'stdout' | 'stderr', data: string): void {
    const active = this.runs.get(pid)
    if (!active) return
    if (kind === 'stderr') {
      if (active.stderr.length < MAX_STDERR_BYTES) active.stderr += `${data}\n`
      return
    }
    if (!data.startsWith('PROGRESS ')) return
    const value = Number(data.slice(9).trim())
    if (Number.isFinite(value)) active.onProgress(Math.min(1, Math.max(0, value)))
  }

  private onExit(payload: ShellExitEvent): void {
    const pid = pidOf(payload)
    if (pid === null) return
    if (this.runs.has(pid)) {
      this.finishRun(pid, payload)
      return
    }
    this.buffer({ kind: 'exit', pid, payload })
  }

  private finishRun(pid: number, payload: ShellExitEvent): void {
    const active = this.runs.get(pid)
    if (!active) return
    this.runs.delete(pid)
    active.cleanup()
    active.resolve({
      code: typeof payload.code === 'number' ? payload.code : null,
      signal: typeof payload.signal === 'number' ? payload.signal : null,
      stderr: active.stderr.trim(),
      aborted: false
    })
  }

  private buffer(entry: BufferedEvent): void {
    this.buffered.push(entry)
    if (this.buffered.length > MAX_BUFFERED_EVENTS) this.buffered.shift()
  }
}

function pidOf(payload: { pid?: unknown }): number | null {
  return typeof payload.pid === 'number' && Number.isFinite(payload.pid) ? payload.pid : null
}
