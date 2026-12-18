import type { ConvertAction, ConvertStartInput } from '../../../../src-dashou/contracts/convert'
import type { PickedVideo } from '../../../../src-dashou/types'
import { useAppStore } from '../../../stores/app'
import { useConvertStore, type BatchError } from '../../../stores/convert'
import { bytesToBase64, readPdfBytes } from './pdfBytes'
import { countPagesForSplit, imagesToPdf, mergePdfs, splitPdfPages } from './pdfEdit'
import { closePdfDocument, countPdfPages, openPdfDocument, renderPdfPage } from './pdfRender'

export interface ManualStartResult {
  started: boolean
  skipped: number
  errors: BatchError[]
}

function isCanceledError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'CanceledError' || /已取消|任务已经结束/.test(error.message))
  )
}

function conclusion(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '处理没有成功，请重试。'
}

function fileFailure(name: string, error: unknown): Error {
  if (isCanceledError(error)) return error instanceof Error ? error : new Error('已取消')
  return new Error(`${name}：${conclusion(error)}`)
}

type AppStore = ReturnType<typeof useAppStore>

async function safeFinish(
  app: AppStore,
  jobId: string,
  input: { error?: string; message?: string }
): Promise<void> {
  try {
    await app.convertFinishJob({ jobId, ...input })
  } catch {
    // 任务已取消或已收尾时不再重复处理
  }
}

async function preparePdfBatch(
  store: ReturnType<typeof useConvertStore>,
  files: PickedVideo[],
  action: ConvertAction
): Promise<{ accepted: PickedVideo[]; pageTotals?: number[]; skipped: number }> {
  if (action === 'pdf-merge') {
    const accepted = [...files].sort((a, b) =>
      a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true })
    )
    return { accepted, skipped: 0 }
  }
  if (action === 'image-pdf') return { accepted: files, skipped: 0 }
  const accepted: PickedVideo[] = []
  const totals: number[] = []
  let skipped = 0
  for (const file of files) {
    try {
      const bytes = await readPdfBytes(file.path, file.size)
      if (action === 'pdf-split') {
        const pages = await countPagesForSplit(bytes)
        if (pages <= 1) {
          skipped += 1
          continue
        }
        accepted.push(file)
        totals.push(pages)
      } else {
        const pages = await countPdfPages(bytes)
        accepted.push(file)
        totals.push(pages)
      }
    } catch (error) {
      store.addPreError(file.name, conclusion(error))
    }
  }
  return { accepted, pageTotals: totals, skipped }
}

export async function startManualConvert(options: {
  action: ConvertAction
  files: PickedVideo[]
  outputDir: string | null
}): Promise<ManualStartResult> {
  const app = useAppStore()
  const store = useConvertStore()
  if (store.manualBusy) return { started: false, skipped: 0, errors: [] }
  store.resetPreErrors()
  const prepared = await preparePdfBatch(store, options.files, options.action)
  if (prepared.accepted.length === 0) {
    return { started: false, skipped: prepared.skipped, errors: [...store.preErrors] }
  }
  const input: ConvertStartInput = {
    action: options.action,
    files: prepared.accepted.map((file) => file.path),
    outputDir: options.outputDir ?? undefined
  }
  if (prepared.pageTotals !== undefined && prepared.pageTotals.length > 0) {
    input.pageTotals = prepared.pageTotals
  }
  const result = await app.convertStart(input)
  if (result.jobIds.length === 0) {
    return { started: false, skipped: prepared.skipped, errors: [...store.preErrors] }
  }
  store.removeFiles(options.files.map((file) => file.path))
  store.setManualBusy(true)
  void driveManual(result.jobIds, options.action, prepared.accepted).finally(() => {
    store.setManualBusy(false)
  })
  return { started: true, skipped: prepared.skipped, errors: [...store.preErrors] }
}

async function driveManual(
  jobIds: string[],
  action: ConvertAction,
  files: PickedVideo[]
): Promise<void> {
  const app = useAppStore()
  if (action === 'pdf-to-jpg' || action === 'pdf-to-png') {
    const format = action === 'pdf-to-png' ? 'png' : 'jpg'
    for (let index = 0; index < jobIds.length; index += 1) {
      const file = files[index]
      if (file) await runPdfToImages(app, jobIds[index], file, format)
    }
    return
  }
  if (action === 'pdf-split') {
    for (let index = 0; index < jobIds.length; index += 1) {
      const file = files[index]
      if (file) await runPdfSplit(app, jobIds[index], file)
    }
    return
  }
  if (action === 'pdf-merge') {
    const jobId = jobIds[0]
    if (jobId) await runPdfMerge(app, jobId, files)
    return
  }
  if (action === 'image-pdf') {
    const jobId = jobIds[0]
    if (jobId) await runImagesToPdf(app, jobId, files)
  }
}

async function runPdfToImages(
  app: AppStore,
  jobId: string,
  file: PickedVideo,
  format: 'jpg' | 'png'
): Promise<void> {
  try {
    const bytes = await readPdfBytes(file.path, file.size)
    const handle = await openPdfDocument(bytes)
    try {
      const total = handle.doc.numPages
      const pageErrors: string[] = []
      let canceled = false
      for (let page = 1; page <= total; page += 1) {
        let pageBytes: Uint8Array
        try {
          pageBytes = await renderPdfPage(handle.doc, page, format)
        } catch (error) {
          pageErrors.push(`第 ${page} 页：${conclusion(error)}`)
          continue
        }
        try {
          await app.convertWritePage({
            jobId,
            page,
            totalPages: total,
            data: bytesToBase64(pageBytes)
          })
        } catch (error) {
          if (isCanceledError(error)) {
            canceled = true
            break
          }
          pageErrors.push(`第 ${page} 页：${conclusion(error)}`)
        }
      }
      if (canceled) return
      if (pageErrors.length > 0) await safeFinish(app, jobId, { error: pageErrors[0] })
      else await safeFinish(app, jobId, {})
    } finally {
      await closePdfDocument(handle)
    }
  } catch (error) {
    if (!isCanceledError(error)) await safeFinish(app, jobId, { error: conclusion(error) })
  }
}

async function runPdfSplit(app: AppStore, jobId: string, file: PickedVideo): Promise<void> {
  try {
    const bytes = await readPdfBytes(file.path, file.size)
    const pageErrors: string[] = []
    let canceled = false
    try {
      for await (const item of splitPdfPages(bytes)) {
        try {
          await app.convertWritePdf({
            jobId,
            data: bytesToBase64(item.data),
            input: file.path,
            page: item.page,
            totalPages: item.total,
            extension: '.pdf'
          })
        } catch (error) {
          if (isCanceledError(error)) {
            canceled = true
            break
          }
          pageErrors.push(`第 ${item.page} 页：${conclusion(error)}`)
        }
      }
    } catch (error) {
      if (isCanceledError(error)) canceled = true
      else throw error
    }
    if (canceled) return
    if (pageErrors.length > 0) await safeFinish(app, jobId, { error: pageErrors[0] })
    else await safeFinish(app, jobId, {})
  } catch (error) {
    if (!isCanceledError(error)) await safeFinish(app, jobId, { error: conclusion(error) })
  }
}

async function runPdfMerge(app: AppStore, jobId: string, files: PickedVideo[]): Promise<void> {
  try {
    const items: { name: string; bytes: Uint8Array }[] = []
    for (const file of files) {
      try {
        items.push({ name: file.name, bytes: await readPdfBytes(file.path, file.size) })
      } catch (error) {
        throw fileFailure(file.name, error)
      }
    }
    const merged = await mergePdfs(items)
    await app.convertWritePdf({
      jobId,
      data: bytesToBase64(merged),
      input: files[0]?.path,
      extension: '.pdf'
    })
    await safeFinish(app, jobId, {})
  } catch (error) {
    if (!isCanceledError(error)) await safeFinish(app, jobId, { error: conclusion(error) })
  }
}

async function runImagesToPdf(
  app: AppStore,
  jobId: string,
  files: PickedVideo[]
): Promise<void> {
  const store = useConvertStore()
  const prepared: { data: string; width: number; height: number }[] = []
  let firstInput = ''
  let failures = 0
  let firstError = ''
  let canceled = false
  for (const file of files) {
    try {
      const item = await app.convertPrepareImage({ jobId, path: file.path })
      prepared.push(item)
      if (firstInput === '') firstInput = file.path
    } catch (error) {
      if (isCanceledError(error)) {
        canceled = true
        break
      }
      failures += 1
      const message = conclusion(error)
      if (firstError === '') firstError = message
      store.addPreError(file.name, message)
    }
  }
  if (canceled) return
  if (prepared.length === 0) {
    await safeFinish(app, jobId, { error: firstError === '' ? '没有可以合成 PDF 的图片。' : firstError })
    return
  }
  try {
    const pdfBytes = await imagesToPdf(prepared)
    const total = prepared.length
    await app.convertWritePdf({
      jobId,
      data: bytesToBase64(pdfBytes),
      input: firstInput,
      totalPages: total,
      suffix: total > 1 ? `_等${total}张` : '',
      extension: '.pdf'
    })
    await safeFinish(app, jobId, {
      message: failures > 0 ? `有 ${failures} 张图片没有放进去。` : ''
    })
  } catch (error) {
    if (!isCanceledError(error)) await safeFinish(app, jobId, { error: conclusion(error) })
  }
}
