/**
 * GIF 规则（移植自飞剪 `gaihua/gaihua.dart`）：两遍调色盘、严格小于 10MB、超限截短兜底。
 * 纯函数、无 I/O。
 */

export const GIF_SIZE_LIMIT_BYTES = 10 * 1000 * 1000

export function isWithinGifSizeLimit(size: number, maxBytes: number = GIF_SIZE_LIMIT_BYTES): boolean {
  return size < maxBytes
}

export interface GifProfile {
  fps: number
  width: number
  colors: number
  bayerScale: number
  label: string
}

export const DEFAULT_GIF_PROFILES: GifProfile[] = [
  { fps: 12, width: 540, colors: 128, bayerScale: 5, label: 'balanced' },
  { fps: 11, width: 520, colors: 128, bayerScale: 5, label: 'balanced-small' },
  { fps: 10, width: 480, colors: 96, bayerScale: 5, label: 'smaller' },
  { fps: 9, width: 440, colors: 96, bayerScale: 4, label: 'compact-plus' },
  { fps: 8, width: 420, colors: 64, bayerScale: 4, label: 'compact' },
  { fps: 6, width: 360, colors: 48, bayerScale: 4, label: 'tight' },
  { fps: 5, width: 320, colors: 40, bayerScale: 3, label: 'tiny' },
  { fps: 4, width: 280, colors: 32, bayerScale: 3, label: 'last-resort' }
]

export const FALLBACK_GIF_PROFILES: GifProfile[] = [
  { fps: 4, width: 280, colors: 32, bayerScale: 3, label: 'last-resort' },
  { fps: 2, width: 240, colors: 16, bayerScale: 3, label: 'duration-cap-small' },
  { fps: 2, width: 200, colors: 8, bayerScale: 2, label: 'duration-cap-ultra' }
]

export const PHONE_MASK_WIDTH = 1530
export const PHONE_MASK_HEIGHT = 3036

export function shouldApplyPhoneMask(width: number, height: number): boolean {
  return Math.abs(width - PHONE_MASK_WIDTH) <= 2 && Math.abs(height - PHONE_MASK_HEIGHT) <= 2
}

const PHONE_MASK_ALPHA =
  'if(gt(' +
  'between(X,249,1281)*between(Y,66,2960)+' +
  'between(X,64,1466)*between(Y,251,2775)+' +
  'lte((X-249)*(X-249)+(Y-251)*(Y-251),34225)+' +
  'lte((X-1281)*(X-1281)+(Y-251)*(Y-251),34225)+' +
  'lte((X-249)*(X-249)+(Y-2775)*(Y-2775),34225)+' +
  'lte((X-1281)*(X-1281)+(Y-2775)*(Y-2775),34225)+' +
  'between(X,50,80)*between(Y,585,700)+' +
  'between(X,50,78)*between(Y,1040,1195)+' +
  'between(X,50,78)*between(Y,1275,1435)+' +
  'between(X,1450,1480)*between(Y,925,1235),0),255,0)'

function gifPrepare(options: {
  width: number
  height: number
  profile: GifProfile
  alpha: boolean
  durationLimit?: number
}): string {
  const { width, height, profile, alpha, durationLimit } = options
  const trim = durationLimit === undefined ? '' : `,trim=duration=${durationLimit.toFixed(3)}`
  const base = `[0:V:0]setpts=PTS-STARTPTS${trim},scale=trunc(iw*sar/2)*2:ih,setsar=1,fps=${profile.fps}`
  const scale = `scale='min(${profile.width},iw)':-1:flags=lanczos`
  if (alpha) {
    return (
      `${base},format=rgba[fg];color=c=white:s=${width}x${height}:r=${profile.fps}[bg];` +
      `[bg][fg]overlay=shortest=1,${scale}`
    )
  }
  if (shouldApplyPhoneMask(width, height)) {
    return (
      `${base},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='${PHONE_MASK_ALPHA}'[fg];` +
      `color=c=white:s=${width}x${height}:r=${profile.fps}[bg];` +
      `[bg][fg]overlay=shortest=1,${scale}`
    )
  }
  return `${base},${scale}`
}

function gifReadLimit(durationLimit: number | undefined, startOffset: number): string[] {
  if (durationLimit === undefined) return []
  return ['-t', (durationLimit + Math.max(0, startOffset) + 1).toFixed(3)]
}

/** 第一遍：生成调色板。 */
export function gifPaletteArgs(options: {
  input: string
  palette: string
  width: number
  height: number
  profile: GifProfile
  alpha?: boolean
  durationLimit?: number
  startOffset?: number
}): string[] {
  const alpha = options.alpha ?? false
  const startOffset = options.startOffset ?? 0
  const prepare = gifPrepare({
    width: options.width,
    height: options.height,
    profile: options.profile,
    alpha,
    durationLimit: options.durationLimit
  })
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    ...gifReadLimit(options.durationLimit, startOffset),
    '-i',
    options.input,
    '-filter_complex',
    `${prepare},format=rgb24,palettegen=max_colors=${options.profile.colors}:reserve_transparent=0`,
    '-frames:v',
    '1',
    '-update',
    '1',
    options.palette
  ]
}

/** 第二遍：按调色板生成循环 GIF。 */
export function gifArgs(options: {
  input: string
  palette: string
  output: string
  width: number
  height: number
  profile: GifProfile
  alpha?: boolean
  durationLimit?: number
  startOffset?: number
}): string[] {
  const alpha = options.alpha ?? false
  const startOffset = options.startOffset ?? 0
  const prepare = gifPrepare({
    width: options.width,
    height: options.height,
    profile: options.profile,
    alpha,
    durationLimit: options.durationLimit
  })
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    ...gifReadLimit(options.durationLimit, startOffset),
    '-i',
    options.input,
    '-i',
    options.palette,
    '-filter_complex',
    `${prepare},format=rgb24[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=${options.profile.bayerScale}`,
    '-loop',
    '0',
    options.output
  ]
}

/** 按最后一次体积估算能保留多长（留 8% 余量），至少 1 秒。 */
export function gifDurationCap(
  sourceDuration: number,
  observedSize: number,
  maxBytes: number = GIF_SIZE_LIMIT_BYTES
): number {
  if (sourceDuration <= 0 || observedSize <= 0) return 1.0
  const ratio = maxBytes / observedSize
  return Math.max(1.0, Math.min(sourceDuration, sourceDuration * ratio * 0.92))
}

/** 第 index（从 1 开始）档的进度区间：第一档 5→78%，其余平分 78→95%。 */
export function gifProfileProgressBounds(index: number): [number, number] {
  if (index === 1) return [5, 78]
  const remaining = Math.max(1, DEFAULT_GIF_PROFILES.length - 1)
  const start = 78 + Math.trunc(((index - 2) / remaining) * 17)
  const end = 78 + Math.trunc(((index - 1) / remaining) * 17)
  return [Math.min(start, 95), Math.min(end, 95)]
}

/** 截短时长阶段第 attempt（从 0 开始，共 total 次）的进度区间（95~99%，单调递增）。 */
export function gifFallbackProgressBounds(attempt: number, total = 9): [number, number] {
  const n = Math.max(1, total)
  const start = 95 + Math.floor((Math.min(attempt, n) * 4) / n)
  const end = 95 + Math.floor((Math.min(attempt + 1, n) * 4) / n)
  return [Math.min(start, 99), Math.min(end, 99)]
}

export function formatMegabytes(bytes: number): string {
  return `${(bytes / 1000 / 1000).toFixed(2)}MB`
}

/** 下一个截短时长：每次缩到 82%，最短 1 秒；用于 GIF 兜底循环。 */
export function shrinkGifLimit(limit: number): number {
  const next = limit * 0.82
  return next < 1.0 ? 1.0 : next
}
