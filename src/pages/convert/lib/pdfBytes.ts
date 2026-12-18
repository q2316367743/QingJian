import { api } from '../../../lib/backend'

const CHUNK_THRESHOLD = 25 * 1024 * 1024
const CHUNK_BYTES = 8 * 1024 * 1024

/** Uint8Array → base64（按块拼接，避免一次展开过多参数）。 */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  const step = 0x4000
  for (let index = 0; index < bytes.length; index += step) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + step)))
  }
  return btoa(chunks.join(''))
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * PDF 字节统一经 core 读取：25MB 以下一次取回，以上分块拼装，避免单条消息过大。
 * 失败文案由 core 给出（结论式），这里原样抛出。
 */
export async function readPdfBytes(path: string, size?: number): Promise<Uint8Array> {
  if (size === undefined || size < CHUNK_THRESHOLD) {
    const source = await api.convertReadSource(path)
    return base64ToBytes(source.data)
  }
  let bytes: Uint8Array | null = null
  let at = 0
  let offset = 0
  for (;;) {
    const chunk = await api.convertReadChunk({ path, offset, length: CHUNK_BYTES })
    if (bytes === null) bytes = new Uint8Array(Math.max(0, chunk.size))
    if (chunk.data !== '') {
      const part = base64ToBytes(chunk.data)
      const room = bytes.length - at
      if (room <= 0) break
      const take = Math.min(room, part.length)
      bytes.set(part.subarray(0, take), at)
      at += take
    }
    if (chunk.done || chunk.nextOffset <= offset) break
    offset = chunk.nextOffset
  }
  if (bytes === null) return new Uint8Array(0)
  return at === bytes.length ? bytes : bytes.subarray(0, at)
}

export const PDF_PASSWORD_TEXT = '这个 PDF 有密码，先去密码再试。'
export const PDF_BROKEN_TEXT = '这个 PDF 打不开，可能已损坏。'

/** 统一把密码 / 损坏等底层异常翻成结论式中文。 */
export function pdfErrorText(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'PasswordException' || /password/i.test(error.name)) return PDF_PASSWORD_TEXT
    if (error.name === 'EncryptedPDFError' || /encrypted/i.test(error.message)) return PDF_PASSWORD_TEXT
    if (/[\u3400-\u9fff]/.test(error.message)) return error.message
  }
  return PDF_BROKEN_TEXT
}
