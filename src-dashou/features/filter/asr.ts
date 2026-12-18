import { readFile } from 'node:fs/promises'
import type { FfmpegBridge } from '../../ffmpeg'
import type { SidecarRunner } from '../../sidecar'
import { canceledError } from '../../lib/util.ts'
import { filterAsrAudioArgs } from './rules-complex.ts'
import { findRetakes, type Retake, type Transcript, type TranscriptWord } from './rules-retake.ts'

/** ASR 模型文件集合；任一缺失视为未就绪。 */
export interface AsrPaths {
  model: string
  tokens: string
  punctModel: string
  punctTokens: string
  vad: string
}

function recordOf(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) record[key] = entry
  return record
}

function numberField(record: Record<string, unknown>, keys: readonly string[], fallback = 0): number {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return fallback
}

function stringField(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string') return value
  }
  return ''
}

/** 解析 sidecar 转写 JSON：兼容 `lines[].words` 与飞剪 `lines[].words` 的 s/e/t 简写。 */
export function parseTranscript(raw: string): Transcript | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  const root = recordOf(parsed)
  if (root === null) return null
  const linesValue = root.lines
  if (!Array.isArray(linesValue)) return null
  const lines: Transcript['lines'] = []
  for (const lineValue of linesValue) {
    const line = recordOf(lineValue)
    if (line === null || !Array.isArray(line.words)) continue
    const words: TranscriptWord[] = []
    for (const wordValue of line.words) {
      const word = recordOf(wordValue)
      if (word === null) continue
      const text = stringField(word, ['text', 't']).trim()
      if (text === '') continue
      const start = numberField(word, ['start', 's'])
      const end = Math.max(start, numberField(word, ['end', 'e'], start))
      words.push({ start, end, text })
    }
    if (words.length > 0) lines.push({ words })
  }
  return { lines }
}

export interface ListenOptions {
  bridge: FfmpegBridge
  sidecar: SidecarRunner
  paths: AsrPaths
  input: string
  workDir: string
  index: number
  signal: AbortSignal
  onProgress: (value: number) => void
}

/** 抽 16k 单声道 PCM，调随包 ASR 得逐字稿与口误重说；失败时抛出可降级的结论。 */
export async function listenFilterFile(options: ListenOptions): Promise<Retake[]> {
  const { bridge, sidecar, paths, input, workDir, index, signal, onProgress } = options
  const pcm = `${workDir}/asr-${index}.pcm`
  const out = `${workDir}/asr-${index}.json`
  const extract = await bridge.run(filterAsrAudioArgs(input, pcm), signal, {
    maxLogBytes: 64 * 1024,
    timeoutMs: 10 * 60_000
  })
  if (signal.aborted) throw canceledError()
  if (extract.code !== 0) throw new Error('去口误暂时用不了，已跳过这一遍。')
  const outcome = await sidecar.run(
    ['asr', pcm, paths.model, paths.tokens, paths.punctModel, paths.punctTokens, paths.vad, out],
    {
      signal,
      onProgress: (value) => onProgress(Math.min(0.95, value * 0.95))
    }
  )
  if (signal.aborted || outcome.aborted) throw canceledError()
  if (outcome.code !== 0) throw new Error('去口误暂时用不了，已跳过这一遍。')
  let raw = ''
  try {
    raw = await readFile(out, 'utf8')
  } catch {
    throw new Error('去口误暂时用不了，已跳过这一遍。')
  }
  const transcript = parseTranscript(raw)
  if (transcript === null) throw new Error('去口误暂时用不了，已跳过这一遍。')
  onProgress(1)
  return findRetakes(transcript)
}
