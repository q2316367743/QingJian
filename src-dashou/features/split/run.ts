import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type {
  ShotSensitivity,
  SplitClipResult,
  SplitFailedItem,
  SplitJob,
  SplitResult
} from '../../contracts/split.ts'
import { createUniqueFolder, pathKey } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { analyzeShotFrames } from '../shared/frameAnalysis.ts'
import { probeSplitMedia, splitSecondsLabel, type SplitMediaProbe } from './media.ts'
import { chooseSplitEncoder, renderSplitClip } from './render.ts'
import {
  createSplitRng,
  intervalSegments,
  parseFrameRate,
  randomDurations,
  randomSpeed,
  segmentBaseName,
  segmentDuration,
  segmentsFromDurations,
  shotSegments,
  splitFolderName,
  uniqueSegmentName,
  type Segment
} from './rules.ts'

export interface SplitBatchOptions {
  mode: 'duration' | 'shot'
  minSeconds: number
  maxSeconds: number
  sensitivity: ShotSensitivity
  randomSpeed: boolean
}

interface PreparedVideo {
  path: string
  name: string
  probe: SplitMediaProbe
  fps: number
  segments: Segment[]
}

export interface ExecuteSplitRunOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  job: SplitJob
  options: SplitBatchOptions
  videos: string[]
  exportRoot: string
  signal: AbortSignal
  onProgress: (progress: number, force: boolean) => void
}

function batchResult(
  folder: string,
  clips: SplitClipResult[],
  errors: SplitFailedItem[],
  notes: string[],
  cpuFallbackClips: number,
  canceled: boolean
): SplitResult {
  return {
    folder,
    folderName: folder === '' ? '' : basename(folder),
    clips: clips.map((clip) => ({ ...clip })),
    errors: errors.map((item) => ({ ...item })),
    notes: [...notes],
    cpuFallbackClips,
    canceled
  }
}

/** 执行一次分割：准备阶段探测/镜头检测并规划片段，再逐段编码；取消即停并清理本次产物。 */
export async function executeSplitRun(
  params: ExecuteSplitRunOptions
): Promise<{ result: SplitResult | null }> {
  const { ctx, bridge, job, options, videos, exportRoot, signal, onProgress } = params
  const work = join(ctx.paths.temp, `qingjian-split-run-${job.id}`)
  const rng = createSplitRng()
  const reserved = new Set<string>()
  const notes: string[] = []
  let createdFolder = ''
  let clips: SplitClipResult[] = []
  let errors: SplitFailedItem[] = []
  let cpuFallbackClips = 0
  let finalResult: SplitResult | null = null
  const setProgress = (value: number): void => {
    const safe = Math.min(0.99, Math.max(0, value))
    if (safe > job.progress) {
      job.progress = safe
      onProgress(safe, false)
    }
  }
  /** 阶段文案变更必须立即送达窗口，不受进度节流影响。 */
  const setStage = (message: string): void => {
    job.message = message
    onProgress(job.progress, true)
  }
  try {
    await mkdir(work, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    createdFolder = await createUniqueFolder(exportRoot, splitFolderName(options.mode, new Date()))
    const plans: PreparedVideo[] = []
    for (let index = 0; index < videos.length; index += 1) {
      if (signal.aborted) throw canceledError()
      const video = videos[index]!
      const name = basename(video)
      setProgress((index / videos.length) * 0.25)
      setStage(
        options.mode === 'shot'
          ? `正在检测镜头 ${index + 1}/${videos.length}：${name}`
          : `正在读取 ${index + 1}/${videos.length}：${name}`
      )
      let probe: SplitMediaProbe | null
      try {
        probe = await probeSplitMedia(bridge, video, signal)
      } catch (error) {
        if (error instanceof CanceledError || signal.aborted) throw canceledError()
        ctx.log(`分割读取失败（${name}）：${errorText(error)}`, 'warn')
        notes.push(`${name}：无法读取，已跳过`)
        continue
      }
      if (probe === null) {
        notes.push(`${name}：无法读取，已跳过`)
        continue
      }
      const container = probe.durationSeconds
      const picture = probe.videoDurationSeconds
      const seconds = picture > 0 && (container <= 0 || picture < container) ? picture : container
      if (!probe.hasVideo || seconds <= 0) {
        notes.push(`${name}：没有画面或读不到时长，已跳过`)
        continue
      }
      if (container - seconds > 1) {
        notes.push(
          `${name}：声音比画面长 ${splitSecondsLabel(container - seconds)}，只分到画面结束的地方`
        )
      }
      let segments: Segment[]
      if (options.mode === 'duration') {
        const durations = randomDurations(seconds, options.minSeconds, options.maxSeconds, rng)
        if (durations.length === 0) {
          notes.push(`${name}：只有 ${splitSecondsLabel(seconds)}，比最短时长还短，已跳过`)
          continue
        }
        segments = segmentsFromDurations(durations)
      } else {
        const baseProgress = (index / videos.length) * 0.25
        let scenes: number[] | null = null
        try {
          const analysis = await analyzeShotFrames({
            bridge,
            input: video,
            width: probe.width,
            height: probe.height,
            frameRate: probe.frameRate,
            duration: seconds,
            startOffset: probe.startOffset,
            sensitivity: options.sensitivity,
            workDir: work,
            signal,
            onProgress: (value) => {
              const safe = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
              setProgress(baseProgress + (safe / videos.length) * 0.25)
            }
          })
          scenes = analysis.sceneTimes
        } catch (error) {
          if (error instanceof CanceledError || signal.aborted) throw canceledError()
          ctx.log(`分割镜头检测失败（${name}）：${errorText(error)}`, 'warn')
        }
        if (scenes === null) {
          notes.push(`${name}：镜头检测失败，已跳过`)
          continue
        }
        const shots = shotSegments(scenes, seconds)
        segments = shots.length > 0 ? shots : intervalSegments(seconds)
        if (segments.length === 0) {
          notes.push(`${name}：只有 ${splitSecondsLabel(seconds)}，太短，已跳过`)
          continue
        }
        if (shots.length === 0) {
          notes.push(`${name}：没检测到镜头切换，已按固定间隔切成 ${segments.length} 段`)
        }
      }
      if (signal.aborted) throw canceledError()
      plans.push({ path: video, name, probe, fps: parseFrameRate(probe.frameRate), segments })
      setProgress(((index + 1) / videos.length) * 0.25)
    }
    if (signal.aborted) throw canceledError()
    const totalClips = plans.reduce((sum, plan) => sum + plan.segments.length, 0)
    if (totalClips === 0) {
      await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
      createdFolder = ''
      job.status = 'failed'
      job.progress = 1
      job.message = notes.length > 0 ? notes.slice(0, 3).join(' ') : '没有可分割的片段。'
      finalResult = batchResult('', clips, errors, notes, 0, false)
      return { result: finalResult }
    }
    setStage('正在准备编码…')
    const encoder = await chooseSplitEncoder(bridge, signal)
    if (signal.aborted) throw canceledError()
    let doneClips = 0
    for (const plan of plans) {
      const total = plan.segments.length
      for (let index = 0; index < total; index += 1) {
        if (signal.aborted) throw canceledError()
        const segment = plan.segments[index]!
        const base = segmentBaseName(plan.path, options.mode, index + 1)
        const fileName = uniqueSegmentName(base, (candidate) => {
          const target = join(createdFolder, candidate)
          return reserved.has(pathKey(target)) || existsSync(target)
        })
        const target = join(createdFolder, fileName)
        reserved.add(pathKey(target))
        const speed = randomSpeed(options.randomSpeed, rng)
        setStage(`正在生成 ${plan.name} 的第 ${index + 1}/${total} 段…`)
        const baseProgress = 0.25 + (doneClips / totalClips) * 0.74
        const spanProgress = 0.74 / totalClips
        try {
          const outcome = await renderSplitClip({
            bridge,
            input: plan.path,
            segment,
            output: target,
            encoder,
            speed,
            hasAudio: plan.probe.hasAudio,
            fps: plan.fps,
            startOffset: plan.probe.startOffset,
            durationSeconds: segmentDuration(segment) / speed,
            signal,
            onProgress: (value) => {
              const safe = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
              setProgress(baseProgress + safe * spanProgress)
            }
          })
          if (outcome.fallback) {
            cpuFallbackClips += 1
            ctx.log(`分割硬件编码失败，已改用 CPU（${fileName}）`, 'warn')
          }
          clips.push({
            name: fileName,
            output: target,
            source: plan.path,
            start: segment.start,
            end: segment.end,
            speed
          })
        } catch (error) {
          if (error instanceof CanceledError || signal.aborted) throw canceledError()
          const message = conclusionText(error, '这个片段没能生成，请重试。')
          errors.push({ name: `${plan.name} · 第 ${index + 1} 段`, message })
          ctx.log(
            `分割片段失败（${plan.name} 第 ${index + 1} 段）：${errorText(error)}`,
            'error'
          )
        }
        doneClips += 1
        setProgress(0.25 + (doneClips / totalClips) * 0.74)
      }
    }
    if (signal.aborted) throw canceledError()
    if (clips.length === 0) {
      await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
      createdFolder = ''
      job.status = 'failed'
      job.message =
        errors.length > 0
          ? '没有片段生成成功，请看失败原因。'
          : notes.length > 0
            ? notes.slice(0, 3).join(' ')
            : '没有生成片段。'
      finalResult = batchResult('', clips, errors, notes, 0, false)
    } else {
      job.status = 'done'
      job.message =
        errors.length > 0
          ? `已生成 ${clips.length} 个片段，有 ${errors.length} 段没成功。`
          : `已生成 ${clips.length} 个片段。`
      finalResult = batchResult(createdFolder, clips, errors, notes, cpuFallbackClips, false)
    }
    job.progress = 1
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) {
      for (const clip of clips) await rm(clip.output, { force: true }).catch(() => undefined)
      if (createdFolder !== '') {
        await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
        createdFolder = ''
      }
      clips = []
      errors = []
      cpuFallbackClips = 0
      job.status = 'canceled'
      job.message = '已取消，生成的文件已清理。'
      finalResult = batchResult('', clips, errors, notes, 0, true)
    } else {
      if (createdFolder !== '') {
        await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
        createdFolder = ''
      }
      job.status = 'failed'
      job.message = conclusionText(error, '分割没有成功，请稍后再试。')
      finalResult = null
      ctx.log(`分割任务失败：${errorText(error)}`, 'error')
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
  return { result: finalResult }
}
