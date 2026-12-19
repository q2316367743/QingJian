import { statSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { pickSubtitleExportDir } from '../../pick.ts'
import type { PathAllowlist } from '../convert/safety.ts'

export interface SubtitleOutputDir {
  path: string
  name: string
}

/** 选择字幕保存位置，校验目录存在；是否记入白名单由调用方在确认空闲后再做。 */
export async function pickSubtitleOutputDir(
  ctx: PluginContext
): Promise<SubtitleOutputDir | null> {
  const picked = await pickSubtitleExportDir(ctx)
  if (picked === null) return null
  const path = resolve(picked)
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isDirectory()) throw new Error('请选择有效的文件夹！')
  return { path, name: basename(path) }
}

/** 校验用户传入的保存位置；空值表示改回默认位置。 */
export async function readSubtitleOutputDir(
  allowlist: PathAllowlist,
  requested: unknown
): Promise<SubtitleOutputDir | null> {
  if (requested === null || requested === undefined || requested === '') return null
  if (typeof requested !== 'string' || !allowlist.isOutputDir(requested)) {
    throw new Error('请重新选择保存位置。')
  }
  const path = resolve(requested)
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isDirectory()) throw new Error('请重新选择保存位置。')
  return { path, name: basename(path) }
}

/** 没单独选保存位置时，默认放到桌面（桌面不存在时放用户目录）。 */
export function defaultSubtitleExportRoot(): string {
  const desktop = join(homedir(), 'Desktop')
  try {
    if (statSync(desktop).isDirectory()) return desktop
  } catch {
    // 桌面目录不存在时回到用户目录
  }
  return homedir()
}
