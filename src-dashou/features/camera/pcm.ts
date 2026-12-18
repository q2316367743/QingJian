import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { pcmToSamples, SyncEnvelope, type SyncAudio } from './math.ts'

const CHUNK_BYTES = 1 << 20

/** 边读边算一条 8000 Hz 单声道 16 位声音的起伏曲线，长录音不整条放进内存。 */
export async function readEnvelopeFile(path: string): Promise<Float32Array> {
  const handle = await open(path, 'r')
  const envelope = new SyncEnvelope()
  const buffer = Buffer.allocUnsafe(CHUNK_BYTES)
  try {
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead === 0) break
      const whole = bytesRead - (bytesRead % 2)
      if (whole > 0) {
        envelope.add(
          pcmToSamples(new Uint8Array(buffer.buffer, buffer.byteOffset, whole))
        )
      }
    }
  } finally {
    await handle.close().catch(() => undefined)
  }
  return envelope.close()
}

/** 对齐时按采样点随读随取 16 位单声道 PCM 临时文件。 */
export class FilePcmAudio implements SyncAudio {
  private fd: number | null
  readonly length: number

  constructor(path: string) {
    this.fd = openSync(path, 'r')
    this.length = Math.floor(fstatSync(this.fd).size / 2)
  }

  read(from: number, count: number): Float64Array {
    const out = new Float64Array(count)
    const lo = Math.max(0, from)
    const hi = Math.min(this.length, from + count)
    if (hi <= lo || this.fd === null) return out
    const samples = hi - lo
    const buffer = Buffer.allocUnsafe(samples * 2)
    const bytes = readSync(this.fd, buffer, 0, samples * 2, lo * 2)
    const actual = Math.floor(bytes / 2)
    for (let i = 0; i < actual; i += 1) {
      let value = buffer[i * 2]! | (buffer[i * 2 + 1]! << 8)
      if (value >= 0x8000) value -= 0x10000
      out[lo - from + i] = value / 32768
    }
    return out
  }

  close(): void {
    if (this.fd === null) return
    closeSync(this.fd)
    this.fd = null
  }
}
