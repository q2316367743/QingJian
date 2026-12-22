import { basename, extname, join, resolve } from 'node:path'
import type { ConvertAudioFormat } from '../../contracts/convert.ts'
import { audioFormatCodecArgs, audioFormatExtension } from '../sound/rules-extract.ts'

/**
 * 音频转格式规则（移植自飞剪 `miyin/miyin.dart`）：参数沿用密音，带 `-map_metadata 0`。
 */

export type AudioFormat = ConvertAudioFormat

export const AUDIO_CONVERT_FORMATS: readonly AudioFormat[] = [
  'mp3', 'aac', 'm4a', 'flac', 'wav', 'alac', 'ogg', 'opus'
]

const AUDIO_FORMAT_SET: ReadonlySet<string> = new Set(AUDIO_CONVERT_FORMATS)

export function isAllowedAudioFormat(value: string): value is AudioFormat {
  return AUDIO_FORMAT_SET.has(value)
}

export function audioConvertArgs(options: {
  input: string
  output: string
  format: AudioFormat
  sourceBits?: number
}): string[] {
  return [
    '-y',
    '-i',
    options.input,
    '-vn',
    '-sn',
    '-dn',
    ...audioFormatCodecArgs(options.format, options.sourceBits),
    '-map_metadata',
    '0',
    options.output
  ]
}

/** 转换模式的文件名主体：扩展名变了标注原格式；`.m4a` 转 ALAC 标注 `(ALAC)` 区分。 */
export function audioConvertBaseName(input: string, format: AudioFormat): string {
  const name = basename(input, extname(input))
  const originalExt = extname(input).toLowerCase()
  const target = audioFormatExtension(format)
  if (originalExt === target) return format === 'alac' ? `${name} (ALAC)` : name
  return `${name} (原格式_${originalExt.replace(/^\./, '')})`
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

/** 成品路径：`名字 (原格式_ext).ext`；重名或会盖掉原文件时加 `_1`、`_2`。 */
export function audioConvertOutputPath(
  input: string,
  folder: string,
  options: { format: AudioFormat; taken: (candidate: string) => boolean }
): string {
  const base = audioConvertBaseName(input, options.format)
  const ext = audioFormatExtension(options.format)
  let candidate = join(folder, `${base}${ext}`)
  for (let index = 1; options.taken(candidate) || samePath(candidate, input); index += 1) {
    candidate = join(folder, `${base}_${index}${ext}`)
  }
  return candidate
}
