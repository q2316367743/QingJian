import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { OrganizeResult } from '../../contracts/organize.ts'
import { pathKey } from '../../lib/fsUtil.ts'

export interface OrganizeRevealRuntime {
  opener: { revealItemInDir: (path: string) => Promise<unknown> }
}

/** 只在结果里的文件夹或成品范围内显示，不接受任意路径。 */
export async function revealOrganizePath(
  ctx: OrganizeRevealRuntime,
  result: OrganizeResult | null,
  path: string
): Promise<void> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('找不到要显示的文件。')
  const target = resolve(path)
  const targetKey = pathKey(target)
  const folderMatch =
    result !== null &&
    result.folderPath !== '' &&
    pathKey(result.folderPath) === targetKey
  const trashMatch =
    result !== null &&
    result.trashPath !== '' &&
    pathKey(result.trashPath) === targetKey
  const fileMatch =
    result !== null && result.moved.some((item) => pathKey(item.to) === targetKey)
  if (!folderMatch && !trashMatch && !fileMatch) throw new Error('找不到要显示的文件。')
  const info = await stat(target).catch(() => null)
  if (info === null) throw new Error('找不到要显示的文件。')
  if ((folderMatch || trashMatch) && !info.isDirectory()) throw new Error('找不到要显示的文件。')
  if (!folderMatch && !trashMatch && !info.isFile()) throw new Error('找不到要显示的文件。')
  await ctx.opener.revealItemInDir(target)
}
