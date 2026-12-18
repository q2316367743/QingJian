import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { ModelManager } from '../../model'
import type { SidecarRunner } from '../../sidecar'
import type { OrganizeJob } from '../../contracts/organize.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { scanOrganize, type OrganizeCacheEntry, type OrganizeScanRuntime } from './scanner.ts'
import { tidyBatches, type TidyFile } from './rules.ts'

export interface OrganizeScanCallbacks {
  onProgress: (done: number, total: number) => void
  onDone: (files: TidyFile[], usedKeys: Set<string>) => Promise<void>
  onError: (message: string) => void
  onCanceled: () => void
  onEnd: () => void
}

export interface OrganizeScanJob {
  ctx: PluginContext
  bridge: FfmpegBridge
  sidecar: SidecarRunner
  model: ModelManager
  cache: Map<string, OrganizeCacheEntry>
  job: OrganizeJob
  root: string
  signal: AbortSignal
  callbacks: OrganizeScanCallbacks
}

/** 执行一次整理扫描：准备临时目录、跑扫描、清理临时目录，并维护这一项任务的状态与进度。 */
export async function runOrganizeScan(options: OrganizeScanJob): Promise<void> {
  const { ctx, bridge, sidecar, model, cache, job, root, signal, callbacks } = options
  const work = join(ctx.paths.temp, `qingjian-organize-${job.id}`)
  const usedKeys = new Set<string>()
  try {
    await mkdir(work, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    const runtime: OrganizeScanRuntime = {
      ctx,
      bridge,
      sidecar,
      tempRoot: work,
      vadModelPath: model.isReady('vad') ? model.pathOf('vad') : null,
      cache,
      usedKeys,
      signal,
      onProgress: (done, total) => {
        job.progress = total > 0 ? Math.min(0.99, done / total) : 0
        callbacks.onProgress(done, total)
      }
    }
    const files = await scanOrganize(runtime, root)
    if (signal.aborted) throw canceledError()
    await callbacks.onDone(files, usedKeys)
    const count = tidyBatches(files).length
    job.status = 'done'
    job.progress = 1
    job.message = count > 0 ? `看完了，找到 ${count} 批可以整理。` : '看完了，这里没有散放的文件可以整理。'
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) {
      job.status = 'canceled'
      job.message = '已取消'
      callbacks.onCanceled()
    } else {
      const message = conclusionText(error, '查看文件夹没有成功，请重试。')
      job.status = 'failed'
      job.message = message
      callbacks.onError(message)
      ctx.log(`整理扫描失败：${errorText(error)}`, 'error')
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
    callbacks.onEnd()
  }
}
