import { mkdir, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { FilterJob, FilterMode, FilterResult } from '../../contracts/filter.ts'
import { CanceledError, canceledError, conclusionText, errorText } from '../../lib/util.ts'
import { copyOutput, createUniqueFolder, writeOutput } from '../../lib/fsUtil.ts'
import { FILTER_BATCH_FOLDER_PREFIX, filterBasePath } from './rules.ts'
import { encodeFilterItem, planFilterItem } from './execute.ts'
import { isTakenFilterItem, type FilterWorkItem } from './work.ts'

function stamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

export interface ExecuteFilterRunOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  items: FilterWorkItem[]
  mode: FilterMode | null
  dropRetakes: boolean
  ffmpegVersion: string
  job: FilterJob
  signal: AbortSignal
  outputPathFor: (item: FilterWorkItem, folder: string, multi: boolean, mode: FilterMode | null) => string
  reserve: (path: string) => void
  release: (path: string) => void
  onProgress: (progress: number, force: boolean) => void
}

/** 执行一次过滤：单文件就地命名，多文件新建批次目录并保留子目录；取消清理本次产物。 */
export async function executeFilterRun(options: ExecuteFilterRunOptions): Promise<FilterResult> {
  const { ctx, bridge, items, mode, dropRetakes, ffmpegVersion, job, signal, outputPathFor, onProgress } = options
  const taken = items.filter((item) => isTakenFilterItem(item, mode))
  const single = mode === null ? taken.length === 1 : items.length === 1
  const multi = !single
  const work = join(ctx.paths.temp, `qingjian-filter-run-${job.id}`)
  let folder = ''
  let createdFolder = ''
  const results: FilterResult['results'] = []
  const errors: FilterResult['errors'] = []
  let untouched = 0
  let canceled = false
  try {
    await mkdir(work, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    if (multi) {
      const base = filterBasePath(items.map((item) => item.path)) || dirname(items[0]!.path)
      createdFolder = await createUniqueFolder(base, `${FILTER_BATCH_FOLDER_PREFIX}_${stamp()}`)
      folder = createdFolder
    } else if (taken[0] !== undefined) {
      folder = dirname(taken[0].path)
    }
    for (let index = 0; index < taken.length; index += 1) {
      if (signal.aborted) throw canceledError()
      const item = taken[index]!
      job.message = multi ? `正在处理第 ${index + 1}/${taken.length} 个文件…` : '正在过滤…'
      job.progress = Math.min(0.99, index / Math.max(1, taken.length))
      onProgress(job.progress, false)
      let target = ''
      try {
        const plan = planFilterItem(item, { mode, dropRetakes })
        if (!plan.worth) {
          untouched += 1
          if (!multi) continue
          target = outputPathFor(item, folder, multi, mode)
          options.reserve(target)
          await copyOutput(item.path, target, signal)
          results.push({
            input: item.path,
            output: target,
            name: item.name,
            relative: item.relative,
            originalSeconds: item.duration,
            processedSeconds: item.duration,
            removedSegments: 0,
            untouched: true
          })
        } else {
          target = outputPathFor(item, folder, multi, plan.mode)
          options.reserve(target)
          const tag = `${index}-${basename(item.path)}`
          await writeOutput(
            target,
            async (tempPath) => {
              await encodeFilterItem({
                bridge,
                workDir: work,
                tag,
                item,
                plan,
                outputPath: tempPath,
                ffmpegVersion,
                signal,
                onProgress: (value) => {
                  const progress = Math.min(0.99, (index + value) / Math.max(1, taken.length))
                  onProgress(progress, false)
                }
              })
            },
            signal
          )
          results.push({
            input: item.path,
            output: target,
            name: item.name,
            relative: item.relative,
            originalSeconds: item.duration,
            processedSeconds: plan.estimated,
            removedSegments: plan.removedSegments,
            untouched: false
          })
        }
        job.progress = Math.min(0.99, (index + 1) / Math.max(1, taken.length))
        onProgress(job.progress, false)
      } catch (error) {
        if (target !== '') options.release(target)
        if (error instanceof CanceledError || signal.aborted) throw error
        const message = conclusionText(error, '这个文件没能过滤成功，请换个模式再试。')
        errors.push({ name: item.name, message })
        ctx.log(`过滤处理失败（${item.name}）：${errorText(error)}`, 'error')
      }
    }
    if (signal.aborted) throw canceledError()
    const count = results.filter((item) => !item.untouched).length
    job.status = errors.length > 0 && count === 0 ? 'failed' : 'done'
    job.progress = 1
    if (errors.length > 0 && count === 0) job.message = '没有文件过滤成功，请看失败原因。'
    else if (count === 0) job.message = '这些文件几乎没有停顿，不用剪。'
    else if (errors.length > 0) job.message = `已过滤 ${count} 个文件，有 ${errors.length} 个没成功。`
    else if (untouched > 0) job.message = `已过滤 ${count} 个文件，${untouched} 个几乎没有停顿、原样保留。`
    else job.message = `已过滤 ${count} 个文件。`
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) {
      canceled = true
      for (const item of results) await rm(item.output, { force: true }).catch(() => undefined)
      if (createdFolder !== '') await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
      results.length = 0
      errors.length = 0
      job.status = 'canceled'
      job.message = '已取消，生成的文件已清理。'
    } else {
      job.status = 'failed'
      job.message = conclusionText(error, '过滤没有成功，请稍后再试。')
      ctx.log(`过滤任务失败：${errorText(error)}`, 'error')
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
  if (!canceled && results.length === 0 && createdFolder !== '') {
    await rm(createdFolder, { recursive: true, force: true }).catch(() => undefined)
    folder = ''
  }
  const keptFolder = !canceled && results.length > 0 ? folder : ''
  return {
    folder: keptFolder,
    folderName: keptFolder === '' ? '' : basename(keptFolder),
    results: canceled ? [] : results,
    errors: canceled ? [] : errors,
    untouched: canceled ? 0 : untouched,
    canceled
  }
}
