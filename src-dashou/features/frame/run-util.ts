import { existsSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { FrameResultOutput } from '../../contracts/frame.ts'
import { pathKey } from '../../lib/fsUtil.ts'
import { canceledError } from '../../lib/util.ts'

export interface InvokeOptions {
  durationSeconds?: number
  timeoutMs?: number
  maxLogBytes?: number
  onProgress?: (percent: number) => void
}

export type Invoke = (
  args: string[],
  opts?: InvokeOptions
) => Promise<{ code: number; logs: string }>

export function isCanceled(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === 'CanceledError')
}

/** 只有本次新建的批量目录且全部成品都在其中时才作为结果文件夹；直接写保存根目录的单个 / 拼贴结果留空。 */
export function batchResultFolder(
  outputs: readonly FrameResultOutput[],
  createdFolders: readonly string[]
): string {
  const dirs = [...new Set(outputs.map((item) => dirname(item.path)))]
  if (dirs.length !== 1) return ''
  const dir = dirs[0]
  if (dir === undefined) return ''
  return createdFolders.find((folder) => pathKey(folder) === pathKey(dir)) ?? ''
}

/** 输出路径冲突时自动补 `_1`、`_2`…，同一次任务内也不重复。 */
export class OutputPlanner {
  private readonly taken = new Set<string>()

  plan(path: string): string {
    const extension = extname(path)
    const dir = dirname(path)
    const base = basename(path, extension)
    let candidate = path
    let index = 1
    while (existsSync(candidate) || this.taken.has(pathKey(candidate))) {
      candidate = join(dir, `${base}_${index}${extension}`)
      index += 1
    }
    this.taken.add(pathKey(candidate))
    return candidate
  }
}

export function makeInvoke(bridge: FfmpegBridge, signal: AbortSignal): Invoke {
  return async (args, opts = {}) => {
    if (signal.aborted) throw canceledError()
    const result = await bridge.run(args, signal, {
      durationSeconds: opts.durationSeconds,
      timeoutMs: opts.timeoutMs ?? 15 * 60_000,
      maxLogBytes: opts.maxLogBytes ?? 64 * 1024,
      onProgress: opts.onProgress
    })
    if (signal.aborted) throw canceledError()
    return result
  }
}
