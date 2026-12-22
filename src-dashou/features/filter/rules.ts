import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { FilterMode } from '../../contracts/filter.ts'

/**
 * 过滤纯规则：静音检测、断点吸附、预估与输出命名。
 * 逐项移植飞剪 `packages/core/lib/src/filter/filter.dart`，注释保留原函数名便于对照。
 */

export interface FilterModeParams {
  shortName: string
  silenceDb: number
  minSilenceDur: number
  headPadding: number
  tailPadding: number
  gapKeep: number
  fadeMs: number
}

/** 对齐 FilterMode 的音频参数。 */
export const FILTER_MODE_PARAMS: Record<FilterMode, FilterModeParams> = {
  steady: {
    shortName: '稳健',
    silenceDb: -29,
    minSilenceDur: 0.8,
    headPadding: 0.06,
    tailPadding: 0.14,
    gapKeep: 0.02,
    fadeMs: 8
  },
  refined: {
    shortName: '精炼',
    silenceDb: -32,
    minSilenceDur: 0.25,
    headPadding: 0.04,
    tailPadding: 0.12,
    gapKeep: 0.01,
    fadeMs: 6
  },
  compact: {
    shortName: '紧凑',
    silenceDb: -29,
    minSilenceDur: 0.15,
    headPadding: 0.03,
    tailPadding: 0.08,
    gapKeep: 0.005,
    fadeMs: 4
  }
}

export const FILTER_SAMPLE_RATE = 44100
const FRAME_MS = 20
const HOP_MS = 8

export function filterFrameLength(sampleRate: number): number {
  return Math.max(1, Math.floor((sampleRate * FRAME_MS) / 1000))
}

/** Dart 原实现是整数除法 `sr * 8 ~/ 1000`，44100 得到 352。 */
export function filterHopLength(sampleRate: number): number {
  return Math.max(1, Math.floor((sampleRate * HOP_MS) / 1000))
}

export const FILTER_VIDEO_EXTENSIONS = new Set([
  '.mp4', '.avi', '.mov', '.mkv', '.wmv', '.flv', '.webm', '.m4v', '.mpeg', '.mpg', '.3gp',
  '.3g2', '.f4v', '.vob', '.ts', '.mts', '.m2ts', '.divx', '.xvid', '.asf', '.rm', '.rmvb',
  '.ogv', '.mxf', '.dv'
])

export const FILTER_AUDIO_EXTENSIONS = new Set([
  '.mp3', '.wav', '.m4a', '.aac', '.wma', '.ogg', '.flac', '.alac', '.aiff', '.ape', '.opus',
  '.ac3', '.amr', '.mid', '.midi', '.pcm', '.au', '.ra', '.rm'
])

export function isFilterVideo(path: string): boolean {
  return FILTER_VIDEO_EXTENSIONS.has(extname(path).toLowerCase())
}

export function isFilterMedia(path: string): boolean {
  const ext = extname(path).toLowerCase()
  return FILTER_VIDEO_EXTENSIONS.has(ext) || FILTER_AUDIO_EXTENSIONS.has(ext)
}

export type VoiceSegment = [number, number]

/** 对齐 RmsAnalyzer：20ms 帧长、8ms 帧移，首尾补零，等价于 librosa center RMS。 */
export class RmsAnalyzer {
  readonly frameLength: number
  readonly hop: number
  readonly rms: number[] = []
  samples = 0
  private buf = new Float64Array(0)
  private len = 0
  private bufStart = 0
  private closed = false

  constructor(sampleRate: number) {
    this.frameLength = filterFrameLength(sampleRate)
    this.hop = filterHopLength(sampleRate)
    this.append(new Float64Array(Math.floor(this.frameLength / 2)))
  }

  /** 单声道 16 位采样。 */
  addInt16(chunk: Int16Array): void {
    const squares = new Float64Array(chunk.length)
    for (let i = 0; i < chunk.length; i += 1) {
      const v = chunk[i]! / 32768
      squares[i] = v * v
    }
    this.samples += chunk.length
    this.append(squares)
  }

  /** 双声道交错采样：左右平均能量，防反相抵消。 */
  addStereoInt16(interleaved: Int16Array): void {
    const n = Math.floor(interleaved.length / 2)
    const squares = new Float64Array(n)
    for (let i = 0; i < n; i += 1) {
      const l = interleaved[2 * i]! / 32768
      const r = interleaved[2 * i + 1]! / 32768
      squares[i] = (l * l + r * r) / 2
    }
    this.samples += n
    this.append(squares)
  }

  /** 分块读取的原始双声道小端 16 位字节：左右能量平均，防反相抵消。 */
  addStereoBytes(bytes: Uint8Array): void {
    const n = Math.floor(bytes.length / 4)
    const squares = new Float64Array(n)
    for (let i = 0; i < n; i += 1) {
      const at = i * 4
      const l = ((bytes[at]! | (bytes[at + 1]! << 8)) << 16 >> 16) / 32768
      const r = ((bytes[at + 2]! | (bytes[at + 3]! << 8)) << 16 >> 16) / 32768
      squares[i] = (l * l + r * r) / 2
    }
    this.samples += n
    this.append(squares)
  }

  close(): number[] {
    if (!this.closed) {
      this.closed = true
      this.append(new Float64Array(Math.floor(this.frameLength / 2)))
    }
    return this.rms
  }

  private append(squares: Float64Array): void {
    if (this.len + squares.length > this.buf.length) {
      const next = new Float64Array(Math.max(this.buf.length * 2, this.len + squares.length))
      next.set(this.buf.subarray(0, this.len))
      this.buf = next
    }
    this.buf.set(squares, this.len)
    this.len += squares.length
    this.drain()
  }

  private drain(): void {
    let t = this.rms.length
    while (t * this.hop + this.frameLength <= this.bufStart + this.len) {
      const from = t * this.hop - this.bufStart
      let sum = 0
      for (let i = from; i < from + this.frameLength; i += 1) sum += this.buf[i]!
      this.rms.push(Math.sqrt(sum / this.frameLength))
      t += 1
    }
    const keepFrom = t * this.hop - this.bufStart
    if (keepFrom > 0 && keepFrom <= this.len) {
      this.buf.set(this.buf.subarray(keepFrom, this.len), 0)
      this.len -= keepFrom
      this.bufStart += keepFrom
    }
  }
}

export const FILTER_REFERENCE_SPEECH_DB = -16
export const FILTER_MIN_CONTRAST_DB = 18

/** 对齐 FilterLevels：95% 是说话声，5% 是空白处。 */
export class FilterLevels {
  readonly speechDb: number
  readonly floorDb: number

  constructor(speechDb: number, floorDb: number) {
    this.speechDb = speechDb
    this.floorDb = floorDb
  }

  get contrastDb(): number {
    return this.speechDb - this.floorDb
  }

  get separable(): boolean {
    return this.contrastDb >= FILTER_MIN_CONTRAST_DB
  }

  get silent(): boolean {
    return this.speechDb < -60
  }

  /** 对齐 thresholdDb：`silenceDb + clamp(speechDb + 16, -30, 10)`。 */
  thresholdDb(mode: FilterMode): number {
    return FILTER_MODE_PARAMS[mode].silenceDb + clamp(this.speechDb - FILTER_REFERENCE_SPEECH_DB, -30, 10)
  }
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value))
}

function db(value: number): number {
  return value <= 1e-6 ? -120 : (20 * Math.log(value)) / Math.LN10
}

export function filterLevels(rms: readonly number[]): FilterLevels {
  if (rms.length === 0) return new FilterLevels(FILTER_REFERENCE_SPEECH_DB, -120)
  const sorted = rms.map(db).sort((a, b) => a - b)
  const at = (q: number): number => sorted[Math.round(q * (sorted.length - 1))]!
  return new FilterLevels(at(0.95), at(0.05))
}

/** 对齐 quietestFrame：在 [lo, hi] 里找最安静的一帧；相等时取离 fallback 近的。 */
export function quietestFrame(
  rms: readonly number[],
  hop: number,
  lo: number,
  hi: number,
  fallback: number
): number {
  if (hi <= lo || rms.length === 0) return fallback
  const a = clamp(Math.ceil(lo / hop), 0, rms.length - 1)
  const b = clamp(Math.floor(hi / hop), 0, rms.length - 1)
  if (b < a) return fallback
  let best = a
  for (let k = a; k <= b; k += 1) {
    const value = rms[k]!
    const bestValue = rms[best]!
    if (
      value < bestValue ||
      (value === bestValue && Math.abs(k * hop - fallback) < Math.abs(best * hop - fallback))
    ) {
      best = k
    }
  }
  return best * hop
}

const SNAP = 0.04
const MIN_CUT = 0.1

/** 对齐 detectVoiceSegments：阈值分段 → 合并短停顿 → 保护留白 → 断点吸附 → 合并短空档。 */
export function detectVoiceSegments(
  rms: readonly number[],
  options: {
    sampleRate: number
    totalSamples: number
    mode: FilterMode
    levels?: FilterLevels
  }
): VoiceSegment[] {
  const { sampleRate, totalSamples, mode } = options
  if (rms.length === 0 || totalSamples === 0 || sampleRate <= 0) return []
  const params = FILTER_MODE_PARAMS[mode]
  const hop = filterHopLength(sampleRate)
  const time = (index: number): number => (index * hop) / sampleRate
  const threshold = Math.pow(10, (options.levels ?? filterLevels(rms)).thresholdDb(mode) / 20)
  const minSilenceFrames = Math.max(1, Math.floor((params.minSilenceDur * sampleRate) / hop))
  const totalDuration = totalSamples / sampleRate

  const raw: Array<[number, number]> = []
  let inVoice = false
  let segStart = 0
  for (let i = 0; i < rms.length; i += 1) {
    const voice = rms[i]! >= threshold
    if (voice && !inVoice) {
      segStart = i
      inVoice = true
    } else if (!voice && inVoice) {
      raw.push([segStart, i])
      inVoice = false
    }
  }
  if (inVoice) raw.push([segStart, rms.length])
  if (raw.length === 0) return []

  const merged: Array<[number, number]> = [[raw[0]![0], raw[0]![1]]]
  for (const [s, e] of raw.slice(1)) {
    const last = merged[merged.length - 1]!
    if (s - last[1] < minSilenceFrames) last[1] = e
    else merged.push([s, e])
  }

  const lastFrame = Math.max(0, rms.length - 1)
  const result: VoiceSegment[] = []
  for (const [sf, ef] of merged) {
    const startIdx = Math.min(sf, lastFrame)
    const endIdx = Math.min(Math.max(ef, 0), lastFrame)
    let ts = Math.max(0, time(startIdx) - params.headPadding)
    let te = Math.min(totalDuration, time(endIdx) + params.tailPadding)
    ts = quietestFrame(rms, hop / sampleRate, Math.max(0, ts - SNAP), ts, ts)
    te = quietestFrame(rms, hop / sampleRate, te, Math.min(totalDuration, te + SNAP), te)
    if (te - ts >= 0.03) result.push([ts, te])
  }
  if (result.length === 0) return []

  const merged2: VoiceSegment[] = [[result[0]![0], result[0]![1]]]
  for (const [s, e] of result.slice(1)) {
    const last = merged2[merged2.length - 1]!
    if (s - last[1] < MIN_CUT) last[1] = Math.max(last[1], e)
    else merged2.push([s, e])
  }
  return merged2.filter(([s, e]) => e - s >= 0.03)
}

/** 对齐 _valid：裁剪到媒体时长，丢掉不足 0.03 秒的段。 */
export function validSegments(segments: readonly VoiceSegment[], mediaDuration: number): VoiceSegment[] {
  const out: VoiceSegment[] = []
  for (const [s, e] of segments) {
    if (s < mediaDuration && Math.min(mediaDuration, e) - Math.max(0, s) >= 0.03) {
      out.push([Math.max(0, s), Math.min(mediaDuration, e)])
    }
  }
  return out
}

/** 对齐 estimateFilteredDuration：有声总长 + 段间保留间隔。 */
export function estimateFilteredDuration(
  segments: readonly VoiceSegment[],
  mediaDuration: number,
  mode: FilterMode
): number {
  if (segments.length === 0 || mediaDuration <= 0) return mediaDuration
  const valid = validSegments(segments, mediaDuration)
  if (valid.length === 0) return mediaDuration
  const sum = valid.reduce((total, [s, e]) => total + (e - s), 0)
  return sum + FILTER_MODE_PARAMS[mode].gapKeep * (valid.length - 1)
}

/** 对齐 countRemovedSegments：含开头、结尾的静音。 */
export function countRemovedSegments(segments: readonly VoiceSegment[], mediaDuration: number): number {
  const valid = validSegments(segments, mediaDuration)
  if (valid.length === 0) return 0
  let count = valid.length - 1
  if (valid[0]![0] > 0.03) count += 1
  if (mediaDuration - valid[valid.length - 1]![1] > 0.03) count += 1
  return count
}

/** 对齐「值得剪」判定：几乎没停顿不值得剪，但口误/补录一定执行。 */
export function filterWorth(removedSeconds: number, originalSeconds: number): boolean {
  if (originalSeconds <= 0) return false
  const reduction = removedSeconds / originalSeconds
  return !(removedSeconds < 0.5 || (reduction < 0.01 && removedSeconds < 3))
}

export const FILTER_BATCH_FOLDER_PREFIX = '非丨过滤导出'
export const FILTER_PATCHED_NAME = '已补录'

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

/** 对齐 filterOutputPath：`名_稳健.mp4`，重名或等于源文件时加 `_1`、`_2`。 */
export function filterOutputPath(
  input: string,
  folder: string,
  mode: FilterMode | null,
  options: { extension: string; taken: (path: string) => boolean }
): string {
  const base = `${basename(input, extname(input))}_${mode === null ? FILTER_PATCHED_NAME : FILTER_MODE_PARAMS[mode].shortName}`
  let candidate = join(folder, `${base}${options.extension}`)
  for (let i = 1; options.taken(candidate) || samePath(candidate, input); i += 1) {
    candidate = join(folder, `${base}_${i}${options.extension}`)
  }
  return candidate
}

const OUTPUT_STEM = /_(稳健|精炼|紧凑)(_\d+)?$/
const PATCH_OUTPUT = /(_补录_\d{2,}\.wav|_已补录(_\d+)?\.[^.]+)$/i

function isWithin(root: string, path: string): boolean {
  const rel = relative(root, path)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/** 对齐 isFilterOutput：跳过本模块成品与导出目录。 */
export function isFilterOutput(path: string, options: { root?: string } = {}): boolean {
  const rel =
    options.root !== undefined && isWithin(options.root, path)
      ? relative(options.root, path)
      : basename(path)
  const parts = rel.split(sep).filter((item) => item !== '')
  if (parts.some((part) => part.startsWith('已过滤_'))) return true
  if (parts.slice(0, -1).some((part) => part.startsWith(`${FILTER_BATCH_FOLDER_PREFIX}_`))) return true
  if (options.root !== undefined && PATCH_OUTPUT.test(basename(path))) return true
  return OUTPUT_STEM.test(basename(path, extname(path)))
}

/** 对齐 filterBasePath：单个目录取该目录，多目录取公共前缀目录。 */
export function filterBasePath(files: readonly string[]): string {
  if (files.length === 0) return ''
  const dirs = new Set(files.map((file) => dirname(file)))
  if (dirs.size === 1) return dirname(files[0]!)
  const separator = files[0]!.includes('\\') ? '\\' : '/'
  let common = files[0]!.split(/[\\/]/)
  for (const file of files.slice(1)) {
    const parts = file.split(/[\\/]/)
    let i = 0
    while (i < common.length && i < parts.length && common[i] === parts[i]) i += 1
    common = common.slice(0, i)
  }
  if (common.length === 0) return ''
  const joined = common.join(separator)
  return joined === '' ? separator : joined
}
