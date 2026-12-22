import { basename, extname, join, resolve } from 'node:path'
import {
  CONVERT_VIDEO_EXTENSIONS,
  VIDEO_CODEC_OPTIONS,
  VIDEO_FORMAT_OPTIONS,
  VIDEO_SIZES,
  type ConvertVideoCodec
} from '../../contracts/convert.ts'

/**
 * 视频改尺寸与转格式规则（移植自飞剪 `gaihua/gaihua.dart`），纯函数、无 I/O。
 */

export const VIDEO_SIZES_LIST = VIDEO_SIZES
export const VIDEO_FORMAT_EXTENSIONS = VIDEO_FORMAT_OPTIONS.map((item) => item.ext)

export const gaihuaVideoExtensions = new Set(CONVERT_VIDEO_EXTENSIONS)

export function isGaihuaVideo(path: string): boolean {
  return gaihuaVideoExtensions.has(extname(path).toLowerCase())
}

export function videoSizeFor(ratio: string): { ratio: string; width: number; height: number } | null {
  const found = VIDEO_SIZES.find((item) => item.ratio === ratio)
  return found === undefined ? null : { ratio: found.ratio, width: found.width, height: found.height }
}

export function isAllowedVideoFormat(ext: string): boolean {
  return VIDEO_FORMAT_EXTENSIONS.includes(ext)
}

export function isAllowedVideoCodec(codec: string): codec is ConvertVideoCodec {
  return VIDEO_CODEC_OPTIONS.some((item) => item.codec === codec)
}

function stamp(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

/** 批量输出目录名：`非丨尺寸_20261129_183005` / `非丨格式_…`。 */
export function gaihuaFolderName(options: { resize: boolean; now: Date }): string {
  return `${options.resize ? '非丨尺寸' : '非丨格式'}_${stamp(options.now)}`
}

/** 一个直接放输出目录，多个新建时间戳目录。 */
export function gaihuaUsesFolder(options: { count: number }): boolean {
  return options.count > 1
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

/** 成品名：改尺寸 `名字_9x16.mp4`，转格式 `名字.gif`；重名或会盖掉原文件时加 `_1`、`_2`。 */
export function gaihuaOutputPath(
  input: string,
  folder: string,
  options: { format?: string; ratio?: string; taken: (candidate: string) => boolean }
): string {
  const stem = basename(input, extname(input))
  const ext = options.format ?? extname(input)
  const base = options.ratio === undefined ? stem : `${stem}_${options.ratio.replaceAll(':', 'x')}`
  let candidate = join(folder, `${base}${ext}`)
  for (let index = 1; options.taken(candidate) || samePath(candidate, input); index += 1) {
    candidate = join(folder, `${base}_${index}${ext}`)
  }
  return candidate
}

/** 统一画面：先还原非方形像素并裁成偶数宽高，手机旋转由解码自动转正。 */
export const SQUARE_PIXELS = 'scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1'

const MAP_ALL = ['-map', '0:V:0', '-map', '0:a?', '-sn', '-dn']
const MAP_FIRST_AUDIO = ['-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn']

function isMp4Like(output: string): boolean {
  return ['.mp4', '.mov', '.m4v', '.3gp'].includes(extname(output).toLowerCase())
}

/** 改尺寸：等比缩小后居中加黑边；H.264 crf 20 slow，WebM 用 VP9，保留全部音轨。 */
export function resizeArgs(options: {
  input: string
  output: string
  width: number
  height: number
  copyAudio?: boolean
}): string[] {
  const webm = extname(options.output).toLowerCase() === '.webm'
  const copyAudio = options.copyAudio ?? true
  const audio = copyAudio
    ? ['-c:a', 'copy']
    : webm
      ? ['-c:a', 'libopus', '-b:a', '160k']
      : ['-c:a', 'aac', '-b:a', '192k']
  const video = webm
    ? ['-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2']
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-maxrate', '50M', '-bufsize', '50M', '-profile:v', 'high']
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    options.input,
    ...MAP_ALL,
    '-vf',
    `${SQUARE_PIXELS},scale=${options.width}:${options.height}:force_original_aspect_ratio=decrease,pad=${options.width}:${options.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`,
    ...video,
    '-pix_fmt',
    'yuv420p',
    ...audio,
    ...(isMp4Like(options.output) ? ['-movflags', '+faststart'] : []),
    options.output
  ]
}

/** 转格式（GIF 除外）：按目标扩展名与编码选择参数，MP4/MKV/MOV 保留全部音轨。 */
export function convertArgs(options: {
  input: string
  output: string
  codec?: ConvertVideoCodec
}): string[] {
  const ext = extname(options.output).toLowerCase()
  let video: string[]
  if (['.mp4', '.mkv', '.mov', '.flv'].includes(ext)) {
    if (options.codec === 'h265') {
      video = [
        '-c:v',
        'libx265',
        '-preset',
        'medium',
        '-crf',
        '28',
        '-pix_fmt',
        'yuv420p',
        ...(['.mp4', '.mov'].includes(ext) ? ['-tag:v', 'hvc1'] : [])
      ]
    } else {
      video = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p']
    }
  } else if (ext === '.avi') {
    video = ['-c:v', 'mpeg4', '-q:v', '6']
  } else {
    video = []
  }
  let audio: string[]
  if (ext === '.wmv') audio = ['-c:a', 'wmav2', '-b:a', '192k']
  else if (ext === '.avi') audio = ['-c:a', 'libmp3lame', '-b:a', '192k']
  else audio = ['-c:a', 'aac', '-b:a', '192k']
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    options.input,
    ...(['.mp4', '.mkv', '.mov'].includes(ext) ? MAP_ALL : MAP_FIRST_AUDIO),
    '-vf',
    SQUARE_PIXELS,
    ...video,
    ...audio,
    ...(isMp4Like(options.output) ? ['-movflags', '+faststart'] : []),
    options.output
  ]
}
