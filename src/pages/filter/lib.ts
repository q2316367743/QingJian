import type { FilterPreviewInput, FilterPreviewResult } from '../../../src-dashou/contracts/filter'

/** 把异常转成给人看的一句话；core 已给结论时直接沿用。 */
export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

/** 时长文案：短于 1 分钟保留一位小数，长于 1 分钟按分秒显示。 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 秒'
  if (seconds < 60) return `${seconds.toFixed(1)} 秒`
  const whole = Math.round(seconds)
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  return rest === 0 ? `${minutes} 分` : `${minutes} 分 ${rest} 秒`
}

/** 把“分:秒”或纯秒数解析成秒；无效时返回 null。 */
export function parseTimecode(raw: string): number | null {
  const text = raw.trim().replace(/：/g, ':')
  if (text === '') return null
  const parts = text.split(':')
  if (parts.length > 2 || parts.some((part) => !/^\d+(?:\.\d+)?$/.test(part))) return null
  const seconds = parts.length === 2
    ? Number(parts[0]) * 60 + Number(parts[1])
    : Number(parts[0])
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

export function timecodeOf(seconds: number): string {
  const value = Math.max(0, seconds)
  const minutes = Math.floor(value / 60)
  const rest = value - minutes * 60
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`
}

let currentAudio: HTMLAudioElement | null = null

export function stopPreview(): void {
  if (currentAudio !== null) {
    currentAudio.pause()
    currentAudio = null
  }
}

/** 通过 core 取回一小段 WAV 字节并用音频元素播放。 */
export async function playPreview(
  load: (input: FilterPreviewInput) => Promise<FilterPreviewResult>,
  input: FilterPreviewInput
): Promise<void> {
  stopPreview()
  const result = await load(input)
  const audio = new Audio(`data:${result.mime};base64,${result.dataBase64}`)
  currentAudio = audio
  audio.addEventListener('ended', () => {
    if (currentAudio === audio) currentAudio = null
  })
  await audio.play().catch(() => {
    throw new Error('声音暂时放不出来，请再点一次试试。')
  })
}
