import { extname } from 'node:path'
import { AUDIO_EXTENSIONS } from '../sound/rules.ts'
import { isGaihuaVideo } from './rules-video.ts'
import { CONVERT_IMAGE_EXTENSIONS, convertKindForName, type ConvertKind } from '../../contracts/convert.ts'

/** 能读的图片格式；GIF 不按图片处理（动图只取第一帧会丢内容）。 */
export const IMAGE_EXTENSIONS: readonly string[] = CONVERT_IMAGE_EXTENSIONS
const IMAGE_EXTENSION_SET = new Set(IMAGE_EXTENSIONS)

export function lowerExtension(path: string): string {
  return extname(path).toLowerCase()
}

export function isImageFile(path: string): boolean {
  return IMAGE_EXTENSION_SET.has(lowerExtension(path))
}

export function isPdfFile(path: string): boolean {
  return lowerExtension(path) === '.pdf'
}

export function isConvertAudioFile(path: string): boolean {
  return AUDIO_EXTENSIONS.has(lowerExtension(path))
}

export function isConvertVideoFile(path: string): boolean {
  return isGaihuaVideo(path)
}

/** 文件属于转换的哪一类；不支持的文件返回 null。 */
export function convertKindOf(path: string): ConvertKind | null {
  return convertKindForName(path)
}

const KIND_ORDER: readonly ConvertKind[] = ['video', 'audio', 'image', 'pdf']

/** 按类型分组，组内保持原顺序；组顺序固定为 视频 / 音频 / 图片 / PDF，不支持的丢掉。 */
export function groupByConvertKind(paths: Iterable<string>): Map<ConvertKind, string[]> {
  const groups = new Map<ConvertKind, string[]>()
  for (const path of paths) {
    const kind = convertKindOf(path)
    if (kind === null) continue
    const list = groups.get(kind)
    if (list === undefined) groups.set(kind, [path])
    else list.push(path)
  }
  const ordered = new Map<ConvertKind, string[]>()
  for (const kind of KIND_ORDER) {
    const list = groups.get(kind)
    if (list !== undefined) ordered.set(kind, list)
  }
  return ordered
}

/** 文件最多的类型作为默认分组；数量相同时沿用固定顺序。 */
export function defaultConvertKind(groups: Map<ConvertKind, string[]>): ConvertKind | null {
  let best: ConvertKind | null = null
  let bestCount = 0
  for (const kind of KIND_ORDER) {
    const count = groups.get(kind)?.length ?? 0
    if (count > bestCount) {
      best = kind
      bestCount = count
    }
  }
  return best
}
