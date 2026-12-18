import { readdir, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { CameraInputFile } from '../../contracts/camera.ts'
import { isVideoFile, isAudioFile } from '../sound/rules.ts'
import { isCameraOutputPath } from './naming.ts'

const MAX_FILES = 500
const MAX_DEPTH = 4

function contains(base: string, target: string): boolean {
  const rel = relative(base, target)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

function relativeParts(root: string, target: string): string[] {
  return relative(root, target).split(sep).filter((part) => part !== '')
}

export interface CameraCollectResult {
  files: CameraInputFile[]
  skipped: number
}

/**
 * 把拖入或选中的文件 / 文件夹整理成待对齐文件：文件夹递归收集视频与录音，
 * 跳过以前出的成品目录；顺带算出每个文件按文件夹看属于哪台设备。
 */
export async function collectCamera(paths: readonly string[]): Promise<CameraCollectResult> {
  const dirs: string[] = []
  const roots: string[] = []
  let skipped = 0
  for (const raw of paths) {
    if (typeof raw !== 'string' || raw.trim() === '') {
      skipped += 1
      continue
    }
    const full = resolve(raw)
    const info = await stat(full).catch(() => null)
    if (info === null) {
      skipped += 1
      continue
    }
    if (info.isDirectory()) {
      dirs.push(full)
      roots.push(full)
    } else if (info.isFile() && (isVideoFile(full) || isAudioFile(full)) && !isCameraOutputPath(full)) {
      roots.push(full)
    } else {
      skipped += 1
    }
  }

  const collected: string[] = []
  const seen = new Set<string>()
  for (const root of roots) {
    const info = await stat(root).catch(() => null)
    if (info === null) continue
    if (info.isFile()) {
      if (!seen.has(root)) {
        seen.add(root)
        collected.push(root)
      }
      continue
    }
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > MAX_DEPTH || collected.length >= MAX_FILES) return
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => null)
      if (entries === null) {
        if (depth === 0) skipped += 1
        return
      }
      entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      for (const entry of entries) {
        if (entry.name.startsWith('.') || collected.length >= MAX_FILES) continue
        const full = join(dir, entry.name)
        if (isCameraOutputPath(full)) continue
        if (entry.isDirectory()) {
          await walk(full, depth + 1)
        } else if (entry.isFile() && (isVideoFile(full) || isAudioFile(full)) && !seen.has(full)) {
          seen.add(full)
          collected.push(full)
        }
      }
    }
    await walk(root, 0)
  }

  const folderOf = (file: string): string | null => {
    if (dirs.length > 1) {
      const hit = dirs.find((dir) => contains(dir, file))
      return hit === undefined ? null : basename(hit)
    }
    if (dirs.length === 1) {
      const root = dirs[0]!
      const rel = relativeParts(root, file)
      const subs = new Set<string>()
      for (const other of collected) {
        if (!contains(root, other)) continue
        const parts = relativeParts(root, other)
        if (parts.length > 1) subs.add(parts[0]!)
      }
      return rel.length > 1 && subs.size > 1 ? rel[0]! : null
    }
    return null
  }

  return {
    files: collected.map((path) => ({ path, folder: folderOf(path) })),
    skipped
  }
}
