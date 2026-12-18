import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { rm } from 'node:fs/promises'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { ConvertCapabilities } from '../../contracts/convert.ts'
import type { WatermarkMode, WatermarkStyle } from '../../contracts/watermark.ts'
import { watermarkImageSize } from '../../contracts/watermark.ts'
import { createUniqueFolder, removeIfEmpty } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { chooseSplitEncoder } from '../split/render.ts'
import type { WatermarkFailedView, WatermarkResult } from '../../contracts/watermark.ts'
import type { WatermarkFileRecord } from './probe.ts'
import { renderWatermarkFile } from './render.ts'
import {
  watermarkBatchFolder,
  watermarkBatchNames,
  watermarkCanCopyAudio,
  watermarkSingleName,
  watermarkUniqueName
} from './rules.ts'

export interface WatermarkRunFile {
  record: WatermarkFileRecord
  /** 本次叠上去的水印图路径；图片水印单独摆放时为空串。 */
  overlay: string
}

export interface RunWatermarkOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  capabilities: FfmpegCapabilities
  files: readonly WatermarkRunFile[]
  mode: WatermarkMode
  text: string
  style: WatermarkStyle
  imagePath: string
  imageWidth: number
  imageHeight: number
  exportRoot: string
  tempDir: string
  now: Date
  signal: AbortSignal
  onState: (progress: number, message: string) => void
  onLog: (message: string) => void
}

function tonemapAvailable(config: ConvertCapabilities): boolean {
  return (
    config.known && config.filters.includes('zscale') && config.filters.includes('tonemap')
  )
}

async function cleanupOutputs(outputs: readonly string[], folder: string | null): Promise<void> {
  for (const output of outputs) await rm(output, { force: true }).catch(() => undefined)
  if (folder !== null) await removeIfEmpty(folder).catch(() => undefined)
}

/** 给一批视频加水印：逐文件处理（并发 1），取消时清理本次产物并抛出取消。 */
export async function runWatermark(options: RunWatermarkOptions): Promise<WatermarkResult> {
  const {
    ctx,
    bridge,
    capabilities,
    files,
    mode,
    text,
    style,
    imagePath,
    imageWidth,
    imageHeight,
    exportRoot,
    tempDir,
    now,
    signal,
    onState,
    onLog
  } = options
  const started = Date.now()
  const single = files.length === 1
  const made: string[] = []
  const outputs: WatermarkResult['outputs'] = []
  const errors: WatermarkFailedView[] = []
  let folder: string | null = null
  let canceled = false
  let phase: '准备' | '存放位置' | '出文件' = '准备'
  try {
    if (files.length === 0) throw new Error('请先选择要加水印的视频。')
    if (mode === 'text' && text.trim() === '') {
      throw new Error('先输入水印文字，或选一张水印图片。')
    }
    if (mode === 'image' && (imagePath === '' || !existsSync(imagePath))) {
      throw new Error('水印图片找不到了，请重新选一张。')
    }
    if (!existsSync(tempDir)) throw new Error('水印图已失效，请重新看一次预览。')
    for (const file of files) {
      if (!file.record.path || !existsSync(file.record.path)) {
        throw new Error('选中的视频找不到了，请重新选择。')
      }
      const usesTileOverlay = style.placement === 'tile' || mode === 'text'
      if (usesTileOverlay && (file.overlay === '' || !existsSync(file.overlay))) {
        throw new Error('水印图还没准备好，请稍后再试。')
      }
    }
    const config = await capabilities.ensure().catch(() => capabilities.current())
    if (signal.aborted) throw new CanceledError()
    const encoder = await chooseSplitEncoder(bridge, signal)
    if (signal.aborted) throw new CanceledError()
    const toSdrAllowed = tonemapAvailable(config)
    phase = '存放位置'
    const total = files.length
    let step = 0
    const report = (message: string, part: number): void => {
      const value = Math.min(1, Math.max(0, part))
      const percent = Math.min(99, Math.max(0, Math.floor(((step + value) / total) * 100)))
      onState(percent / 100, message)
    }
    let names: string[]
    if (single) {
      const fileName = watermarkUniqueName(
        watermarkSingleName(files[0]!.record.path, now),
        (name) => existsSync(join(exportRoot, name))
      )
      names = [fileName]
      folder = exportRoot
    } else {
      folder = await createUniqueFolder(exportRoot, watermarkBatchFolder(now))
      names = watermarkBatchNames(files.map((file) => file.record.path))
    }
    phase = '出文件'
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index]!
      if (signal.aborted) {
        canceled = true
        break
      }
      const message = `正在给 ${file.record.name} 加水印（${index + 1}/${total}）`
      onState(0, message)
      const output = join(folder, names[index]!)
      try {
        let overlay = file.overlay
        let overlayWidth: number | undefined
        let overlayHeight: number | undefined
        if (style.placement !== 'tile' && mode === 'image') {
          overlay = imagePath
          const size = watermarkImageSize(
            style,
            file.record.width,
            file.record.height,
            imageWidth,
            imageHeight
          )
          overlayWidth = size.width
          overlayHeight = size.height
        }
        const hasAudio = file.record.hasAudio
        const copyAudio = hasAudio
          ? watermarkCanCopyAudio(file.record.audioCodec, output)
          : false
        const toSdr = file.record.hdr && toSdrAllowed
        await renderWatermarkFile({
          bridge,
          workDir: tempDir,
          tag: `f${index}`,
          input: file.record.path,
          overlay,
          output,
          encoder,
          seed: Math.floor(Math.random() * 100000),
          style,
          copyAudio,
          hasAudio,
          overlayWidth,
          overlayHeight,
          toSdr,
          keepHdr: false,
          ffmpegVersion: config.version,
          durationSeconds: file.record.duration,
          signal,
          onProgress: (percent) => report(message, percent),
          onDetail: (detail) => onLog(`水印渲染失败（${file.record.name}）：${detail}`)
        })
        made.push(output)
        outputs.push({ name: names[index]!, path: output })
      } catch (error) {
        if (signal.aborted || error instanceof CanceledError) {
          canceled = true
          break
        }
        errors.push({
          name: file.record.name,
          message: conclusionText(error, '这个视频没能加上水印，请稍后再试。')
        })
        ctx.log(`水印出文件失败（${file.record.name}）：${errorText(error)}`, 'error')
      }
      step += 1
    }
    if (signal.aborted) canceled = true
  } catch (error) {
    if (signal.aborted || error instanceof CanceledError) {
      canceled = true
    } else {
      errors.push({
        name: phase,
        message: conclusionText(error, '加水印没有成功，请稍后再试。')
      })
      ctx.log(`水印出文件失败（${phase}）：${errorText(error)}`, 'error')
    }
  }
  if (canceled) {
    await cleanupOutputs(made, single ? null : folder)
    throw canceledError()
  }
  if (outputs.length === 0) {
    await cleanupOutputs(made, single ? null : folder)
    return {
      folder: '',
      folderName: '',
      outputs: [],
      errors,
      single,
      seconds: (Date.now() - started) / 1000
    }
  }
  const finalFolder = folder ?? exportRoot
  return {
    folder: finalFolder,
    folderName: basename(finalFolder),
    outputs,
    errors,
    single,
    seconds: (Date.now() - started) / 1000
  }
}
