import { randomUUID } from 'node:crypto'
import { open, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type {
  ConvertBinary,
  ConvertChunk,
  ConvertJob,
  ConvertPreparedImage,
  ConvertWritePageInput,
  ConvertWritePdfInput
} from '../../contracts/convert.ts'
import { canceledError } from '../../lib/util'
import { writeOutput } from '../../lib/fsUtil'
import { imageArgs, type ImageQuality } from './rules-image.ts'
import { PDF_IMAGE_MAX_EDGE, pdfOutputPath, pdfPageSuffix } from './rules-pdf.ts'
import { probeImage } from './probe.ts'
import { isDirectChild, isSafeSuffix, matchesAnyPath, safeBaseName, shouldDiscardManualOutput } from './safety.ts'
import { runBridge, type ConvertRuntime } from './runtime.ts'

/**
 * PDF 用到的文件读写与页面准备：PDF 解析/编辑在窗口内完成，core 只负责读字节、
 * 把渲染好的页面压到长边 2560 并落盘，以及把窗口生成的 PDF 原子写回目录。
 */

const FALLBACK_CHUNK_BYTES = 4 * 1024 * 1024
const MAX_CHUNK_BYTES = 8 * 1024 * 1024
const WRITE_FAIL = '写不了文件，请检查磁盘空间或权限。'

export interface PdfWriteContext {
  folder: string
  taken: (candidate: string) => boolean
  reserve: (path: string) => void
  release: (path: string) => void
}

function isTiledCandidate(input: string): boolean {
  const ext = extname(input).toLowerCase()
  return ext === '.heic' || ext === '.heif' || ext === '.avif'
}

function positiveInt(value: unknown, fallback: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback
  return Math.max(1, number)
}

/** 写入用的输入路径必须是当前任务的文件（或任务主文件），且基名安全。 */
function taskBaseInput(job: ConvertJob, files: string[], candidate: unknown): string | null {
  if (typeof candidate !== 'string' || candidate.trim() === '') return null
  if (safeBaseName(candidate) === null) return null
  return matchesAnyPath(candidate, [job.path, ...files]) ? candidate : null
}

export async function readSourceFile(path: string): Promise<ConvertBinary> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('读不了这个文件。')
  try {
    const info = await stat(path)
    if (!info.isFile()) throw new Error('读不了这个文件。')
    const bytes = await readFile(path)
    return { name: basename(path), size: bytes.length, data: bytes.toString('base64') }
  } catch {
    throw new Error('读不了这个文件。')
  }
}

export async function readChunkFile(path: string, offset: number, length: number): Promise<ConvertChunk> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('读不了这个文件。')
  const from = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0
  const requested = Number.isFinite(length) && length > 0 ? Math.floor(length) : FALLBACK_CHUNK_BYTES
  const sizeToRead = Math.min(MAX_CHUNK_BYTES, Math.max(1, requested))
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    const info = await stat(path)
    if (!info.isFile()) throw new Error('读不了这个文件。')
    const total = info.size
    if (from >= total) {
      return { data: '', offset: from, nextOffset: from, done: true, size: total }
    }
    handle = await open(path, 'r')
    const buffer = Buffer.alloc(Math.min(sizeToRead, total - from))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, from)
    const nextOffset = from + bytesRead
    return {
      data: buffer.subarray(0, bytesRead).toString('base64'),
      offset: from,
      nextOffset,
      done: nextOffset >= total,
      size: total
    }
  } catch {
    throw new Error('读不了这个文件。')
  } finally {
    await handle?.close().catch(() => undefined)
  }
}

export async function writePdfPage(
  runtime: ConvertRuntime,
  job: ConvertJob,
  input: ConvertWritePageInput,
  ctx: PdfWriteContext,
  signal: AbortSignal
): Promise<string> {
  if (signal.aborted) throw canceledError()
  if (typeof input.data !== 'string' || input.data === '') throw new Error('页面内容为空。')
  const format: 'jpg' | 'png' = job.action === 'pdf-to-png' ? 'png' : 'jpg'
  if (job.action !== 'pdf-to-jpg' && job.action !== 'pdf-to-png') {
    throw new Error('当前任务不需要写入页面。')
  }
  if (safeBaseName(job.path) === null) throw new Error('当前任务不需要写入页面。')
  const extension = format === 'jpg' ? '.jpg' : '.png'
  const totalPages = positiveInt(input.totalPages, 1)
  const page = Math.min(totalPages, positiveInt(input.page, 1))
  const suffix = pdfPageSuffix(page, totalPages)
  if (!isSafeSuffix(suffix)) throw new Error('文件名不合适，请重试。')
  const finalPath = pdfOutputPath(job.path, ctx.folder, { suffix, extension, taken: ctx.taken })
  if (!isDirectChild(ctx.folder, finalPath)) throw new Error('文件没有保存成功，请重试。')
  const bytes = Buffer.from(input.data, 'base64')
  if (bytes.length === 0) throw new Error('页面内容为空。')
  ctx.reserve(finalPath)
  const rendered = join(
    runtime.ctx.paths.temp,
    `qingjian-render-${job.id}-${page}-${randomUUID()}${extension}`
  )
  const quality: ImageQuality | undefined = format === 'jpg' ? 'high' : undefined
  try {
    try {
      await writeFile(rendered, bytes)
    } catch {
      throw new Error(WRITE_FAIL)
    }
    await writeOutput(
      finalPath,
      async (tempPath) => {
        const result = await runBridge(
          runtime,
          imageArgs({
            input: rendered,
            output: tempPath,
            format,
            maxEdge: PDF_IMAGE_MAX_EDGE,
            quality
          }),
          signal,
          { maxLogBytes: 64 * 1024 }
        )
        if (signal.aborted) throw canceledError()
        if (result.code !== 0) {
          runtime.ctx.log(`PDF 页面处理失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
          throw new Error('这一页没有转换成功，请重试。')
        }
      },
      signal
    )
    if (signal.aborted) {
      await rm(finalPath, { force: true }).catch(() => undefined)
      throw canceledError()
    }
    return finalPath
  } catch (error) {
    ctx.release(finalPath)
    throw error
  } finally {
    await rm(rendered, { force: true }).catch(() => undefined)
  }
}

export async function writePdfDocument(
  job: ConvertJob,
  files: string[],
  input: ConvertWritePdfInput,
  ctx: PdfWriteContext,
  signal: AbortSignal
): Promise<string> {
  if (signal.aborted) throw canceledError()
  if (typeof input.data !== 'string' || input.data === '') throw new Error('PDF 内容为空。')
  let suffix = ''
  let baseInput = job.path
  if (job.action === 'pdf-split') {
    const totalPages = positiveInt(input.totalPages, 1)
    const page = Math.min(totalPages, positiveInt(input.page, 1))
    suffix = pdfPageSuffix(page, totalPages)
    const candidate = typeof input.input === 'string' && input.input !== '' ? input.input : job.path
    const valid = taskBaseInput(job, files, candidate)
    if (valid === null) throw new Error('当前任务不需要处理这个文件。')
    baseInput = valid
  } else if (job.action === 'pdf-merge') {
    suffix = '_合并'
    const valid = taskBaseInput(job, files, files[0] ?? job.path)
    if (valid === null) throw new Error('当前任务不需要处理这个文件。')
    baseInput = valid
  } else if (job.action === 'image-pdf') {
    const candidate = typeof input.input === 'string' && input.input !== '' ? input.input : job.path
    const valid = taskBaseInput(job, files, candidate)
    if (valid === null) throw new Error('当前任务不需要处理这个文件。')
    baseInput = valid
    const count = positiveInt(input.totalPages, 1)
    if (input.suffix === undefined) {
      suffix = count > 1 ? `_等${count}张` : ''
    } else if (isSafeSuffix(input.suffix)) {
      suffix = input.suffix
    } else {
      throw new Error('文件名不合适，请重试。')
    }
  } else {
    throw new Error('当前任务不需要写入 PDF。')
  }
  if (!isSafeSuffix(suffix)) throw new Error('文件名不合适，请重试。')
  const finalPath = pdfOutputPath(baseInput, ctx.folder, {
    suffix,
    extension: '.pdf',
    taken: ctx.taken
  })
  if (!isDirectChild(ctx.folder, finalPath)) throw new Error('文件没有保存成功，请重试。')
  const bytes = Buffer.from(input.data, 'base64')
  if (bytes.length === 0) throw new Error('PDF 内容为空。')
  ctx.reserve(finalPath)
  try {
    await writeOutput(
      finalPath,
      async (tempPath) => {
        try {
          await writeFile(tempPath, bytes)
        } catch {
          throw new Error(WRITE_FAIL)
        }
      },
      signal
    )
    if (signal.aborted) {
      await rm(finalPath, { force: true }).catch(() => undefined)
      throw canceledError()
    }
    return finalPath
  } catch (error) {
    ctx.release(finalPath)
    throw error
  }
}

export async function prepareImageForPdf(
  runtime: ConvertRuntime,
  path: string,
  signal: AbortSignal
): Promise<ConvertPreparedImage> {
  if (typeof path !== 'string' || path.trim() === '') throw new Error('读不了这张图片。')
  const tempPath = join(runtime.ctx.paths.temp, `qingjian-pdf-img-${randomUUID()}.jpg`)
  try {
    const exists = await stat(path).catch(() => null)
    if (exists === null || !exists.isFile()) throw new Error('读不了这张图片。')
    const probe = await probeImage(runtime.bridge, path, signal)
    const width = probe?.width ?? null
    const height = probe?.height ?? null
    if (probe === null || width === null || height === null) throw new Error('读不了这张图片。')
    const run = async (tileGrid: number | undefined): Promise<{ code: number; logs: string }> =>
      runBridge(
        runtime,
        imageArgs({
          input: path,
          output: tempPath,
          format: 'jpg',
          tileGrid: tileGrid ?? probe.tileGrid,
          hasAlpha: probe.hasAlpha,
          displayP3: probe.displayP3,
          maxEdge: PDF_IMAGE_MAX_EDGE,
          quality: 'high'
        }),
        signal,
        { maxLogBytes: 64 * 1024 }
      )
    let result = await run(undefined)
    if (result.code !== 0 && tileGridRetryable(path, probe.tileGrid)) result = await run(0)
    if (signal.aborted) throw canceledError()
    if (result.code !== 0) {
      runtime.ctx.log(`准备 PDF 图片失败（退出码 ${result.code}）：${result.logs.slice(-1500)}`, 'warn')
      throw new Error('读不了这张图片。')
    }
    const info = await stat(tempPath).catch(() => null)
    if (info === null || info.size === 0) throw new Error('读不了这张图片。')
    const bytes = await readFile(tempPath)
    return { data: bytes.toString('base64'), width, height }
  } catch (error) {
    if (error instanceof Error && (error.name === 'CanceledError' || /[\u3400-\u9fff]/.test(error.message))) {
      throw error
    }
    throw new Error('读不了这张图片。')
  } finally {
    await rm(tempPath, { force: true }).catch(() => undefined)
  }
}

/** 手动写入提交后复核任务状态：已取消 / 已结束时删掉成品、释放预留并抛错，不写入任务状态。 */
export async function commitManualOutput(
  path: string,
  ctx: PdfWriteContext,
  state: { aborted: boolean; jobStatus: string; taskActive: boolean }
): Promise<void> {
  if (!shouldDiscardManualOutput(state)) return
  ctx.release(path)
  await rm(path, { force: true }).catch(() => undefined)
  if (state.aborted || state.jobStatus === 'canceled') throw canceledError()
  throw new Error('任务已经结束。')
}

function tileGridRetryable(path: string, tileGrid: number | undefined): boolean {
  return tileGrid === undefined && isTiledCandidate(path)
}
