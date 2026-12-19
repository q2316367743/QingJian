import type { PluginContext } from '@dashou/core'
import { canceledError } from './util.ts'

export interface ToolOutcome {
  code: number | null
  signal: number | null
  stderr: string
  aborted: boolean
}

export interface ToolRunOptions {
  signal: AbortSignal
  /** 启动失败时给用户的结论式文案 */
  unavailableMessage: string
  onProgress?: (value: number) => void
  onLog?: (line: string) => void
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
  onProgress?: (value: number) => void
  onLog?: (line: string) => void
  stderr: string
  aborted: boolean
  resolve: (outcome: ToolOutcome) => void
  cleanup: () => void
}

type BufferedEvent =
  | { kind: 'stdout' | 'stderr'; pid: number; data: string }
  | { kind: 'exit'; pid: number; payload: ShellExitEvent }

const MAX_STDERR_BYTES = 8 * 1024
const MAX_BUFFERED_EVENTS = 64

/**
 * 随包程序通用启动器：core 启动后按 pid 收集 stdout 行协议、stderr 日志与退出事件。
 * 宿主给 core 起进程时事件里的 runId 是空串，所以这里一律按 pid 匹配；早到的事件先缓存。
 * stdout 协议：`PROGRESS <0..1>` 与可选的 `LOG <文本>`。
 */
export class SidecarTool {
  private readonly runs = new Map<number, ActiveRun>()
  private buffered: BufferedEvent[] = []
  private readonly ctx: PluginContext

  constructor(ctx: PluginContext) {
    this.ctx = ctx
    ctx.event.listen<ShellDataEvent>('shell:stdout', (payload) => this.onData('stdout', payload))
    ctx.event.listen<ShellDataEvent>('shell:stderr', (payload) => this.onData('stderr', payload))
    ctx.event.listen<ShellExitEvent>('shell:exit', (payload) => this.onExit(payload))
  }

  async run(program: string, args: string[], options: ToolRunOptions): Promise<ToolOutcome> {
    if (options.signal.aborted) throw canceledError()
    let pid: number
    try {
      pid = await this.ctx.shell.spawn(program, args, {})
    } catch (error) {
      this.ctx.log(
        `随包程序启动失败（${program}）：${error instanceof Error ? error.message : String(error)}`,
        'error'
      )
      throw new Error(options.unavailableMessage)
    }

    return new Promise<ToolOutcome>((resolve) => {
      const onAbort = (): void => {
        const active = this.runs.get(pid)
        if (active) active.aborted = true
        if (this.runs.has(pid)) void this.ctx.shell.kill(pid, { force: true }).catch(() => false)
      }
      const active: ActiveRun = {
        onProgress: options.onProgress,
        onLog: options.onLog,
        stderr: '',
        aborted: false,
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
    for (const pid of pids) {
      const active = this.runs.get(pid)
      if (active) active.aborted = true
    }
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
      active.stderr = appendStderrText(active.stderr, data)
      return
    }
    if (data.startsWith('PROGRESS ')) {
      const value = Number(data.slice(9).trim())
      if (Number.isFinite(value)) active.onProgress?.(Math.min(1, Math.max(0, value)))
      return
    }
    if (data.startsWith('LOG ')) active.onLog?.(data.slice(4).trim())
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
      aborted: active.aborted
    })
  }

  private buffer(entry: BufferedEvent): void {
    this.buffered.push(entry)
    if (this.buffered.length > MAX_BUFFERED_EVENTS) this.buffered.shift()
  }
}

/** 按 UTF-8 字节上限保留 stderr 尾部；裁掉开头时不留下半个多字节字符。 */
export function appendStderrText(
  current: string,
  data: string,
  maxBytes: number = MAX_STDERR_BYTES
): string {
  const next = `${current}${data}\n`
  if (Buffer.byteLength(next, 'utf8') <= maxBytes) return next
  const bytes = Buffer.from(next, 'utf8')
  let start = Math.max(0, bytes.length - maxBytes)
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start += 1
  return bytes.subarray(start).toString('utf8')
}

function pidOf(payload: { pid?: unknown }): number | null {
  return typeof payload.pid === 'number' && Number.isFinite(payload.pid) ? payload.pid : null
}
