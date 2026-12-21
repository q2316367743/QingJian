import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { QuickResult } from '../../contracts/quick.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { pathKey } from '../../lib/fsUtil.ts'

function fsCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return ''
}

/** 只允许显示本次导出的文件或保存目录。 */
export async function revealQuickPath(
  ctx: PluginContext,
  result: QuickResult | null,
  path: string
): Promise<void> {
  if (result === null) throw new Error('没有可以显示的结果。')
  if (typeof path !== 'string' || path.trim() === '') throw new Error('找不到要显示的文件。')
  const target = resolve(path)
  const isFile = pathKey(target) === pathKey(resolve(result.output))
  const isDirectory = pathKey(target) === pathKey(resolve(result.folder))
  if (!isFile && !isDirectory) throw new Error('找不到要显示的文件。')
  let info
  try {
    info = await stat(target)
  } catch (error) {
    const code = fsCode(error)
    throw new Error(fsConclusion(code === '' ? 'ENOENT' : code))
  }
  if (isDirectory) {
    if (!info.isDirectory()) throw new Error('找不到要显示的文件。')
    await ctx.opener.openPath(target)
  } else {
    if (!info.isFile()) throw new Error('找不到要显示的文件。')
    await ctx.opener.revealItemInDir(target)
  }
}
