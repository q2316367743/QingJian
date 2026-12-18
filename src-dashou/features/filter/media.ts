import { randomUUID } from 'node:crypto'
import { open, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg'
import { CanceledError, canceledError } from '../../lib/util.ts'
import { parseProbe } from '../sound/probeParse.ts'
import { PATCH_SAMPLE_RATE } from './patch-files.ts'
import { filterHopLength, filterLevels, RmsAnalyzer, type FilterLevels, type VoiceSegment } from './rules.ts'

/** 过滤服务的媒体探测、PCM 分块读取与画面/声音流边界。 */

export interface FilterProbe {
  duration: number
  hasAudio: boolean
  hasVideo: boolean
  channels: number | null
  sampleRate: number | null
  bits: number | null
  frameRate: number
  videoEnd: number
  audioEnd: number
  videoStart: number
  audioStart: number
  videoTailPad: number
}

const DURATION_TAG = /\bDURATION\s*:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/i
const START_TAG = /\bstart\s+(-?\d+(?:\.\d+)?)/
const FPS_PATTERN = /(\d+(?:\.\d+)?)\s+fps\b/

function streamBlock(log: string, index: number): { line: string; block: string } | null {
  const rest = log.slice(index)
  const lineEnd = rest.indexOf('\n')
  const line = lineEnd < 0 ? rest : rest.slice(0, lineEnd)
  const after = lineEnd < 0 ? '' : rest.slice(lineEnd + 1)
  const end = after.search(/\n\s*(?:Stream #|Input #|Output #)/)
  return { line, block: end < 0 ? after : after.slice(0, end) }
}

function durationOf(log: string): { duration: number; hasDuration: boolean; start: number } {
  const base = parseProbe(log)
  const duration = base?.durationSeconds ?? 0
  const startMatch = /Duration:[^\n]*?\bstart:\s*(-?\d+(?:\.\d+)?)/.exec(log)
  const start = startMatch === null ? 0 : Number(startMatch[1])
  return {
    duration,
    hasDuration: base?.durationSeconds !== null && base?.durationSeconds !== undefined,
    start: Number.isFinite(start) ? start : 0
  }
}

function streamTiming(
  block: string,
  fallbackDuration: number,
  formatStart: number
): { start: number; end: number } {
  const startMatch = START_TAG.exec(block)
  const start = startMatch === null ? formatStart : Number(startMatch[1])
  const tag = DURATION_TAG.exec(block)
  let duration = fallbackDuration
  if (tag !== null) {
    duration = Number(tag[1]) * 3600 + Number(tag[2]) * 60 + Number(tag[3])
  }
  const okStart = Number.isFinite(start) ? start : formatStart
  return { start: okStart, end: okStart + Math.max(0, duration) }
}

/** 解析 `ffmpeg -hide_banner -i` 日志；拿不到输入时返回 null。 */
export function parseFilterProbe(log: string): FilterProbe | null {
  if (!log.includes('Input #')) return null
  const base = parseProbe(log)
  const format = durationOf(log)
  const videoIndex = log.search(/Stream #\d+:\d+[^:]*:\s*Video:\s*([^\n]+)/)
  const audioIndex = log.search(/Stream #\d+:\d+[^:]*:\s*Audio:\s*([^\n]+)/)
  if (base === null && videoIndex < 0 && audioIndex < 0) return null
  const video = videoIndex < 0 ? null : streamBlock(log, videoIndex)
  const audio = audioIndex < 0 ? null : streamBlock(log, audioIndex)
  const videoTiming = video === null ? null : streamTiming(video.block, format.duration, format.start)
  const audioTiming = audio === null ? null : streamTiming(audio.block, format.duration, format.start)
  const fpsMatch = video === null ? null : FPS_PATTERN.exec(video.line)
  const fps = fpsMatch === null ? 30 : Number(fpsMatch[1])
  const container = format.duration > 0 ? format.duration : Math.max(videoTiming?.end ?? 0, audioTiming?.end ?? 0)
  const audioEnd = audioTiming === null ? 0 : audioTiming.end
  const videoEnd = videoTiming === null ? 0 : videoTiming.end
  const duration = video === null ? (audioEnd > 0 ? audioEnd : container) : Math.max(container, audioEnd)
  return {
    duration,
    hasAudio: base?.hasAudio ?? false,
    hasVideo: video !== null,
    channels: base?.channels ?? null,
    sampleRate: base?.sampleRate ?? null,
    bits: base?.bits ?? null,
    frameRate: Number.isFinite(fps) && fps >= 1 && fps <= 120 ? fps : 30,
    videoEnd,
    audioEnd,
    videoStart: videoTiming?.start ?? 0,
    audioStart: audioTiming?.start ?? 0,
    videoTailPad: video !== null && audioEnd > videoEnd ? Math.max(0, audioEnd - videoEnd) : 0
  }
}

export async function probeFilterMedia(
  bridge: FfmpegBridge,
  input: string,
  signal: AbortSignal
): Promise<FilterProbe | null> {
  const result = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  return parseFilterProbe(result.logs)
}

/** 补录按成片声道把 48k 单声道 WAV 经 pan 复制成双声道，再抽 48k s16le 裸 PCM 量语音电平。 */
export function patchDetectAudioArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    'pan=stereo|c0=c0|c1=c0',
    '-ac',
    '2',
    '-ar',
    String(PATCH_SAMPLE_RATE),
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    output
  ]
}

/** 量补录在 pan 后双声道上的语音电平（平均每声道）；失败或取消不阻断出片，测不了返回 null。 */
export async function measurePatchLevels(
  bridge: FfmpegBridge,
  input: string,
  workDir: string,
  signal: AbortSignal
): Promise<FilterLevels | null> {
  const raw = join(workDir, `filter-patch-${randomUUID()}.s16le`)
  try {
    const result = await bridge.run(patchDetectAudioArgs(input, raw), signal, {
      timeoutMs: 10 * 60_000,
      maxLogBytes: 32 * 1024
    })
    if (signal.aborted) throw canceledError()
    if (result.code !== 0) return null
    const { rms } = await analyzeFilterPcm(raw, PATCH_SAMPLE_RATE)
    if (signal.aborted) throw canceledError()
    return rms.length === 0 ? null : filterLevels(rms)
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) throw canceledError()
    return null
  } finally {
    await rm(raw, { force: true }).catch(() => undefined)
  }
}

const CHUNK_BYTES = 8 * 1024 * 1024

/** 分块读取双声道 s16le 裸 PCM（默认 44.1k），单次读取不超过 8MB。 */
export async function analyzeFilterPcm(
  path: string,
  sampleRate = 44100
): Promise<{ rms: number[]; totalSamples: number }> {
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isFile() || info.size === 0) return { rms: [], totalSamples: 0 }
  const analyzer = new RmsAnalyzer(sampleRate)
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(CHUNK_BYTES)
    let offset = 0
    let carry: number | null = null
    while (offset < info.size) {
      const read = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, info.size - offset), offset)
      if (read.bytesRead <= 0) break
      offset += read.bytesRead
      let bytes = buffer.subarray(0, read.bytesRead)
      if (carry !== null) {
        const merged = Buffer.allocUnsafe(bytes.length + 1)
        merged[0] = carry
        bytes.copy(merged, 1)
        bytes = merged
        carry = null
      }
      if (bytes.length % 4 !== 0) {
        const usable = bytes.length - (bytes.length % 4)
        carry = bytes[usable] ?? null
        bytes = bytes.subarray(0, usable)
      }
      analyzer.addStereoBytes(bytes)
    }
  } finally {
    await handle.close().catch(() => undefined)
  }
  return { rms: analyzer.close(), totalSamples: analyzer.samples }
}

export async function runFilterFfmpeg(
  bridge: FfmpegBridge,
  args: string[],
  signal: AbortSignal,
  options: { durationSeconds?: number; maxLogBytes?: number; timeoutMs?: number } = {}
): Promise<void> {
  const result = await bridge.run(args, signal, {
    durationSeconds: options.durationSeconds,
    maxLogBytes: options.maxLogBytes ?? 64 * 1024,
    timeoutMs: options.timeoutMs
  })
  if (signal.aborted) throw canceledError()
  if (result.code !== 0) throw new Error('这个文件没能处理成功，请换个模式再试。')
}

export function validVoiceSegments(segments: readonly VoiceSegment[], duration: number): VoiceSegment[] {
  return segments.filter(([s, e]) => s >= 0 && e <= duration + 1e-6 && e - s >= 0.03)
}

export { filterHopLength }
