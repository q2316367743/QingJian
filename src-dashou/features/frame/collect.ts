import { readdir, stat } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FramePickKind } from '../../contracts/frame.ts'
import {
  FRAME_IMAGE_EXTENSIONS,
  FRAME_VIDEO_EXTENSIONS,
  isProtectImage,
  isProtectVideo
} from './rules.ts'

const MAX_DEPTH = 3
const MAX_FILES = 500

export interface FrameCollectedPaths {
  images: string[]
  videos: string[]
  skipped: number
}

export interface FramePickedPaths extends FrameCollectedPaths {
  canceled: boolean
  paths: string[]
}

function naturalCompare(a: string, b: string): number {
  const nameA = basename(a)
  const nameB = basename(b)
  const byName = nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' })
  if (byName !== 0) return byName
  return a.localeCompare(b)
}

/** 收集拖入或选中的图片、视频（支持文件夹，最多 3 层、500 个文件，跳过隐藏项）。 */
export async function collectFramePaths(inputs: readonly string[]): Promise<FrameCollectedPaths> {
  const images: string[] = []
  const videos: string[] = []
  let skipped = 0
  const total = (): number => images.length + videos.length
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || total() >= MAX_FILES) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => null)
    if (entries === null) {
      skipped += 1
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || total() >= MAX_FILES) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
      } else if (entry.isFile()) {
        if (isProtectImage(entry.name)) images.push(full)
        else if (isProtectVideo(entry.name)) videos.push(full)
      }
    }
  }
  for (const raw of inputs) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const path = resolve(raw)
    const info = await stat(path).catch(() => null)
    if (info === null) {
      skipped += 1
      continue
    }
    if (info.isDirectory()) {
      await walk(path, 0)
    } else if (info.isFile() && isProtectImage(path)) {
      images.push(path)
    } else if (info.isFile() && isProtectVideo(path)) {
      videos.push(path)
    } else {
      skipped += 1
    }
  }
  images.sort(naturalCompare)
  videos.sort(naturalCompare)
  return { images, videos, skipped }
}

/** 选择框返回的源路径：文件多选返回所选文件，文件夹返回所选文件夹本身（供「按这个再出一张」重扫）。 */
export function framePickSourcePaths(picked: readonly string[]): string[] {
  return picked
    .filter((raw): raw is string => typeof raw === 'string' && raw.trim() !== '')
    .map((raw) => resolve(raw))
}

/** 选择图片、视频或文件夹（文件夹里同时接受图片与视频）。 */
export async function pickFramePaths(
  ctx: PluginContext,
  kind: FramePickKind
): Promise<FramePickedPaths> {
  const picked =
    kind === 'folder'
      ? await ctx.dialog.open({
          title: '选择包含图片或视频的文件夹',
          directory: true,
          multiple: false
        })
      : await ctx.dialog.open({
          title: kind === 'images' ? '选择要加壳的图片' : '选择要加壳的视频',
          directory: false,
          multiple: true,
          filters: [
            kind === 'images'
              ? {
                  name: '图片',
                  extensions: FRAME_IMAGE_EXTENSIONS.map((ext) => ext.slice(1))
                }
              : {
                  name: '视频',
                  extensions: FRAME_VIDEO_EXTENSIONS.map((ext) => ext.slice(1))
                }
          ]
        })
  if (picked.length === 0) {
    return { canceled: true, images: [], videos: [], skipped: 0, paths: [] }
  }
  const collected = await collectFramePaths(picked)
  return { canceled: false, ...collected, paths: framePickSourcePaths(picked) }
}
