import { listen } from '@dashou/api'
import { EVENTS, type CompleteFfmpegInput, type FfmpegProgressInput, type FfmpegRunPayload } from '../../src-dashou/types'
import { api } from './backend'
import { runFfmpegInWindow, type FfmpegHandle } from './hostFfmpeg'

/**
 * core 没有 ffmpeg 命名空间：视频解码与结果编码由窗口代跑宿主 ffmpeg，
 * 进度回传 core，结束后把退出码与日志回传 core。
 */
export async function installFfmpegBridge(): Promise<() => void> {
  const jobs = new Map<string, FfmpegHandle>()

  const offRun = await listen<FfmpegRunPayload>(EVENTS.FFMPEG_RUN, (event) => {
    const payload = event.payload
    const runId = payload?.runId ?? ''
    const args = payload?.args
    if (!runId || !Array.isArray(args) || args.length === 0) return
    if (jobs.has(runId)) return

    const handle = runFfmpegInWindow(
      args,
      {
        maxLogBytes: payload.maxLogBytes,
        durationSeconds: payload.durationSeconds,
        onProgress: (percent) => {
          const input: FfmpegProgressInput = { runId, percent }
          void api.reportFfmpegProgress(input).catch(() => undefined)
        }
      },
      (code, logs) => {
        jobs.delete(runId)
        const input: CompleteFfmpegInput = { runId, code, logs }
        void api.completeFfmpeg(input)
      }
    )
    jobs.set(runId, handle)
  })

  const offCancel = await listen<{ runId?: string }>(EVENTS.FFMPEG_CANCEL, (event) => {
    const runId = event.payload?.runId ?? ''
    const handle = jobs.get(runId)
    if (!handle) return
    jobs.delete(runId)
    void handle.kill()
  })

  return () => {
    offRun()
    offCancel()
    for (const handle of jobs.values()) void handle.kill()
    jobs.clear()
  }
}
