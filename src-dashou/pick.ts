import { basename, extname, join } from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import type { PluginContext } from '@dashou/core'
import type { PickedResult, PickedVideo } from './types'

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.m4v',
  '.avi',
  '.webm',
  '.flv',
  '.wmv',
  '.ts',
  '.mts',
  '.m2ts',
  '.mpg',
  '.mpeg',
  '.3gp'
])

const MAX_FILES = 500
const MAX_DEPTH = 3

function isVideo(path: string): boolean {
  return VIDEO_EXTENSIONS.has(extname(path).toLowerCase())
}

async function videoOf(path: string): Promise<PickedVideo | null> {
  try {
    const info = await stat(path)
    if (!info.isFile()) return null
    return { path, name: basename(path), size: info.size }
  } catch {
    return null
  }
}

export async function pickVideos(
  ctx: PluginContext,
  kind: 'files' | 'folder'
): Promise<PickedResult> {
  if (kind === 'folder') {
    const picked = await ctx.dialog.open({ title: '选择包含视频的文件夹', directory: true, multiple: false })
    const folder = picked[0]
    if (!folder) return { files: [], skipped: 0, canceled: true }
    const paths = await collectVideos(folder)
    const files: PickedVideo[] = []
    for (const path of paths) {
      const video = await videoOf(path)
      if (video) files.push(video)
    }
    return { files, skipped: 0, canceled: false }
  }

  const picked = await ctx.dialog.open({
    title: '选择视频',
    directory: false,
    multiple: true,
    filters: [{ name: '视频', extensions: [...VIDEO_EXTENSIONS].map((ext) => ext.slice(1)) }]
  })
  if (picked.length === 0) return { files: [], skipped: 0, canceled: true }
  const files: PickedVideo[] = []
  let skipped = 0
  for (const path of picked) {
    const video = isVideo(path) ? await videoOf(path) : null
    if (video) files.push(video)
    else skipped += 1
  }
  return { files, skipped, canceled: false }
}

async function collectVideos(root: string): Promise<string[]> {
  const result: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || result.length >= MAX_FILES) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.') || result.length >= MAX_FILES) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (entry.isFile() && isVideo(entry.name)) result.push(full)
    }
  }
  await walk(root, 0)
  return result
}
