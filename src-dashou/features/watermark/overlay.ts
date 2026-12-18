import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WatermarkOverlayInput } from '../../contracts/watermark.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { isWatermarkOverlayKey, pngSize } from './rules.ts'

const MAX_OVERLAY_BYTES = 64 * 1024 * 1024

/** 覆盖图写入失败统一转成中文结论，不透传路径或系统错误消息。 */
export function overlayWriteError(error: unknown): Error {
  const code =
    error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : ''
  return new Error(code === '' ? '水印图还没准备好，请稍后再试。' : fsConclusion(code))
}

export async function storeWatermarkOverlay(
  overlayDir: string,
  overlays: Map<string, string>,
  input: WatermarkOverlayInput
): Promise<void> {
  const key = input?.key
  if (!isWatermarkOverlayKey(key)) throw new Error('水印图还没准备好，请稍后再试。')
  const data = typeof input?.data === 'string' ? input.data : ''
  const bytes = data === '' ? Buffer.alloc(0) : Buffer.from(data, 'base64')
  if (bytes.length === 0 || bytes.length > MAX_OVERLAY_BYTES || pngSize(bytes) === null) {
    throw new Error('水印图还没准备好，请稍后再试。')
  }
  const target = join(overlayDir, `${key}.png`)
  const temp = join(overlayDir, `.${key}-${randomUUID()}.tmp`)
  try {
    await mkdir(overlayDir, { recursive: true })
    await writeFile(temp, bytes)
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw overlayWriteError(error)
  }
  overlays.set(key, target)
}

/** 清理本次运行留下的覆盖图与临时目录；下次预览或运行会重新创建。 */
export async function clearWatermarkTemp(
  tempDir: string,
  overlays: Map<string, string>
): Promise<void> {
  overlays.clear()
  await rm(tempDir, { recursive: true, force: true }).catch(() => undefined)
}
