export interface MediaProbe {
  durationSeconds: number | null
  hasAudio: boolean
  channels: number | null
  sampleRate: number | null
  bits: number | null
}

const DURATION_PATTERN = /Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/
const AUDIO_PATTERN = /Stream #\d+:\d+[^:]*:\s*Audio:\s*([^\n]+)/

function channelCount(line: string): number | null {
  if (/\bmono\b/.test(line)) return 1
  if (/\bstereo\b/.test(line)) return 2
  const matched = /(\d+)\s+channels?/.exec(line)
  return matched ? Number(matched[1]) : null
}

function bitDepth(line: string): number | null {
  const annotated = /\((\d+)\s*bit\)/.exec(line)
  if (annotated) return Number(annotated[1])
  const compact = /\b(s16|u16|s16p|s32|u32|s32p|s64|u64|s64p)\b/.exec(line)
  if (!compact) return null
  const token = compact[1]
  if (token.startsWith('s16') || token.startsWith('u16')) return 16
  if (token.startsWith('s32') || token.startsWith('u32')) return 24
  return 64
}

/** 解析 `ffmpeg -hide_banner -i` 的输出；解析不到时长或音频流也能拿到已识别字段。 */
export function parseProbe(log: string): MediaProbe | null {
  const durationMatch = DURATION_PATTERN.exec(log)
  const audioMatch = AUDIO_PATTERN.exec(log)
  if (durationMatch === null && audioMatch === null && !log.includes('Input #')) return null
  let durationSeconds: number | null = null
  if (durationMatch !== null) {
    durationSeconds =
      Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
  }
  const audioLine = audioMatch ? audioMatch[1] : ''
  const sampleRateMatch = audioMatch ? /(\d+)\s*Hz/.exec(audioLine) : null
  return {
    durationSeconds,
    hasAudio: audioMatch !== null,
    channels: audioMatch ? channelCount(audioLine) : null,
    sampleRate: sampleRateMatch ? Number(sampleRateMatch[1]) : null,
    bits: audioMatch ? bitDepth(audioLine) : null
  }
}
