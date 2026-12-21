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

/** 时间线时钟：分:秒，可选一位小数。 */
export function formatClock(seconds: number, showTenths = false): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  const whole = Math.floor(safe)
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  const base = `${minutes}:${String(rest).padStart(2, '0')}`
  if (!showTenths) return base
  const tenths = Math.floor((safe - whole) * 10)
  return `${base}.${tenths}`
}
