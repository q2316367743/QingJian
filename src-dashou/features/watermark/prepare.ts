import { existsSync } from 'node:fs'
import { mkdir, stat } from 'node:fs/promises'
import type {
  WatermarkMode,
  WatermarkOverlayRef,
  WatermarkStyle
} from '../../contracts/watermark.ts'
import type { PathAllowlist } from '../convert/safety.ts'
import { defaultWatermarkExportRoot } from './output.ts'
import type { WatermarkFileRecord } from './probe.ts'
import type { WatermarkRunFile } from './run.ts'
import { isWatermarkOverlayKey } from './rules.ts'

export interface WatermarkRunPlan {
  files: WatermarkRunFile[]
  mode: WatermarkMode
  text: string
  style: WatermarkStyle
  imagePath: string
  imageWidth: number
  imageHeight: number
  exportRoot: string
}

export interface PrepareWatermarkRunInput {
  records: readonly WatermarkFileRecord[]
  mode: WatermarkMode
  text: string
  style: WatermarkStyle
  imagePath: string
  imageWidth: number
  imageHeight: number
  exportDir: string
  allowlist: PathAllowlist
  overlays: ReadonlyMap<string, string>
  overlayRefs: readonly WatermarkOverlayRef[] | undefined
  tempDir: string
}

/** 开跑前检查：素材、水印图、叠图、保存位置；全部通过后给出这一批的快照。 */
export async function prepareWatermarkRun(
  input: PrepareWatermarkRunInput
): Promise<WatermarkRunPlan> {
  const { records, mode, text, style, allowlist } = input
  if (records.length === 0) throw new Error('请先选择要加水印的视频。')
  if (mode === 'text' && text.trim() === '') {
    throw new Error('先输入水印文字，或选一张水印图片。')
  }
  if (mode === 'image') {
    if (input.imagePath === '' || !existsSync(input.imagePath)) {
      throw new Error('水印图片找不到了，请重新选一张。')
    }
    if (input.imageWidth <= 0 || input.imageHeight <= 0) {
      throw new Error('水印图片打不开，请重新选一张。')
    }
  }
  const missing = records.filter((item) => !existsSync(item.path)).map((item) => item.name)
  if (missing.length > 0) {
    const more = missing.length > 3 ? ' 等' : ''
    throw new Error(`找不到文件：${missing.slice(0, 3).join('、')}${more}，请重新选择。`)
  }
  for (const record of records) {
    if (!allowlist.isSource(record.path)) {
      throw new Error('请重新选择要加水印的视频。')
    }
  }
  const overlayByFile = new Map<number, string>()
  for (const ref of input.overlayRefs ?? []) {
    if (!ref || !Number.isInteger(ref.file) || typeof ref.key !== 'string') continue
    overlayByFile.set(ref.file, ref.key)
  }
  const needOverlay = style.placement === 'tile' || mode === 'text'
  const files: WatermarkRunFile[] = []
  for (const record of records) {
    if (!needOverlay) {
      files.push({ record, overlay: '' })
      continue
    }
    const key = overlayByFile.get(record.id) ?? ''
    if (!isWatermarkOverlayKey(key)) throw new Error('水印图还没准备好，请稍后再试。')
    const overlay = input.overlays.get(key)
    if (overlay === undefined || !existsSync(overlay)) {
      throw new Error('水印图还没准备好，请稍后再试。')
    }
    files.push({ record, overlay })
  }
  let exportRoot: string
  if (input.exportDir !== '') {
    if (!allowlist.isOutputDir(input.exportDir)) throw new Error('请重新选择保存位置。')
    exportRoot = input.exportDir
  } else {
    exportRoot = await defaultWatermarkExportRoot()
  }
  const rootInfo = await stat(exportRoot).catch(() => null)
  if (rootInfo === null || !rootInfo.isDirectory()) {
    throw new Error('保存位置不存在了，请重新选择。')
  }
  await mkdir(input.tempDir, { recursive: true })
  return {
    files,
    mode,
    text,
    style: { ...style },
    imagePath: input.imagePath,
    imageWidth: input.imageWidth,
    imageHeight: input.imageHeight,
    exportRoot
  }
}
