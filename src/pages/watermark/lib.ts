import {
  WATERMARK_IMAGE_EXTENSIONS,
  watermarkImageKey,
  watermarkTiled,
  type WatermarkMode,
  type WatermarkOverlayRef,
  type WatermarkState,
  type WatermarkStyle
} from '../../../src-dashou/contracts/watermark'
import {
  renderImageTilePng,
  renderTextWatermarkPng,
  type WatermarkContent
} from './lib/textWatermarkPng'

/** 把异常转成给人看的一句话；core 已给结论时直接沿用。 */
export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

/** 去掉 core 可能带回的技术细节；没有可读结论时退回默认文案。 */
export function plainText(text: string, fallback: string): string {
  const value = typeof text === 'string' ? text.trim() : ''
  return value !== '' && /[\u3400-\u9fff]/.test(value) ? value : fallback
}

export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
  const gb = mb / 1024
  return `${gb.toFixed(1)} GB`
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0秒'
  const whole = Math.max(1, Math.round(seconds))
  return `${whole}秒`
}

/** 解 base64 成数组缓冲（图片/预览帧都用它）。 */
function base64ToBuffer(data: string): ArrayBuffer {
  const binary = atob(data)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return buffer
}

export async function decodeBase64Bitmap(data: string, mime: string): Promise<ImageBitmap> {
  const buffer = base64ToBuffer(data)
  const blob = new Blob([buffer], { type: mime === '' ? 'image/png' : mime })
  return createImageBitmap(blob)
}

export function isImageFileName(name: string): boolean {
  const lower = name.toLowerCase()
  return WATERMARK_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export function stylesEqual(a: WatermarkStyle, b: WatermarkStyle): boolean {
  return (
    a.color === b.color &&
    a.opacity === b.opacity &&
    a.scale === b.scale &&
    a.angle === b.angle &&
    a.bold === b.bold &&
    a.edge === b.edge &&
    a.placement === b.placement &&
    a.anchor === b.anchor &&
    a.density === b.density &&
    a.always === b.always &&
    a.show === b.show &&
    a.hide === b.hide
  )
}

function hashHex(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 0x01000193)
    h2 = Math.imul(h2 ^ code, 0x85ebca6b)
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
  )
}

function overlayKey(
  fileId: number,
  mode: WatermarkMode,
  style: WatermarkStyle,
  text: string,
  imageVersion: number,
  frameWidth: number,
  frameHeight: number
): string {
  const seed =
    `${mode}|${watermarkImageKey(style)}|${text}|${imageVersion}|${frameWidth}x${frameHeight}`
  return `wm_${fileId}_${hashHex(seed)}`
}

function frameSize(width: number, height: number): {
  width: number
  height: number
} {
  return {
    width: width > 0 ? Math.round(width) : 1920,
    height: height > 0 ? Math.round(height) : 1080
  }
}

/** 按列表逐文件生成水印图（文字单枚/整帧平铺，图片整帧平铺），并把用到的叠图交给 core。 */
export async function prepareOverlays(
  state: WatermarkState,
  imageData: { data: string; mime: string; width: number; height: number } | null,
  upload: (key: string, data: string) => Promise<void>
): Promise<WatermarkOverlayRef[]> {
  if (state.files.length === 0) throw new Error('请先选择要加水印的视频。')
  const style = state.style
  const refs: WatermarkOverlayRef[] = []
  if (state.mode === 'text') {
    const text = state.text.trim()
    if (text === '') throw new Error('先输入水印文字，或选一张水印图片。')
    const uploaded = new Set<string>()
    for (const file of state.files) {
      const frame = frameSize(file.width, file.height)
      const key = overlayKey(file.id, 'text', style, text, 0, frame.width, frame.height)
      if (!uploaded.has(key)) {
        const data = renderTextWatermarkPng(style, text, frame.width, frame.height)
        await upload(key, data)
        uploaded.add(key)
      }
      refs.push({ file: file.id, key })
    }
    return refs
  }
  if (!watermarkTiled(style)) {
    for (const file of state.files) refs.push({ file: file.id, key: '' })
    return refs
  }
  if (!state.hasImage || imageData === null) {
    throw new Error('水印图片找不到了，请重新选一张。')
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await decodeBase64Bitmap(imageData.data, imageData.mime)
  } catch {
    throw new Error('水印图片打不开，请重新选一张。')
  }
  try {
    const content: WatermarkContent = {
      mode: 'image',
      text: '',
      image: bitmap,
      imageWidth: state.imageWidth > 0 ? state.imageWidth : imageData.width,
      imageHeight: state.imageHeight > 0 ? state.imageHeight : imageData.height
    }
    const uploaded = new Set<string>()
    for (const file of state.files) {
      const frame = frameSize(file.width, file.height)
      const key = overlayKey(
        file.id,
        'image',
        style,
        '',
        state.imageVersion,
        frame.width,
        frame.height
      )
      if (!uploaded.has(key)) {
        const data = renderImageTilePng(style, content, frame.width, frame.height)
        await upload(key, data)
        uploaded.add(key)
      }
      refs.push({ file: file.id, key })
    }
    return refs
  } finally {
    bitmap.close()
  }
}

export function exportPlaceText(
  fileCount: number,
  exportDir: string,
  exportName: string
): string {
  const multiple = fileCount > 1
  if (exportDir === '' && exportName === '') {
    return multiple
      ? '不选就存到桌面，多个视频会收进一个新建文件夹。'
      : '不选就存到桌面，成品会另存为新文件，不覆盖原视频。'
  }
  const name = exportName !== '' ? exportName : exportDir
  return multiple ? `成品会收进「${name}」里新建的文件夹。` : `成品会存进「${name}」。`
}
