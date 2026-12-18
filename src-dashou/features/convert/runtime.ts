import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { ConvertJob } from '../../contracts/convert.ts'
import { canceledError } from '../../lib/util'
import type { FfmpegResult } from '../../types'

export interface ConvertRuntime {
  ctx: PluginContext
  bridge: FfmpegBridge
}

export interface ConvertOutputContext {
  folder: string
  single: boolean
  taken: (candidate: string) => boolean
  reserve: (path: string) => void
  release: (path: string) => void
  update: (progress: number, force?: boolean) => void
}

export interface ConvertJobResult {
  outputs: string[]
  message: string
}

export async function runBridge(
  runtime: ConvertRuntime,
  args: string[],
  signal: AbortSignal,
  options: {
    durationSeconds?: number | null
    maxLogBytes?: number
    onPercent?: (percent: number) => void
  } = {}
): Promise<FfmpegResult> {
  const result = await runtime.bridge.run(args, signal, {
    durationSeconds: options.durationSeconds === null ? undefined : options.durationSeconds,
    maxLogBytes: options.maxLogBytes,
    onProgress: (percent) => {
      if (!signal.aborted) options.onPercent?.(percent)
    }
  })
  if (signal.aborted) throw canceledError()
  return result
}

export async function convertWorkDir(runtime: ConvertRuntime, job: ConvertJob): Promise<string> {
  const dir = join(runtime.ctx.paths.temp, `qingjian-convert-${job.id}`)
  await mkdir(dir, { recursive: true }).catch(() => {
    throw new Error('写不了文件，请检查磁盘空间或权限。')
  })
  return dir
}
