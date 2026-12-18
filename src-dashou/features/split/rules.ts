import { basename, extname } from 'node:path'
import type {
  ShotSensitivity,
  SplitMode,
  SplitModeOption
} from '../../contracts/split.ts'
import { SPLIT_MODES, splitModeOption } from '../../contracts/split.ts'

/**
 * 分割纯规则（从飞剪 split.dart 移植）：视频扩展名、模式、随机分段、镜头分段、
 * 随机变速、编码器候选与参数、片段截取参数、命名与自然排序。
 * 不读写文件、不启动进程；随机与时间由调用方注入，便于单测。
 */

export const SPLIT_VIDEO_EXTENSIONS: string[] = [
  '.mp4',
  '.m4v',
  '.mov',
  '.mkv',
  '.avi',
  '.3gp',
  '.flv',
  '.wmv',
  '.mpeg',
  '.mpg',
  '.webm',
  '.ts',
  '.mts',
  '.m2ts'
]

const SPLIT_VIDEO_SET = new Set(SPLIT_VIDEO_EXTENSIONS)

export function isSplitVideo(path: string): boolean {
  return SPLIT_VIDEO_SET.has(extname(path).toLowerCase())
}

export interface Segment {
  start: number
  end: number
}

export function segmentDuration(segment: Segment): number {
  return segment.end - segment.start
}

/** 导出目录名：`非丨按时长分割_20261129183005`（日期与时间之间没有下划线）。 */
export function splitFolderName(mode: SplitMode, now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  const option = splitModeOption(mode)
  return `${option.folderPrefix}_${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

export interface SplitRng {
  nextDouble(): number
  nextInt(bound: number): number
}

export function createSplitRng(): SplitRng {
  return {
    nextDouble: () => Math.random(),
    nextInt: (bound: number) => {
      if (!Number.isFinite(bound) || bound <= 0) return 0
      return Math.min(bound - 1, Math.floor(Math.random() * bound))
    }
  }
}

const EPS = 1e-9

/**
 * 把 total 秒随机切成若干段，每段尽量在 min~max 之间，总长不变。
 * 无法整分时按超出区间最少的段数均分；比 min 还短时返回空列表。
 */
export function randomDurations(total: number, min: number, max: number, rng: SplitRng): number[] {
  if (min <= 0 || max <= 0 || min > max) {
    throw new Error(`时长区间无效：${min} ~ ${max}`)
  }
  if (total + EPS < min) return []
  const splittable = (value: number): boolean =>
    Math.abs(value) < EPS || Math.ceil(value / max - EPS) <= Math.floor(value / min + EPS)
  if (!splittable(total)) {
    const longer = Math.max(1, Math.floor(total / min + EPS))
    const shorter = Math.ceil(total / max - EPS)
    const overBy = total / longer - max
    const underBy = min - total / shorter
    const count = overBy <= underBy ? longer : shorter
    return Array.from({ length: count }, () => total / count)
  }
  const durations: number[] = []
  let remaining = total
  while (remaining > max + EPS) {
    let pick: number | null = null
    for (let attempt = 0; attempt < 64 && pick === null; attempt += 1) {
      const candidate = min + rng.nextDouble() * (max - min)
      if (splittable(remaining - candidate)) pick = candidate
    }
    if (pick === null) {
      const ok: number[] = []
      for (let candidate = min; candidate <= max + EPS; candidate += 0.001) {
        if (splittable(remaining - candidate)) ok.push(candidate)
      }
      pick =
        ok.length === 0
          ? remaining / Math.ceil(remaining / max)
          : ok[rng.nextInt(ok.length)] ?? remaining / Math.ceil(remaining / max)
    }
    durations.push(pick)
    remaining -= pick
  }
  durations.push(remaining)
  return durations
}

/** 连续时长 → 首尾相接的片段。 */
export function segmentsFromDurations(durations: readonly number[]): Segment[] {
  const segments: Segment[] = []
  let start = 0
  for (const duration of durations) {
    segments.push({ start, end: start + duration })
    start += duration
  }
  return segments
}

/** 飞剪旧版 scene 检测参数（v1 未用，保留与规则一致并供测试）。 */
export const K_SHOT_SCENE_THRESHOLD = 0.3

export function sceneDetectArgs(input: string, options: { threshold?: number } = {}): string[] {
  const threshold = options.threshold ?? K_SHOT_SCENE_THRESHOLD
  return [
    '-i',
    input,
    '-an',
    '-sn',
    '-dn',
    '-vf',
    `select='gt(scene,${threshold.toFixed(3)})',metadata=print`,
    '-f',
    'null',
    '-'
  ]
}

const PTS_TIME_PATTERN = /pts_time:\s*([0-9]+(?:\.[0-9]+)?)/

export function parseSceneTimes(logLines: Iterable<string>): number[] {
  const times = new Set<number>()
  for (const line of logLines) {
    if (!line.includes('Parsed_metadata')) continue
    const matched = PTS_TIME_PATTERN.exec(line)
    if (matched !== null) times.add(Number(matched[1]))
  }
  return [...times].sort((a, b) => a - b)
}

/** 镜头切换点之间至少隔多少秒，更近的切点合并。 */
export const K_SHOT_MIN_GAP = 1.5

export function shotSegments(sceneTimes: readonly number[], duration: number): Segment[] {
  if (duration <= 1.0) return []
  const cuts = sceneTimes.filter((time) => time > 0 && time < duration).sort((a, b) => a - b)
  if (cuts.length === 0) return []
  return segmentsFromPoints(keepSpaced([0, ...cuts, duration], K_SHOT_MIN_GAP))
}

/** 没检测到镜头切换时的兜底固定间隔分段。 */
export function intervalSegments(duration: number): Segment[] {
  if (duration <= 1.0) return []
  return segmentsFromPoints(smartIntervals(duration))
}

function segmentsFromPoints(points: readonly number[]): Segment[] {
  const segments: Segment[] = []
  for (let index = 0; index < points.length - 1; index += 1) {
    segments.push({ start: points[index]!, end: points[index + 1]! })
  }
  return segments
}

function keepSpaced(points: readonly number[], minGap: number): number[] {
  if (points.length <= 2) return [...points]
  const kept: number[] = [points[0]!]
  for (let index = 1; index < points.length - 1; index += 1) {
    if (points[index]! - kept[kept.length - 1]! >= minGap) kept.push(points[index]!)
  }
  if (kept.length > 1 && points[points.length - 1]! - kept[kept.length - 1]! < minGap) kept.pop()
  kept.push(points[points.length - 1]!)
  return kept
}

/** 按视频长短选固定间隔；片尾不足半个间隔时并入上一段。 */
export function smartIntervals(duration: number): number[] {
  const interval = duration <= 30 ? 5 : duration <= 60 ? 10 : duration <= 180 ? 15 : duration <= 600 ? 20 : 30
  const points: number[] = [0]
  for (let time = interval; time < duration; time += interval) points.push(time)
  if (points.length > 1 && duration - points[points.length - 1]! < interval / 2) points.pop()
  points.push(duration)
  return points
}

export const K_RANDOM_SPEED_MIN = 0.95
export const K_RANDOM_SPEED_MAX = 1.05

/** 0.95x~1.05x 之间随机取速度，保留 4 位小数；未开启时为 1。 */
export function randomSpeed(enabled: boolean, rng: SplitRng): number {
  if (!enabled) return 1.0
  const value = K_RANDOM_SPEED_MIN + rng.nextDouble() * (K_RANDOM_SPEED_MAX - K_RANDOM_SPEED_MIN)
  return Number(value.toFixed(4))
}

export type H264Encoder = 'nvenc' | 'amf' | 'qsv' | 'videoToolbox' | 'x264'

export interface H264EncoderInfo {
  id: H264Encoder
  ffmpegName: string
  label: string
  hevcName: string
  isHardware: boolean
}

export const H264_ENCODERS: Record<H264Encoder, H264EncoderInfo> = {
  nvenc: { id: 'nvenc', ffmpegName: 'h264_nvenc', label: 'NVIDIA GPU', hevcName: 'hevc_nvenc', isHardware: true },
  amf: { id: 'amf', ffmpegName: 'h264_amf', label: 'AMD GPU', hevcName: 'hevc_amf', isHardware: true },
  qsv: { id: 'qsv', ffmpegName: 'h264_qsv', label: 'Intel GPU', hevcName: 'hevc_qsv', isHardware: true },
  videoToolbox: {
    id: 'videoToolbox',
    ffmpegName: 'h264_videotoolbox',
    label: 'Apple 硬件编码',
    hevcName: 'hevc_videotoolbox',
    isHardware: true
  },
  x264: { id: 'x264', ffmpegName: 'libx264', label: 'CPU', hevcName: 'libx265', isHardware: false }
}

export function encoderInfo(encoder: H264Encoder): H264EncoderInfo {
  return H264_ENCODERS[encoder]
}

/** 按平台排列的硬件编码器候选；顺序与飞剪一致：NVIDIA > AMD > Intel。 */
export function hardwareEncoderCandidates(platform: {
  isWindows: boolean
  isMacOS: boolean
}): H264Encoder[] {
  if (platform.isMacOS) return ['videoToolbox']
  if (platform.isWindows) return ['nvenc', 'amf', 'qsv']
  return []
}

/** 测试某个编码器能否真正工作的参数（编码 1 秒空画面）。 */
export function encoderTestArgs(encoder: H264Encoder, options: { hevc?: boolean } = {}): string[] {
  const info = encoderInfo(encoder)
  return [
    '-f',
    'lavfi',
    '-i',
    'nullsrc=s=256x256:d=1',
    '-c:v',
    options.hevc ? info.hevcName : info.ffmpegName,
    '-f',
    'null',
    '-'
  ]
}

export interface H264EncodeOptions {
  crf?: number
  hevc?: boolean
}

/**
 * 编码参数（v1 采用飞剪无 VideoRate 时的固定参数）：
 * CPU 用 veryfast + CRF（hevc 时 +2），硬件编码器用固定码率 5M / 峰值 8M；
 * VideoToolbox 不认 -preset，不传。
 */
export function h264EncodeArgs(encoder: H264Encoder, options: H264EncodeOptions = {}): string[] {
  const crf = options.crf ?? 23
  const hevc = options.hevc === true
  const info = encoderInfo(encoder)
  const tag = hevc ? ['-tag:v', 'hvc1'] : []
  if (encoder === 'x264') {
    return [
      '-c:v',
      hevc ? 'libx265' : 'libx264',
      '-preset',
      'veryfast',
      '-crf',
      String(hevc ? crf + 2 : crf),
      ...(hevc ? ['-x265-params', 'log-level=error:pools=4'] : ['-threads', '4']),
      ...tag
    ]
  }
  const name = hevc ? info.hevcName : info.ffmpegName
  const preset =
    encoder === 'videoToolbox'
      ? []
      : encoder === 'amf'
        ? ['-quality', 'balanced']
        : encoder === 'nvenc'
          ? ['-preset', 'fast']
          : ['-preset', 'medium']
  return [
    '-c:v',
    name,
    ...preset,
    '-b:v',
    '5M',
    '-maxrate',
    '8M',
    '-bufsize',
    '10M',
    ...tag
  ]
}

/** 片段在原片里的起止帧：`[first, end)`，切点按 fps 四舍五入到最近的帧边界。 */
export function segmentFrames(segment: Segment, fps: number): [number, number] {
  const first = Math.round(segment.start * fps)
  const end = Math.max(first + 1, Math.round(segment.end * fps))
  return [first, end]
}

/** 重新编码时先跳到切点前这么多秒再解码。 */
export const K_SEEK_PREROLL = 3.0

export interface SubclipOptions {
  input: string
  segment: Segment
  output: string
  encoder: H264Encoder
  speed?: number
  hasAudio?: boolean
  fps?: number
  startOffset?: number
  hevc?: boolean
}

function fmt6(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, '')
}

/** 剪出一段（可变速）的 ffmpeg 参数；进度参数由执行层追加。 */
export function subclipArgs(options: SubclipOptions): string[] {
  const { input, segment, output, encoder } = options
  const speed = options.speed ?? 1.0
  const hasAudio = options.hasAudio ?? true
  const fps = options.fps
  const startOffset = options.startOffset ?? 0
  let vStart: number
  let vEnd: number
  let margin: number
  if (fps !== undefined && fps > 0) {
    const [first, end] = segmentFrames(segment, fps)
    vStart = first / fps
    vEnd = end / fps
    margin = 0.5 / fps
  } else {
    vStart = segment.start
    vEnd = segment.end
    margin = 0
  }
  const pre = Math.max(0, startOffset + vStart - K_SEEK_PREROLL)
  const at = (value: number): number => Math.max(0, startOffset + value - pre)
  const from = vStart === 0 ? 0 : at(vStart - margin)
  const to = at(vEnd - margin)
  const aFrom = at(vStart)
  const aTo = at(vEnd)

  const videoArgs = h264EncodeArgs(encoder, { hevc: options.hevc === true })
  const pixFmt = ['-pix_fmt', 'yuv420p']
  const even = 'crop=trunc(iw/2)*2:trunc(ih/2)*2'
  const s = Number(speed.toFixed(4))
  const changeSpeed = Math.abs(s - 1.0) >= 0.0001
  const sp = s.toFixed(4)

  const video = `[0:v]trim=start=${fmt6(from)}:end=${fmt6(to)},setpts=PTS-STARTPTS,${even}${changeSpeed ? `,setpts=PTS/${sp}` : ''}[v]`
  const audio = `[0:a]atrim=start=${fmt6(aFrom)}:end=${fmt6(aTo)},asetpts=PTS-STARTPTS${changeSpeed ? `,atempo=${sp}` : ''}[a]`
  return [
    '-y',
    '-loglevel',
    'error',
    ...(pre > 0 ? ['-ss', fmt6(pre)] : []),
    '-t',
    fmt6(to + 1),
    '-i',
    input,
    '-filter_complex',
    hasAudio ? `${video};${audio}` : video,
    '-map',
    '[v]',
    ...(hasAudio ? ['-map', '[a]'] : []),
    ...videoArgs,
    ...pixFmt,
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-movflags',
    '+faststart',
    output
  ]
}

export const SEGMENT_EXTENSION = '.mp4'

/** 片段文件名（不含扩展名）：`采访_part3`、`采访_shot3`。 */
export function segmentBaseName(input: string, mode: SplitMode, index: number): string {
  const option: SplitModeOption = splitModeOption(mode)
  const stem = basename(input, extname(input))
  return `${stem}_${option.partWord}${index}`
}

/** 同名片段追加 ` [1]`、` [2]`…，与飞剪输出规划一致。 */
export function uniqueSegmentName(base: string, exists: (fileName: string) => boolean): string {
  for (let index = 0; index <= 10_000; index += 1) {
    const fileName = index === 0 ? `${base}${SEGMENT_EXTENSION}` : `${base} [${index}]${SEGMENT_EXTENSION}`
    if (!exists(fileName)) return fileName
  }
  throw new Error('同一目录下同名片段太多，无法保存结果。')
}

function compareText(a: string, b: string): number {
  if (a === b) return 0
  return a < b ? -1 : 1
}

/** 文件名自然排序：数字段按去前导零后的位数和逐位比较，文本小写。 */
export function naturalCompare(a: string, b: string): number {
  const pattern = /(\d+)/g
  type Part = [number, string]
  const key = (text: string): Part[] => {
    const parts: Part[] = []
    let last = 0
    for (const matched of text.matchAll(pattern)) {
      if (matched.index !== undefined && matched.index > last) {
        parts.push([0, text.slice(last, matched.index).toLowerCase()])
      }
      const digits = matched[0].replace(/^0+(?=\d)/, '')
      parts.push([1, digits])
      last = (matched.index ?? 0) + matched[0].length
    }
    if (last < text.length) parts.push([0, text.slice(last).toLowerCase()])
    return parts
  }
  const left = key(a)
  const right = key(b)
  for (let index = 0; index < left.length && index < right.length; index += 1) {
    const [leftNum, leftText] = left[index]!
    const [rightNum, rightText] = right[index]!
    const result =
      leftNum === 1 && rightNum === 1
        ? leftText.length !== rightText.length
          ? leftText.length - rightText.length
          : compareText(leftText, rightText)
        : compareText(leftText, rightText)
    if (result !== 0) return result
  }
  return left.length - right.length
}

/** 解析 ffprobe 的帧率字符串；读不到或非法时回退 30。 */
export function parseFrameRate(value: string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 30
  if (!value.includes('/')) {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 30
  }
  const parts = value.split('/')
  const numerator = Number(parts[0])
  const denominator = parts.length > 1 ? Number(parts[1]) : 1
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return 30
  const rate = numerator / denominator
  return Number.isFinite(rate) && rate > 0 ? rate : 30
}

export { SPLIT_MODES }
export type { ShotSensitivity }
