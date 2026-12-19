import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, rename, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type {
  FrameMode,
  FrameResultError,
  FrameResultOutput
} from '../../contracts/frame.ts'
import type { PhoneModel } from '../../contracts/frame-phone.ts'
import { createUniqueFolder, removeIfEmpty, writeOutput } from '../../lib/fsUtil.ts'
import { canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { probeConvertMedia } from '../convert/probe.ts'
import { FrameMaskCache, requirePhoneFrame } from './prepare.ts'
import { framedImageArgs } from './rules.ts'
import {
  collageShrink,
  framedBatchFolder,
  framedImageShrink,
  framedOutputName,
  imageCollageArgs,
  imageCollageLayout,
  imageCollageName,
  kCollageCompressPixels,
  kCollageMaxPixels,
  kCollageTargetBytes,
  kFramedImageTargetBytes,
  scalePngArgs
} from './rules-collage.ts'
import { isCanceled, type Invoke, type OutputPlanner } from './run-util.ts'

export interface ImageStageContext {
  dataDir: string
  bridge: FfmpegBridge
  images: string[]
  model: PhoneModel
  mode: FrameMode
  compress: boolean
  exportRoot: string
  now: Date
  workDir: string
  masks: FrameMaskCache
  planner: OutputPlanner
  invoke: Invoke
  weight: number
  emitWithin: (weight: number, within: number, message: string) => void
  baseModel: PhoneModel
  outputs: FrameResultOutput[]
  errors: FrameResultError[]
  createdOutputs: string[]
  createdFolders: string[]
  notes: string[]
  signal: AbortSignal
  log: (message: string) => void
}

/** 图片阶段：单张、批量文件夹或图片拼贴，失败按张收集结论，取消继续向上抛。 */
export async function runImageStage(ctx: ImageStageContext): Promise<void> {
  const {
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
  } = ctx

  const orientImage = async (input: string): Promise<PhoneModel> => {
    try {
      const probe = await probeConvertMedia(bridge, input, signal)
      if (signal.aborted) throw canceledError()
      if (probe !== null && probe.displayWidth !== null && probe.displayHeight !== null) {
        return model.orientedFor(probe.displayWidth, probe.displayHeight)
      }
    } catch (error) {
      if (isCanceled(error, signal)) throw error
      log(`读取图片方向失败（${basename(input)}）：${errorText(error)}`)
    }
    return baseModel
  }

  const renderFramedImage = async (
    input: string,
    frameModel: PhoneModel,
    output: string
  ): Promise<void> => {
    const frame = await requirePhoneFrame(frameModel, dataDir)
    const mask = await masks.get(
      frameModel.screenWidth,
      frameModel.screenHeight,
      frameModel.cornerRadius,
      signal
    )
    const result = await invoke(
      framedImageArgs({ input, mask, frame, output, model: frameModel }),
      { timeoutMs: 5 * 60_000, maxLogBytes: 64 * 1024 }
    )
    if (result.code !== 0) {
      log(`图片加壳失败（${basename(input)}）：${result.logs.slice(-1200)}`)
      throw new Error('这张图片没能加上壳，请稍后再试。')
    }
  }

  const shrinkFramedImage = async (tempPath: string): Promise<void> => {
    let size = (await stat(tempPath)).size
    let firstPass = true
    for (let i = 0; i < 8 && size >= kFramedImageTargetBytes; i += 1) {
      const scale = framedImageShrink(size, { firstPass })
      firstPass = false
      const next = join(workDir, `shrink-${randomUUID()}.png`)
      const result = await invoke(
        scalePngArgs({ input: tempPath, output: next, scale }),
        { timeoutMs: 5 * 60_000, maxLogBytes: 32 * 1024 }
      )
      if (result.code !== 0) {
        log(`图片缩小失败：${result.logs.slice(-1200)}`)
        throw new Error('图片太大，压缩没有成功，请再试一次。')
      }
      const nextInfo = await stat(next).catch(() => null)
      if (nextInfo === null || nextInfo.size <= 0) {
        throw new Error('图片太大，压缩没有成功，请再试一次。')
      }
      await rm(tempPath, { force: true })
      await rename(next, tempPath)
      size = nextInfo.size
    }
  }

  const publishImage = async (
    input: string,
    frameModel: PhoneModel,
    finalPath: string
  ): Promise<void> => {
    await writeOutput(
      finalPath,
      async (temp) => {
        await renderFramedImage(input, frameModel, temp)
        await shrinkFramedImage(temp)
      },
      signal
    )
    createdOutputs.push(finalPath)
    outputs.push({ name: basename(finalPath), path: finalPath, kind: 'image' })
  }

  if (images.length === 1) {
    const input = images[0]!
    emitWithin(imageWeight, 0.05, '正在给图片加壳…')
    const frameModel = await orientImage(input)
    const finalPath = planner.plan(join(exportRoot, framedOutputName(input, now, { video: false })))
    await publishImage(input, frameModel, finalPath)
    emitWithin(imageWeight, 1, '')
    return
  }

  if (mode === 'collage') {
    const oriented: PhoneModel[] = []
    for (const input of images) oriented.push(await orientImage(input))
    const frameModel = oriented.every((item) => item.landscape) ? oriented[0]! : baseModel
    const count = images.length
    const full = imageCollageLayout(count, frameModel.frameWidth, frameModel.frameHeight)
    if (!compress && full.width * full.height > kCollageMaxPixels) {
      throw new Error(
        `图片太多（${count} 张），原尺寸拼出来太大，请选择“压缩”，或分成几批拼。`
      )
    }
    const collageDir = join(workDir, `collage-${randomUUID()}`)
    await mkdir(collageDir, { recursive: true })
    emitWithin(imageWeight, 0.05, '正在处理拼贴图片…')
    const framed: string[] = []
    for (let i = 0; i < count; i += 1) {
      const target = join(collageDir, `f${i}.png`)
      await renderFramedImage(images[i]!, frameModel, target)
      framed.push(target)
      emitWithin(imageWeight, 0.05 + 0.5 * ((i + 1) / count), `正在处理第 ${i + 1} 张图片…`)
    }
    let scale = 1
    if (compress && full.width * full.height > kCollageCompressPixels) {
      scale = Math.sqrt(kCollageCompressPixels / (full.width * full.height))
    }
    const itemW = Math.max(2, Math.floor(frameModel.frameWidth * scale))
    const itemH = Math.ceil((frameModel.frameHeight * itemW) / frameModel.frameWidth)
    const layout = scale < 1 ? imageCollageLayout(count, itemW, itemH) : full
    emitWithin(imageWeight, 0.62, '正在拼合图片…')
    const raw = join(collageDir, 'collage.png')
    const collageResult = await invoke(
      imageCollageArgs({
        inputs: framed,
        width: layout.width,
        height: layout.height,
        positions: layout.positions,
        output: raw,
        scale,
        itemWidth: itemW
      }),
      { timeoutMs: 5 * 60_000, maxLogBytes: 64 * 1024 }
    )
    if (collageResult.code !== 0) {
      log(`图片拼贴失败：${collageResult.logs.slice(-1200)}`)
      throw new Error('图片拼贴没有成功，请再试一次。')
    }
    let current = raw
    const rawSize = (await stat(raw)).size
    if (compress && rawSize > kCollageTargetBytes) {
      emitWithin(imageWeight, 0.78, '正在压缩组合图片…')
      for (let i = 0; i < 6; i += 1) {
        const currentInfo = await stat(current).catch(() => null)
        if (currentInfo === null || currentInfo.size <= kCollageTargetBytes) break
        const next = join(collageDir, `shrink_${i}.png`)
        const result = await invoke(
          scalePngArgs({
            input: current,
            output: next,
            scale: collageShrink(currentInfo.size, { firstPass: i === 0 })
          }),
          { timeoutMs: 5 * 60_000, maxLogBytes: 32 * 1024 }
        )
        if (result.code !== 0) {
          log(`拼贴压缩失败：${result.logs.slice(-1200)}`)
          throw new Error('压缩组合图片没有成功，请再试一次。')
        }
        const nextInfo = await stat(next).catch(() => null)
        if (nextInfo === null || nextInfo.size <= 0) {
          throw new Error('压缩组合图片没有成功，请再试一次。')
        }
        current = next
        emitWithin(imageWeight, 0.78 + 0.12 * ((i + 1) / 6), '正在压缩组合图片…')
      }
      const finalInfo = await stat(current).catch(() => null)
      if (finalInfo !== null && finalInfo.size > kCollageTargetBytes) {
        notes.push(`压缩后仍有 ${(finalInfo.size / (1024 * 1024)).toFixed(1)}MB，超过 2MB`)
      }
    }
    emitWithin(imageWeight, 0.95, '正在保存…')
    const finalPath = planner.plan(join(exportRoot, imageCollageName(now)))
    await writeOutput(
      finalPath,
      async (temp) => {
        await copyFile(current, temp)
      },
      signal
    )
    createdOutputs.push(finalPath)
    outputs.push({ name: basename(finalPath), path: finalPath, kind: 'image' })
    emitWithin(imageWeight, 1, '')
    return
  }

  const folder = await createUniqueFolder(exportRoot, framedBatchFolder(now, { video: false }))
  createdFolders.push(folder)
  let made = 0
  for (let i = 0; i < images.length; i += 1) {
    const input = images[i]!
    const name = basename(input)
    emitWithin(imageWeight, (i + 0.05) / images.length, `正在给 ${name} 加壳…`)
    try {
      const frameModel = await orientImage(input)
      const finalPath = planner.plan(join(folder, framedOutputName(input, now, { video: false })))
      await publishImage(input, frameModel, finalPath)
      made += 1
    } catch (error) {
      if (isCanceled(error, signal)) throw error
      errors.push({ name, message: conclusionText(error, '这张图片没能加上壳，请稍后再试。') })
      log(`图片加壳失败（${name}）：${errorText(error)}`)
    }
    emitWithin(imageWeight, (i + 1) / images.length, '')
  }
  if (made === 0) await removeIfEmpty(folder)
}
