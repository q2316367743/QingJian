import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { pickWatermarkExportDir } from '../../pick.ts'
import type { PathAllowlist } from '../convert/safety.ts'

export interface WatermarkOutputDir {
  path: string
  name: string
}

/** 选择保存水印成片的文件夹，并记入本次允许写入的目录。 */
export async function pickWatermarkOutputDir(
  ctx: PluginContext,
  allowlist: PathAllowlist
): Promise<WatermarkOutputDir | null> {
  const picked = await pickWatermarkExportDir(ctx)
  if (picked === null) return null
  const path = resolve(picked)
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isDirectory()) throw new Error('请选择有效的文件夹！')
  allowlist.rememberOutputDir(path)
  return { path, name: basename(path) }
}

/** 校验用户传入的保存位置；空值表示改回默认位置。 */
export async function readWatermarkOutputDir(
  allowlist: PathAllowlist,
  requested: unknown
): Promise<WatermarkOutputDir | null> {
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
export async function defaultWatermarkExportRoot(): Promise<string> {
  const desktop = join(homedir(), 'Desktop')
  const info = await stat(desktop).catch(() => null)
  if (info !== null && info.isDirectory()) return desktop
  return homedir()
}
