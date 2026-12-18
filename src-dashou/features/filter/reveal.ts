import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { FilterResult } from '../../contracts/filter.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { pathKey } from '../../lib/fsUtil.ts'

export interface FilterRevealRuntime {
  opener: { revealItemInDir: (path: string) => Promise<unknown> }
}

function fsCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return ''
}

/** 只允许显示本次过滤产生的成品或结果目录，其余路径一律按中文结论拒绝。 */
export async function revealFilterPath(
  ctx: FilterRevealRuntime,
  result: FilterResult | null,
  path: string
): Promise<void> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('找不到要显示的文件。')
  if (result === null || result.canceled) throw new Error('没有可以显示的结果。')
  const target = resolve(path)
  const key = pathKey(target)
  const fileMatch = result.results.some((item) => pathKey(item.output) === key)
  const folderMatch = result.folder !== '' && pathKey(result.folder) === key
  if (!fileMatch && !folderMatch) throw new Error('找不到要显示的文件。')
  let info
  try {
    info = await stat(target)
  } catch (error) {
    const code = fsCode(error)
    throw new Error(fsConclusion(code === '' ? 'ENOENT' : code))
  }
  if (folderMatch && !info.isDirectory()) throw new Error('找不到要显示的文件夹。')
  if (!folderMatch && !info.isFile()) throw new Error('找不到要显示的文件。')
  await ctx.opener.revealItemInDir(target)
}
