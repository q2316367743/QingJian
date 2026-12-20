import { basename, extname, join, resolve } from 'node:path'
import type { SeparateMode, SoundAction } from '../../types'
import { AUDIO_FILE_EXTENSIONS } from '../../contracts/media.ts'
import { ALIGN_FILTER } from './rules-extract.ts'

export type { AudioFormat } from './rules-extract.ts'
export {
  ALIGN_FILTER,
  audioFormatExtension,
  audioFormatCodecArgs,
  extractAudioArgs,
  MIYIN_BATCH_FOLDER_PREFIX,
  timestampedFolderName
} from './rules-extract.ts'

/**
 * 密音纯规则（无 I/O）：移植自飞剪 `packages/core/lib/src/miyin/sound.dart` 与
 * `miyin.dart`，参数、命名与判断保持一一对应；文件遍历、ffmpeg 执行在 service 层。
 */

export const SOUND_ACTIONS: SoundAction[] = ['extract', 'loudness', 'denoise', 'separate']

export interface SoundActionInfo {
  id: SoundAction
  label: string
  description: string
  usage: string
}

export const SOUND_ACTION_INFO: Record<SoundAction, SoundActionInfo> = {
  extract: { id: 'extract', label: '提取音频', description: '视频的声音存成 WAV', usage: '剪辑、配音用' },
  loudness: { id: 'loudness', label: '音量统一', description: '忽大忽小调成一样响', usage: '多条素材、合集' },
  denoise: { id: 'denoise', label: '降噪', description: '去掉底噪、电流声', usage: '口播、录屏、网课' },
  separate: { id: 'separate', label: '人声分离', description: '人声、配乐各存一份', usage: '去背景音乐、要伴奏' }
}

export const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mov', '.avi', '.3gp', '.mkv', '.flv', '.wmv', '.mpeg',
  '.mpg', '.webm', '.h264', '.rm', '.rmvb', '.vob', '.ts', '.m4v', '.mts', '.m2ts'
])

export const AUDIO_EXTENSIONS = new Set(AUDIO_FILE_EXTENSIONS)

export function lowerExtension(path: string): string {
  return extname(path).toLowerCase()
}

export function isVideoFile(path: string): boolean {
  return VIDEO_EXTENSIONS.has(lowerExtension(path))
}

export function isAudioFile(path: string): boolean {
  return AUDIO_EXTENSIONS.has(lowerExtension(path))
}

export function isSoundFile(path: string): boolean {
  return isVideoFile(path) || isAudioFile(path)
}

export function soundSuffix(action: SoundAction): string {
  if (action === 'loudness') return '_音量统一'
  if (action === 'denoise') return '_降噪'
  return ''
}

export interface SoundOutput {
  extension: string
  audioArgs: string[]
  video: boolean
}

/** 降噪、音量统一处理完存成什么：视频保持常见容器只换音轨，音频尽量保持原格式。 */
export function soundOutputFor(input: string, options?: { bits?: number }): SoundOutput {
  const ext = lowerExtension(input)
  if (isVideoFile(input)) {
    const aac = ['-c:a', 'aac', '-b:a', '256k']
    if (ext === '.mp4' || ext === '.m4v' || ext === '.mov') {
      return { extension: ext, audioArgs: [...aac, '-movflags', '+faststart'], video: true }
    }
    return { extension: '.mkv', audioArgs: aac, video: true }
  }
  const hiRes = (options?.bits ?? 16) > 16
  switch (ext) {
    case '.flac':
      return { extension: '.flac', audioArgs: ['-c:a', 'flac', '-sample_fmt', hiRes ? 's32' : 's16'], video: false }
    case '.mp3':
      return { extension: '.mp3', audioArgs: ['-c:a', 'libmp3lame', '-b:a', '320k'], video: false }
    case '.m4a':
    case '.aac':
    case '.m4b':
      return {
        extension: '.m4a',
        audioArgs: ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart'],
        video: false
      }
    case '.ogg':
    case '.oga':
      return { extension: '.ogg', audioArgs: ['-c:a', 'libvorbis', '-b:a', '320k'], video: false }
    case '.opus':
      return { extension: '.opus', audioArgs: ['-c:a', 'libopus', '-b:a', '128k'], video: false }
    default:
      return {
        extension: '.wav',
        audioArgs: ['-c:a', hiRes ? 'pcm_s24le' : 'pcm_s16le', '-rf64', 'auto'],
        video: false
      }
  }
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

function stemOf(input: string): string {
  const rawName = basename(input)
  const dot = rawName.lastIndexOf('.')
  return dot > 0 ? rawName.slice(0, dot) : rawName
}

/**
 * 音量统一 / 降噪成品路径：`文件夹/名字_后缀.ext`；重名或者会盖掉原文件时加 `_1`、`_2`（最多 1000 次）。
 */
export function soundOutputPath(
  input: string,
  folder: string,
  options: {
    action: SoundAction
    extension: string
    taken: (candidate: string) => boolean
  }
): string {
  const { action, extension, taken } = options
  const base = `${stemOf(input)}${soundSuffix(action)}`
  let candidate = join(folder, `${base}${extension}`)
  for (let index = 1; taken(candidate) || samePath(candidate, input); index += 1) {
    if (index > 1000) throw new Error('同一目录下同名文件太多，无法保存结果。')
    candidate = join(folder, `${base}_${index}${extension}`)
  }
  return candidate
}

/**
 * 提取音频成品路径（移植飞剪 OutputPlanner）：同批撞名加 ` [1]`、` [2]`，也会避开源文件。
 * 轻剪不做目录结构保留，统一写进同一输出文件夹。
 */
export function extractOutputPath(
  input: string,
  folder: string,
  options: {
    extension: string
    taken: (candidate: string) => boolean
  }
): string {
  const { extension, taken } = options
  const base = stemOf(input)
  let candidate = join(folder, `${base}${extension}`)
  for (let index = 1; taken(candidate) || samePath(candidate, input); index += 1) {
    if (index > 1000) throw new Error('同一目录下同名文件太多，无法保存结果。')
    candidate = join(folder, `${base} [${index}]${extension}`)
  }
  return candidate
}

// ---------------------------------------------------------------------------
// 音量统一
// ---------------------------------------------------------------------------

export const LOUDNESS_TARGET = -16
export const LOUDNESS_PEAK = -1.5

export interface LoudnessStats {
  integrated: number
  truePeak: number
  range: number
  threshold: number
  offset: number
}

export function isSilent(stats: LoudnessStats): boolean {
  return !Number.isFinite(stats.integrated) || stats.integrated < -69
}

export function isAlreadyThere(stats: LoudnessStats): boolean {
  return Math.abs(stats.integrated - LOUDNESS_TARGET) < 0.5 && stats.truePeak <= LOUDNESS_PEAK + 0.1
}

/** 第一遍只量不改，JSON 出现在日志末尾。 */
export function loudnessMeasureArgs(input: string): string[] {
  return [
    '-hide_banner',
    '-nostats',
    '-i',
    input,
    '-vn',
    '-sn',
    '-dn',
    '-af',
    `loudnorm=I=${LOUDNESS_TARGET}:TP=${LOUDNESS_PEAK}:LRA=11:print_format=json`,
    '-f',
    'null',
    '-'
  ]
}

export function parseLoudness(log: string): LoudnessStats | null {
  const start = log.lastIndexOf('{')
  const end = log.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(log.slice(start, end + 1))
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const fields = new Map<string, unknown>(Object.entries(parsed))
  const number = (key: string): number | null => {
    const raw = fields.get(key)
    const value = typeof raw === 'string' ? raw : typeof raw === 'number' ? String(raw) : ''
    if (value === '-inf') return Number.NEGATIVE_INFINITY
    if (value === 'inf') return Number.POSITIVE_INFINITY
    if (value.trim() === '') return null
    const parsedNumber = Number(value)
    return Number.isFinite(parsedNumber) || parsedNumber === Number.POSITIVE_INFINITY || parsedNumber === Number.NEGATIVE_INFINITY
      ? parsedNumber
      : null
  }
  const integrated = number('input_i')
  const truePeak = number('input_tp')
  const range = number('input_lra')
  const threshold = number('input_thresh')
  const offset = number('target_offset')
  if (
    integrated === null ||
    truePeak === null ||
    range === null ||
    threshold === null ||
    offset === null
  ) {
    return null
  }
  return { integrated, truePeak, range, threshold, offset }
}

/** 第二遍滤镜：按量出来的数整体调音量，动态范围不小于量出来的值。 */
export function loudnessFilter(stats: LoudnessStats): string {
  const f = (value: number): string => value.toFixed(2)
  const lra = Math.min(50, Math.max(7, stats.range))
  return `loudnorm=I=${LOUDNESS_TARGET}:TP=${LOUDNESS_PEAK}:LRA=${f(lra)}`
    + `:measured_I=${f(stats.integrated)}:measured_TP=${f(stats.truePeak)}`
    + `:measured_LRA=${f(stats.range)}:measured_thresh=${f(stats.threshold)}`
    + `:offset=${f(stats.offset)}:linear=true`
}

export function loudnessSampleRate(sampleRate: number | null | undefined, format: SoundOutput): number {
  if (format.extension === '.opus') return 48000
  if (sampleRate === null || sampleRate === undefined || sampleRate < 8000) return 48000
  return sampleRate > 96000 ? 96000 : sampleRate
}

export function loudnessApplyArgs(options: {
  input: string
  output: string
  stats: LoudnessStats
  format: SoundOutput
  sampleRate?: number | null
}): string[] {
  const { input, output, stats, format, sampleRate } = options
  return [
    '-y',
    '-i',
    input,
    ...(format.video ? ['-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy'] : ['-vn']),
    '-sn',
    '-dn',
    '-af',
    loudnessFilter(stats),
    '-ar',
    String(loudnessSampleRate(sampleRate, format)),
    ...format.audioArgs,
    output
  ]
}

// ---------------------------------------------------------------------------
// 降噪
// ---------------------------------------------------------------------------

export const DENOISE_SAMPLE_RATE = 48000

export function denoiseChannels(sourceChannels: number | null | undefined): number {
  return (sourceChannels ?? 2) <= 1 ? 1 : 2
}

export function denoiseDecodeArgs(options: { input: string; output: string; channels: number }): string[] {
  const { input, output, channels } = options
  return [
    '-y',
    '-i',
    input,
    '-vn',
    '-sn',
    '-dn',
    '-af',
    ALIGN_FILTER,
    '-ac',
    String(channels),
    '-ar',
    String(DENOISE_SAMPLE_RATE),
    '-f',
    'f32le',
    '-c:a',
    'pcm_f32le',
    output
  ]
}

/** 降噪子命令参数：denoise <输入> <模型> <输出> <线程数> [声道数]，声道数对应子进程的第 5 个业务参数。 */
export function denoiseSidecarArgs(options: {
  input: string
  model: string
  output: string
  threads: number
  channels: number
}): string[] {
  const { input, model, output, threads, channels } = options
  return ['denoise', input, model, output, String(threads), String(channels)]
}

export function denoiseEncodeArgs(options: {
  source: string
  pcm: string
  output: string
  channels: number
  format: SoundOutput
}): string[] {
  const { source, pcm, output, channels, format } = options
  return [
    '-y',
    '-f',
    'f32le',
    '-ar',
    String(DENOISE_SAMPLE_RATE),
    '-ac',
    String(channels),
    '-i',
    pcm,
    ...(format.video ? ['-i', source, '-map', '1:v:0', '-map', '0:a:0', '-c:v', 'copy'] : []),
    '-sn',
    '-dn',
    ...format.audioArgs,
    output
  ]
}

// ---------------------------------------------------------------------------
// 人声分离
// ---------------------------------------------------------------------------

export const SEPARATE_SAMPLE_RATE = 44100
export const DEFAULT_SEPARATE_MODE: SeparateMode = 'both'

export const SEPARATE_MODE_INFO: Record<SeparateMode, { label: string; description: string }> = {
  vocals: { label: '只要人声', description: '去掉背景音乐' },
  music: { label: '只要配乐', description: '去掉说话声' },
  both: { label: '两份都要', description: '各存一个 WAV' }
}

export function keepsVocals(mode: SeparateMode): boolean {
  return mode !== 'music'
}

export function keepsMusic(mode: SeparateMode): boolean {
  return mode !== 'vocals'
}

export function separateDecodeArgs(options: { input: string; output: string }): string[] {
  return [
    '-y',
    '-i',
    options.input,
    '-vn',
    '-sn',
    '-dn',
    '-af',
    ALIGN_FILTER,
    '-ac',
    '2',
    '-ar',
    String(SEPARATE_SAMPLE_RATE),
    '-f',
    'f32le',
    '-c:a',
    'pcm_f32le',
    options.output
  ]
}

export function separateEncodeArgs(options: { pcm: string; output: string }): string[] {
  return [
    '-y',
    '-f',
    'f32le',
    '-ar',
    String(SEPARATE_SAMPLE_RATE),
    '-ac',
    '2',
    '-i',
    options.pcm,
    '-c:a',
    'pcm_s16le',
    '-rf64',
    'auto',
    options.output
  ]
}

/**
 * 分出来的文件：`名字_人声.wav`、`名字_伴奏.wav`；有一个重名就本次保留的输出一起加序号。
 * 只留一份时只看留下的那个重不重名；自动合成视频时按模式规划对应成片（人声 / 配乐）。
 */
export function separateOutputPaths(
  input: string,
  folder: string,
  options: {
    taken: (candidate: string) => boolean
    mode?: SeparateMode
    videoExtension?: string
  }
): { vocals: string; music: string; videoVocals: string | null; videoMusic: string | null } {
  const { taken, mode = DEFAULT_SEPARATE_MODE, videoExtension } = options
  const name = stemOf(input)
  for (let index = 0; index <= 1000; index += 1) {
    const base = index === 0 ? name : `${name}_${index}`
    const vocals = join(folder, `${base}_人声.wav`)
    const music = join(folder, `${base}_伴奏.wav`)
    const videoVocals =
      videoExtension === undefined || !keepsVocals(mode) ? null : join(folder, `${base}_人声${videoExtension}`)
    const videoMusic =
      videoExtension === undefined || !keepsMusic(mode) ? null : join(folder, `${base}_伴奏${videoExtension}`)
    const kept: string[] = []
    if (keepsVocals(mode)) kept.push(vocals)
    if (keepsMusic(mode)) kept.push(music)
    if (videoVocals !== null) kept.push(videoVocals)
    if (videoMusic !== null) kept.push(videoMusic)
    const clash = kept.some((candidate) => taken(candidate) || samePath(candidate, input))
    if (!clash) return { vocals, music, videoVocals, videoMusic }
  }
  throw new Error('同一目录下同名文件太多，无法保存结果。')
}

/** 把分离出的 WAV 合回原视频：画面直接复制，音轨按视频容器重新编码为 AAC。 */
export function separateMergeArgs(options: { source: string; audio: string; output: string }): string[] {
  const format = soundOutputFor(options.source)
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    options.source,
    '-i',
    options.audio,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-sn',
    '-dn',
    ...format.audioArgs,
    options.output
  ]
}
