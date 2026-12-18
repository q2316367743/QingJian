import { open } from 'node:fs/promises'
import { resolve } from 'node:path'

/** 补录 WAV 的校验、转码参数与选择白名单。 */

export const PATCH_SAMPLE_RATE = 48000

export interface WavFormat {
  format: number
  channels: number
  sampleRate: number
  bits: number
}

export interface PathWhitelist {
  has(path: string): boolean
}

function readId(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset]!,
    bytes[offset + 1]!,
    bytes[offset + 2]!,
    bytes[offset + 3]!
  )
}

function readU16(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8)) >>> 0
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
    0
  )
}

/** 解析 RIFF/WAVE 头部；找不到 fmt 块或不是 WAV 返回 null。 */
export function parseWavFormat(header: Uint8Array): WavFormat | null {
  if (header.length < 12) return null
  if (readId(header, 0) !== 'RIFF' || readId(header, 8) !== 'WAVE') return null
  let offset = 12
  while (offset + 8 <= header.length) {
    const id = readId(header, offset)
    const size = readU32(header, offset + 4)
    const body = offset + 8
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > header.length) return null
      return {
        format: readU16(header, body),
        channels: readU16(header, body + 2),
        sampleRate: readU32(header, body + 4),
        bits: readU16(header, body + 14)
      }
    }
    if (id === 'data') return null
    const next = body + size + (size % 2)
    if (next <= offset || next > header.length) return null
    offset = next
  }
  return null
}

export async function readWavFormat(path: string): Promise<WavFormat | null> {
  const handle = await open(path, 'r').catch(() => null)
  if (handle === null) return null
  try {
    const buffer = Buffer.alloc(65536)
    const read = await handle.read(buffer, 0, buffer.length, 0)
    if (read.bytesRead <= 0) return null
    return parseWavFormat(buffer.subarray(0, read.bytesRead))
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/** 用户选择的原始录音：PCM WAV，常见声道、采样率与位深。 */
export function isRecordedWav(format: WavFormat | null): boolean {
  if (format === null) return false
  if (format.format !== 1) return false
  if (format.channels < 1 || format.channels > 8) return false
  if (format.sampleRate < 8000 || format.sampleRate > 192000) return false
  return format.bits === 8 || format.bits === 16 || format.bits === 24 || format.bits === 32
}

/** 转码后的补录临时文件：48k 单声道 16 位 PCM WAV。 */
export function isPatchCopy(format: WavFormat | null): boolean {
  return (
    format !== null &&
    format.format === 1 &&
    format.channels === 1 &&
    format.sampleRate === PATCH_SAMPLE_RATE &&
    format.bits === 16
  )
}

export function patchTranscodeArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    '-vn',
    '-sn',
    '-dn',
    '-ac',
    '1',
    '-ar',
    String(PATCH_SAMPLE_RATE),
    '-c:a',
    'pcm_s16le',
    '-f',
    'wav',
    output
  ]
}

/** 只接受本次 picker 产生的临时拷贝路径，拒绝窗口传入的任意路径。 */
export function resolvePickerPath(allowed: PathWhitelist, raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '') throw new Error('先选择已有录音。')
  const target = resolve(raw)
  if (!allowed.has(target)) throw new Error('请重新选择这段录音。')
  return target
}
