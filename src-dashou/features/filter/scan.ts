import { stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import { FILTER_MODES } from '../../contracts/filter.ts'
import { CanceledError, canceledError, errorText } from '../../lib/util.ts'
import {
  FILTER_SAMPLE_RATE,
  detectVoiceSegments,
  filterBasePath,
  filterLevels,
  isFilterMedia,
  isFilterVideo
} from './rules.ts'
import { filterDetectAudioArgs } from './rules-complex.ts'
import { analyzeFilterPcm, probeFilterMedia, runFilterFfmpeg } from './media.ts'
import { buildEstimates, emptySegments, type FilterWorkItem } from './work.ts'

export const FILTER_MAX_FILES = 500

function relativeName(base: string, path: string): string {
  if (base === '') return basename(path)
  const rel = relative(base, path)
  if (rel === '' || rel.startsWith('..')) return basename(path)
  return rel.split(sep).join('/')
}

async function scanOne(
  ctx: PluginContext,
  bridge: FfmpegBridge,
  path: string,
  base: string,
  work: string,
  index: number,
  signal: AbortSignal
): Promise<FilterWorkItem> {
  const info = await stat(path).catch(() => null)
  const baseItem: FilterWorkItem = {
    path,
    name: basename(path),
    relative: relativeName(base, path),
    kind: isFilterVideo(path) ? 'video' : 'audio',
    size: info?.size ?? 0,
    duration: 0,
    usable: false,
    problem: '',
    noPauses: false,
    silent: false,
    levels: null,
    rms: [],
    totalSamples: 0,
    segments: emptySegments(),
    estimates: buildEstimates(emptySegments(), 0),
    retakes: [],
    retakesView: [],
    listened: false,
    patches: [],
    channels: 2,
    frameRate: 30,
    videoTailPad: 0,
    sourceBits: null
  }
  const probe = await probeFilterMedia(bridge, path, signal).catch((error: unknown) => {
    if (error instanceof CanceledError || signal.aborted) throw error
    return null
  })
  if (probe === null || probe.duration <= 0) {
    return { ...baseItem, problem: '这个文件读不了，已跳过。' }
  }
  if (!probe.hasAudio) {
    return {
      ...baseItem,
      duration: probe.duration,
      problem: '没有声音，跳过。',
      kind: probe.hasVideo ? 'video' : 'audio'
    }
  }
  const kind = probe.hasVideo ? 'video' : 'audio'
  const rawPath = join(work, `pcm-${index}.s16le`)
  try {
    await runFilterFfmpeg(bridge, filterDetectAudioArgs(path, rawPath), signal, {
      durationSeconds: probe.duration,
      maxLogBytes: 64 * 1024,
      timeoutMs: 15 * 60_000
    })
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) throw error
    ctx.log(`过滤读取声轨失败（${basename(path)}）：${errorText(error)}`, 'warn')
    return { ...baseItem, kind, duration: probe.duration, problem: '这个文件的声音没能读出来，已跳过。' }
  }
  const { rms, totalSamples } = await analyzeFilterPcm(rawPath).catch(() => ({ rms: [], totalSamples: 0 }))
  if (signal.aborted) throw canceledError()
  const levels = rms.length > 0 ? filterLevels(rms) : null
  const silent = levels?.silent ?? true
  const noPauses = !(levels?.separable ?? false)
  const segments = emptySegments()
  if (!silent && !noPauses) {
    for (const option of FILTER_MODES) {
      segments[option.id] = detectVoiceSegments(rms, {
        sampleRate: FILTER_SAMPLE_RATE,
        totalSamples,
        mode: option.id,
        levels: levels ?? undefined
      })
    }
  }
  const estimates = buildEstimates(segments, probe.duration)
  const problem = silent ? '没有声音，跳过。' : noPauses ? '分不出停顿，暂时剪不了。' : ''
  return {
    ...baseItem,
    kind,
    duration: probe.duration,
    usable: !silent,
    problem,
    noPauses,
    silent,
    levels,
    rms,
    totalSamples,
    segments,
    estimates,
    channels: probe.channels ?? 2,
    frameRate: probe.frameRate,
    videoTailPad: probe.videoTailPad,
    sourceBits: probe.bits
  }
}

export interface ScanFilesOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  files: string[]
  workDir: string
  signal: AbortSignal
  onProgress: (index: number, total: number) => void
  onItem: (item: FilterWorkItem, index: number, total: number) => void
}

/** 依次探测并分析每个媒体文件；单个文件读不了时保留带原因的条目，不阻断整批。 */
export async function scanFilterFiles(options: ScanFilesOptions): Promise<FilterWorkItem[]> {
  const { ctx, bridge, files, workDir, signal, onProgress, onItem } = options
  const base = files.length > 1 ? filterBasePath(files) : dirname(files[0]!)
  const items: FilterWorkItem[] = []
  for (let index = 0; index < files.length; index += 1) {
    if (signal.aborted) throw canceledError()
    onProgress(index, files.length)
    const item = await scanOne(ctx, bridge, files[index]!, base, workDir, index, signal)
    items.push(item)
    onItem(item, index, files.length)
  }
  return items
}

/** 只保留存在、媒体类型正确且不重复的路径，最多 500 个。 */
export async function normalizeFilterFiles(files: unknown): Promise<string[]> {
  const result: string[] = []
  if (!Array.isArray(files)) return result
  for (const raw of files) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const target = resolve(raw)
    if (!isFilterMedia(target) || result.includes(target)) continue
    const info = await stat(target).catch(() => null)
    if (info !== null && info.isFile()) result.push(target)
    if (result.length >= FILTER_MAX_FILES) break
  }
  return result
}
