import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { CanceledError, errorText } from '../../lib/util.ts'
import type { H264Encoder } from '../split/rules.ts'
import { renderCameraPreview } from './render.ts'
import { placeOf, usableIndices, type CameraScanRecord } from './scan.ts'

export interface PreviewCameraPieceOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  scan: CameraScanRecord
  tempDir: string
  item: number
  choice: number
  ensureEncoder: (signal: AbortSignal) => Promise<H264Encoder>
  signal: AbortSignal
  onDetail: (detail: string) => void
}

/** 试听拿不准的一段放在某处：它的画面配上挂靠那台的声音，用系统播放器打开。 */
export async function previewCameraPiece(options: PreviewCameraPieceOptions): Promise<boolean> {
  const { ctx, bridge, scan, tempDir, item, choice, signal, onDetail } = options
  if (item < 0 || item >= scan.items.length) throw new Error('请选择要试听的文件。')
  const place = placeOf(scan, item)
  if (place === null || place.parent === null) throw new Error('这段没有可以试听的位置。')
  const parentItem = usableIndices(scan)[place.parent]
  if (parentItem === undefined) throw new Error('这段没有可以试听的位置。')
  const parentPlace = placeOf(scan, parentItem)
  if (parentPlace === null) throw new Error('这段没有可以试听的位置。')
  let start = place.start
  if (place.choices.length > 0) {
    if (choice < 0 || choice >= place.choices.length) throw new Error('请选择要试听的位置。')
    start = place.choices[choice]!
  }
  const file = scan.items[item]!
  const other = scan.items[parentItem]!
  const from = Math.max(0, parentPlace.start - start) + 0.2
  const otherFrom = (start + from - parentPlace.start) / parentPlace.scale
  const seconds = Math.min(15, Math.min(file.duration - from, other.duration - otherFrom))
  if (seconds < 1) return false
  const encoder = await options.ensureEncoder(signal)
  if (signal.aborted) throw new CanceledError()
  const output = join(tempDir, `preview_${item}_${choice}_${randomUUID()}.mp4`)
  await renderCameraPreview({
    bridge,
    video: file.video ? file.path : other.path,
    videoFrom: file.video ? from : otherFrom,
    audio: file.video ? other.path : file.path,
    audioFrom: file.video ? otherFrom : from,
    seconds,
    output,
    encoder,
    signal,
    onDetail
  })
  if (signal.aborted) throw new CanceledError()
  try {
    await ctx.opener.openPath(output)
  } catch (error) {
    ctx.log(`打开试听失败：${errorText(error)}`, 'error')
    throw new Error('打不开系统播放器，请稍后再试。')
  }
  return true
}
