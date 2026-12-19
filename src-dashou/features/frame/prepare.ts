import { randomUUID } from 'node:crypto'
import { mkdir, open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { FrameSaveFrameInput } from '../../contracts/frame.ts'
import { phoneModelByFrameKey } from '../../contracts/frame-phone.ts'
import { canceledError, conclusionText, errorText } from '../../lib/util.ts'
import {
  TRANSPARENT_CANDIDATES,
  hdrToSdrTestArgs,
  roundedMaskArgs,
  transparentTestArgs,
  type TransparentEncoding
} from './rules.ts'
import { pngSizeOf } from './rules-collage.ts'

const MAX_FRAME_BASE64_LENGTH = 32 * 1024 * 1024
const MAX_FRAME_PNG_BYTES = 24 * 1024 * 1024

function framesDir(dataDir: string): string {
  return join(dataDir, 'frames')
}

export function phoneFramePath(dataDir: string, frameKey: string): string {
  return join(framesDir(dataDir), `${frameKey}.png`)
}

async function readPngSize(path: string): Promise<{ width: number; height: number } | null> {
  try {
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(24)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      if (bytesRead < 24) return null
      return pngSizeOf(new Uint8Array(buffer.buffer, buffer.byteOffset, bytesRead))
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

/** 窗口画好壳图后保存到私有数据目录 `frames/<key>.png`；校验 key、PNG 头与尺寸一致再原子改名。 */
export async function saveFrameShell(
  ctx: PluginContext,
  dataDir: string,
  input: FrameSaveFrameInput
): Promise<void> {
  const model = phoneModelByFrameKey(input?.key)
  if (model === null) throw new Error('手机外框数据不正确，请再试一次。')
  const data = typeof input?.data === 'string' ? input.data.trim() : ''
  if (data === '' || data.length > MAX_FRAME_BASE64_LENGTH) {
    throw new Error('手机外框数据不正确，请再试一次。')
  }
  const bytes = Buffer.from(data, 'base64')
  if (bytes.length === 0 || bytes.length > MAX_FRAME_PNG_BYTES) {
    throw new Error('手机外框数据不正确，请再试一次。')
  }
  const size = pngSizeOf(bytes)
  if (
    size === null ||
    size.width !== model.frameWidth ||
    size.height !== model.frameHeight
  ) {
    throw new Error('手机外框数据不正确，请再试一次。')
  }
  const dir = framesDir(dataDir)
  const target = phoneFramePath(dataDir, model.frameKey)
  const temp = join(dir, `.${model.frameKey}-${randomUUID()}.tmp`)
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(temp, bytes)
    try {
      await rename(temp, target)
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : ''
      if (code !== 'EEXIST' && code !== 'EPERM') throw error
      await rm(target, { force: true })
      await rename(temp, target)
    }
  } catch (error) {
    ctx.log(`保存壳图失败：${errorText(error)}`, 'error')
    throw new Error(conclusionText(error, '壳图保存没有成功，请再试一次。'))
  } finally {
    await rm(temp, { force: true }).catch(() => undefined)
  }
}

/** 运行前确认这个机型的壳图已经在私有数据目录里且尺寸正确。 */
export async function requirePhoneFrame(model: {
  frameKey: string
  frameWidth: number
  frameHeight: number
}, dataDir: string): Promise<string> {
  const path = phoneFramePath(dataDir, model.frameKey)
  const info = await stat(path).catch(() => null)
  if (info === null || !info.isFile() || info.size <= 0) {
    throw new Error('手机外框还没准备好，请再试一次。')
  }
  const size = await readPngSize(path)
  if (size === null || size.width !== model.frameWidth || size.height !== model.frameHeight) {
    throw new Error('手机外框还没准备好，请再试一次。')
  }
  return path
}

function isCanceled(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (error instanceof Error && error.name === 'CanceledError')
}

/** 透明编码（HEVC 带透明优先，回退 ProRes 4444）与 HDR 转 SDR 能力探测，一次运行会话内只探一次并缓存。 */
export class FrameProber {
  private encodingCache: TransparentEncoding | null = null
  private sdrCache: boolean | null = null

  constructor(
    private readonly bridge: FfmpegBridge,
    private readonly log: (message: string) => void
  ) {}

  async transparentEncoding(signal: AbortSignal): Promise<TransparentEncoding> {
    if (this.encodingCache !== null) return this.encodingCache
    for (const candidate of TRANSPARENT_CANDIDATES) {
      if (candidate === 'prores') break
      if (await this.testArgs(transparentTestArgs(candidate), signal, `透明编码探测 ${candidate}`)) {
        if (signal.aborted) throw canceledError()
        this.encodingCache = candidate
        return candidate
      }
    }
    if (signal.aborted) throw canceledError()
    this.encodingCache = 'prores'
    return 'prores'
  }

  async toSdrUsable(signal: AbortSignal): Promise<boolean> {
    if (this.sdrCache !== null) return this.sdrCache
    const ok = await this.testArgs(hdrToSdrTestArgs(), signal, 'HDR 转 SDR 探测')
    if (signal.aborted) throw canceledError()
    this.sdrCache = ok
    return ok
  }

  private async testArgs(args: string[], signal: AbortSignal, label: string): Promise<boolean> {
    if (signal.aborted) throw canceledError()
    try {
      const result = await this.bridge.run(args, signal, {
        timeoutMs: 45_000,
        maxLogBytes: 8 * 1024
      })
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) this.log(`${label}失败：${result.logs.slice(-800)}`)
      return result.code === 0
    } catch (error) {
      if (isCanceled(error, signal)) throw error
      this.log(`${label}失败：${errorText(error)}`)
      return false
    }
  }
}

/** 圆角蒙版按“宽 x 高 + 圆角”复用；同一次运行内相同尺寸只生成一次。 */
export class FrameMaskCache {
  private readonly pending = new Map<string, Promise<string>>()

  constructor(
    private readonly bridge: FfmpegBridge,
    private readonly dir: string
  ) {}

  async get(width: number, height: number, radius: number, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw canceledError()
    const key = `${width}x${height}_${radius}`
    const target = join(this.dir, `mask_${key}.png`)
    const existing = await stat(target).catch(() => null)
    if (existing !== null && existing.isFile() && existing.size > 0) return target
    const cached = this.pending.get(key)
    if (cached !== undefined) return cached
    const task = this.generate(target, width, height, radius, signal)
    this.pending.set(key, task)
    try {
      return await task
    } catch (error) {
      this.pending.delete(key)
      throw error
    }
  }

  private async generate(
    target: string,
    width: number,
    height: number,
    radius: number,
    signal: AbortSignal
  ): Promise<string> {
    await mkdir(dirname(target), { recursive: true })
    const temp = join(dirname(target), `.mask-${randomUUID()}.png`)
    try {
      const result = await this.bridge.run(
        roundedMaskArgs({ width, height, radius, output: temp }),
        signal,
        { timeoutMs: 60_000, maxLogBytes: 16 * 1024 }
      )
      if (signal.aborted) throw canceledError()
      if (result.code !== 0) throw new Error('圆角遮罩没有生成成功，请再试一次。')
      const info = await stat(temp).catch(() => null)
      if (info === null || info.size <= 0) throw new Error('圆角遮罩没有生成成功，请再试一次。')
      await rename(temp, target)
      return target
    } finally {
      await rm(temp, { force: true }).catch(() => undefined)
    }
  }
}
