import { pdfPageSizeForImage } from '../../../../src-dashou/contracts/convert'
import { base64ToBytes, pdfErrorText } from './pdfBytes'

let pdfLibPromise: Promise<typeof import('pdf-lib')> | null = null

async function loadPdfLib(): Promise<typeof import('pdf-lib')> {
  if (pdfLibPromise === null) {
    pdfLibPromise = import('pdf-lib').catch((error: unknown) => {
      pdfLibPromise = null
      throw new Error(pdfErrorText(error))
    })
  }
  return pdfLibPromise
}

async function openSource(bytes: Uint8Array) {
  const { PDFDocument } = await loadPdfLib()
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (error) {
    throw new Error(pdfErrorText(error))
  }
}

/** 用 pdf-lib 数页数（拆分前判断要处理哪些文件、输出是否建文件夹）。 */
export async function countPagesForSplit(bytes: Uint8Array): Promise<number> {
  const source = await openSource(bytes)
  return source.getPageCount()
}

export interface SplitPage {
  page: number
  total: number
  data: Uint8Array
}

/** 按页拆成多个单页 PDF；一次只产出一页，避免同时占大量内存。 */
export async function* splitPdfPages(bytes: Uint8Array): AsyncGenerator<SplitPage> {
  const { PDFDocument } = await loadPdfLib()
  const source = await openSource(bytes)
  const total = source.getPageCount()
  for (let index = 0; index < total; index += 1) {
    let data: Uint8Array
    try {
      const out = await PDFDocument.create()
      const [copied] = await out.copyPages(source, [index])
      out.addPage(copied)
      data = await out.save()
    } catch (error) {
      throw new Error(pdfErrorText(error))
    }
    yield { page: index + 1, total, data }
  }
}

function fileNameOf(name: string | undefined): string {
  if (typeof name !== 'string') return ''
  const parts = name.split(/[\\/]/)
  return parts[parts.length - 1]?.trim() ?? ''
}

function withFileName(name: string | undefined, reason: string): string {
  const label = fileNameOf(name)
  return label === '' ? reason : `${label}：${reason}`
}

/** 按传入顺序把所有页面接进一个 PDF（合并）；单份打不开时带上该文件名。 */
export async function mergePdfs(
  items: { name?: string; bytes: Uint8Array }[]
): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib()
  const merged = await PDFDocument.create()
  for (const item of items) {
    try {
      const source = await PDFDocument.load(item.bytes, { updateMetadata: false })
      const pages = await merged.copyPages(source, source.getPageIndices())
      for (const page of pages) merged.addPage(page)
    } catch (error) {
      throw new Error(withFileName(item.name, pdfErrorText(error)))
    }
  }
  try {
    return await merged.save()
  } catch (error) {
    throw new Error(pdfErrorText(error))
  }
}

/** 把已经压好的 JPG 图片合成一个 PDF，每张一页、长边 842 点等比。 */
export async function imagesToPdf(
  images: { data: string; width: number; height: number }[]
): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib()
  try {
    const doc = await PDFDocument.create()
    for (const image of images) {
      const embedded = await doc.embedJpg(base64ToBytes(image.data))
      const [width, height] = pdfPageSizeForImage(image.width, image.height)
      const page = doc.addPage([width, height])
      page.drawImage(embedded, { x: 0, y: 0, width, height })
    }
    return await doc.save()
  } catch (error) {
    throw new Error(pdfErrorText(error))
  }
}
