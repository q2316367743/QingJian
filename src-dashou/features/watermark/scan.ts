import { stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import type { WatermarkFileRecord } from './probe.ts'
import { probeWatermarkMedia } from './probe.ts'

export interface WatermarkScanResult {
  records: WatermarkFileRecord[]
  unreadable: string[]
}

export interface WatermarkScanOptions {
  bridge: FfmpegBridge
  paths: readonly string[]
  signal: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/** 按文件名自然排序、并发 4 个探测视频；打不开或没有画面的记下来，不改动顺序。 */
export async function scanWatermarkFiles(
  options: WatermarkScanOptions
): Promise<WatermarkScanResult> {
  const { bridge, signal, onProgress } = options
  const unique: string[] = []
  const seen = new Set<string>()
  for (const raw of options.paths) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const full = resolve(raw)
    if (!seen.has(full)) {
      seen.add(full)
      unique.push(full)
    }
  }
  unique.sort((a, b) =>
    basename(a).localeCompare(basename(b), undefined, { numeric: true, sensitivity: 'base' })
  )
  const total = unique.length
  const records: (WatermarkFileRecord | null)[] = new Array(total).fill(null)
  const unreadable: string[] = []
  let cursor = 0
  let done = 0
  const worker = async (): Promise<void> => {
    while (!signal.aborted) {
      const index = cursor
      cursor += 1
      if (index >= total) return
      const path = unique[index]!
      const name = basename(path)
      const info = await stat(path).catch(() => null)
      if (info === null || !info.isFile()) {
        unreadable.push(name)
      } else {
        const probe = await probeWatermarkMedia(bridge, path, signal).catch((error) => {
          if (signal.aborted) throw error
          return null
        })
        if (probe === null) {
          unreadable.push(name)
        } else {
          records[index] = { id: index, path, name, size: info.size, ...probe }
        }
      }
      done += 1
      onProgress?.(done, total)
    }
  }
  if (total > 0) {
    await Promise.all(Array.from({ length: Math.min(4, total) }, () => worker()))
  }
  if (signal.aborted) throw canceledError()
  return {
    records: records.filter((item): item is WatermarkFileRecord => item !== null),
    unreadable
  }
}

/** 扫描并整理提示：跳过的非视频、打不开的视频和空结果都汇成能直接给用户看的话。 */
export async function runWatermarkScan(options: WatermarkScanOptions & {
  skipped?: number
}): Promise<{ records: WatermarkFileRecord[]; notice: string }> {
  const skipped = options.skipped ?? 0
  const scanned = await scanWatermarkFiles(options)
  const notes: string[] = []
  if (skipped > 0) notes.push(`有 ${skipped} 个文件不是支持的视频，已跳过。`)
  if (scanned.unreadable.length > 0) {
    const names = scanned.unreadable.slice(0, 3).join('、')
    const more = scanned.unreadable.length > 3 ? ` 等 ${scanned.unreadable.length} 个` : ''
    notes.push(`有 ${scanned.unreadable.length} 个视频没有画面或读不了，已跳过：${names}${more}。`)
  }
  if (scanned.records.length === 0) notes.push('未找到能用的视频文件。')
  return { records: scanned.records, notice: notes.join('\n') }
}
