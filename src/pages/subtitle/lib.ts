import { writeText as writeClipboardText } from '@dashou/api/clipboardManager'

/** 把异常转成给人看的一句话；core 已给结论时直接沿用。 */
export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

/** 去掉 core 可能带回的技术细节；没有可读结论时退回默认文案。 */
export function plainText(text: string, fallback: string): string {
  const value = typeof text === 'string' ? text.trim() : ''
  return value !== '' && /[\u3400-\u9fff]/.test(value) ? value : fallback
}

export async function copyToClipboard(text: string): Promise<boolean> {
  const value = typeof text === 'string' ? text.trim() : ''
  if (value === '') return false
  try {
    await writeClipboardText(value)
    return true
  } catch {
    return false
  }
}

export function exportPlaceText(outputName: string): string {
  if (outputName === '') return '不选就存到桌面，每次新建一个文件夹放字幕文件。'
  return `会在「${outputName}」里新建一个文件夹放字幕文件。`
}
