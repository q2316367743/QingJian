import { existsSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import {
  IMAGE_FORMAT_OPTIONS,
  videoFormatSupportsCodec,
  type ConvertAction,
  type ConvertKind,
  type ConvertStartInput,
  type ConvertVideoCodec
} from '../../contracts/convert.ts'
import { pathKey } from '../../lib/fsUtil.ts'
import { MIYIN_BATCH_FOLDER_PREFIX, timestampedFolderName } from '../sound/rules.ts'
import { convertKindOf } from './rules-media.ts'
import { isAllowedAudioFormat } from './rules-audio.ts'
import {
  gaihuaFolderName,
  gaihuaUsesFolder,
  isAllowedVideoCodec,
  isAllowedVideoFormat,
  videoSizeFor
} from './rules-video.ts'
import { imageFolderName } from './rules-image.ts'
import { pdfFolderName } from './rules-pdf.ts'

const ALL_ACTIONS: ConvertAction[] = [
  'video-resize',
  'video-format',
  'video-gif',
  'audio-convert',
  'image-format',
  'image-compress',
  'image-ico',
  'image-pdf',
  'pdf-to-jpg',
  'pdf-to-png',
  'pdf-split',
  'pdf-merge'
]

const MANUAL_ACTIONS: readonly ConvertAction[] = [
  'image-pdf',
  'pdf-to-jpg',
  'pdf-to-png',
  'pdf-split',
  'pdf-merge'
]

const KIND_BY_ACTION: Record<ConvertAction, ConvertKind> = {
  'video-resize': 'video',
  'video-format': 'video',
  'video-gif': 'video',
  'audio-convert': 'audio',
  'image-format': 'image',
  'image-compress': 'image',
  'image-ico': 'image',
  'image-pdf': 'image',
  'pdf-to-jpg': 'pdf',
  'pdf-to-png': 'pdf',
  'pdf-split': 'pdf',
  'pdf-merge': 'pdf'
}

export interface StartEntry {
  path: string
  name: string
  files: string[]
}

export interface StartPlan {
  action: ConvertAction
  format?: string
  codec?: ConvertVideoCodec
  ratio?: string
  baseDir: string
  explicitDir: boolean
  prefix: string | null
  manual: boolean
  entries: StartEntry[]
}

function isConvertAction(value: unknown): value is ConvertAction {
  return typeof value === 'string' && ALL_ACTIONS.some((item) => item === value)
}

function positiveNumberList(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item) && item > 0)
}

/**
 * 校验一次转换提交：归类文件、决定动作/格式/尺寸、输出目录与批量文件夹名。
 * `isAllowed` 可选，用于要求文件属于 core 已选择路径白名单。
 */
export function planConvertStart(
  input: ConvertStartInput,
  isAllowed?: (path: string) => boolean
): StartPlan {
  if (!input || typeof input !== 'object') throw new Error('请选择要做的转换。')
  const requested = input.action
  if (!isConvertAction(requested)) throw new Error('请选择要做的转换。')
  let action: ConvertAction = requested
  const kind = KIND_BY_ACTION[action]
  const seen = new Set<string>()
  const accepted: string[] = []
  for (const path of Array.isArray(input.files) ? input.files : []) {
    if (typeof path !== 'string' || path === '' || !existsSync(path)) continue
    if (isAllowed !== undefined && !isAllowed(path)) continue
    if (convertKindOf(path) !== kind) continue
    const key = pathKey(path)
    if (seen.has(key)) continue
    seen.add(key)
    accepted.push(path)
  }
  if (accepted.length === 0) {
    throw new Error(kind === 'pdf' ? '没有可以处理的 PDF。' : '没有可以处理的文件。')
  }
  if (action === 'pdf-merge' && accepted.length < 2) throw new Error('至少要选两份 PDF 才能合并。')
  let format: string | undefined
  let codec: ConvertVideoCodec | undefined
  let ratio: string | undefined
  if (action === 'video-format') {
    const value = typeof input.format === 'string' && input.format !== '' ? input.format.toLowerCase() : '.mp4'
    if (!isAllowedVideoFormat(value)) throw new Error('请选择要转成的格式。')
    if (value === '.gif') {
      action = 'video-gif'
    } else {
      format = value
      if (videoFormatSupportsCodec(value)) {
        const raw = typeof input.codec === 'string' ? input.codec : 'h264'
        if (!isAllowedVideoCodec(raw)) throw new Error('请选择要转成的视频编码。')
        codec = raw
      }
    }
  } else if (action === 'video-gif') {
    format = '.gif'
  } else if (action === 'audio-convert') {
    const value = typeof input.format === 'string' && input.format !== '' ? input.format : 'mp3'
    if (!isAllowedAudioFormat(value)) throw new Error('请选择要转换的格式。')
    format = value
  } else if (action === 'image-format') {
    const value = typeof input.format === 'string' && input.format !== '' ? input.format : 'jpg'
    const found = IMAGE_FORMAT_OPTIONS.find((item) => item.format === value)
    if (!found) throw new Error('请选择要转成的格式。')
    format = found.format
  }
  if (action === 'video-resize') {
    const value = typeof input.ratio === 'string' && input.ratio !== '' ? input.ratio : '16:9'
    const size = videoSizeFor(value)
    if (size === null) throw new Error('请选择目标尺寸。')
    ratio = size.ratio
  }
  const explicitDir = typeof input.outputDir === 'string' && input.outputDir.trim() !== ''
  const baseDir = explicitDir ? resolve(input.outputDir ?? '') : resolve(dirname(accepted[0]))
  const now = new Date()
  const totals = positiveNumberList(input.pageTotals)
  let prefix: string | null = null
  if (action === 'video-resize') {
    if (gaihuaUsesFolder({ count: accepted.length })) prefix = gaihuaFolderName({ resize: true, now })
  } else if (action === 'video-format' || action === 'video-gif') {
    if (gaihuaUsesFolder({ count: accepted.length })) prefix = gaihuaFolderName({ resize: false, now })
  } else if (action === 'audio-convert') {
    if (accepted.length > 1) prefix = timestampedFolderName(MIYIN_BATCH_FOLDER_PREFIX, now)
  } else if (action === 'image-format' || action === 'image-compress' || action === 'image-ico') {
    if (accepted.length > 1) prefix = imageFolderName(now)
  } else if (action === 'pdf-to-jpg' || action === 'pdf-to-png' || action === 'pdf-split') {
    // 与飞剪一致：按本批实际输出页数合计 >1 判断是否建时间戳文件夹（单份多页也要建）。
    // 页数列表与提交文件一一对应；数量对不上（有文件被过滤）时按去重后的文件数保守判断。
    const totalPages =
      totals.length === accepted.length
        ? totals.reduce((sum, value) => sum + value, 0)
        : accepted.length
    if (totalPages > 1) prefix = pdfFolderName(now)
  }
  const entries: StartEntry[] = []
  if (action === 'pdf-merge') {
    entries.push({ path: accepted[0], name: `合并 ${accepted.length} 份 PDF`, files: accepted })
  } else if (action === 'image-pdf') {
    entries.push({ path: accepted[0], name: '合成 PDF', files: accepted })
  } else {
    for (const path of accepted) entries.push({ path, name: basename(path), files: [path] })
  }
  return {
    action,
    format,
    codec,
    ratio,
    baseDir,
    explicitDir,
    prefix,
    manual: MANUAL_ACTIONS.some((item) => item === action),
    entries
  }
}
