import { extname } from 'node:path'
import type { MixFill, MixMode, MixOrder, MixPace } from '../../contracts/mix.ts'
import {
  K_MONTAGE_MIN_TARGET,
  MONTAGE_MAX_PIECES_PER_OUTPUT,
  MONTAGE_FPS,
  MONTAGE_SAMPLE_RATE,
  mixTargetError,
  mixTargetInputError,
  montageCount,
  montageFileName,
  montageFolderName
} from '../../contracts/mix.ts'
import {
  K_SEEK_PREROLL,
  SPLIT_VIDEO_EXTENSIONS,
  h264EncodeArgs,
  isSplitVideo,
  naturalCompare,
  type H264Encoder
} from '../split/rules.ts'

/**
 * 混剪纯规则（从飞剪 montage.dart 移植）：素材筛选、成片数量与分辨率、
 * 首尾相接规划、目录与命名、FFmpeg 拼接参数与片段上限拆条。
 * 不读写文件、不启动进程；随机由调用方注入，便于单测。
 */

export {
  K_MONTAGE_MIN_TARGET,
  MONTAGE_MAX_PIECES_PER_OUTPUT,
  mixTargetError,
  mixTargetInputError,
  montageCount,
  montageFileName,
  montageFolderName
}

export const MONTAGE_VIDEO_EXTENSIONS: string[] = SPLIT_VIDEO_EXTENSIONS

export function isMontageVideo(path: string): boolean {
  return isSplitVideo(path)
}

export interface MontageClip {
  path: string
  /** 相对素材目录的路径，例如 `A/clip2.mp4` */
  relativePath: string
  /** 可用画面时长（秒）：取视频流本身的时长 */
  duration: number
  /** 实际显示宽高（已按 SAR 还原取偶并按旋转转正） */
  width?: number
  height?: number
  hasAudio: boolean
  /** 画面比文件起点晚开始的秒数 */
  startOffset: number
  /** 源帧率字符串，供镜头检测按帧率抽帧 */
  frameRate?: string
}

/** 成片里的一段：从 input 的 start 秒开始取 duration 秒（以画面起点为 0）；width/height 为显示宽高。 */
export interface MontagePiece {
  input: string
  start: number
  duration: number
  hasAudio?: boolean
  startOffset?: number
  width?: number
  height?: number
}

export interface MixRng {
  nextDouble(): number
  nextInt(bound: number): number
}

export function createMixRng(): MixRng {
  return {
    nextDouble: () => Math.random(),
    nextInt: (bound: number) => {
      if (!Number.isFinite(bound) || bound <= 0) return 0
      return Math.min(bound - 1, Math.floor(Math.random() * bound))
    }
  }
}

function slashPath(path: string): string {
  return path.replaceAll('\\', '/')
}

/** 与飞剪一致：第一层和一级子目录里的视频，跳过 `.` 开头项，按相对路径自然排序。 */
export function selectMontageFiles(relativePaths: readonly string[]): string[] {
  const picked = relativePaths.filter((rel) => {
    const parts = slashPath(rel).split('/').filter((part) => part !== '')
    if (parts.length === 0 || parts.length > 2) return false
    if (parts.some((part) => part.startsWith('.'))) return false
    return isMontageVideo(rel)
  })
  picked.sort((a, b) => naturalCompare(slashPath(a), slashPath(b)))
  return [...picked]
}

function us(seconds: number): number {
  return Math.round(seconds * 1e6)
}

export function shuffleWithRng<T>(items: T[], rng: MixRng): void {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = rng.nextInt(index + 1)
    const temp = items[index]!
    items[index] = items[swap]!
    items[swap] = temp
  }
}

export interface PlanMontageOptions {
  order?: MixOrder
  random?: MixRng
}

export interface PlanMontageOptionsWithRng {
  order?: MixOrder
  random?: MixRng
}

/**
 * 首尾相接规划（飞剪 planMontage）：
 * 顺序模式按相对路径自然排序，乱序模式先打乱素材；连续往后取，取满一条开始下一条，零头不用。
 */
export function planMontage(
  clips: readonly MontageClip[],
  target: number,
  options: PlanMontageOptions = {}
): MontagePiece[][] {
  const order = options.order ?? 'random'
  const rng = options.random ?? createMixRng()
  const total = clips.reduce((sum, clip) => sum + clip.duration, 0)
  const count = montageCount(total, target)
  if (count === 0) return []
  const ordered = clips.map((clip) => ({ ...clip }))
  ordered.sort((a, b) => naturalCompare(slashPath(a.relativePath), slashPath(b.relativePath)))
  if (order === 'random') shuffleWithRng(ordered, rng)
  const targetUs = us(target)
  const result: MontagePiece[][] = []
  let index = 0
  let positionUs = 0
  for (let n = 0; n < count; n += 1) {
    const pieces: MontagePiece[] = []
    let remaining = targetUs
    while (remaining > 0 && index < ordered.length) {
      const clip = ordered[index]!
      const available = us(clip.duration) - positionUs
      if (available <= 0) {
        index += 1
        positionUs = 0
        continue
      }
      const use = Math.min(available, remaining)
      pieces.push({
        input: clip.path,
        start: positionUs / 1e6,
        duration: use / 1e6,
        hasAudio: clip.hasAudio,
        startOffset: clip.startOffset,
        width: clip.width,
        height: clip.height
      })
      positionUs += use
      remaining -= use
    }
    if (pieces.length > 0) result.push(pieces)
  }
  return result
}

/** 成片分辨率：总时长最长的那种尺寸并偶数化，并列取排序靠前，都未知时 1080×1920。 */
export function montageResolution(clips: readonly MontageClip[]): [number, number] {
  const sorted = clips.map((clip) => ({ ...clip }))
  sorted.sort((a, b) => naturalCompare(slashPath(a.relativePath), slashPath(b.relativePath)))
  const seconds = new Map<string, number>()
  const firstSeen: Array<[number, number]> = []
  for (const clip of sorted) {
    const w = clip.width
    const h = clip.height
    if (w === undefined || h === undefined || w <= 0 || h <= 0) continue
    const width = Math.max(2, Math.floor(w / 2) * 2)
    const height = Math.max(2, Math.floor(h / 2) * 2)
    const key = `${width}:${height}`
    if (!seconds.has(key)) firstSeen.push([width, height])
    seconds.set(key, (seconds.get(key) ?? 0) + clip.duration)
  }
  if (seconds.size === 0) return [1080, 1920]
  let best = firstSeen[0]!
  let bestSeconds = seconds.get(`${best[0]}:${best[1]}`) ?? 0
  for (const pair of firstSeen) {
    const value = seconds.get(`${pair[0]}:${pair[1]}`) ?? 0
    if (value > bestSeconds + 1e-9) {
      best = pair
      bestSeconds = value
    }
  }
  return [best[0], best[1]]
}

const LEAD_IN = 0.25
const ASPECT_TOLERANCE = 0.01

function fmt6(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, '')
}

/** 把一段画面放进 width×height：比例一样直接缩放，否则 contain 加黑边或模糊背景。 */
export function fitMontagePiece(
  index: number,
  piece: MontagePiece,
  width: number,
  height: number,
  blurFill: boolean
): string {
  const w = piece.width
  const h = piece.height
  const known = w !== undefined && h !== undefined && w > 0 && h > 0
  if (known && Math.abs(w / h - width / height) < ASPECT_TOLERANCE) {
    return `scale=${width}:${height}`
  }
  let contain: string
  if (known) {
    const k = Math.min(width / w, height / h)
    const even = (value: number, limit: number): number =>
      Math.min(limit, Math.max(2, Math.round(value / 2) * 2))
    contain = `scale=${even(w * k, width)}:${even(h * k, height)}`
  } else {
    contain = `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`
  }
  if (!blurFill) return `${contain},pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`
  const bw = Math.max(2, Math.floor(width / 8) * 2)
  const bh = Math.max(2, Math.floor(height / 8) * 2)
  return (
    `split[fg${index}][bg${index}];` +
    `[bg${index}]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},gblur=sigma=6,` +
    `eq=brightness=-0.06,scale=${width}:${height}[bgb${index}];` +
    `[fg${index}]${contain}[fgs${index}];` +
    `[bgb${index}][fgs${index}]overlay=(W-w)/2:(H-h)/2`
  )
}

export interface MontageDetailOptions {
  width: number
  height: number
  mute?: boolean
  blurFill?: boolean
  fps?: number
  sampleRate?: number
}

export function montageInputArgs(pieces: readonly MontagePiece[]): string[] {
  const inputs: string[] = []
  for (const piece of pieces) {
    const startOffset = piece.startOffset ?? 0
    const pre = Math.max(0, startOffset + piece.start - K_SEEK_PREROLL)
    const from = Math.max(0, startOffset + piece.start - pre)
    const to = from + piece.duration
    if (pre > 0) inputs.push('-ss', fmt6(pre))
    inputs.push('-t', fmt6(to + 1), '-i', piece.input)
  }
  return inputs
}

export function montageFilterComplex(
  pieces: readonly MontagePiece[],
  options: { width: number; height: number; mute?: boolean; blurFill?: boolean; fps?: number; sampleRate?: number }
): string {
  if (pieces.length === 0) throw new Error('成片没有任何片段。')
  const mute = options.mute === true
  const blurFill = options.blurFill === true
  const fps = options.fps ?? MONTAGE_FPS
  const sampleRate = options.sampleRate ?? MONTAGE_SAMPLE_RATE
  const filters: string[] = []
  const videoLabels: string[] = []
  const audioLabels: string[] = []
  let videoCount = 0
  let elapsedUs = 0
  pieces.forEach((piece, i) => {
    const startUs = elapsedUs
    const endUs = elapsedUs + us(piece.duration)
    elapsedUs = endUs
    const frames =
      Math.round((endUs * fps) / 1e6) - Math.round((startUs * fps) / 1e6)
    const samples =
      Math.round((endUs * sampleRate) / 1e6) - Math.round((startUs * sampleRate) / 1e6)
    const startOffset = piece.startOffset ?? 0
    const pre = Math.max(0, startOffset + piece.start - K_SEEK_PREROLL)
    const from = Math.max(0, startOffset + piece.start - pre)
    const to = from + piece.duration
    if (frames > 0) {
      filters.push(
        `[${i}:v]trim=start=${fmt6(Math.max(0, from - LEAD_IN))}:end=${fmt6(to)},` +
          `setpts=PTS-${fmt6(from)}/TB,` +
          `scale=trunc(iw*sar/2)*2:ih,setsar=1,fps=${fps}:start_time=0,format=yuv420p,` +
          `${fitMontagePiece(i, piece, options.width, options.height, blurFill)},setsar=1,` +
          `tpad=stop_mode=clone:stop_duration=2,trim=end_frame=${frames},setpts=PTS-STARTPTS[v${i}]`
      )
      videoLabels.push(`[v${i}]`)
      videoCount += 1
    }
    if (!mute) {
      const hasAudio = piece.hasAudio !== false
      filters.push(
        hasAudio
          ? `[${i}:a]atrim=start=${fmt6(from)}:end=${fmt6(to)},asetpts=PTS-${fmt6(from)}/TB,` +
              `aresample=async=1:first_pts=0,aformat=sample_rates=${sampleRate}:channel_layouts=stereo,` +
              `apad,atrim=end_sample=${samples},asetpts=PTS-STARTPTS[a${i}]`
          : `anullsrc=channel_layout=stereo:sample_rate=${sampleRate},atrim=end_sample=${samples}[a${i}]`
      )
      audioLabels.push(`[a${i}]`)
    }
  })
  filters.push(`${videoLabels.join('')}concat=n=${videoCount}:v=1:a=0[v]`)
  if (!mute) {
    filters.push(`${audioLabels.join('')}concat=n=${pieces.length}:v=0:a=1[a]`)
  }
  return filters.join(';')
}

export function montageOutputArgs(options: {
  output: string
  encoder: H264Encoder
  mute?: boolean
}): string[] {
  const mute = options.mute === true
  return [
    '-map',
    '[v]',
    ...(mute ? [] : ['-map', '[a]']),
    ...h264EncodeArgs(options.encoder, { crf: 18 }),
    '-pix_fmt',
    'yuv420p',
    ...(mute ? ['-an'] : ['-c:a', 'aac', '-b:a', '128k']),
    '-movflags',
    '+faststart',
    options.output
  ]
}

export interface MontageArgsOptions extends MontageDetailOptions {
  pieces: readonly MontagePiece[]
  output: string
  encoder: H264Encoder
}

/** 一条成片的 FFmpeg 参数：一次命令完成截取、统一尺寸帧率（30fps）与拼接。 */
export function montageArgs(options: MontageArgsOptions): string[] {
  const { pieces, output, width, height, encoder } = options
  if (pieces.length === 0) throw new Error('成片没有任何片段。')
  return [
    '-y',
    '-loglevel',
    'error',
    ...montageInputArgs(pieces),
    '-filter_complex',
    montageFilterComplex(pieces, {
      width,
      height,
      mute: options.mute,
      blurFill: options.blurFill,
      fps: options.fps,
      sampleRate: options.sampleRate
    }),
    ...montageOutputArgs({ output, encoder, mute: options.mute })
  ]
}

/**
 * 单条成片片段过多时拆成多条：每条最多 maxPieces 段，保持原有先后顺序。
 * 最后一条可能不足一条时长；用于避免单条滤镜图过大、命令过长。
 */
export function splitMontageOutputs(
  plan: readonly (readonly MontagePiece[])[],
  maxPieces: number = MONTAGE_MAX_PIECES_PER_OUTPUT
): MontagePiece[][] {
  const limit = Math.max(1, Math.floor(maxPieces))
  const out: MontagePiece[][] = []
  for (const pieces of plan) {
    for (let index = 0; index < pieces.length; index += limit) {
      out.push(pieces.slice(index, index + limit).map((piece) => ({ ...piece })))
    }
  }
  return out
}

/** 配置常量重导出，便于混剪执行与界面说明跟随同一套命名。 */
export type { MixFill, MixMode, MixOrder, MixPace }
export { MONTAGE_FPS, MONTAGE_SAMPLE_RATE }

/** 片段扩展名（成片固定 mp4）。 */
export const MONTAGE_EXTENSION = '.mp4'

/** 根据相对路径取文件名（不含扩展名用于提示）。 */
export function montageStem(path: string): string {
  const base = path.replaceAll('\\', '/').split('/').pop() ?? path
  const ext = extname(base)
  return ext === '' ? base : base.slice(0, -ext.length)
}
