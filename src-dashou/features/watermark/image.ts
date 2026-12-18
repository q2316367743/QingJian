import { existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import type { WatermarkImageData } from '../../contracts/watermark.ts'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { probeWatermarkImage } from './probe.ts'
import { isWatermarkImage } from './rules.ts'

const MAX_IMAGE_BYTES = 40 * 1024 * 1024
const MAX_IMAGE_PIXELS = 50_000_000

export interface InspectedWatermarkImage {
  path: string
  name: string
  width: number
  height: number
}

function imageMime(path: string): string {
  const ext = extname(path).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.webp') return 'image/webp'
  return 'image/jpeg'
}

/** 选图时检查：格式、存在性、大小、能不能解码、像素是否超上限。 */
export async function inspectWatermarkImageFile(
  bridge: FfmpegBridge,
  picked: string,
  signal: AbortSignal
): Promise<InspectedWatermarkImage> {
  if (!isWatermarkImage(picked)) {
    throw new Error('这个文件不能当水印，请选 PNG 或 JPG 图片。')
  }
  const info = await stat(picked).catch(() => null)
  if (info === null || !info.isFile()) throw new Error('找不到这张图片。')
  if (info.size > MAX_IMAGE_BYTES) {
    throw new Error('这张图片太大了（超过 40 MB），换一张小一点的。')
  }
  const dims = await probeWatermarkImage(bridge, picked, signal)
  if (dims === null) throw new Error('这张图片打不开，换一张 PNG 或 JPG 试试。')
  if (dims.width * dims.height > MAX_IMAGE_PIXELS) {
    throw new Error('这张图片太大了（超过 5000 万像素），换一张小一点的。')
  }
  const path = resolve(picked)
  return { path, name: basename(path), width: dims.width, height: dims.height }
}

export async function readWatermarkImageData(
  imagePath: string,
  width: number,
  height: number
): Promise<WatermarkImageData | null> {
  if (imagePath === '') return null
  if (!existsSync(imagePath)) throw new Error('水印图片找不到了，请重新选一张。')
  const bytes = await readFile(imagePath).catch(() => null)
  if (bytes === null) throw new Error('水印图片打不开，请重新选一张。')
  return {
    data: bytes.toString('base64'),
    mime: imageMime(imagePath),
    width,
    height
  }
}
