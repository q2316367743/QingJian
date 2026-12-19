import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { TextDecoder } from 'node:util'
import type { SubtitleScriptView } from '../../contracts/subtitle.ts'
import { cleanScript } from '../asr/align.ts'

const SCRIPT_READ_FAILED = '读不出这份文字稿，请换一份再试。'

function scriptReadError(cause: unknown): Error {
  return new Error(SCRIPT_READ_FAILED, { cause })
}

/** 读入口播稿文件：只认 UTF-8 文字，去掉 Markdown/时间行等记号后必须还有字。 */
export async function readSubtitleScriptFile(path: string): Promise<SubtitleScriptView> {
  let bytes: Buffer
  try {
    bytes = await readFile(path)
  } catch (error) {
    throw scriptReadError(error)
  }
  let raw = ''
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    throw scriptReadError(error)
  }
  const text = cleanScript(raw)
  if (text.trim() === '') throw new Error('这个文件里没有文字。')
  return { name: basename(path), text }
}
