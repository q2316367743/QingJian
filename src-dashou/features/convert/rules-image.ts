import { basename, extname, join, resolve } from 'node:path'
import type { ConvertImageFormat } from '../../contracts/convert.ts'
import { lowerExtension } from './rules-media.ts'

/**
 * 图片规则（移植自飞剪 `convert/convert.dart`）：参数、输出命名与 ICC 色彩配置识别。
 * 纯函数、无 I/O；PNG 内置配置解压由调用方传入（Node 侧用 zlib）。
 */

export type ImageFormat = ConvertImageFormat
export type ImageAction = 'format' | 'compress' | 'ico' | 'pdf'

export const IMAGE_COMPRESS_EDGE = 2560
export const IMAGE_OTHER_FORMATS: readonly ImageFormat[] = ['png', 'webp', 'avif']
export const ICO_ALL_SIZES: readonly number[] = [16, 32, 48, 64, 128, 256]

export interface ImageQualityLevel {
  jpeg: number
  webp: number
  avif: number
}

export const ImageQuality = {
  high: { jpeg: 3, webp: 90, avif: 24 },
  balanced: { jpeg: 6, webp: 80, avif: 32 }
} satisfies Record<'high' | 'balanced', ImageQualityLevel>

export type ImageQuality = keyof typeof ImageQuality

const EXTENSION_BY_FORMAT: Record<ImageFormat, string> = {
  jpg: '.jpg',
  png: '.png',
  webp: '.webp',
  avif: '.avif',
  ico: '.ico'
}

export function imageFormatExtension(format: ImageFormat): string {
  return EXTENSION_BY_FORMAT[format]
}

/** 这个扩展名的文件已经是这种格式（`.jpeg` 也算 JPG）。 */
export function imageFormatMatches(format: ImageFormat, ext: string): boolean {
  const lower = ext.toLowerCase()
  return EXTENSION_BY_FORMAT[format] === lower || (format === 'jpg' && lower === '.jpeg')
}

/** 转成 JPG 时带透明的图改存 PNG；其余照目标存。 */
export function imageTargetFormat(format: ImageFormat, options: { hasAlpha: boolean }): ImageFormat {
  return format === 'jpg' && options.hasAlpha ? 'png' : format
}

/** 图标里按原图长边取不超过它的尺寸；太小的图至少放 16。 */
export function icoSizesFor(longEdge: number): number[] {
  const fit = ICO_ALL_SIZES.filter((size) => size <= longEdge)
  return fit.length === 0 ? [16] : [...fit]
}

/** 压小一点时怎么存：AVIF 保持，WebP 或带透明存 WebP，其余照片存 JPG。 */
export function imageCompressFormat(input: string, options: { hasAlpha: boolean }): ImageFormat {
  const ext = lowerExtension(input)
  if (ext === '.avif') return 'avif'
  if (ext === '.webp' || options.hasAlpha) return 'webp'
  return 'jpg'
}

/** 图片转换的 ffmpeg 参数（不含 ffmpeg 本身）；各分支与飞剪 `imageArgs` 保持一致。 */
export function imageArgs(options: {
  input: string
  output: string
  format: ImageFormat
  tileGrid?: number
  hasAlpha?: boolean
  displayP3?: boolean
  maxEdge?: number
  quality?: ImageQuality
  iconSizes?: number[]
}): string[] {
  const { input, output, format } = options
  const hasAlpha = options.hasAlpha ?? false
  const displayP3 = options.displayP3 ?? false
  const ico = format === 'ico'
  const keepAlpha = ico || (hasAlpha && format !== 'jpg')
  const rgb = keepAlpha ? 'rgba' : 'rgb24'
  const chainParts: string[] = []
  if (displayP3) {
    chainParts.push(keepAlpha ? 'format=gbrap' : 'format=gbrp')
    chainParts.push(
      'zscale=primariesin=smpte432:transferin=iec61966-2-1:matrixin=gbr:rangein=full' +
        ':primaries=bt709:transfer=iec61966-2-1:matrix=gbr:range=full'
    )
  }
  if (options.maxEdge !== undefined) {
    chainParts.push(
      `scale='min(iw,${options.maxEdge})':'min(ih,${options.maxEdge})':force_original_aspect_ratio=decrease:flags=lanczos`
    )
  }
  chainParts.push('sidedata=mode=delete')
  chainParts.push(`format=${rgb}`)
  const chain = chainParts.join(',')
  const source = options.tileGrid === undefined ? '[0:v:0]' : `[0:g:${options.tileGrid}]`

  let graph: string
  let maps: string[]
  if (ico) {
    const sizes = options.iconSizes ?? [...ICO_ALL_SIZES]
    const effective = sizes.length === 0 ? [16] : sizes
    const big = effective.reduce((a, b) => (a > b ? a : b))
    const n = effective.length
    const split = Array.from({ length: n }, (_, index) => `[s${index}]`).join('')
    const scaled = effective
      .map((size, index) => `[s${index}]scale=${size}:${size}:flags=lanczos[o${index}]`)
      .join(';')
    graph =
      `${source}${chain},scale=${big}:${big}:force_original_aspect_ratio=decrease:flags=lanczos,` +
      `pad=${big}:${big}:(ow-iw)/2:(oh-ih)/2:color=black@0,split=${n}${split};${scaled}`
    maps = []
    for (let index = 0; index < n; index += 1) maps.push('-map', `[o${index}]`)
  } else {
    const avifAlpha = format === 'avif' && keepAlpha
    const tail =
      format === 'avif'
        ? avifAlpha
          ? ',format=yuva444p,split[c][a];[c]format=yuv444p[o];[a]alphaextract[al]'
          : ',format=yuv444p[o]'
        : '[o]'
    graph =
      hasAlpha && !keepAlpha
        ? `${source}format=rgba,split[fg][ref];[ref]drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:replace=1[bg];` +
          `[bg][fg]overlay=format=auto,${chain}${tail}`
        : `${source}${chain}${tail}`
    maps = ['-map', '[o]']
    if (avifAlpha) maps.push('-map', '[al]')
  }

  let codec: string[]
  switch (format) {
    case 'jpg':
      codec = ['-c:v', 'mjpeg', '-q:v', String(options.quality ? ImageQuality[options.quality].jpeg : 2), '-pix_fmt', 'yuvj420p', '-update', '1']
      break
    case 'png':
      codec = ['-c:v', 'png', '-pred', 'mixed', '-update', '1']
      break
    case 'webp':
      codec = ['-c:v', 'libwebp', '-quality', String(options.quality ? ImageQuality[options.quality].webp : 92), '-compression_level', '6']
      break
    case 'avif':
      codec = ['-c:v', 'libaom-av1', '-still-picture', '1', '-crf', String(options.quality ? ImageQuality[options.quality].avif : 20), '-cpu-used', '6']
      break
    case 'ico':
      codec = ['-c:v', 'png', '-f', 'ico']
      break
  }
  return [
    '-y',
    '-i',
    input,
    '-filter_complex',
    graph,
    ...maps,
    '-map_metadata',
    '-1',
    '-frames:v',
    '1',
    ...codec,
    output
  ]
}

function stamp(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

export function imageFolderName(now: Date): string {
  return `非丨图片_${stamp(now)}`
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

/** 成品名：转格式/图标用原名，压小加 `_压缩`；重名或会盖掉原图时加 `_1`、`_2`。 */
export function imageOutputPath(
  input: string,
  folder: string,
  options: { action: ImageAction; format: ImageFormat; taken: (candidate: string) => boolean }
): string {
  const stem = basename(input, extname(input))
  const base = options.action === 'compress' ? `${stem}_压缩` : stem
  const ext = imageFormatExtension(options.format)
  let candidate = join(folder, `${base}${ext}`)
  for (let index = 1; options.taken(candidate) || samePath(candidate, input); index += 1) {
    candidate = join(folder, `${base}_${index}${ext}`)
  }
  return candidate
}

// ---------------------------------------------------------------------------
// 色彩配置（ICC）：判断图片是不是 Display P3 广色域，需要先换算成 sRGB
// ---------------------------------------------------------------------------

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let text = ''
  for (let index = start; index < end; index += 1) text += String.fromCharCode(bytes[index])
  return text
}

/** 从文件开头找出内嵌的 ICC 配置；PNG 里的 iCCP 需要调用方传 inflate 解压。 */
export function findIccProfile(
  head: Uint8Array,
  inflate?: (data: Uint8Array) => Uint8Array | null
): Uint8Array | null {
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  let isPng = head.length > 16
  for (let index = 0; isPng && index < pngSignature.length; index += 1) {
    isPng = head[index] === pngSignature[index]
  }
  if (isPng) {
    if (inflate === undefined) return null
    for (let at = 8; at + 12 <= head.length; ) {
      const length = u32(head, at)
      const type = ascii(head, at + 4, at + 8)
      const data = at + 8
      if (type === 'IDAT' || type === 'IEND') return null
      if (type === 'iCCP') {
        if (data + length > head.length) return null
        let zero = data
        while (zero < data + length && head[zero] !== 0) zero += 1
        if (zero + 2 > data + length) return null
        try {
          return inflate(head.subarray(zero + 2, data + length))
        } catch {
          return null
        }
      }
      at = data + length + 4
    }
    return null
  }
  for (let index = 36; index + 4 <= head.length; index += 1) {
    if (
      head[index] === 0x61 &&
      head[index + 1] === 0x63 &&
      head[index + 2] === 0x73 &&
      head[index + 3] === 0x70
    ) {
      const start = index - 36
      const size = u32(head, start)
      if (size < 132 || start + size > head.length) continue
      return head.subarray(start, start + size)
    }
  }
  return null
}

function fixed1616(value: number): number {
  const signed = value > 0x7fffffff ? value - 0x100000000 : value
  return signed / 65536
}

/** 按红、绿基色坐标识别 Display P3 类广色域；看不出算不是。 */
export function iccIsDisplayP3(icc: Uint8Array): boolean {
  if (icc.length < 132) return false
  const count = u32(icc, 128)
  let redX: number | null = null
  let greenX: number | null = null
  for (let index = 0; index < count; index += 1) {
    const entry = 132 + index * 12
    if (entry + 12 > icc.length) break
    const tag = ascii(icc, entry, entry + 4)
    if (tag !== 'rXYZ' && tag !== 'gXYZ') continue
    const at = u32(icc, entry + 4)
    if (at + 20 > icc.length) continue
    const x = fixed1616(u32(icc, at + 8))
    if (tag === 'rXYZ') redX = x
    if (tag === 'gXYZ') greenX = x
  }
  if (redX === null || greenX === null) return false
  return Math.abs(redX - 0.515) < 0.02 && Math.abs(greenX - 0.292) < 0.02
}
