/** 把异常转成给人看的一句话；core 已给结论时直接沿用。 */
export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

/** 去掉可能夹带的技术细节；没有可读结论时退回默认文案。 */
export function plainText(text: string, fallback: string): string {
  const value = typeof text === 'string' ? text.trim() : ''
  return value !== '' && /[\u3400-\u9fff]/.test(value) ? value : fallback
}

export function exportPlaceText(outputName: string): string {
  const name = typeof outputName === 'string' ? outputName.trim() : ''
  if (name === '') return '不选就存到桌面，多个文件会收进新建文件夹，原文件不会被改动。'
  return `成品会存进「${name}」。`
}
