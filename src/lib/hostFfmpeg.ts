import { invoke, listen, type UnlistenFn } from '@dashou/api'

/**
 * 窗口侧宿主 ffmpeg 封装。
 *
 * `@dashou/api` 的 runFFmpeg() 不暴露退出码，而 core 需要靠退出码判断转码是否成功；
 * 这里直接走 `plugin:ffmpeg|run` 命令与原始事件，拿 runId / code / 日志 / 进度。
 */
export interface FfmpegHandle {
  kill: () => Promise<boolean>
}

export interface HostFfmpegOptions {
  maxLogBytes?: number
  durationSeconds?: number
  onProgress?: (percent: number) => void
}

interface HostEvent {
  runId?: unknown
  code?: unknown
  text?: unknown
  time?: unknown
  progress?: unknown
}

const DEFAULT_MAX_LOG_BYTES = 64 * 1024
const PROGRESS_INTERVAL_MS = 180

function parseTime(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = /^(-?)(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(value.trim())
  if (!match) return null
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4])
  if (!Number.isFinite(seconds)) return null
  return match[1] === '-' ? -seconds : seconds
}

export function runFfmpegInWindow(
  args: string[],
  options: HostFfmpegOptions,
  onExit: (code: number, logs: string) => void
): FfmpegHandle {
  const maxLogBytes = Math.max(1, options.maxLogBytes ?? DEFAULT_MAX_LOG_BYTES)
  let runId = ''
  let finished = false
  let logs = ''
  let lastProgressAt = 0
  let lastPercent = -1
  const unlisteners: UnlistenFn[] = []
  const pending: Array<{ name: string; payload: HostEvent }> = []

  const cleanup = (): void => {
    for (const off of unlisteners.splice(0)) off()
    pending.length = 0
  }

  const reportProgress = (value: number, force: boolean): void => {
    if (options.onProgress === undefined) return
    const percent = Math.min(1, Math.max(0, value))
    if (percent <= lastPercent + 0.001) return
    const now = Date.now()
    if (!force && now - lastProgressAt < PROGRESS_INTERVAL_MS) return
    lastProgressAt = now
    lastPercent = percent
    options.onProgress(percent)
  }

  const handleEvent = (name: string, payload: HostEvent): void => {
    if (finished) return
    if (name === 'ffmpeg:log' && typeof payload.text === 'string') {
      logs += payload.text
      if (logs.length > maxLogBytes) logs = logs.slice(logs.length - maxLogBytes)
      return
    }
    if (name === 'ffmpeg:progress') {
      if (payload.progress === 'end') {
        reportProgress(1, true)
        return
      }
      const duration = options.durationSeconds
      if (duration === undefined || duration <= 0) return
      const seconds = parseTime(payload.time)
      if (seconds === null) return
      reportProgress(seconds / duration, false)
      return
    }
    if (name === 'ffmpeg:exit') {
      finished = true
      cleanup()
      onExit(typeof payload.code === 'number' ? payload.code : -1, logs)
    }
  }

  const receive = (name: string, payload: unknown): void => {
    // 事件由宿主注入脚本转发，载荷结构在这里收窄成 HostEvent
    const value = payload !== null && typeof payload === 'object' ? (payload as HostEvent) : {}
    if (runId === '') {
      pending.push({ name, payload: value })
      return
    }
    if (value.runId !== runId) return
    handleEvent(name, value)
  }

  const start = async (): Promise<void> => {
    try {
      unlisteners.push(
        await listen<unknown>('ffmpeg:progress', (event) => receive('ffmpeg:progress', event.payload)),
        await listen<unknown>('ffmpeg:log', (event) => receive('ffmpeg:log', event.payload)),
        await listen<unknown>('ffmpeg:exit', (event) => receive('ffmpeg:exit', event.payload))
      )
      const result = await invoke<{ runId: string }>('plugin:ffmpeg|run', { args, cwd: '' })
      runId = result.runId
      for (const item of pending.splice(0)) {
        if (item.payload.runId === runId) handleEvent(item.name, item.payload)
      }
    } catch (error) {
      finished = true
      cleanup()
      const message = error instanceof Error ? error.message : String(error)
      onExit(-1, message)
    }
  }

  void start()

  return {
    kill: async (): Promise<boolean> => {
      if (runId === '') return false
      try {
        return await invoke<boolean>('plugin:ffmpeg|kill', { runId })
      } catch {
        return false
      }
    }
  }
}
