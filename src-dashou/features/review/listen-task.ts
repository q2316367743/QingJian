import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { ModelManager } from '../../model.ts'
import type { SidecarRunner } from '../../sidecar.ts'
import { CanceledError, errorText } from '../../lib/util.ts'
import { refreshReviewItem } from './analyze.ts'
import { listenReviewItem } from './listen.ts'
import type { ReviewItem } from './state.ts'

export interface ListenTaskOptions {
  bridge: FfmpegBridge
  sidecar: SidecarRunner
  model: ModelManager
  tempRoot: string
  ignored: ReadonlySet<string>
  wordsOn: boolean
  log: (message: string, level?: 'info' | 'warn' | 'error') => void
  setProgress: (progress: number, message: string) => void
  emit: (force: boolean) => void
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

function clearPendingWords(items: readonly ReviewItem[]): void {
  for (const item of items) {
    if (item.words !== 'pending' && item.stage !== 'listening') continue
    item.words = 'failed'
    item.stage = 'done'
    item.progress = 0
  }
}

/** 逐条听口播找敏感说法；模型没就绪记为 noModel，不阻断别的检查。 */
export async function runListenTask(
  options: ListenTaskOptions,
  input: readonly ReviewItem[],
  signal: AbortSignal,
  base: number,
  span: number
): Promise<void> {
  const { bridge, sidecar, model, tempRoot, ignored, wordsOn, log, setProgress, emit } = options
  const pending = input.filter((item) => item.words === 'pending')
  if (pending.length === 0) return
  const paths = model.asrPaths()
  if (paths === null) {
    for (const item of pending) {
      item.words = 'noModel'
      item.stage = 'done'
      item.progress = 0
    }
    emit(true)
    return
  }
  const tempDir = join(tempRoot, `asr-${randomUUID()}`)
  let aborted = false
  try {
    await mkdir(tempDir, { recursive: true })
    for (let n = 0; n < pending.length; n += 1) {
      if (signal.aborted) {
        aborted = true
        break
      }
      const item = pending[n]
      item.stage = 'listening'
      item.progress = 0
      const report = (value: number): void => {
        item.progress = clamp01(value)
        setProgress(
          base + ((n + item.progress) / pending.length) * span,
          `正在听口播 ${n + 1}/${pending.length}`
        )
        emit(false)
      }
      report(0)
      try {
        await listenReviewItem({
          bridge,
          sidecar,
          paths,
          item,
          tempDir,
          index: n,
          signal,
          onProgress: report
        })
        refreshReviewItem(item, ignored, wordsOn)
      } catch (error) {
        if (signal.aborted || error instanceof CanceledError) {
          aborted = true
          break
        }
        log(`审片听口播失败（${item.name}）：${errorText(error)}`, 'warn')
        item.words = 'failed'
      }
      item.stage = 'done'
      item.progress = 1
      emit(true)
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    if (aborted || signal.aborted) clearPendingWords(pending)
    else setProgress(base + span, '')
    emit(true)
  }
}

