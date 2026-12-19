import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import { recheckReviewItem } from './analyze.ts'
import { runReviewFix } from './fix.ts'
import { defaultReviewExportRoot } from './output.ts'
import { ReviewFix } from './rules-fix.ts'
import { reviewOutputPath } from './rules-output.ts'
import { chosenIssues, type ReviewItem } from './state.ts'

const FIX_FALLBACK = '没修成，请再试一次。'

export interface FixTaskOptions {
  bridge: FfmpegBridge
  tempRoot: string
  exportDir: string
  todo: readonly ReviewItem[]
  signal: AbortSignal
  log: (message: string, level?: 'info' | 'warn' | 'error') => void
  onProgress: (progress: number, message: string) => void
  onEmit: (force: boolean) => void
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

/** 把勾上的问题逐条修好、复查；取消时删掉这次生成的文件并重置这些条目的修正状态。 */
export async function runReviewFixTask(options: FixTaskOptions): Promise<'done' | 'canceled'> {
  const { bridge, tempRoot, exportDir, todo, signal, log, onProgress, onEmit } = options
  const made: string[] = []
  let tempDir = ''
  let cancelWrite = false
  try {
    tempDir = join(tempRoot, `fix-${randomUUID()}`)
    await mkdir(tempDir, { recursive: true })
    const root = exportDir !== '' ? exportDir : defaultReviewExportRoot()
    await mkdir(root, { recursive: true })
    const reserved = new Set<string>()
    for (let n = 0; n < todo.length; n += 1) {
      if (signal.aborted) break
      const item = todo[n]
      item.fixStage = 'fixing'
      item.fixProgress = 0
      item.fixError = ''
      onEmit(true)
      const report = (value: number): void => {
        item.fixProgress = clamp01(value)
        onProgress((n + item.fixProgress) / todo.length, `正在修 ${n + 1}/${todo.length}`)
        onEmit(false)
      }
      report(0)
      try {
        const out = await fixOne(bridge, log, item, root, tempDir, reserved, signal, report, n)
        // 先登记成品再判断取消，避免取消恰好落在返回后时成品未被清理。
        made.push(out)
        if (signal.aborted) break
        item.output = out
        item.fixStage = 'done'
        item.fixProgress = 1
        await recheckReviewItem(bridge, item, out, signal)
      } catch (error) {
        if (signal.aborted || error instanceof CanceledError) break
        item.fixStage = 'failed'
        item.fixError = conclusionText(error, FIX_FALLBACK)
        log(`审片修正失败（${item.name}）：${errorText(error)}`, 'warn')
      }
      onEmit(true)
    }
  } catch (error) {
    if (signal.aborted || error instanceof CanceledError) {
      cancelWrite = true
    } else {
      const message = conclusionText(error, '存放位置写不进去，请换一个位置后重试。')
      for (const item of todo) {
        if (item.fixStage === 'done') continue
        item.fixStage = 'failed'
        item.fixError = message
      }
      log(`审片修正没有成功：${errorText(error)}`, 'error')
    }
  } finally {
    if (tempDir !== '') await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
    const canceled = signal.aborted || cancelWrite
    if (canceled) {
      for (const out of made) await rm(out, { force: true }).catch(() => undefined)
      for (const item of todo) {
        item.fixStage = 'none'
        item.fixProgress = 0
        item.fixError = ''
        item.output = null
        item.after = null
        item.afterMissed = new Set()
      }
    }
    return canceled ? 'canceled' : 'done'
  }
}

async function fixOne(
  bridge: FfmpegBridge,
  log: FixTaskOptions['log'],
  item: ReviewItem,
  root: string,
  tempDir: string,
  reserved: Set<string>,
  signal: AbortSignal,
  report: (value: number) => void,
  index: number
): Promise<string> {
  if (item.media === null) throw new Error(FIX_FALLBACK)
  const fix = new ReviewFix(item.path, item.media, chosenIssues(item), {
    sourceCodec: item.probe?.videoCodec ?? null
  })
  const taken = (candidate: string): boolean =>
    existsSync(candidate) || reserved.has(candidate.toLowerCase())
  const plan = reviewOutputPath(item.path, root, taken)
  reserved.add(plan.toLowerCase())
  return runReviewFix({
    bridge,
    fix,
    outputPath: plan,
    tempDir,
    index,
    signal,
    onProgress: report,
    log: (message) => log(message, 'warn')
  })
}
