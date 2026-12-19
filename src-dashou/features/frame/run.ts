import { rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { FrameMode, FrameResult, FrameResultError, FrameResultOutput } from '../../contracts/frame.ts'
import type { PhoneModel } from '../../contracts/frame-phone.ts'
import { createUniqueFolder, removeIfEmpty, writeOutput } from '../../lib/fsUtil.ts'
import { canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { frameCollageDuration, frameVideoEnd, probeFrameVideo, type FrameProbe } from './probe.ts'
import { FrameMaskCache, FrameProber, requirePhoneFrame } from './prepare.ts'
import { framedVideoArgs, type HdrTransfer, type TransparentEncoding } from './rules.ts'
import {
  framedBatchFolder,
  framedOutputName,
  videoCollageArgs,
  videoCollageLayout,
  videoCollageName
} from './rules-collage.ts'
import { runImageStage } from './run-images.ts'
import { batchResultFolder, isCanceled, makeInvoke, OutputPlanner } from './run-util.ts'

export interface FrameRunOptions {
  dataDir: string
  bridge: FfmpegBridge
  images: string[]
  videos: string[]
  model: PhoneModel
  mode: FrameMode
  compress: boolean
  skipped: number
  exportRoot: string
  now: Date
  workDir: string
  prober: FrameProber
  log: (message: string) => void
  signal: AbortSignal
  onProgress: (progress: number, message: string) => void
}

/** 执行一次加壳任务：图片与视频依次处理，失败项收集为中文结论，取消时清理本次已写出的成品与空目录。 */
export async function runFrameBatch(options: FrameRunOptions): Promise<FrameResult> {
  const {
    dataDir,
    bridge,
    images,
    videos,
    model,
    mode,
    compress,
    exportRoot,
    now,
    workDir,
    prober,
    log,
    signal
  } = options
  const notes: string[] = []
  const errors: FrameResultError[] = []
  const outputs: FrameResultOutput[] = []
  const createdOutputs: string[] = []
  const createdFolders: string[] = []
  if (options.skipped > 0) notes.push(`有 ${options.skipped} 个文件不支持或读不了，已跳过。`)
  const planner = new OutputPlanner()
  const masks = new FrameMaskCache(bridge, join(workDir, 'masks'))
  const baseModel = model.orientedFor(null, null)
  const imageWeight =
    images.length === 0 ? 0 : images.length === 1 ? 1 : mode === 'collage' ? 3 : images.length
  const videoWeight =
    videos.length === 0 ? 0 : mode === 'collage' ? 2 : Math.max(1, videos.length)
  const totalWeight = imageWeight + videoWeight
  let weightDone = 0
  const emitWithin = (weight: number, within: number, message: string): void => {
    const ratio =
      totalWeight > 0
        ? (weightDone + Math.max(0, Math.min(1, within)) * weight) / totalWeight
        : 0
    options.onProgress(Math.max(0, Math.min(0.98, ratio)), message)
  }
  const invoke = makeInvoke(bridge, signal)

  const processVideoCollage = async (
    probeMap: Map<string, FrameProbe>,
    bad: string[],
    encoding: TransparentEncoding,
    sdrFor: (input: string) => HdrTransfer | null
  ): Promise<void> => {
    if (videos.length < 2 || videos.length > 4) {
      throw new Error(`视频拼贴功能支持 2–4 个视频，当前选了 ${videos.length} 个。`)
    }
    if (bad.length > 0) {
      const preview = bad.slice(0, 3).join('、')
      throw new Error(
        `这些视频读不了或没有画面：${preview}${bad.length > 3 ? ` 等 ${bad.length} 个` : ''}。`
      )
    }
    const probes = videos.map((input) => probeMap.get(input)!)
    const aspects = probes.map((probe) => {
      const width = probe.displayWidth ?? 16
      const height = probe.displayHeight ?? 9
      const aspect = height > 0 ? width / height : 16 / 9
      return Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9
    })
    const tiles = videoCollageLayout(aspects, baseModel)
    const duration = frameCollageDuration(probes)
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('读不出视频时长，无法拼贴。')
    }
    const rates = probes
      .map((probe) => probe.frameRate ?? 30)
      .filter((rate) => Number.isFinite(rate) && rate > 0 && rate <= 120)
    const fps = rates.length > 0 ? Math.max(...rates) : 30
    const frame = await requirePhoneFrame(baseModel, dataDir)
    const maskPaths: string[] = []
    emitWithin(videoWeight, 0.15, '正在准备视频拼贴…')
    for (const tile of tiles) {
      maskPaths.push(await masks.get(tile.width, tile.height, baseModel.cornerRadius, signal))
    }
    const finalPath = planner.plan(join(exportRoot, videoCollageName(now)))
    emitWithin(videoWeight, 0.25, '正在拼合视频…')
    await writeOutput(
      finalPath,
      async (temp) => {
        const args = videoCollageArgs({
          videos,
          masks: maskPaths,
          tiles,
          frame,
          model: baseModel,
          durationSeconds: duration,
          fps,
          output: temp,
          encoding,
          toSdr: videos.map(sdrFor)
        })
        const result = await invoke(args, {
          durationSeconds: duration,
          timeoutMs: 20 * 60_000,
          maxLogBytes: 128 * 1024,
          onProgress: (percent) =>
            emitWithin(videoWeight, 0.25 + 0.75 * percent, '正在拼合视频…')
        })
        if (result.code !== 0) {
          log(`视频拼贴失败：${result.logs.slice(-1500)}`)
          throw new Error('视频拼贴没有成功，请再试一次。')
        }
      },
      signal
    )
    createdOutputs.push(finalPath)
    outputs.push({ name: basename(finalPath), path: finalPath, kind: 'video' })
    emitWithin(videoWeight, 1, '')
  }

  const processVideoBatch = async (
    probeMap: Map<string, FrameProbe>,
    bad: string[],
    encoding: TransparentEncoding,
    sdrFor: (input: string) => HdrTransfer | null
  ): Promise<void> => {
    const usable = videos.filter((input) => probeMap.has(input))
    if (usable.length === 0) throw new Error('视频都读不了或没有画面。')
    if (bad.length > 0) {
      const preview = bad.slice(0, 3).join('、')
      notes.push(
        `${preview}${bad.length > 3 ? ` 等 ${bad.length} 个` : ''}读不了或没有画面，已跳过`
      )
    }
    const single = videos.length === 1
    let folder = exportRoot
    if (!single) {
      folder = await createUniqueFolder(exportRoot, framedBatchFolder(now, { video: true }))
      createdFolders.push(folder)
    }
    let made = 0
    for (let index = 0; index < usable.length; index += 1) {
      const input = usable[index]!
      const name = basename(input)
      const probe = probeMap.get(input)!
      emitWithin(videoWeight, (index + 0.05) / usable.length, `正在给 ${name} 加壳…`)
      try {
        const frameModel = baseModel.orientedFor(probe.displayWidth, probe.displayHeight)
        const frame = await requirePhoneFrame(frameModel, dataDir)
        const mask = await masks.get(
          frameModel.screenWidth,
          frameModel.screenHeight,
          frameModel.cornerRadius,
          signal
        )
        const finalPath = planner.plan(join(folder, framedOutputName(input, now, { video: true })))
        const end = frameVideoEnd(probe)
        const durationSeconds = probe.videoDuration ?? probe.duration ?? undefined
        const onProgress = (percent: number): void => {
          emitWithin(
            videoWeight,
            (index + 0.05 + 0.9 * percent) / usable.length,
            `正在给 ${name} 加壳…`
          )
        }
        await writeOutput(
          finalPath,
          async (temp) => {
            const args = (copyAudio: boolean): string[] =>
              framedVideoArgs({
                input,
                mask,
                frame,
                output: temp,
                model: frameModel,
                copyAudio,
                videoEnd: end,
                encoding,
                toSdr: sdrFor(input)
              })
            const first = await invoke(args(true), {
              durationSeconds,
              timeoutMs: 20 * 60_000,
              maxLogBytes: 128 * 1024,
              onProgress
            })
            if (first.code !== 0) {
              log(`视频原声音轨直接复制失败，改用 AAC 重试（${name}）：${first.logs.slice(-1200)}`)
              const second = await invoke(args(false), {
                durationSeconds,
                timeoutMs: 20 * 60_000,
                maxLogBytes: 128 * 1024,
                onProgress
              })
              if (second.code !== 0) {
                log(`视频加壳失败（${name}）：${second.logs.slice(-1500)}`)
                throw new Error('这个视频没能加上壳，请稍后再试。')
              }
            }
          },
          signal
        )
        createdOutputs.push(finalPath)
        outputs.push({ name: basename(finalPath), path: finalPath, kind: 'video' })
        made += 1
      } catch (error) {
        if (isCanceled(error, signal)) throw error
        errors.push({ name, message: conclusionText(error, '这个视频没能加上壳，请稍后再试。') })
        log(`视频加壳失败（${name}）：${errorText(error)}`)
      }
      emitWithin(videoWeight, (index + 1) / usable.length, '')
    }
    if (made === 0 && !single) await removeIfEmpty(folder)
  }

  const processVideos = async (): Promise<void> => {
    const probeMap = new Map<string, FrameProbe>()
    const bad: string[] = []
    emitWithin(videoWeight, 0.02, '正在读取视频信息…')
    for (const input of videos) {
      if (signal.aborted) throw canceledError()
      try {
        const probed = await probeFrameVideo(bridge, input, signal)
        if (probed !== null && probed.hasVideo) probeMap.set(input, probed)
        else bad.push(input)
      } catch (error) {
        if (isCanceled(error, signal)) throw error
        log(`读取视频信息失败（${basename(input)}）：${errorText(error)}`)
        bad.push(input)
      }
    }
    emitWithin(videoWeight, 0.05, '正在准备…')
    const encoding = await prober.transparentEncoding(signal)
    const sdrUsable = await prober.toSdrUsable(signal)
    const sdrFor = (input: string): HdrTransfer | null =>
      sdrUsable ? (probeMap.get(input)?.colorTransfer ?? null) : null
    if (mode === 'collage') {
      await processVideoCollage(probeMap, bad, encoding, sdrFor)
    } else {
      await processVideoBatch(probeMap, bad, encoding, sdrFor)
    }
  }

  try {
    if (images.length > 0) {
      try {
        await runImageStage({
          dataDir,
          bridge,
          images,
          model,
          mode,
          compress,
          exportRoot,
          now,
          workDir,
          masks,
          planner,
          invoke,
          weight: imageWeight,
          emitWithin,
          baseModel,
          outputs,
          errors,
          createdOutputs,
          createdFolders,
          notes,
          signal,
          log
        })
        weightDone += imageWeight
      } catch (error) {
        if (isCanceled(error, signal)) throw error
        const stageName =
          images.length === 1 ? basename(images[0]!) : mode === 'collage' ? '图片拼贴' : '图片'
        errors.push({
          name: stageName,
          message: conclusionText(error, '图片没能加上壳，请稍后再试。')
        })
        log(`图片处理失败：${errorText(error)}`)
        weightDone += imageWeight
      }
    }
    if (videos.length > 0) {
      try {
        await processVideos()
        weightDone += videoWeight
      } catch (error) {
        if (isCanceled(error, signal)) throw error
        const stageName =
          mode === 'collage' ? '视频拼贴' : videos.length === 1 ? basename(videos[0]!) : '视频'
        errors.push({
          name: stageName,
          message: conclusionText(error, '视频没能加上壳，请稍后再试。')
        })
        log(`视频处理失败：${errorText(error)}`)
        weightDone += videoWeight
      }
    }
    if (signal.aborted) throw canceledError()
    const folder = batchResultFolder(outputs, createdFolders)
    return {
      folder,
      folderName: folder === '' ? '' : basename(folder),
      outputs,
      errors,
      notes,
      single: outputs.length === 1
    }
  } catch (error) {
    if (isCanceled(error, signal)) {
      for (const path of createdOutputs) {
        await rm(path, { force: true }).catch(() => undefined)
      }
      for (const folder of createdFolders) {
        await removeIfEmpty(folder).catch(() => undefined)
      }
      throw error instanceof Error && error.name === 'CanceledError' ? error : canceledError()
    }
    throw error
  }
}
