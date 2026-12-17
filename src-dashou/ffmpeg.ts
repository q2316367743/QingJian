import { randomUUID } from 'node:crypto'
import { canceledError } from './lib/util'
import { EVENTS, type CompleteFfmpegInput } from './types'

interface PendingRun {
  resolve: (logs: string) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
  cleanup: () => void
}

type Emit = (name: string, payload: unknown) => void

/**
 * core 没有 ffmpeg 命名空间，解码与编码交给窗口里的宿主 ffmpeg 能力执行，
 * 窗口结束后把退出码与日志回传 core。
 */
export class FfmpegBridge {
  private readonly pending = new Map<string, PendingRun>()

  constructor(
    private readonly emit: Emit,
    private readonly log: (message: string) => void
  ) {}

  run(args: string[], signal: AbortSignal, timeoutMs: number): Promise<string> {
    if (signal.aborted) return Promise.reject(canceledError())

    const runId = randomUUID()
    return new Promise<string>((resolve, reject) => {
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
        reject(new Error('视频处理超时，请重试。'))
      }, timeoutMs)

      this.pending.set(runId, { resolve, reject, timer, cleanup })
      signal.addEventListener('abort', onAbort, { once: true })
      this.emit(EVENTS.FFMPEG_RUN, { runId, args })
    })
  }

  complete(input: CompleteFfmpegInput): void {
    const pending = this.pending.get(input.runId)
    if (pending === undefined) return
    pending.cleanup()

    if (input.code === 0) {
      pending.resolve(input.logs)
      return
    }

    this.log(`ffmpeg 退出码 ${input.code}：${input.logs.slice(-1500)}`)
    pending.reject(new Error('视频处理失败，请重试。'))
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
