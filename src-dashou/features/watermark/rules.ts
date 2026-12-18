import { basename, extname } from 'node:path'
import {
  K_WATERMARK_MARGIN,
  WATERMARK_IMAGE_EXTENSIONS,
  WATERMARK_VIDEO_EXTENSIONS,
  legacyWatermarkStyle,
  watermarkCycleSeconds,
  type WatermarkStyle
} from '../../contracts/watermark.ts'
import { h264EncodeArgs, type H264Encoder } from '../split/rules.ts'

export {
  K_WATERMARK_SHOW_SECONDS,
  watermarkCycleSeconds,
  watermarkFontSize,
  watermarkImageSize,
  watermarkLooksSameAs,
  watermarkPresetName,
  watermarkPresetsFromJson,
  watermarkPresetsWith,
  watermarkStyledFontSize,
  watermarkStyleFromJson,
  watermarkStyleToJson,
  watermarkStyleWith
} from '../../contracts/watermark.ts'
export type { WatermarkPreset, WatermarkStyle } from '../../contracts/watermark.ts'

export const K_WATERMARK_PREVIEW_LONG_SIDE = 1280

const VIDEO_SET = new Set<string>(WATERMARK_VIDEO_EXTENSIONS)
const IMAGE_SET = new Set<string>(WATERMARK_IMAGE_EXTENSIONS)
const MP4_LIKE = new Set(['.mp4', '.mov', '.m4v'])
const KEEP_EXTENSIONS = new Set(['.mp4', '.mov', '.mkv'])
const MP4_AUDIO_CODECS = new Set(['aac', 'mp3', 'ac3', 'eac3', 'alac'])
const SAFE_NAMES = /^[A-Za-z0-9_-]{1,80}$/

export function isWatermarkVideo(path: string): boolean {
  return VIDEO_SET.has(extname(path).toLowerCase())
}

export function isWatermarkImage(path: string): boolean {
  return IMAGE_SET.has(extname(path).toLowerCase())
}

/** 覆盖图层 key：只允许安全文件名片段。 */
export function isWatermarkOverlayKey(key: unknown): key is string {
  return typeof key === 'string' && SAFE_NAMES.test(key)
}

/** 输入文件名去掉扩展名并去掉文件名里不能用的字符，用作输出名。 */
export function watermarkSafeStem(input: string): string {
  const normalized = input.replace(/\\/g, '/')
  const raw = basename(normalized, extname(normalized))
  const cleaned = raw
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_')
    .replace(/[. ]+$/g, '')
    .trim()
  if (cleaned === '' || cleaned === '.' || cleaned === '..') return '视频'
  return cleaned
}

export function watermarkStamp(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return (
    `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_` +
    `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  )
}

/** 输出扩展名：mp4 / mov / mkv 保留原格式，其他一律输出 mp4。 */
export function watermarkOutputExtension(input: string): string {
  const ext = extname(input).toLowerCase()
  return KEEP_EXTENSIONS.has(ext) ? ext : '.mp4'
}

/** 单个视频：`采访_水印_20261129_080503.mp4`。 */
export function watermarkSingleName(input: string, now: Date): string {
  return `${watermarkSafeStem(input)}_水印_${watermarkStamp(now)}${watermarkOutputExtension(input)}`
}

/** 多个视频的输出目录：`水印视频_20261129_080503`。 */
export function watermarkBatchFolder(now: Date): string {
  return `水印视频_${watermarkStamp(now)}`
}

/** 多个视频时每个文件的名字（不含扩展名）：`采访_水印`。 */
export function watermarkBatchBaseName(input: string): string {
  return `${watermarkSafeStem(input)}_水印`
}

/** 批量文件名：`采访_水印.mp4`。 */
export function watermarkBatchEntryName(input: string): string {
  return `${watermarkBatchBaseName(input)}${watermarkOutputExtension(input)}`
}

/** 给一组名字去掉冲突：重复时在扩展名前追加 `_1`、`_2`…（大小写不敏感）。 */
export function dedupeWatermarkNames(names: readonly string[]): string[] {
  const used = new Set<string>()
  return names.map((raw) => {
    const ext = extname(raw)
    const stem = raw.slice(0, raw.length - ext.length)
    let candidate = raw
    let index = 1
    while (used.has(candidate.toLowerCase())) {
      candidate = `${stem}_${index}${ext}`
      index += 1
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

export function watermarkBatchNames(inputs: readonly string[]): string[] {
  return dedupeWatermarkNames(inputs.map((input) => watermarkBatchEntryName(input)))
}

/** 单个成品重名时追加 `_1`、`_2`…，避免覆盖已有文件。 */
export function watermarkUniqueName(name: string, exists: (fileName: string) => boolean): string {
  for (let index = 0; index <= 10_000; index += 1) {
    if (index === 0) {
      if (!exists(name)) return name
      continue
    }
    const ext = extname(name)
    const stem = name.slice(0, name.length - ext.length)
    const candidate = `${stem}_${index}${ext}`
    if (!exists(candidate)) return candidate
  }
  throw new Error('同一目录下同名文件太多，无法保存结果。')
}

/** 文件大小显示：`12.34 MB`。 */
export function formatFileSize(bytes: number): string {
  let size = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
  for (const unit of ['B', 'KB', 'MB', 'GB']) {
    if (size < 1024) return `${size.toFixed(2)} ${unit}`
    size /= 1024
  }
  return `${size.toFixed(2)} TB`
}

/* ---------- 水印位置与叠加表达式 ---------- */

export interface WatermarkPerCyclePosition {
  kind: 'cycle'
  seed: number
}

export interface WatermarkFixedPosition {
  kind: 'fixed'
  x: number
  y: number
}

export type WatermarkPosition = WatermarkPerCyclePosition | WatermarkFixedPosition

export function perCyclePosition(seed: number): WatermarkPerCyclePosition {
  return { kind: 'cycle', seed: Math.trunc(seed) }
}

export function fixedWatermarkPosition(x: number, y: number): WatermarkFixedPosition {
  return { kind: 'fixed', x, y }
}

function hashExpression(n: string, k: string): string {
  return `st(0,sin((${n})*${k})*43758.5453);ld(0)-floor(ld(0))`
}

function anchorIndex(anchor: WatermarkStyle['anchor']): [number, number] {
  switch (anchor) {
    case 'topLeft':
      return [0, 0]
    case 'top':
      return [1, 0]
    case 'topRight':
      return [2, 0]
    case 'left':
      return [0, 1]
    case 'center':
      return [1, 1]
    case 'right':
      return [2, 1]
    case 'bottomLeft':
      return [0, 2]
    case 'bottom':
      return [1, 2]
    default:
      return [2, 2]
  }
}

export interface OverlayFilterOptions {
  timed?: boolean
  style?: WatermarkStyle
  tenBit?: boolean
}

/**
 * 叠加滤镜：随机位置每周期按周期序号换位置；固定贴九宫格；平铺从左上角盖满。
 * 三种都保证水印不出画面；`timed` 为 false（预览）时不按时间开关。
 */
export function watermarkOverlayFilter(
  position: WatermarkPosition,
  options: OverlayFilterOptions = {}
): string {
  const style = options.style ?? legacyWatermarkStyle()
  const cycle = watermarkCycleSeconds(style)
  let x: string
  let y: string
  if (style.placement === 'tile') {
    x = '0'
    y = '0'
  } else if (style.placement === 'fixed') {
    const m = `min(W,H)*${K_WATERMARK_MARGIN}`
    const [column, row] = anchorIndex(style.anchor)
    const ax = [m, '(W-w)/2', `W-w-${m}`][column]!
    const ay = [m, '(H-h)/2', `H-h-${m}`][row]!
    x = `clip(${ax},0,max(0,W-w))`
    y = `clip(${ay},0,max(0,H-h))`
  } else {
    let rx: string
    let ry: string
    if (position.kind === 'cycle') {
      const n = `floor(t/${cycle})+${position.seed}`
      rx = hashExpression(n, '12.9898')
      ry = hashExpression(n, '78.233')
    } else {
      rx = position.x.toFixed(4)
      ry = position.y.toFixed(4)
    }
    x = `clip(W/4+(${rx})*W/2-w/2,0,max(0,W-w))`
    y = `clip(H/4+(${ry})*H/2-h/2,0,max(0,H-h))`
  }
  const enable =
    options.timed !== false && !style.always
      ? `:enable='lt(mod(t,${cycle}),${style.show})'`
      : ''
  const tenBit = options.tenBit === true ? ':format=yuv420p10' : ''
  return `overlay=x='${x}':y='${y}'${tenBit}${enable}`
}

/** 旋转滤镜（与窗口 canvas 的 rotate(-angle) 一致），透明包围盒用 rotw/roth。 */
export function watermarkRotateFilter(style: WatermarkStyle): string {
  const angle = `(${(-style.angle).toFixed(4)})*PI/180`
  return `rotate=${angle}:ow=rotw(${angle}):oh=roth(${angle}):c=none`
}

export const WATERMARK_HDR_TO_SDR_FILTER =
  'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv'

/** 底图：还原显示比例、偶数化；可选 HDR 转普通画面或保留 10 位。 */
export function watermarkBaseFilter(options: { toSdr?: boolean; keepHdr?: boolean } = {}): string {
  const toSdr = options.toSdr === true ? `${WATERMARK_HDR_TO_SDR_FILTER},` : ''
  const keep = options.keepHdr === true ? ',format=yuv420p10le' : ''
  return `[0:V:0]${toSdr}scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1${keep}[base]`
}

export interface WatermarkGraphOptions {
  style: WatermarkStyle
  seed: number
  /** 图片水印单独摆放时的目标显示尺寸；文字水印/平铺不传 */
  overlayWidth?: number
  overlayHeight?: number
  toSdr?: boolean
  keepHdr?: boolean
  /** false 时不按时间开关（部分测试用） */
  timed?: boolean
}

export interface WatermarkGraphResult {
  graph: string
  base: string
  prepare: string
  overlay: string
}

/** 整条滤镜图：底图 + 水印图处理（缩放/旋转/透明度）+ 叠加。 */
export function watermarkFilterGraph(options: WatermarkGraphOptions): WatermarkGraphResult {
  const { style, seed } = options
  const keepHdr = options.keepHdr === true
  const base = watermarkBaseFilter({ toSdr: options.toSdr, keepHdr })
  const opacity = style.opacity.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  const overlay = watermarkOverlayFilter(perCyclePosition(seed), {
    style,
    timed: options.timed !== false,
    tenBit: keepHdr
  })
  let prepare: string
  let chain: string
  if (style.placement === 'tile') {
    prepare = `[1:v]format=rgba,colorchannelmixer=aa=${opacity}[wm0];`
    chain = '[wm0][base]scale2ref[wm][fit];[fit][wm]'
  } else {
    const scale =
      options.overlayWidth !== undefined && options.overlayHeight !== undefined
        ? `scale=${Math.max(1, Math.round(options.overlayWidth))}:${Math.max(1, Math.round(options.overlayHeight))}:flags=lanczos,`
        : ''
    prepare =
      `[1:v]${scale}format=rgba,${watermarkRotateFilter(style)},colorchannelmixer=aa=${opacity}[wm];`
    chain = '[base][wm]'
  }
  return {
    graph: `${base};${prepare}${chain}${overlay},format=${keepHdr ? 'yuv420p10le' : 'yuv420p'}[v]`,
    base,
    prepare,
    overlay
  }
}

export interface WatermarkArgsOptions {
  input: string
  overlayPng: string
  output: string
  encoder: H264Encoder
  seed: number
  style?: WatermarkStyle
  copyAudio?: boolean
  hasAudio?: boolean
  overlayWidth?: number
  overlayHeight?: number
  toSdr?: boolean
  keepHdr?: boolean
}

export interface WatermarkCommandArgsOptions {
  input: string
  overlayPng: string
  target: string
  complex: string[]
  encoder: H264Encoder
  copyAudio: boolean
  hasAudio: boolean
}

/** 成片命令的公共参数：输入、滤镜参数、映射、编码、音频与容器选项（生产与单测共用）。 */
export function watermarkCommandArgs(options: WatermarkCommandArgsOptions): string[] {
  const mp4Like = MP4_LIKE.has(extname(options.target).toLowerCase())
  const encode = h264EncodeArgs(options.encoder, { crf: 20 })
  const audio = options.hasAudio
    ? ['-map', '0:a?', ...encode, ...(options.copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k'])]
    : [...encode, '-an']
  return [
    '-y', '-loglevel', 'error', '-i', options.input, '-i', options.overlayPng,
    ...options.complex, '-map', '[v]', ...audio,
    ...(mp4Like ? ['-movflags', '+faststart'] : []), options.target
  ]
}

/** 给整段视频加水印的 FFmpeg 参数。 */
export function watermarkArgs(options: WatermarkArgsOptions): string[] {
  const { graph } = watermarkFilterGraph({
    style: options.style ?? legacyWatermarkStyle(),
    seed: options.seed,
    overlayWidth: options.overlayWidth,
    overlayHeight: options.overlayHeight,
    toSdr: options.toSdr,
    keepHdr: options.keepHdr
  })
  return watermarkCommandArgs({
    input: options.input,
    overlayPng: options.overlayPng,
    target: options.output,
    complex: ['-filter_complex', graph],
    encoder: options.encoder,
    copyAudio: options.copyAudio !== false,
    hasAudio: options.hasAudio !== false
  })
}

export interface WatermarkPreviewFrameOptions {
  input: string
  output: string
  seconds: number
  fullSize?: boolean
  toSdr?: boolean
}

/** 预览抽帧：还原显示比例、长边缩到 1280 以内；fullSize 时不缩小。 */
export function watermarkPreviewFrameArgs(options: WatermarkPreviewFrameOptions): string[] {
  const l = K_WATERMARK_PREVIEW_LONG_SIDE
  const base = watermarkBaseFilter({ toSdr: options.toSdr })
  const filter = options.fullSize === true
    ? `${base};[base]null[v]`
    : `${base};[base]scale=w='if(gte(iw,ih),min(iw,${l}),-2)':h='if(gte(iw,ih),-2,min(ih,${l}))',setsar=1[v]`
  return [
    '-y',
    '-loglevel',
    'error',
    '-ss',
    options.seconds.toFixed(3),
    '-i',
    options.input,
    '-filter_complex',
    filter,
    '-map',
    '[v]',
    '-frames:v',
    '1',
    options.output
  ]
}

/** 从 PNG 文件头读宽高。 */
export function pngSize(bytes: Uint8Array | readonly number[]): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length < 24) return null
  for (let index = 0; index < 8; index += 1) {
    if (bytes[index] !== signature[index]) return null
  }
  const be = (at: number): number =>
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  const width = be(16)
  const height = be(20)
  return width > 0 && height > 0 ? { width, height } : null
}

export interface WatermarkZoomCropOptions {
  style: WatermarkStyle
  frameWidth: number
  frameHeight: number
  viewWidth: number
  viewHeight: number
  x: number
  y: number
}

export interface WatermarkCrop {
  width: number
  height: number
  x: number
  y: number
}

/** “看原大小”裁哪一块：大小是预览框的实际像素；位置对着水印，不超出画面。 */
export function watermarkZoomCrop(options: WatermarkZoomCropOptions): WatermarkCrop {
  const { style, frameWidth, frameHeight, viewWidth, viewHeight, x, y } = options
  const w = Math.max(1, Math.min(viewWidth, frameWidth))
  const h = Math.max(1, Math.min(viewHeight, frameHeight))
  let cx: number
  let cy: number
  if (style.placement === 'tile') {
    cx = frameWidth / 2
    cy = frameHeight / 2
  } else if (style.placement === 'roam') {
    cx = frameWidth / 4 + x * (frameWidth / 2)
    cy = frameHeight / 4 + y * (frameHeight / 2)
  } else {
    const [column, row] = anchorIndex(style.anchor)
    cx = [w / 2, frameWidth / 2, frameWidth - w / 2][column]!
    cy = [h / 2, frameHeight / 2, frameHeight - h / 2][row]!
  }
  const clampX = (value: number): number => Math.min(frameWidth - w, Math.max(0, value))
  const clampY = (value: number): number => Math.min(frameHeight - h, Math.max(0, value))
  return {
    width: w,
    height: h,
    x: clampX(Math.round(cx - w / 2)),
    y: clampY(Math.round(cy - h / 2))
  }
}

/** 音频能否原样拷贝进输出：mkv 都可以；mp4/mov 族只允许常见编码；未知按可拷贝处理。 */
export function watermarkCanCopyAudio(audioCodec: string | null, output: string): boolean {
  if (audioCodec === null) return true
  const ext = extname(output).toLowerCase()
  if (ext === '.mkv') return true
  return MP4_AUDIO_CODECS.has(audioCodec.toLowerCase())
}

