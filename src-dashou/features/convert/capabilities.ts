import type { FfmpegBridge } from '../../ffmpeg'
import type { ConvertCapabilities } from '../../contracts/convert.ts'

/**
 * 探测宿主 ffmpeg 可用的编码器与滤镜；只探测一次并缓存，结果供界面隐藏做不了的选项。
 * mock 或宿主不支持时保持 `known: false`，界面按“未知”照常展示，不阻塞使用。
 */

const ENCODER_PATTERN = /^\s*[A-Z.]{6}\s+(\S+)/gm
const FILTER_PATTERN = /^\s*[A-Z.|]{3,}\s+(\S+)/gm
const VERSION_PATTERN = /ffmpeg version\s+(\S+)/

export function parseEncoders(log: string): string[] {
  const names = new Set<string>()
  for (const match of log.matchAll(ENCODER_PATTERN)) names.add(match[1])
  return [...names]
}

export function parseFilters(log: string): string[] {
  const names = new Set<string>()
  for (const match of log.matchAll(FILTER_PATTERN)) names.add(match[1])
  return [...names]
}

export function parseVersion(log: string): string {
  const match = VERSION_PATTERN.exec(log)
  return match ? match[1] : ''
}

export class FfmpegCapabilities {
  private cached: ConvertCapabilities = { known: false, encoders: [], filters: [], version: '' }
  private pending: Promise<ConvertCapabilities> | null = null
  private readonly bridge: FfmpegBridge
  private readonly emit: (capabilities: ConvertCapabilities) => void

  constructor(bridge: FfmpegBridge, emit: (capabilities: ConvertCapabilities) => void) {
    this.bridge = bridge
    this.emit = emit
  }

  current(): ConvertCapabilities {
    return { ...this.cached, encoders: [...this.cached.encoders], filters: [...this.cached.filters] }
  }

  /** 首次调用真正执行探测，之后直接返回缓存结果。 */
  ensure(): Promise<ConvertCapabilities> {
    if (this.cached.known) return Promise.resolve(this.current())
    if (this.pending !== null) return this.pending
    this.pending = this.probe().finally(() => {
      this.pending = null
    })
    return this.pending
  }

  private async probe(): Promise<ConvertCapabilities> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const options = { timeoutMs: 8000, maxLogBytes: 256 * 1024 }
      const encoders = await this.bridge.run(['-hide_banner', '-encoders'], controller.signal, options)
      const filters = await this.bridge.run(['-hide_banner', '-filters'], controller.signal, options)
      if (encoders.code !== 0 || filters.code !== 0) return this.current()
      const version = await this.bridge.run(['-hide_banner', '-version'], controller.signal, options)
      if (version.code !== 0) return this.current()
      this.cached = {
        known: true,
        encoders: parseEncoders(encoders.logs),
        filters: parseFilters(filters.logs),
        version: parseVersion(version.logs)
      }
      const snapshot = this.current()
      this.emit(snapshot)
      return snapshot
    } catch {
      return this.current()
    } finally {
      clearTimeout(timer)
    }
  }
}
