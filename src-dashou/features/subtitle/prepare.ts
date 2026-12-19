import { stat } from 'node:fs/promises'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { asrAudioArgs } from '../shared/asrArgs.ts'
import { parseProbe } from '../sound/probeParse.ts'

export interface SubtitleAudio {
  pcm: string
  duration: number
}

const READ_FAILED = '这个文件读不出来，可能已损坏。'
const NO_AUDIO = '这个文件里没有声音，无法识别。'
const EXTRACT_FAILED = '从文件里提取声音没有成功，请再试一次。'

/** 探测文件有没有声音并抽 16k 单声道 PCM；时长取音频实际长度与探测时长中较长的。 */
export async function prepareSubtitleAudio(options: {
  bridge: FfmpegBridge
  input: string
  pcmPath: string
  signal: AbortSignal
}): Promise<SubtitleAudio> {
  const { bridge, input, pcmPath, signal } = options
  const probe = await bridge.run(['-hide_banner', '-i', input], signal, {
    timeoutMs: 30_000,
    maxLogBytes: 32 * 1024
  })
  if (signal.aborted) throw canceledError()
  const parsed = parseProbe(probe.logs)
  if (parsed === null) throw new Error(READ_FAILED)
  if (!parsed.hasAudio) throw new Error(NO_AUDIO)
  const extracted = await bridge.run(asrAudioArgs(input, pcmPath), signal, {
    timeoutMs: 10 * 60_000,
    maxLogBytes: 64 * 1024
  })
  if (signal.aborted) throw canceledError()
  if (extracted.code !== 0) throw new Error(EXTRACT_FAILED)
  const info = await stat(pcmPath).catch(() => null)
  if (info === null || !info.isFile() || info.size <= 0) throw new Error(EXTRACT_FAILED)
  const audioSeconds = info.size / 2 / 16000
  const duration = Math.max(audioSeconds, parsed.durationSeconds ?? 0)
  return { pcm: pcmPath, duration }
}
