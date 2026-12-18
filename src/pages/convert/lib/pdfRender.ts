import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  PDF_RENDER_DPI,
  PDF_RENDER_MAX_EDGE,
  pdfRenderSize
} from '../../../../src-dashou/contracts/convert'
import { pdfErrorText } from './pdfBytes'

let workerPromise: Promise<void> | null = null
let workerBlobUrl: string | null = null

/** pdf.js worker 以 blob URL 启动（插件 CSP 只允许 worker-src blob:）。 */
async function ensureWorker(): Promise<void> {
  if (workerPromise !== null) return workerPromise
  workerPromise = (async () => {
    const pdfjs = await import('pdfjs-dist')
    const workerSource = (await import('pdfjs-dist/build/pdf.worker.min.mjs?raw')).default
    if (workerBlobUrl === null) {
      workerBlobUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
    }
    pdfjs.GlobalWorkerOptions.workerSrc = workerBlobUrl
  })().catch((error: unknown) => {
    workerPromise = null
    throw new Error(pdfErrorText(error))
  })
  return workerPromise
}

export interface OpenedPdf {
  doc: PDFDocumentProxy
  close: () => Promise<void>
}

/** 动态加载 pdf.js 并打开 PDF；带密码或损坏时抛结论式中文。 */
export async function openPdfDocument(bytes: Uint8Array): Promise<OpenedPdf> {
  try {
    await ensureWorker()
    const pdfjs = await import('pdfjs-dist')
    const loading = pdfjs.getDocument({ data: bytes })
    const doc = await loading.promise
    return {
      doc,
      close: () => Promise.resolve(loading.destroy()).catch(() => undefined)
    }
  } catch (error) {
    throw new Error(pdfErrorText(error))
  }
}

export async function closePdfDocument(handle: OpenedPdf): Promise<void> {
  await handle.close()
}

/** 打开一次 PDF 数页数（启动前判断输出文件夹）。 */
export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const handle = await openPdfDocument(bytes)
  try {
    return handle.doc.numPages
  } finally {
    await closePdfDocument(handle)
  }
}

/** 渲染一页为 JPG / PNG 字节（200 DPI，长边不超过 6000）。 */
export async function renderPdfPage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  format: 'jpg' | 'png'
): Promise<Uint8Array> {
  const page = await doc.getPage(pageNumber)
  const canvas = document.createElement('canvas')
  try {
    const base = page.getViewport({ scale: 1 })
    const [targetWidth, targetHeight] = pdfRenderSize(base.width, base.height, {
      dpi: PDF_RENDER_DPI,
      maxEdge: PDF_RENDER_MAX_EDGE
    })
    const scale = Math.min(targetWidth / base.width, targetHeight / base.height)
    const viewport = page.getViewport({ scale })
    canvas.width = targetWidth
    canvas.height = targetHeight
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('这一页没有转换成功，请重试。')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport }).promise
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) =>
          value === null ? reject(new Error('这一页没有转换成功，请重试。')) : resolve(value),
        format === 'png' ? 'image/png' : 'image/jpeg',
        0.92
      )
    })
    return new Uint8Array(await blob.arrayBuffer())
  } catch (error) {
    if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) throw error
    throw new Error(pdfErrorText(error))
  } finally {
    page.cleanup()
    canvas.width = 0
    canvas.height = 0
  }
}
