/**
 * 加壳拼贴与命名规则（移植自飞剪 protect.dart）：图片/视频拼贴布局与 FFmpeg 参数、
 * 体积压缩比例、输出命名、帧率解析与 PNG 尺寸校验。不触碰文件系统，便于单测。
 */
import { basename, extname } from 'node:path'
import type { PhoneModel } from '../../contracts/frame-phone.ts'
import {
  hdrToSdrFilter,
  roundedChain,
  transparentVideoArgs,
  videoFinishFilter,
  type HdrTransfer,
  type TransparentEncoding
} from './rules.ts'

// ---------- 图片拼贴 ----------

export const kCollageGap = 50
export const kCollageMaxPixels = 200000000
export const kCollageCompressPixels = 16000000

export interface CollagePoint {
  x: number
  y: number
}

export interface ImageCollageLayout {
  width: number
  height: number
  positions: CollagePoint[]
}

export function imageCollageLayout(
  count: number,
  itemWidth: number,
  itemHeight: number
): ImageCollageLayout {
  if (count <= 3 && itemWidth > itemHeight) {
    const positions: CollagePoint[] = []
    for (let i = 0; i < count; i += 1) {
      positions.push({ x: 0, y: i * (itemHeight + kCollageGap) })
    }
    return {
      width: itemWidth,
      height: count * itemHeight + (count - 1) * kCollageGap,
      positions
    }
  }
  if (count <= 3) {
    const positions: CollagePoint[] = []
    for (let i = 0; i < count; i += 1) {
      positions.push({ x: i * (itemWidth + kCollageGap), y: 0 })
    }
    return {
      width: count * itemWidth + (count - 1) * kCollageGap,
      height: itemHeight,
      positions
    }
  }
  const cols = Math.ceil(Math.sqrt(count))
  const rows = Math.ceil(count / cols)
  const positions: CollagePoint[] = []
  for (let i = 0; i < count; i += 1) {
    positions.push({
      x: (i % cols) * (itemWidth + kCollageGap),
      y: Math.floor(i / cols) * (itemHeight + kCollageGap)
    })
  }
  return {
    width: cols * itemWidth + (cols - 1) * kCollageGap,
    height: rows * itemHeight + (rows - 1) * kCollageGap,
    positions
  }
}

export function imageCollageArgs(input: {
  inputs: string[]
  width: number
  height: number
  positions: CollagePoint[]
  output: string
  scale?: number
  itemWidth?: number
}): string[] {
  const scale = input.scale ?? 1
  const filters: string[] = [
    `color=c=black@0.0:s=${input.width}x${input.height}:d=1,format=rgba[c0]`
  ]
  for (let i = 0; i < input.inputs.length; i += 1) {
    const position = input.positions[i]!
    const pre =
      scale < 1 && input.itemWidth != null
        ? `[${i}:v]scale=${input.itemWidth}:-1:flags=lanczos[s${i}];`
        : ''
    const src = pre === '' ? `[${i}:v]` : `[s${i}]`
    filters.push(`${pre}[c${i}]${src}overlay=${position.x}:${position.y}:format=auto[c${i + 1}]`)
  }
  return [
    '-y',
    '-loglevel',
    'error',
    ...input.inputs.flatMap((item) => ['-i', item]),
    '-filter_complex',
    filters.join(';'),
    '-map',
    `[c${input.inputs.length}]`,
    '-frames:v',
    '1',
    '-update',
    '1',
    input.output
  ]
}

export function scalePngArgs(input: {
  input: string
  output: string
  scale: number
  minSide?: number
}): string[] {
  const minSide = input.minSide ?? 100
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input.input,
    '-vf',
    `scale='max(${minSide},trunc(iw*${input.scale.toFixed(4)}))':-1:flags=lanczos`,
    '-frames:v',
    '1',
    '-update',
    '1',
    input.output
  ]
}

export const kFramedImageTargetBytes = Math.floor(1.95 * 1024 * 1024)
export const kCollageTargetBytes = Math.floor(2 * 1024 * 1024 * 0.95)

export function framedImageShrink(
  currentBytes: number,
  options: { firstPass?: boolean } = {}
): number {
  const firstPass = options.firstPass ?? true
  const raw = Math.sqrt(kFramedImageTargetBytes / currentBytes) * 0.9
  return firstPass ? raw : 0.8
}

export function collageShrink(currentBytes: number, options: { firstPass?: boolean } = {}): number {
  const firstPass = options.firstPass ?? true
  const raw = Math.sqrt(kCollageTargetBytes / currentBytes) * 0.9
  return firstPass ? Math.max(raw, 0.5) : raw
}

// ---------- 视频拼贴 ----------

export interface CollageTile {
  x: number
  y: number
  width: number
  height: number
}

export function videoCollageLayout(aspects: number[], model: PhoneModel): CollageTile[] {
  const count = aspects.length
  if (count < 2 || count > 4) {
    throw new Error('视频拼贴功能支持 2–4 个视频')
  }
  const bw = model.screenWidth
  const bh = model.screenHeight
  const even = (value: number): number => Math.max(2, value - (value % 2))
  const tile = (x: number, y: number, w: number, h: number): CollageTile => ({
    x: model.screenX + x,
    y: model.screenY + y,
    width: even(w),
    height: even(h)
  })
  if (count === 2) {
    const per = Math.trunc(bh / 2)
    const tiles: CollageTile[] = []
    for (let i = 0; i < 2; i += 1) {
      const aspect = aspects[i]!
      let h = per - 10
      let w = Math.trunc(h * aspect)
      if (w > bw) {
        w = bw
        h = Math.trunc(w / aspect)
      }
      tiles.push(
        tile(
          Math.trunc((bw - w) / 2),
          i * per + Math.trunc((per - h) / 2),
          Math.max(2, w),
          Math.max(2, h)
        )
      )
    }
    return tiles
  }
  if (count === 3) {
    const topH = Math.trunc(bh / 2)
    const bottomH = Math.trunc(bh / 2)
    const bottomW = Math.trunc(bw / 2)
    const tiles: CollageTile[] = []
    {
      const aspect = aspects[0]!
      let h = topH - 10
      let w = Math.trunc(h * aspect)
      if (w > bw) {
        w = bw
        h = Math.trunc(w / aspect)
      }
      tiles.push(
        tile(
          Math.trunc((bw - w) / 2),
          Math.trunc((topH - h) / 2),
          Math.max(2, w),
          Math.max(2, h)
        )
      )
    }
    for (let i = 1; i < 3; i += 1) {
      const aspect = aspects[i]!
      let vw = bottomW - 10
      let vh = Math.trunc(vw / aspect)
      if (vh > bottomH) {
        vh = bottomH - 10
        vw = Math.trunc(vh * aspect)
      }
      tiles.push(
        tile(
          (i - 1) * bottomW + Math.trunc((bottomW - vw) / 2),
          topH + Math.trunc((bottomH - vh) / 2),
          Math.max(2, vw),
          Math.max(2, vh)
        )
      )
    }
    return tiles
  }
  const cw = Math.trunc(bw / 2)
  const ch = Math.trunc(bh / 2)
  const tiles: CollageTile[] = []
  for (let i = 0; i < 4; i += 1) {
    const aspect = aspects[i]!
    const row = Math.trunc(i / 2)
    const col = i % 2
    let vw = cw - 10
    let vh = Math.trunc(vw / aspect)
    if (vh > ch - 10) {
      vh = ch - 10
      vw = Math.trunc(vh * aspect)
    }
    tiles.push(
      tile(
        col * cw + Math.trunc((cw - vw) / 2),
        row * ch + Math.trunc((ch - vh) / 2),
        Math.max(2, vw),
        Math.max(2, vh)
      )
    )
  }
  return tiles
}

export function videoCollageArgs(input: {
  videos: string[]
  masks: string[]
  tiles: CollageTile[]
  frame: string
  model: PhoneModel
  durationSeconds: number
  fps: number
  output: string
  threads?: number
  encoding?: TransparentEncoding
  toSdr?: Array<HdrTransfer | null | undefined>
}): string[] {
  const encoding = input.encoding ?? 'prores'
  const threads = input.threads ?? 8
  const count = input.videos.length
  const fps = input.fps
  const rate = Number.isFinite(fps) && fps >= 1 && fps <= 120 ? Math.min(fps, 60) : 30
  const filters: string[] = [
    `color=c=black@0.0:s=${input.model.frameWidth}x${input.model.frameHeight}:d=${input.durationSeconds.toFixed(3)}:r=${rate.toFixed(3)},format=rgba[c0]`
  ]
  for (let i = 0; i < count; i += 1) {
    const tile = input.tiles[i]!
    const sdr = input.toSdr?.[i] ?? null
    const pre = `setpts=PTS-STARTPTS,${sdr ? `${hdrToSdrFilter(sdr)},` : ''}`
    filters.push(
      roundedChain(`${i}:V:0`, `${count + i}:v`, tile.width, tile.height, `r${i}`, {
        fit: 'decrease',
        pre
      })
    )
    filters.push(
      `[c${i}][r${i}]overlay=${tile.x}:${tile.y}:format=auto:eof_action=pass[c${i + 1}]`
    )
  }
  filters.push(
    `[c${count}][${2 * count}:v]overlay=0:0:format=auto${videoFinishFilter(encoding)}[out]`
  )
  return [
    '-y',
    '-loglevel',
    'error',
    ...input.videos.flatMap((item) => ['-i', item]),
    ...input.masks.flatMap((item) => ['-i', item]),
    '-i',
    input.frame,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[out]',
    '-an',
    ...transparentVideoArgs(encoding, { threads }),
    input.output
  ]
}

// ---------- 命名 ----------

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

export function frameStamp(now: Date): string {
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
}

function baseNameWithoutExtension(path: string): string {
  const name = basename(path)
  const extension = extname(name)
  return extension === '' ? name : name.slice(0, -extension.length)
}

export function framedOutputName(
  input: string,
  now: Date,
  options: { video: boolean }
): string {
  return `已加壳_${baseNameWithoutExtension(input)}_${frameStamp(now)}.${options.video ? 'mov' : 'png'}`
}

export function framedBatchFolder(now: Date, options: { video: boolean }): string {
  return `${options.video ? '视频丨已处理完毕' : '非丨已处理完毕'}_${frameStamp(now)}`
}

export function imageCollageName(now: Date): string {
  return `已加壳_组合_${frameStamp(now)}.png`
}

export function videoCollageName(now: Date): string {
  return `视频拼贴_${frameStamp(now)}.mov`
}

// ---------- 其它 ----------

/** 帧率文本（如 `30000/1001`、`29.97`）转数值；读不出或分母为 0 时按 30。 */
export function parseFrameRate(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 30
  const text = String(value).trim()
  if (text === '') return 30
  if (text.includes('/')) {
    const parts = text.split('/')
    if (parts.length !== 2) return 30
    const num = Number(parts[0])
    const den = Number(parts[1])
    if (!Number.isFinite(num) || !Number.isFinite(den)) return 30
    if (den === 0) return 30
    const rate = num / den
    return Number.isFinite(rate) && rate > 0 ? rate : 30
  }
  const rate = Number(text)
  return Number.isFinite(rate) && rate > 0 ? rate : 30
}

/** 读取 PNG 头里的宽高；不是有效 PNG 时返回 null。 */
export function pngSizeOf(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) return null
  }
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
    return null
  }
  const width =
    ((bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!) >>> 0
  const height =
    ((bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!) >>> 0
  if (width <= 0 || height <= 0) return null
  return { width, height }
}
