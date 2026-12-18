import { mkdir, readdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { MixJob, MixOptions, MixResult } from '../../contracts/mix.ts'
import {
  MONTAGE_MAX_PIECES_PER_OUTPUT,
  montageFileName,
  montageFolderName
} from '../../contracts/mix.ts'
import { createUniqueFolder, pathKey } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { streamFrames } from '../shared/frameStream.ts'
import { ShotDetector, shotDetectFps, shotFrameSize } from '../shared/shotDetector.ts'
import { probeSplitMedia } from '../split/media.ts'
import { naturalCompare } from '../split/rules.ts'
import { chooseMixEncoder, renderMontageOutput } from './render.ts'
import {
  montageResolution,
  planMontage,
  selectMontageFiles,
  splitMontageOutputs,
  type MontageClip,
  type MontagePiece
} from './rules.ts'
import {
  createMontageSource,
  planSmartMontage,
  shotsFromCuts,
  usableRanges,
  WasteDetector,
  type MixRange
} from './rules-smart.ts'

/** 单个素材的镜头分析与废片检测结果，按素材路径缓存。 */
export interface MixAnalysis {
  cuts: number[]
  waste: MixRange[]
}

export interface MixScanResult {
  clips: MontageClip[]
  notice: string
}

function secondsOfProbe(probe: {
  durationSeconds: number
  videoDurationSeconds: number
}): number {
  if (probe.videoDurationSeconds > 0) return probe.videoDurationSeconds
  return probe.durationSeconds
}

/** 列出素材目录和一级子目录（跳过 . 开头项），筛选视频、依次探测时长与画面信息。 */
export async function scanMixSource(options: {
  ctx: PluginContext
  bridge: FfmpegBridge
  root: string
  signal: AbortSignal
  onProgress: (done: number, total: number) => void
}): Promise<MixScanResult> {
  const { ctx, bridge, root, signal, onProgress } = options
  if (signal.aborted) throw canceledError()
  let rootEntries
  try {
    rootEntries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    ctx.log(`读取素材目录失败：${errorText(error)}`, 'error')
    throw new Error('素材目录读取失败，请重新选择。')
  }
  const relatives: string[] = []
  const failedDirs: string[] = []
  for (const entry of rootEntries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isFile()) {
      relatives.push(entry.name)
    } else if (entry.isDirectory()) {
      let children
      try {
        children = await readdir(join(root, entry.name), { withFileTypes: true })
      } catch (error) {
        ctx.log(`读取子目录失败（${entry.name}）：${errorText(error)}`, 'warn')
        failedDirs.push(entry.name)
        continue
      }
      for (const child of children) {
        if (child.name.startsWith('.') || !child.isFile()) continue
        relatives.push(`${entry.name}/${child.name}`)
      }
    }
  }
  const picked = selectMontageFiles(relatives)
  const total = picked.length
  onProgress(0, total)
  const clips: MontageClip[] = []
  let unreadable = 0
  for (let index = 0; index < picked.length; index += 1) {
    if (signal.aborted) throw canceledError()
    const relative = picked[index]!
    const full = join(root, ...relative.split('/'))
    try {
      const probe = await probeSplitMedia(bridge, full, signal)
      const seconds = probe === null ? 0 : secondsOfProbe(probe)
      if (probe === null || !probe.hasVideo || seconds <= 0) {
        unreadable += 1
      } else {
        clips.push({
          path: full,
          relativePath: relative,
          duration: seconds,
          width: probe.displayWidth > 0 ? probe.displayWidth : undefined,
          height: probe.displayHeight > 0 ? probe.displayHeight : undefined,
          hasAudio: probe.hasAudio,
          startOffset: probe.startOffset,
          frameRate: probe.frameRate
        })
      }
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) throw canceledError()
      ctx.log(`读取素材失败（${relative}）：${errorText(error)}`, 'warn')
      unreadable += 1
    }
    onProgress(index + 1, total)
  }
  clips.sort((a, b) => naturalCompare(a.relativePath, b.relativePath))
  const parts: string[] = []
  if (unreadable > 0) parts.push(`有 ${unreadable} 个视频读不出来，已跳过。`)
  if (failedDirs.length > 0) parts.push(`有 ${failedDirs.length} 个子文件夹打不开，已跳过。`)
  let notice = parts.join(' ')
  if (clips.length === 0) {
    notice =
      total > 0
        ? `${total} 个视频都读不出来，已跳过。`
        : failedDirs.length > 0
          ? '子文件夹打不开，没有找到视频。'
          : '素材目录及一级子目录里没有找到视频文件。'
  }
  return { clips, notice }
}

const ANALYSIS_END = 0.25
const ENCODE_END = 0.98

export interface ExecuteMixRunOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  job: MixJob
  clips: readonly MontageClip[]
  exportRoot: string
  targetSeconds: number
  options: MixOptions
  analysis: Map<string, MixAnalysis>
  ffmpegVersion: string
  signal: AbortSignal
  onProgress: (progress: number, force: boolean) => void
}

function resultOf(
  folder: string,
  outputs: MixResult['outputs'],
  errors: MixResult['errors'],
  canceled: boolean,
  options: MixOptions,
  sourceCount: number,
  skippedSeconds: number,
  cpuFallbackClips: number
): MixResult {
  return {
    folder,
    folderName: folder === '' ? '' : basename(folder),
    outputs: outputs.map((item) => ({ ...item })),
    failed: errors.length,
    errors: errors.map((item) => ({ ...item })),
    canceled,
    mode: options.mode,
    sourceCount,
    skippedSeconds,
    cpuFallbackClips
  }
}

async function analyzeClip(
  params: ExecuteMixRunOptions,
  clip: MontageClip,
  workDir: string,
  onProgress: (percent: number) => void
): Promise<void> {
  const { bridge, analysis, signal, ctx } = params
  try {
    const probe = await probeSplitMedia(bridge, clip.path, signal)
    if (signal.aborted) throw canceledError()
    if (probe === null || !probe.hasVideo) {
      analysis.set(clip.path, { cuts: [], waste: [] })
      onProgress(1)
      return
    }
    const width = probe.displayWidth > 0 ? probe.displayWidth : (clip.width ?? 0)
    const height = probe.displayHeight > 0 ? probe.displayHeight : (clip.height ?? 0)
    const [fw, fh] = shotFrameSize(width, height)
    const fps = shotDetectFps(probe.frameRate)
    const shots = new ShotDetector({ width: fw, height: fh, fps })
    const waste = new WasteDetector({ width: fw, height: fh, fps })
    await streamFrames({
      bridge,
      input: clip.path,
      width: fw,
      height: fh,
      fps,
      frameBytes: fw * fh * 3,
      duration: clip.duration,
      startOffset: clip.startOffset,
      workDir,
      signal,
      onFrame: (frame) => {
        shots.addFrame(frame)
        waste.addFrame(frame)
      },
      onProgress
    })
    if (signal.aborted) throw canceledError()
    analysis.set(clip.path, { cuts: shots.finish(), waste: waste.finish() })
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) throw canceledError()
    ctx.log(`镜头分析失败（${clip.relativePath}）：${errorText(error)}`, 'warn')
    analysis.set(clip.path, { cuts: [], waste: [] })
    onProgress(1)
  }
}

function skippedWasteSeconds(
  clips: readonly MontageClip[],
  analysis: Map<string, MixAnalysis>
): number {
  let total = 0
  for (const clip of clips) {
    const waste = analysis.get(clip.path)?.waste ?? []
    for (const range of waste) {
      const start = Math.max(range.start, 0)
      const end = Math.min(range.end, clip.duration)
      if (end > start) total += end - start
    }
  }
  return total
}

/** 执行一次混剪：穿插时先分析镜头与废片，再规划片段并逐条串行编码；取消即停并清理本次产物。 */
export async function executeMixRun(
  params: ExecuteMixRunOptions
): Promise<{ result: MixResult | null }> {
  const { ctx, bridge, job, clips, exportRoot, targetSeconds, options, analysis, signal, onProgress } =
    params
  const work = join(ctx.paths.temp, `qingjian-mix-run-${job.id}`)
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
  let createdFolder = ''
  const outputs: MixResult['outputs'] = []
  const usedSources = new Set<string>()
  const errors: MixResult['errors'] = []
  let cpuFallbackClips = 0

  try {
    await mkdir(work, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    if (signal.aborted) throw canceledError()
    let plan: MontagePiece[][]
    let skippedSeconds = 0
    if (options.mode === 'smart') {
      job.phase = 'analyze'
      const total = clips.length
      for (let index = 0; index < total; index += 1) {
        if (signal.aborted) throw canceledError()
        const clip = clips[index]!
        if (!analysis.has(clip.path)) {
          setStage(`正在分析镜头 ${index + 1}/${total}…`)
          const base = (index / total) * ANALYSIS_END
          const span = ANALYSIS_END / total
          await analyzeClip(params, clip, work, (percent) => {
            const safe = Number.isFinite(percent) ? Math.min(1, Math.max(0, percent)) : 0
            setProgress(base + safe * span)
          })
        }
        setProgress(((index + 1) / total) * ANALYSIS_END)
      }
      if (signal.aborted) throw canceledError()
      const sources = clips.map((clip) => {
        const result = analysis.get(clip.path) ?? { cuts: [], waste: [] }
        const waste = options.skipWaste ? result.waste : []
        return createMontageSource(
          clip,
          usableRanges({
            duration: clip.duration,
            shots: shotsFromCuts(result.cuts, clip.duration),
            waste
          })
        )
      })
      skippedSeconds = options.skipWaste ? skippedWasteSeconds(clips, analysis) : 0
      plan = planSmartMontage(sources, targetSeconds, { pace: options.pace })
      if (plan.length === 0) {
        throw new Error(
          skippedSeconds > 0
            ? '去掉黑场和定格画面后，剩下的画面不够合成一条。可以把单个成片时长改短，或在合成参数里关掉“跳过废片段”。'
            : '能用的画面不够合成一条。把单个成片时长改短，或在合成参数里把节奏调快再试。'
        )
      }
    } else {
      job.phase = 'encode'
      plan = planMontage(clips, targetSeconds, { order: options.order })
      if (plan.length === 0) throw new Error('视频总时长不足。')
    }
    if (signal.aborted) throw canceledError()
    const groups = splitMontageOutputs(plan, MONTAGE_MAX_PIECES_PER_OUTPUT)
    job.phase = 'encode'
    setStage('正在准备生成…')
    const encoder = await chooseMixEncoder(bridge, signal)
    if (signal.aborted) throw canceledError()
    const [width, height] = montageResolution(clips)
    createdFolder = await createUniqueFolder(exportRoot, montageFolderName(new Date()))
    const mute = options.mute === true
    const blurFill = options.fill === 'blur'
    const total = groups.length
    for (let index = 0; index < total; index += 1) {
      if (signal.aborted) throw canceledError()
      const pieces = groups[index]!
      const name = montageFileName(index + 1)
      const output = join(createdFolder, name)
      setStage(`正在生成第 ${index + 1}/${total} 条成片…`)
      const base = ANALYSIS_END + (index / total) * (ENCODE_END - ANALYSIS_END)
      const span = (ENCODE_END - ANALYSIS_END) / total
      try {
        const outcome = await renderMontageOutput({
          bridge,
          workDir: work,
          tag: `${job.id}-${index + 1}`,
          pieces,
          output,
          width,
          height,
          encoder,
          mute,
          blurFill,
          ffmpegVersion: params.ffmpegVersion,
          signal,
          onProgress: (percent) => {
            const safe = Number.isFinite(percent) ? Math.min(1, Math.max(0, percent)) : 0
            setProgress(base + safe * span)
          }
        })
        if (outcome.fallback) {
          cpuFallbackClips += 1
          ctx.log(`混剪硬件编码失败，已改用 CPU（${name}）`, 'warn')
        }
        outputs.push({ name, output })
        for (const piece of pieces) usedSources.add(pathKey(piece.input))
      } catch (error) {
        if (error instanceof CanceledError || signal.aborted) throw canceledError()
        const message = conclusionText(error, '这一条成片没能生成，请稍后再试。')
        errors.push({ name: `第 ${index + 1} 条`, message })
        ctx.log(`混剪成片失败（第 ${index + 1} 条）：${errorText(error)}`, 'error')
      }
      setProgress(ANALYSIS_END + ((index + 1) / total) * (ENCODE_END - ANALYSIS_END))
    }
    if (signal.aborted) throw canceledError()
    if (outputs.length === 0) {
      await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
      createdFolder = ''
      job.status = 'failed'
      job.phase = ''
      job.message = '成片都没有生成成功，请看失败原因。'
      job.progress = 1
      return {
        result: resultOf('', [], errors, false, options, 0, skippedSeconds, cpuFallbackClips)
      }
    }
    job.status = 'done'
    job.phase = ''
    job.message =
      errors.length > 0
        ? `已生成 ${outputs.length} 条成片，有 ${errors.length} 条没成功。`
        : `已生成 ${outputs.length} 条成片。`
    job.progress = 1
    return {
      result: resultOf(
        createdFolder,
        outputs,
        errors,
        false,
        options,
        usedSources.size,
        skippedSeconds,
        cpuFallbackClips
      )
    }
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) {
      for (const item of outputs) await rm(item.output, { force: true }).catch(() => undefined)
      if (createdFolder !== '') {
        await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
        createdFolder = ''
      }
      job.status = 'canceled'
      job.message = '已取消，生成的文件已清理。'
      job.phase = ''
      return {
        result: resultOf('', [], [], true, options, 0, 0, 0)
      }
    }
    if (createdFolder !== '') {
      await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
      createdFolder = ''
    }
    job.status = 'failed'
    job.phase = ''
    job.message = conclusionText(error, '混剪没有成功，请稍后再试。')
    ctx.log(`混剪任务失败：${errorText(error)}`, 'error')
    return { result: null }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}
