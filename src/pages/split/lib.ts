/** 随机变速开启后的说明文案。 */
export const SPEED_HINT = '速度在 0.95 倍到 1.05 倍之间随机'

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

/** 去掉 core 可能带回的技术细节；没有可读结论时退回默认文案。 */
export function plainText(text: string, fallback: string): string {
  const value = typeof text === 'string' ? text.trim() : ''
  return value !== '' && /[\u3400-\u9fff]/.test(value) ? value : fallback
}

/** 片段行的补充说明：时长，变速时带上倍率。 */
export function clipMeta(start: number, end: number, speed: number): string {
  const span = formatDuration(Math.max(0, end - start))
  if (Number.isFinite(speed) && Math.abs(speed - 1) >= 0.0001) {
    return `${span} · 变速 ${speed.toFixed(2)}x`
  }
  return span
}
