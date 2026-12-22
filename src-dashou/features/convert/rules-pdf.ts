import { basename, extname, join, resolve } from 'node:path'
import { isSafeNamePart, isSafeSuffix, safeBaseName } from './safety.ts'
import {
  PDF_ACTION_OPTIONS,
  PDF_IMAGE_MAX_EDGE,
  PDF_RENDER_DPI,
  PDF_RENDER_MAX_EDGE,
  pdfPageSizeForImage,
  pdfRenderSize
} from '../../contracts/convert.ts'

export {
  PDF_IMAGE_MAX_EDGE,
  PDF_RENDER_DPI,
  PDF_RENDER_MAX_EDGE,
  pdfPageSizeForImage,
  pdfRenderSize
}

/**
 * PDF 规则（移植自飞剪 `convert/convert.dart`）：动作选项、目录名、页码后缀、页面尺寸。
 * 纯函数、无 I/O；PDF 渲染/编辑由窗口内的 JS 库完成，core 只负责规则与落盘。
 */

export type PdfAction = 'toJpg' | 'toPng' | 'split' | 'merge'

export interface PdfActionInfo {
  action: PdfAction
  label: string
  description: string
  usage: string
}

export const PDF_ACTIONS: PdfActionInfo[] = PDF_ACTION_OPTIONS.map((item) => ({
  action: item.action === 'pdf-to-jpg' ? 'toJpg' : item.action === 'pdf-to-png' ? 'toPng' : item.action === 'pdf-split' ? 'split' : 'merge',
  label: item.label,
  description: item.description,
  usage: item.usage
}))

export function pdfActionToImage(action: PdfAction): boolean {
  return action === 'toJpg' || action === 'toPng'
}

function stamp(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

export function pdfFolderName(now: Date): string {
  return `非丨PDF_${stamp(now)}`
}

/** 页码后缀：`_第03页`；位数跟着总页数走（至少两位），只有一页时不加。 */
export function pdfPageSuffix(page: number, total: number): string {
  if (total <= 1) return ''
  const digits = Math.max(2, String(total).length)
  return `_第${String(page).padStart(digits, '0')}页`
}

function samePath(a: string, b: string): boolean {
  return resolve(a) === resolve(b)
}

/** 成品路径：`文件夹/名字后缀.扩展名`；重名或会盖掉原文件时加 `_1`、`_2`。 */
export function pdfOutputPath(
  input: string,
  folder: string,
  options: { suffix?: string; extension: string; taken: (candidate: string) => boolean }
): string {
  const source = safeBaseName(input)
  const suffix = options.suffix ?? ''
  if (source === null || !isSafeSuffix(suffix) || !isSafeNamePart(options.extension)) {
    throw new Error('文件名不合适，请重试。')
  }
  const base = `${basename(source, extname(source))}${suffix}`
  let candidate = join(folder, `${base}${options.extension}`)
  for (let index = 1; options.taken(candidate) || samePath(candidate, input); index += 1) {
    candidate = join(folder, `${base}_${index}${options.extension}`)
  }
  return candidate
}
