import { extname } from 'node:path'
import type { FilterMode } from '../../contracts/filter.ts'
import {
  FILTER_MODE_PARAMS,
  FILTER_SAMPLE_RATE,
  validSegments,
  type VoiceSegment
} from './rules.ts'

/**
 * 过滤的 FFmpeg 滤镜图与命令参数。
 * 对齐飞剪 `filter.dart` 的 buildFilterComplex / filterVideoArgs / filterAudioArgs / 输出扩展名。
 */

export interface FilterComplexOptions {
  video: boolean
  frameRate?: number
  videoTailPad?: number
}

export type FilterComplexArg =
  | { kind: 'new'; file: string }
  | { kind: 'old'; file: string }
  | { kind: 'inline'; text: string }

function fpsOf(frameRate: number | undefined): { value: number; text: string } {
  const raw = frameRate ?? 30
  const value = Number.isFinite(raw) && raw >= 1 && raw <= 120 ? Math.min(raw, 60) : 30
  const text = value === Math.round(value) ? value.toFixed(0) : value.toFixed(6)
  return { value, text }
}

function fixed(value: number, digits: number): string {
  return value.toFixed(digits)
}

/** 对齐 buildFilterComplex：视频输出 `[vout][aout]`，音频输出 `[aout]`；无有效段返回 null。 */
export function buildFilterComplex(
  segments: readonly VoiceSegment[],
  mediaDuration: number,
  mode: FilterMode,
  options: FilterComplexOptions
): string | null {
  const valid = validSegments(segments, mediaDuration)
  if (valid.length === 0) return null
  const params = FILTER_MODE_PARAMS[mode]
  const video = options.video === true
  const n = valid.length
  const fps = fpsOf(options.frameRate)
  const partsV: string[] = []
  const partsA: string[] = []
  if (video) {
    const tailPad = options.videoTailPad ?? 0
    const tail = tailPad > 0 ? `,tpad=stop_mode=clone:stop_duration=${fixed(tailPad, 6)}` : ''
    const splits = Array.from({ length: n }, (_, i) => `[vs${i}]`).join('')
    partsV.push(`[0:V:0]fps=${fps.text}:start_time=0${tail},split=${n}${splits}`)
  }
  const aSplits = Array.from({ length: n }, (_, i) => `[as${i}]`).join('')
  partsA.push(`[0:a:0]aresample=async=1:first_pts=0,asplit=${n}${aSplits}`)
  for (let i = 0; i < n; i += 1) {
    const [s, e] = valid[i]!
    const dur = Math.max(0.001, e - s)
    const fade = Math.min(params.fadeMs / 1000, Math.max(0.001, dur / 2))
    const fadeOutStart = Math.max(0, dur - fade)
    const pad = i < n - 1 ? params.gapKeep : 0
    const ss = fixed(s, 6)
    const es = fixed(e, 6)
    if (video) {
      partsV.push(
        `[vs${i}]trim=start=${ss}:end=${es},setpts=PTS-STARTPTS` +
          `${pad > 0 ? `,tpad=stop_mode=clone:stop_duration=${fixed(pad, 6)}` : ''}[v${i}]`
      )
    }
    partsA.push(
      `[as${i}]atrim=start=${ss}:end=${es},asetpts=PTS-STARTPTS,` +
        `afade=t=in:st=0:d=${fixed(fade, 4)},` +
        `afade=t=out:st=${fixed(fadeOutStart, 6)}:d=${fixed(fade, 4)}` +
        `${pad > 0 ? `,apad=pad_dur=${fixed(pad, 6)}` : ''}[a${i}]`
    )
  }
  if (video) {
    const ins = Array.from({ length: n }, (_, i) => `[v${i}][a${i}]`).join('')
    return [
      ...partsV,
      ...partsA,
      `${ins}concat=n=${n}:v=1:a=1[vcat][aout]`,
      '[vcat]scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1[vout]'
    ].join(';')
  }
  const ins = Array.from({ length: n }, (_, i) => `[a${i}]`).join('')
  return [...partsA, `${ins}concat=n=${n}:v=0:a=1[aout]`].join(';')
}

/** 对齐 filterDetectAudioArgs：提取 44.1k 双声道 16 位裸数据到文件。 */
export function filterDetectAudioArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    'aresample=async=1:first_pts=0',
    '-ac',
    '2',
    '-ar',
    String(FILTER_SAMPLE_RATE),
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    output
  ]
}

/** 对齐 asrAudioArgs：16k 单声道 16 位 PCM。 */
export function filterAsrAudioArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    'aresample=async=1:first_pts=0',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    output
  ]
}

function complexArg(arg: FilterComplexArg): string[] {
  if (arg.kind === 'new') return ['-/filter_complex', arg.file]
  if (arg.kind === 'old') return ['-filter_complex_script', arg.file]
  return ['-filter_complex', arg.text]
}

/** 对齐 filterVideoArgs：H.264 veryfast crf20 + AAC 192k，mp4/mov/m4v 加 faststart。 */
export function filterVideoArgs(input: string, output: string, complex: FilterComplexArg): string[] {
  const ext = extname(output).toLowerCase()
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    ...complexArg(complex),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '44100',
    '-ac',
    '2',
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '1024',
    ...(ext === '.mp4' || ext === '.mov' || ext === '.m4v' ? ['-movflags', '+faststart'] : []),
    output
  ]
}

/** 对齐 filterAudioArgs：按输出扩展名选择编码器，高位数源保留 24 位。 */
export function filterAudioArgs(
  input: string,
  output: string,
  complex: FilterComplexArg,
  options: { sourceBits?: number | null } = {}
): string[] {
  const hiRes = (options.sourceBits ?? 16) > 16
  const ext = extname(output).toLowerCase()
  let codec: string[]
  if (ext === '.wav') codec = ['-c:a', hiRes ? 'pcm_s24le' : 'pcm_s16le']
  else if (ext === '.flac') codec = ['-c:a', 'flac', '-sample_fmt', hiRes ? 's32' : 's16']
  else if (ext === '.mp3') codec = ['-c:a', 'libmp3lame', '-q:a', '2']
  else if (ext === '.ogg') codec = ['-c:a', 'libvorbis', '-q:a', '5']
  else if (ext === '.opus') codec = ['-c:a', 'libopus', '-b:a', '128k']
  else if (ext === '.wma') codec = ['-c:a', 'wmav2', '-b:a', '192k']
  else codec = ['-c:a', 'aac', '-b:a', '192k']
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    ...complexArg(complex),
    '-map',
    '[aout]',
    ...codec,
    output
  ]
}

/** 对齐 filterOutputExtension：写不进 H.264/AAC 的容器换成 mp4/m4a。 */
export function filterOutputExtension(input: string, options: { video: boolean }): string {
  const ext = extname(input).toLowerCase()
  if (options.video) {
    return ext === '.mp4' || ext === '.mov' || ext === '.mkv' || ext === '.m4v' ? ext : '.mp4'
  }
  return ['.wav', '.flac', '.mp3', '.ogg', '.opus', '.wma', '.m4a', '.aac'].includes(ext) ? ext : '.m4a'
}

/** 对齐 withPatchInputs：把补录 WAV 排在原片之后作为额外输入。 */
export function withPatchInputs(args: string[], patches: readonly string[]): string[] {
  const at = args.indexOf('-i') + 2
  return [...args.slice(0, at), ...patches.flatMap((file) => ['-i', file]), ...args.slice(at)]
}
