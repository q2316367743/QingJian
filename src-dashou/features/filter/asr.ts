import type { FfmpegBridge } from '../../ffmpeg'
import type { SidecarRunner } from '../../sidecar'
import { extractAsrPcm, parseAsrTranscript, runAsrSidecar } from '../shared/asrClient.ts'
import type { AsrPaths as SharedAsrPaths } from '../shared/asrClient.ts'
import { filterAsrAudioArgs } from './rules-complex.ts'
import { findRetakes, type Retake, type Transcript } from './rules-retake.ts'

/** ASR 模型文件集合；任一缺失视为未就绪。 */
export type AsrPaths = SharedAsrPaths

/** 解析 sidecar 转写 JSON：兼容 `lines[].words` 与飞剪 `lines[].words` 的 s/e/t 简写。 */
export function parseTranscript(raw: string): Transcript | null {
  const parsed = parseAsrTranscript(raw)
  if (parsed === null) return null
  return { lines: parsed.lines.map((line) => ({ words: line.words })) }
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

const FAILURE_MESSAGE = '去口误暂时用不了，已跳过这一遍。'

/** 抽 16k 单声道 PCM，调随包 ASR 得逐字稿与口误重说；失败时抛出可降级的结论。 */
export async function listenFilterFile(options: ListenOptions): Promise<Retake[]> {
  const { bridge, sidecar, paths, input, workDir, index, signal, onProgress } = options
  const pcm = `${workDir}/asr-${index}.pcm`
  const out = `${workDir}/asr-${index}.json`
  await extractAsrPcm({
    bridge,
    args: filterAsrAudioArgs(input, pcm),
    signal,
    failureMessage: FAILURE_MESSAGE
  })
  const transcript = await runAsrSidecar({
    sidecar,
    paths,
    pcm,
    out,
    signal,
    onProgress,
    failureMessage: FAILURE_MESSAGE
  })
  onProgress(1)
  return findRetakes(transcript)
}
