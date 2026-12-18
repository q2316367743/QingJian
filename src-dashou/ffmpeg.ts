import { randomUUID } from 'node:crypto'
import { canceledError } from './lib/util'
import {
  EVENTS,
  type CompleteFfmpegInput,
  type FfmpegProgressInput,
  type FfmpegResult,
  type FfmpegRunPayload
} from './types'

export interface FfmpegRunOptions {
  timeoutMs?: number
  /** 已知媒体时长；窗口据此把宿主 progress.time 换算成 0..1 */
  durationSeconds?: number
  maxLogBytes?: number
  onProgress?: (percent: number) => void
}

interface PendingRun {
  resolve: (result: FfmpegResult) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
  cleanup: () => void
  onProgress?: (percent: number) => void
}

type Emit = (name: string, payload: unknown) => void

const DEFAULT_TIMEOUT_MS = 15 * 60_000
const DEFAULT_MAX_LOG_BYTES = 64 * 1024

/**
 * core 没有 ffmpeg 命名空间，解码与编码交给窗口里的宿主 ffmpeg 能力执行，
 * 窗口结束后把退出码与日志回传 core。非零退出不抛错，由调用方按任务读日志判断。
 */
export class FfmpegBridge {
  private readonly pending = new Map<string, PendingRun>()

  constructor(
    private readonly emit: Emit,
    private readonly log: (message: string) => void
  ) {}

  run(args: string[], signal: AbortSignal, options: FfmpegRunOptions = {}): Promise<FfmpegResult> {
    if (signal.aborted) return Promise.reject(canceledError())

    const runId = randomUUID()
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const maxLogBytes = options.maxLogBytes ?? DEFAULT_MAX_LOG_BYTES

    return new Promise<FfmpegResult>((resolve, reject) => {
      const cleanup = (): void => {
        clearTimeout(timer)
        this.pending.delete(runId)
        signal.removeEventListener('abort', onAbort)
      }

      const onAbort = (): void => {
        cleanup()
        this.emit(EVENTS.FFMPEG_CANCEL, { runId })
        reject(canceledError())
      }

      const timer = setTimeout(() => {
        cleanup()
        this.emit(EVENTS.FFMPEG_CANCEL, { runId })
        reject(new Error('处理超时，请重试。'))
      }, timeoutMs)

      this.pending.set(runId, { resolve, reject, timer, cleanup, onProgress: options.onProgress })
      signal.addEventListener('abort', onAbort, { once: true })
      const payload: FfmpegRunPayload = {
        runId,
        args,
        durationSeconds: options.durationSeconds,
        maxLogBytes
      }
      this.emit(EVENTS.FFMPEG_RUN, payload)
    })
  }

  progress(input: FfmpegProgressInput): void {
    const pending = this.pending.get(input.runId)
    if (pending === undefined || pending.onProgress === undefined) return
    if (!Number.isFinite(input.percent)) return
    pending.onProgress(Math.min(1, Math.max(0, input.percent)))
  }

  complete(input: CompleteFfmpegInput): void {
    const pending = this.pending.get(input.runId)
    if (pending === undefined) return
    pending.cleanup()
    if (input.code !== 0) {
      this.log(`ffmpeg 退出码 ${input.code}：${input.logs.slice(-1500)}`)
    }
    pending.resolve({ code: input.code, logs: input.logs })
  }

  cancelAll(): void {
    for (const [runId, run] of this.pending) {
      run.cleanup()
      this.pending.delete(runId)
      this.emit(EVENTS.FFMPEG_CANCEL, { runId })
      run.reject(canceledError())
    }
  }
}
