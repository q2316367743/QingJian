import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { SidecarRunner } from '../../sidecar.ts'
import {
  extractAsrPcm,
  runAsrSidecar,
  type AsrPaths,
  type AsrTranscriptFile
} from '../shared/asrClient.ts'
import { asrAudioArgs } from '../shared/asrArgs.ts'
import type { ReviewItem } from './state.ts'

export const REVIEW_ASR_FAILURE = '口播没听成，这条的敏感说法没查。'

/** 转写行转成敏感词用的句子（开始时间、带标点的整句）；飞剪带 punctuated，这里用整句文本。 */
export function reviewTranscriptLines(file: AsrTranscriptFile): [number, string][] {
  const out: [number, string][] = []
  for (const line of file.lines) {
    const text = line.text.trim() !== '' ? line.text.trim() : line.words.map((word) => word.text).join('').trim()
    if (text === '') continue
    const start = line.words[0]?.start ?? 0
    out.push([Number.isFinite(start) && start > 0 ? start : 0, text])
  }
  return out
}

export async function listenReviewItem(options: {
  bridge: FfmpegBridge
  sidecar: SidecarRunner
  paths: AsrPaths
  item: ReviewItem
  tempDir: string
  index: number
  signal: AbortSignal
  onProgress: (value: number) => void
}): Promise<void> {
  const { bridge, sidecar, paths, item, tempDir, index, signal, onProgress } = options
  const pcm = join(tempDir, `voice_${index}.pcm`)
  const out = join(tempDir, `voice_${index}.json`)
  await extractAsrPcm({
    bridge,
    args: asrAudioArgs(item.path, pcm),
    signal,
    failureMessage: REVIEW_ASR_FAILURE
  })
  onProgress(0.05)
  const transcript = await runAsrSidecar({
    sidecar,
    paths,
    pcm,
    out,
    signal,
    onProgress: (value) => onProgress(Math.min(1, 0.05 + value)),
    failureMessage: REVIEW_ASR_FAILURE
  })
  item.lines = reviewTranscriptLines(transcript)
  item.words = 'done'
  onProgress(1)
}
