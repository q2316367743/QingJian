import { statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { PathAllowlist } from '../convert/safety.ts'

export interface ReviewOutputDir {
  path: string
  name: string
}

/** 选择审片成品保存位置，并记入本次允许写入的目录。 */
export async function pickReviewOutputDir(
  ctx: PluginContext,
  allowlist: PathAllowlist
): Promise<ReviewOutputDir | null> {
  const picked = await ctx.dialog.open({
    title: '选择保存位置',
    directory: true,
    multiple: false
  })
  const first = picked[0]
  if (first === undefined) return null
  const path = resolve(first)
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isDirectory()) throw new Error('请选择有效的文件夹！')
  allowlist.rememberOutputDir(path)
  return { path, name: basename(path) }
}

/** 校验用户传入的保存位置；空值表示改回默认位置。 */
export async function readReviewOutputDir(
  allowlist: PathAllowlist,
  requested: unknown
): Promise<ReviewOutputDir | null> {
  if (requested === null || requested === undefined || requested === '') return null
  if (typeof requested !== 'string' || !allowlist.isOutputDir(requested)) {
    throw new Error('请重新选择保存位置。')
  }
  const path = resolve(requested)
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isDirectory()) throw new Error('请重新选择保存位置。')
  return { path, name: basename(path) }
}

/** 没单独选保存位置时默认放在桌面（桌面不存在时回到用户目录）。 */
export function defaultReviewExportRoot(): string {
  const desktop = join(homedir(), 'Desktop')
  try {
    if (statSync(desktop).isDirectory()) return desktop
  } catch {
    // 桌面目录不存在时回到用户目录
  }
  return homedir()
}
