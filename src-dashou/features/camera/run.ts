import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { rm } from 'node:fs/promises'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { CameraFailedView, CameraOutputView, CameraResult } from '../../contracts/camera.ts'
import type { ConvertCapabilities } from '../../contracts/convert.ts'
import { createUniqueFolder, removeIfEmpty } from '../../lib/fsUtil.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import { chooseSplitEncoder } from '../split/render.ts'
import type { H264Encoder } from '../split/rules.ts'
import { lanesOf, placeOf, totalSecondsOf, type CameraScanRecord } from './scan.ts'
import { SYNC_CHECK_NAME, syncFolderName, syncOutputNames } from './naming.ts'
import { renderCameraCheck, renderCameraLane, type CameraCheckVideo } from './render.ts'

/** 拼屏写名字与时间码用的字体；能力未知 / 缺 drawtext 或系统没有候选字体时不画字。 */
export function cameraFont(config: ConvertCapabilities): string | null {
  if (!config.known || !config.filters.includes('drawtext')) return null
  const candidates =
    process.platform === 'win32'
      ? ['C:/Windows/Fonts/msyh.ttc', 'C:/Windows/Fonts/simhei.ttf']
      : ['/System/Library/Fonts/Hiragino Sans GB.ttc', '/System/Library/Fonts/STHeiti Medium.ttc']
  return candidates.find((path) => existsSync(path)) ?? null
}

export interface RunCameraOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  capabilities: FfmpegCapabilities
  scan: CameraScanRecord
  exportRoot: string
  tempDir: string
  now: Date
  signal: AbortSignal
  onState: (progress: number, message: string) => void
  onLog: (message: string) => void
}

async function cleanupOutputs(outputs: readonly string[], folder: string | null): Promise<void> {
  for (const output of outputs) await rm(output, { force: true }).catch(() => undefined)
  if (folder !== null) await removeIfEmpty(folder).catch(() => undefined)
}

/** 出文件：每台设备一条对齐文件，再出拼屏检查（有视频行时）。取消只清理本次产物并不保留结果。 */
export async function runCamera(options: RunCameraOptions): Promise<CameraResult> {
  const { ctx, bridge, capabilities, scan, exportRoot, tempDir, now, signal, onState, onLog } = options
  const started = Date.now()
  const lanes = lanesOf(scan)
  const total = totalSecondsOf(scan)
  const made: string[] = []
  const outputs: CameraOutputView[] = []
  const errors: CameraFailedView[] = []
  let folder: string | null = null
  let checkPath = ''
  let canceled = false
  let phase: '准备' | '存放位置' | '出文件' = '准备'
  const logDetail = (message: string): void => onLog(message)
  try {
    if (lanes.length === 0) throw new Error('没有对上的文件。')
    const config = await capabilities.ensure().catch(() => capabilities.current())
    if (signal.aborted) throw new CanceledError()
    const encoder: H264Encoder = await chooseSplitEncoder(bridge, signal)
    if (signal.aborted) throw new CanceledError()
    if (!existsSync(tempDir)) throw new Error('声音数据已失效，请重新对齐。')
    phase = '存放位置'
    const steps = lanes.length + (lanes.some((lane) => lane.video) ? 1 : 0)
    let step = 0
    const report = (message: string, part: number): void => {
      const value = Math.min(1, Math.max(0, part))
      const percent = Math.min(99, Math.max(0, Math.floor(((step + value) / steps) * 100)))
      onState(percent / 100, message)
    }
    folder = await createUniqueFolder(exportRoot, syncFolderName(now))
    const names = syncOutputNames(lanes)
    phase = '出文件'
    const videoOuts: CameraCheckVideo[] = []
    let soundOut: string | null = null
    for (let k = 0; k < lanes.length; k += 1) {
      const lane = lanes[k]!
      if (signal.aborted) {
        canceled = true
        break
      }
      const message = `正在出 ${lane.name}（${step + 1}/${steps}）`
      onState(0, message)
      const items = lane.files.map((index) => scan.items[index]!)
      const places = lane.files.map((index) => placeOf(scan, index)!)
      const output = join(folder, names[k]!)
      try {
        await renderCameraLane({
          bridge,
          workDir: tempDir,
          items,
          places,
          laneVideo: lane.video,
          total,
          encoder,
          ffmpegVersion: config.version,
          output,
          signal,
          onProgress: (percent) => report(message, percent),
          onDetail: (detail) => logDetail(`机位渲染失败（${lane.name}）：${detail}`)
        })
        made.push(output)
        outputs.push({ name: names[k]!, path: output })
        if (lane.video) {
          videoOuts.push({ name: lane.name, output, items, places })
        } else {
          soundOut ??= output
        }
      } catch (error) {
        if (signal.aborted || error instanceof CanceledError) {
          canceled = true
          break
        }
        errors.push({
          name: lane.name,
          message: conclusionText(error, '这一行没能生成，请稍后再试。')
        })
        ctx.log(`机位出文件失败（${lane.name}）：${errorText(error)}`, 'error')
      }
      step += 1
    }
    if (!canceled && signal.aborted) canceled = true
    if (!canceled && videoOuts.length > 0) {
      const message = `正在出对齐检查（${steps}/${steps}）`
      onState(0, message)
      const needsXstack = videoOuts.length > 1
      if (needsXstack && config.known && !config.filters.includes('xstack')) {
        errors.push({ name: '对齐检查', message: '当前环境做不了对齐检查。' })
      } else {
        const output = join(folder, SYNC_CHECK_NAME)
        try {
          await renderCameraCheck({
            bridge,
            workDir: tempDir,
            videos: videoOuts,
            soundOutput: soundOut,
            total,
            encoder,
            ffmpegVersion: config.version,
            font: cameraFont(config),
            output,
            signal,
            onProgress: (percent) => report(message, percent),
            onDetail: (detail) => logDetail(`机位拼屏失败：${detail}`)
          })
          made.push(output)
          checkPath = output
        } catch (error) {
          if (signal.aborted || error instanceof CanceledError) {
            canceled = true
          } else {
            errors.push({
              name: '对齐检查',
              message: conclusionText(error, '对齐检查没能生成，请稍后再试。')
            })
            ctx.log(`机位拼屏失败：${errorText(error)}`, 'error')
          }
        }
      }
      step += 1
    }
    if (signal.aborted) canceled = true
  } catch (error) {
    if (signal.aborted || error instanceof CanceledError) {
      canceled = true
    } else {
      errors.push({ name: phase, message: conclusionText(error, '机位处理没有成功，请稍后再试。') })
      ctx.log(`机位出文件失败（${phase}）：${errorText(error)}`, 'error')
    }
  }
  if (canceled) {
    await cleanupOutputs(made, folder)
    throw canceledError()
  }
  if (outputs.length === 0) {
    await cleanupOutputs(made, folder)
    return {
      folder: '',
      folderName: '',
      outputs: [],
      check: '',
      errors,
      seconds: (Date.now() - started) / 1000
    }
  }
  return {
    folder: folder ?? '',
    folderName: folder === null ? '' : basename(folder),
    outputs,
    check: checkPath,
    errors,
    seconds: (Date.now() - started) / 1000
  }
}
