import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { QuickJob, QuickResult } from '../../contracts/quick.ts'
import { fileExistsSync } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { chooseMixEncoder, renderMontageOutput } from '../mix/render.ts'
import {
  quickFileName,
  quickNameCandidate,
  quickResolution,
  quickSegmentsDuration,
  quickSegmentsToPieces,
  type QuickSegment,
  type QuickSource
} from './rules.ts'

const PROGRESS_END = 0.98
const MAX_NAME_TRIES = 1000

export interface ExecuteQuickRunOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  job: QuickJob
  source: QuickSource
  segments: readonly QuickSegment[]
  exportRoot: string
  ffmpegVersion: string
  signal: AbortSignal
  onProgress: (progress: number, force: boolean) => void
}

function pickOutputName(exportRoot: string, base: string): string {
  for (let index = 0; index <= MAX_NAME_TRIES; index += 1) {
    const name = quickNameCandidate(base, index)
    if (!fileExistsSync(join(exportRoot, name))) return name
  }
  throw new Error('同名文件太多，请换一个保存位置再试。')
}

/** 把保留下来的片段按原顺序拼成 mp4；取消即停并清理已生成的文件。 */
export async function executeQuickRun(
  params: ExecuteQuickRunOptions
): Promise<{ result: QuickResult | null }> {
  const { ctx, bridge, job, source, segments, exportRoot, signal, onProgress } = params
  const work = join(ctx.paths.temp, `qingjian-quick-run-${job.id}`)
  const setProgress = (value: number): void => {
    const safe = Math.min(PROGRESS_END, Math.max(0, value))
    if (safe > job.progress) {
      job.progress = safe
      onProgress(safe, false)
    }
  }
  const setStage = (message: string): void => {
    job.message = message
    onProgress(job.progress, true)
  }
  let output = ''
  let name = ''

  try {
    await mkdir(work, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    if (signal.aborted) throw canceledError()
    const totalSeconds = quickSegmentsDuration(segments)
    name = pickOutputName(exportRoot, quickFileName(new Date()))
    output = join(exportRoot, name)
    setStage('正在准备导出…')
    const encoder = await chooseMixEncoder(bridge, signal)
    if (signal.aborted) throw canceledError()
    const [width, height] = quickResolution(source)
    const pieces = quickSegmentsToPieces(source.path, source, segments)
    setStage('正在导出视频…')
    const outcome = await renderMontageOutput({
      bridge,
      workDir: work,
      tag: job.id,
      pieces,
      output,
      width,
      height,
      encoder,
      mute: false,
      blurFill: true,
      ffmpegVersion: params.ffmpegVersion,
      signal,
      onProgress: (percent) => {
        const safe = Number.isFinite(percent) ? Math.min(1, Math.max(0, percent)) : 0
        setProgress(safe * PROGRESS_END)
      },
      failureMessage: '快剪导出没有成功，请稍后再试。',
      tooComplexMessage: '保留的片段太多，可以少切几刀再试。'
    })
    if (signal.aborted) throw canceledError()
    if (outcome.fallback) {
      ctx.log(`快剪导出硬件编码失败，已改用 CPU（${name}）`, 'warn')
    }
    job.status = 'done'
    job.message = '已导出快剪视频。'
    job.progress = 1
    return {
      result: {
        output,
        name,
        folder: exportRoot,
        folderName: basename(exportRoot),
        durationSeconds: totalSeconds,
        segmentCount: segments.length,
        removedSeconds: Math.max(0, source.duration - totalSeconds),
        cpuFallback: outcome.fallback
      }
    }
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) {
      if (output !== '') await rm(output, { force: true }).catch(() => undefined)
      job.status = 'canceled'
      job.message = '已取消，生成的文件已清理。'
      return { result: null }
    }
    if (output !== '') await rm(output, { force: true }).catch(() => undefined)
    job.status = 'failed'
    job.message = conclusionText(error, '快剪导出没有成功，请稍后再试。')
    ctx.log(`快剪任务失败：${errorText(error)}`, 'error')
    return { result: null }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}
