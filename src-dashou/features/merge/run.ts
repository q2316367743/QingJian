import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { MergeJob, MergeResult } from '../../contracts/merge.ts'
import { fileExistsSync } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { chooseMixEncoder, renderMontageOutput } from '../mix/render.ts'
import {
  mergeClipsToPieces,
  mergeFileName,
  mergeNameCandidate,
  mergeResolution,
  type MergeClip
} from './rules.ts'

const PROGRESS_END = 0.98
const MAX_NAME_TRIES = 1000

export interface ExecuteMergeRunOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  job: MergeJob
  clips: readonly MergeClip[]
  exportRoot: string
  ffmpegVersion: string
  signal: AbortSignal
  onProgress: (progress: number, force: boolean) => void
}

function pickOutputName(exportRoot: string, base: string): string {
  for (let index = 0; index <= MAX_NAME_TRIES; index += 1) {
    const name = mergeNameCandidate(base, index)
    if (!fileExistsSync(join(exportRoot, name))) return name
  }
  throw new Error('同名文件太多，请换一个保存位置再试。')
}

/** 按用户顺序把多个视频首尾相接拼成一个 mp4；取消即停并清理已生成的文件。 */
export async function executeMergeRun(
  params: ExecuteMergeRunOptions
): Promise<{ result: MergeResult | null }> {
  const { ctx, bridge, job, clips, exportRoot, signal, onProgress } = params
  const work = join(ctx.paths.temp, `qingjian-merge-run-${job.id}`)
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
    const totalSeconds = clips.reduce((sum, clip) => sum + clip.duration, 0)
    name = pickOutputName(exportRoot, mergeFileName(new Date()))
    output = join(exportRoot, name)
    setStage('正在准备合并…')
    const encoder = await chooseMixEncoder(bridge, signal)
    if (signal.aborted) throw canceledError()
    const [width, height] = mergeResolution(clips)
    const pieces = mergeClipsToPieces(clips)
    setStage('正在合并视频…')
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
      failureMessage: '合并没有成功，请稍后再试。',
      tooComplexMessage: '一次合并的视频太多，可以分几次试试。'
    })
    if (signal.aborted) throw canceledError()
    if (outcome.fallback) {
      ctx.log(`合并硬件编码失败，已改用 CPU（${name}）`, 'warn')
    }
    job.status = 'done'
    job.message = `已把 ${clips.length} 个视频合并成一个视频。`
    job.progress = 1
    return {
      result: {
        output,
        name,
        folder: exportRoot,
        folderName: basename(exportRoot),
        durationSeconds: totalSeconds,
        clipCount: clips.length,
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
    job.message = conclusionText(error, '合并没有成功，请稍后再试。')
    ctx.log(`合并任务失败：${errorText(error)}`, 'error')
    return { result: null }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}
