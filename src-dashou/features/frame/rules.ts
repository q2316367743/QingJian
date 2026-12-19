/**
 * 加壳纯规则（移植自飞剪 protect.dart / video_rate.dart）：FFmpeg 参数、拼贴布局、
 * 体积压缩比例、输出命名、HDR 转换与扩展名判断。不触碰文件系统，便于单测。
 */
import { extname } from 'node:path'
import type { PhoneModel } from '../../contracts/frame-phone.ts'

export const FRAME_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.gif']
export const FRAME_VIDEO_EXTENSIONS = ['.mp4', '.avi', '.mov', '.mkv', '.wmv', '.flv']

const IMAGE_EXTENSIONS = new Set(FRAME_IMAGE_EXTENSIONS)
const VIDEO_EXTENSIONS = new Set(FRAME_VIDEO_EXTENSIONS)

export function isProtectImage(path: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(path).toLowerCase())
}

export function isProtectVideo(path: string): boolean {
  return VIDEO_EXTENSIONS.has(extname(path).toLowerCase())
}

// ---------- HDR ----------

export type HdrTransfer = 'hlg' | 'pq'

const HDR_FFMPEG_NAME: Record<HdrTransfer, string> = {
  hlg: 'arib-std-b67',
  pq: 'smpte2084'
}

export function hdrTransferOf(colorTransfer: string | null | undefined): HdrTransfer | null {
  if (typeof colorTransfer !== 'string') return null
  const value = colorTransfer.trim().toLowerCase()
  if (value === HDR_FFMPEG_NAME.hlg) return 'hlg'
  if (value === HDR_FFMPEG_NAME.pq) return 'pq'
  return null
}

export function hdrTagFilter(hdr: HdrTransfer): string {
  return `setparams=color_primaries=bt2020:color_trc=${HDR_FFMPEG_NAME[hdr]}:colorspace=bt2020nc`
}

function dropHdrLevels(): string {
  return 'sidedata=mode=delete:type=MASTERING_DISPLAY_METADATA,sidedata=mode=delete:type=CONTENT_LIGHT_LEVEL'
}

export function hdrToSdrFilter(hdr: HdrTransfer): string {
  return `crop=trunc(iw/2)*2:trunc(ih/2)*2,${hdrTagFilter(hdr)},zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,${dropHdrLevels()}`
}

export function hdrToSdrTestArgs(): string[] {
  return [
    '-f',
    'lavfi',
    '-i',
    'nullsrc=s=64x64:d=0.2,format=yuv420p10le',
    '-vf',
    hdrToSdrFilter('hlg'),
    '-f',
    'null',
    '-'
  ]
}

// ---------- 透明视频编码 ----------

export type TransparentEncoding = 'hevcQuality' | 'hevcBitrate' | 'prores'

export const TRANSPARENT_CANDIDATES: TransparentEncoding[] = [
  'hevcQuality',
  'hevcBitrate',
  'prores'
]

export const kTransparentMaxEdge = 1280
export const kTransparentQscale = 24
export const kTransparentHevcQuality = 60
export const kTransparentAlphaQuality = 0.9
export const kTransparentHevcBitrate = '8M'

export function transparentEncodingByName(name: unknown): TransparentEncoding {
  if (name === 'hevcQuality' || name === 'hevcBitrate' || name === 'prores') return name
  return 'prores'
}

export function transparentEncodingIsHevc(encoding: TransparentEncoding): boolean {
  return encoding !== 'prores'
}

export function transparentScaleFilter(): string {
  return "scale='if(gt(max(iw,ih),1280),if(gte(iw,ih),1280,-2),iw)':'if(gt(max(iw,ih),1280),if(gte(ih,iw),1280,-2),ih)'"
}

export function transparentVideoArgs(
  encoding: TransparentEncoding,
  options: { threads?: number } = {}
): string[] {
  const threads = options.threads ?? 8
  if (encoding === 'prores') {
    return [
      '-c:v',
      'prores_ks',
      '-profile:v',
      '4444',
      '-pix_fmt',
      'yuva444p10le',
      '-alpha_bits',
      '8',
      '-vendor',
      'ap10',
      '-threads',
      String(threads),
      '-q:v',
      String(kTransparentQscale),
      '-movflags',
      '+faststart'
    ]
  }
  return [
    '-c:v',
    'hevc_videotoolbox',
    '-pix_fmt',
    'bgra',
    '-alpha_quality',
    String(kTransparentAlphaQuality),
    ...(encoding === 'hevcQuality'
      ? ['-q:v', String(kTransparentHevcQuality)]
      : ['-b:v', kTransparentHevcBitrate]),
    '-tag:v',
    'hvc1',
    '-movflags',
    '+faststart'
  ]
}

export function transparentTestArgs(encoding: TransparentEncoding): string[] {
  return [
    '-f',
    'lavfi',
    '-i',
    'color=c=red@0.5:s=128x128:d=0.2,format=rgba',
    ...transparentVideoArgs(encoding).filter((arg) => arg !== '-movflags' && arg !== '+faststart'),
    '-f',
    'null',
    '-'
  ]
}

export function videoFinishFilter(encoding: TransparentEncoding): string {
  return encoding === 'prores' ? `,${transparentScaleFilter()}` : ''
}

// ---------- 圆角蒙版与滤镜链 ----------

export function roundedMaskArgs(input: {
  width: number
  height: number
  radius: number
  output: string
}): string[] {
  const { width, height, radius, output } = input
  const dx = `max(max(${radius}-X,X-(W-1-${radius})),0)`
  const dy = `max(max(${radius}-Y,Y-(H-1-${radius})),0)`
  return [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${width}x${height}:d=1`,
    '-vf',
    `format=gray,geq=lum='if(lte(${dx}*${dx}+${dy}*${dy},${radius}*${radius}),255,0)'`,
    '-frames:v',
    '1',
    output
  ]
}

export function roundedChain(
  input: string,
  mask: string,
  width: number,
  height: number,
  out: string,
  options: { fit?: 'increase' | 'decrease'; pre?: string } = {}
): string {
  const fit = options.fit ?? 'increase'
  const pre = options.pre ?? ''
  const size =
    fit === 'increase'
      ? `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height}`
      : `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos`
  const pad = fit === 'increase' ? '' : `,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black@0.0`
  return `[${input}]${pre}scale=trunc(iw*sar/2)*2:ih,setsar=1,${size},format=rgba${pad},split[${out}c][${out}a];[${out}a]alphaextract[${out}al];[${mask}]format=gray,scale=${width}:${height}[${out}m];[${out}al][${out}m]blend=all_mode=multiply[${out}am];[${out}c][${out}am]alphamerge[${out}]`
}

export function screenChain(
  input: string,
  mask: string,
  model: PhoneModel,
  out: string,
  options: { pre?: string } = {}
): string {
  return `${roundedChain(input, mask, model.screenWidth, model.screenHeight, `${out}r`, options)};[${out}r]pad=${model.frameWidth}:${model.frameHeight}:${model.screenX}:${model.screenY}:color=black@0.0[${out}]`
}

// ---------- 单图 / 单视频 ----------

export function framedImageArgs(input: {
  input: string
  mask: string
  frame: string
  output: string
  model: PhoneModel
}): string[] {
  const chain = screenChain('0:V:0', '1:v', input.model, 'a')
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input.input,
    '-i',
    input.mask,
    '-i',
    input.frame,
    '-filter_complex',
    `${chain};[a][2:v]overlay=0:0:format=auto,format=rgba[out]`,
    '-map',
    '[out]',
    '-frames:v',
    '1',
    '-update',
    '1',
    input.output
  ]
}

export function framedVideoArgs(input: {
  input: string
  mask: string
  frame: string
  output: string
  model: PhoneModel
  copyAudio?: boolean
  threads?: number
  videoEnd?: number | null
  encoding?: TransparentEncoding
  toSdr?: HdrTransfer | null
}): string[] {
  const encoding = input.encoding ?? 'prores'
  const threads = input.threads ?? 8
  const copyAudio = input.copyAudio ?? true
  const pre = input.toSdr ? `${hdrToSdrFilter(input.toSdr)},` : ''
  const chain = screenChain('0:V:0', '1:v', input.model, 'a', { pre })
  const filters = `${chain};[a][2:v]overlay=0:0:format=auto${videoFinishFilter(encoding)}[out]`
  const end =
    input.videoEnd != null && input.videoEnd > 0 ? ['-t', input.videoEnd.toFixed(6)] : []
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input.input,
    '-i',
    input.mask,
    '-i',
    input.frame,
    '-filter_complex',
    filters,
    '-map',
    '[out]',
    '-map',
    '0:a?',
    ...transparentVideoArgs(encoding, { threads }),
    ...(copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '128k']),
    ...end,
    input.output
  ]
}
