import type { PluginContext } from '@dashou/core'
import { appendStderrText } from '../../lib/sidecarTool.ts'
import { canceledError, errorText } from '../../lib/util.ts'
import { parseMotionProgressLine } from '../../contracts/motion.ts'
import { MOTION_PROGRAM, MOTION_SIDECAR_UNAVAILABLE, motionProbeOk } from './rules.ts'

export interface MotionToolOutcome {
  code: number | null
  signal: number | null
  stdout: string
  stderr: string
  aborted: boolean
}

export interface MotionToolOptions {
  signal: AbortSignal
  /** `分析 x` 或 `进度 0.x` 行；value 已在 0..1 */
  onProgress?: (kind: '分析' | '进度', value: number) => void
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
  onProgress?: (kind: '分析' | '进度', value: number) => void
  onLine?: (line: string) => void
  stderr: string
  stdoutLines: string[]
  lineBuffer: string
  aborted: boolean
  resolve: (outcome: MotionToolOutcome) => void
  cleanup: () => void
}

type BufferedEvent =
  | { kind: 'stdout' | 'stderr'; pid: number; data: string }
  | { kind: 'exit'; pid: number; payload: ShellExitEvent }

const MAX_BUFFERED_EVENTS = 64
const HOST_FFMPEG_UNAVAILABLE = '视频处理组件不可用，请在设置里指定或重新下载。'

interface HostFfmpegApi {
  paths(): Promise<unknown>
}

interface HostFfmpegPaths {
  ffmpeg: string
  ffprobe: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isHostFfmpegApi(value: unknown): value is HostFfmpegApi {
  return isRecord(value) && typeof value.paths === 'function'
}

function hostFfmpegPaths(value: unknown): HostFfmpegPaths | null {
  if (!isRecord(value)) return null
  const ffmpeg = typeof value.ffmpeg === 'string' ? value.ffmpeg.trim() : ''
  const ffprobe = typeof value.ffprobe === 'string' ? value.ffprobe.trim() : ''
  if (ffmpeg === '') return null
  return { ffmpeg, ffprobe }
}

/**
 * 运镜随包程序的启动器：按 pid 匹配事件，按行解析 `分析 0.x` / `进度 0.x`，
 * 其余 stdout 行留作 JSON（preview）或忽略；stderr 按 UTF-8 字节上限保留尾部。
 */
export class MotionSidecar {
  private readonly runs = new Map<number, ActiveRun>()
  private buffered: BufferedEvent[] = []

  constructor(private readonly ctx: PluginContext) {
    ctx.event.listen<ShellDataEvent>('shell:stdout', (payload) => this.onData('stdout', payload))
    ctx.event.listen<ShellDataEvent>('shell:stderr', (payload) => this.onData('stderr', payload))
    ctx.event.listen<ShellExitEvent>('shell:exit', (payload) => this.onExit(payload))
  }

  /** 探测随包程序是否可启动：6 秒内以退出码 2 输出中文用法才算可用，取消 / 超时 / 异常退出返回 false。 */
  async probe(): Promise<boolean> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => {
        controller.abort()
        resolve(false)
      }, 6000)
    })
    const check = this.runProcess(['--help'], { signal: controller.signal }, false).then(
      (outcome) => motionProbeOk(outcome),
      () => false
    )
    try {
      return await Promise.race([check, timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      controller.abort()
    }
  }

  async run(args: string[], options: MotionToolOptions): Promise<MotionToolOutcome> {
    return this.runProcess(args, options, true)
  }

  private async runProcess(
    args: string[],
    options: MotionToolOptions,
    withHostTools: boolean
  ): Promise<MotionToolOutcome> {
    if (options.signal.aborted) throw canceledError()
    const env = withHostTools && process.platform === 'win32' ? await this.hostToolEnv() : null
    if (options.signal.aborted) throw canceledError()
    let pid: number
    try {
      pid = await this.ctx.shell.spawn(MOTION_PROGRAM, args, env === null ? {} : { env })
    } catch (error) {
      this.ctx.log(`运镜组件启动失败：${errorText(error)}`, 'error')
      throw new Error(MOTION_SIDECAR_UNAVAILABLE)
    }
    return new Promise<MotionToolOutcome>((resolve) => {
      const onAbort = (): void => {
        const active = this.runs.get(pid)
        if (active) active.aborted = true
        if (this.runs.has(pid)) void this.ctx.shell.kill(pid, { force: true }).catch(() => false)
      }
      const active: ActiveRun = {
        onProgress: options.onProgress,
        stderr: '',
        stdoutLines: [],
        lineBuffer: '',
        aborted: false,
        resolve,
        cleanup: () => options.signal.removeEventListener('abort', onAbort)
      }
      this.runs.set(pid, active)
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

  private async hostToolEnv(): Promise<Record<string, string>> {
    // 宿主已提供 ctx.ffmpeg.paths，当前锁定的 SDK 类型还没有该成员，先动态读取兼容旧宿主
    const host: unknown = Reflect.get(this.ctx, 'ffmpeg')
    if (!isHostFfmpegApi(host)) return {}
    let raw: unknown
    try {
      raw = await host.paths()
    } catch (error) {
      this.ctx.log(`获取视频处理组件路径失败：${errorText(error)}`, 'error')
      throw new Error(HOST_FFMPEG_UNAVAILABLE)
    }
    const paths = hostFfmpegPaths(raw)
    if (paths === null) {
      this.ctx.log('获取视频处理组件路径失败：返回结果缺少路径', 'warn')
      throw new Error(HOST_FFMPEG_UNAVAILABLE)
    }
    const env: Record<string, string> = { YUNJING_FFMPEG: paths.ffmpeg }
    if (paths.ffprobe !== '') env.YUNJING_FFPROBE = paths.ffprobe
    return env
  }

  private onData(kind: 'stdout' | 'stderr', payload: ShellDataEvent): void {
    const pid = pidOf(payload)
    if (pid === null) return
    const data = typeof payload.data === 'string' ? payload.data : ''
    if (this.runs.has(pid)) {
      this.applyData(pid, kind, data)
      return
    }
    this.buffered.push({ kind, pid, data })
    if (this.buffered.length > MAX_BUFFERED_EVENTS) this.buffered.shift()
  }

  private applyData(pid: number, kind: 'stdout' | 'stderr', data: string): void {
    const active = this.runs.get(pid)
    if (!active) return
    if (kind === 'stderr') {
      active.stderr = appendStderrText(active.stderr, data)
      return
    }
    active.lineBuffer += data
    let newline = active.lineBuffer.indexOf('\n')
    while (newline >= 0) {
      const line = active.lineBuffer.slice(0, newline).replace(/\r$/, '')
      active.lineBuffer = active.lineBuffer.slice(newline + 1)
      this.applyLine(active, line)
      newline = active.lineBuffer.indexOf('\n')
    }
  }

  private applyLine(active: ActiveRun, line: string): void {
    const progress = parseMotionProgressLine(line)
    if (progress !== null) {
      active.onProgress?.(progress.kind, progress.value)
      return
    }
    active.stdoutLines.push(line)
  }

  private onExit(payload: ShellExitEvent): void {
    const pid = pidOf(payload)
    if (pid === null) return
    if (this.runs.has(pid)) {
      this.finishRun(pid, payload)
      return
    }
    this.buffered.push({ kind: 'exit', pid, payload })
    if (this.buffered.length > MAX_BUFFERED_EVENTS) this.buffered.shift()
  }

  private finishRun(pid: number, payload: ShellExitEvent): void {
    const active = this.runs.get(pid)
    if (!active) return
    if (active.lineBuffer.trim() !== '') this.applyLine(active, active.lineBuffer.replace(/\r$/, ''))
    this.runs.delete(pid)
    active.cleanup()
    active.resolve({
      code: typeof payload.code === 'number' ? payload.code : null,
      signal: typeof payload.signal === 'number' ? payload.signal : null,
      stdout: active.stdoutLines.join('\n').trim(),
      stderr: active.stderr.trim(),
      aborted: active.aborted
    })
  }
}

function pidOf(payload: { pid?: unknown }): number | null {
  return typeof payload.pid === 'number' && Number.isFinite(payload.pid) ? payload.pid : null
}
