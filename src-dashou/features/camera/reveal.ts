import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { CameraResult } from '../../contracts/camera.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { pathKey } from '../../lib/fsUtil.ts'

export interface CameraRevealRuntime {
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

/** 只允许显示本次机位产生的成片、对齐检查或结果目录，其余路径一律按中文结论拒绝。 */
export async function revealCameraPath(
  ctx: CameraRevealRuntime,
  result: CameraResult | null,
  path: string
): Promise<void> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('找不到要显示的文件。')
  if (result === null) throw new Error('没有可以显示的结果。')
  const target = resolve(path)
  const key = pathKey(target)
  const fileMatch =
    result.outputs.some((item) => pathKey(item.path) === key) ||
    (result.check !== '' && pathKey(result.check) === key)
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

/** 用系统播放器打开本次的对齐检查视频。 */
export async function openCameraCheck(
  ctx: CameraRevealRuntime,
  result: CameraResult | null
): Promise<void> {
  if (result === null || result.check === '') throw new Error('还没有对齐检查可以播放。')
  const target = resolve(result.check)
  const info = await stat(target).catch(() => null)
  if (info === null || !info.isFile()) throw new Error('找不到对齐检查视频。')
  try {
    await ctx.opener.openPath(target)
  } catch {
    throw new Error('打不开系统播放器，请稍后再试。')
  }
}
