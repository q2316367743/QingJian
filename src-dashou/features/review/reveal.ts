import { stat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { ReviewRevealInput } from '../../contracts/review.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { pathKey } from '../../lib/fsUtil.ts'
import type { ReviewItem } from './state.ts'

export interface ReviewRevealRuntime {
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

/**
 * 只允许显示本次修好的成品：指定一条时显示文件，否则全部成品只有一个时显示文件、多个时打开存放文件夹。
 */
export async function revealReviewOutput(
  ctx: ReviewRevealRuntime,
  items: readonly ReviewItem[],
  input: ReviewRevealInput
): Promise<void> {
  const outputs = items
    .map((item) => item.output)
    .filter((path): path is string => path !== null && path !== '')
  if (outputs.length === 0) throw new Error('还没有修好的文件。')
  const requestedId = typeof input?.id === 'string' ? input.id : ''
  let target: string
  let isDirectory = false
  if (requestedId !== '') {
    const item = items.find((entry) => entry.id === requestedId && entry.output !== null)
    if (item === undefined || item.output === null) throw new Error('找不到要显示的文件。')
    target = resolve(item.output)
  } else if (outputs.length === 1) {
    target = resolve(outputs[0])
  } else {
    target = resolve(dirname(outputs[0]))
    isDirectory = true
  }
  const allowed = isDirectory
    ? outputs.some((path) => pathKey(dirname(path)) === pathKey(target))
    : outputs.some((path) => pathKey(path) === pathKey(target))
  if (!allowed) throw new Error('找不到要显示的文件。')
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
