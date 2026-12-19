import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { MotionResult } from '../../contracts/motion.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { pathKey } from '../../lib/fsUtil.ts'

export interface MotionRevealRuntime {
  opener: {
    revealItemInDir: (path: string) => Promise<unknown>
    openPath: (path: string) => Promise<unknown>
  }
}

function fsCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return ''
}

/** 只允许显示 / 播放本次运镜产生的成品（显示还允许结果目录），其余路径按中文结论拒绝。 */
export async function revealMotionPath(
  ctx: MotionRevealRuntime,
  result: MotionResult | null,
  path: string,
  mode: 'reveal' | 'open'
): Promise<void> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('找不到要显示的文件。')
  if (result === null) throw new Error('没有可以显示的结果。')
  const target = resolve(path)
  const key = pathKey(target)
  const fileMatch = result.outputs.some((item) => pathKey(item.path) === key)
  const folderMatch = result.folder !== '' && pathKey(result.folder) === key
  if (!fileMatch && !folderMatch) throw new Error('找不到要显示的文件。')
  let info
  try {
    info = await stat(target)
  } catch (error) {
    const code = fsCode(error)
    throw new Error(fsConclusion(code === '' ? 'ENOENT' : code))
  }
  if (folderMatch && !info.isDirectory() && !(fileMatch && info.isFile())) {
    throw new Error('找不到要显示的文件。')
  }
  if (!folderMatch && !info.isFile()) throw new Error('找不到要显示的文件。')
  if (mode === 'open') await ctx.opener.openPath(target)
  else await ctx.opener.revealItemInDir(target)
}
