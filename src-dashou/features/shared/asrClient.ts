import { readFile } from 'node:fs/promises'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { SidecarRunner } from '../../sidecar.ts'
import { canceledError } from '../../lib/util.ts'

/** ASR 模型文件集合；任一缺失视为未就绪。 */
export interface AsrPaths {
  model: string
  tokens: string
  punctModel: string
  punctTokens: string
  vad: string
}

export interface AsrTranscriptWord {
  start: number
  end: number
  text: string
}

export interface AsrTranscriptLine {
  text: string
  words: AsrTranscriptWord[]
}

export interface AsrTranscriptFile {
  lines: AsrTranscriptLine[]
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

/** 解析 sidecar 转写 JSON：兼容 start/end/text 与飞剪的 s/e/t 简写，并保留整段标点文字。 */
export function parseAsrTranscript(raw: string): AsrTranscriptFile | null {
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
  const lines: AsrTranscriptLine[] = []
  for (const lineValue of linesValue) {
    const line = recordOf(lineValue)
    if (line === null || !Array.isArray(line.words)) continue
    const words: AsrTranscriptWord[] = []
    for (const wordValue of line.words) {
      const word = recordOf(wordValue)
      if (word === null) continue
      const text = stringField(word, ['text', 't']).trim()
      if (text === '') continue
      const start = numberField(word, ['start', 's'])
      const end = Math.max(start, numberField(word, ['end', 'e'], start))
      words.push({ start, end, text })
    }
    if (words.length > 0) lines.push({ text: stringField(line, ['text', 't']), words })
  }
  return { lines }
}

export interface ExtractAsrPcmOptions {
  bridge: FfmpegBridge
  args: string[]
  signal: AbortSignal
  failureMessage: string
  timeoutMs?: number
  maxLogBytes?: number
}

/** 用 ffmpeg 桥按给定参数抽取识别用音频；失败或取消按调用方给的结论报错。 */
export async function extractAsrPcm(options: ExtractAsrPcmOptions): Promise<void> {
  const { bridge, args, signal, failureMessage } = options
  const result = await bridge.run(args, signal, {
    maxLogBytes: options.maxLogBytes ?? 64 * 1024,
    timeoutMs: options.timeoutMs ?? 10 * 60_000
  })
  if (signal.aborted) throw canceledError()
  if (result.code !== 0) throw new Error(failureMessage)
}

export interface RunAsrSidecarOptions {
  sidecar: SidecarRunner
  paths: AsrPaths
  pcm: string
  out: string
  signal: AbortSignal
  onProgress: (value: number) => void
  failureMessage: string
}

/** 调随包 ASR 跑识别并读取结果 JSON；进度映射到 0..0.95，失败或取消抛出结论。 */
export async function runAsrSidecar(options: RunAsrSidecarOptions): Promise<AsrTranscriptFile> {
  const { sidecar, paths, pcm, out, signal, onProgress, failureMessage } = options
  const outcome = await sidecar.run(
    ['asr', pcm, paths.model, paths.tokens, paths.punctModel, paths.punctTokens, paths.vad, out],
    {
      signal,
      onProgress: (value) => onProgress(Math.min(0.95, value * 0.95))
    }
  )
  if (signal.aborted || outcome.aborted) throw canceledError()
  if (outcome.code !== 0) throw new Error(failureMessage)
  let raw = ''
  try {
    raw = await readFile(out, 'utf8')
  } catch {
    throw new Error(failureMessage)
  }
  const transcript = parseAsrTranscript(raw)
  if (transcript === null) throw new Error(failureMessage)
  return transcript
}
