import type { FfmpegBridge } from '../../ffmpeg'
import type { ConvertCapabilities } from '../../contracts/convert.ts'

/**
 * 探测宿主 ffmpeg 可用的编码器与滤镜；只探测一次并缓存，结果供界面隐藏做不了的选项。
 * mock 或宿主不支持时保持 `known: false`，界面按“未知”照常展示，不阻塞使用。
 */

const ENCODER_PATTERN = /^\s*[A-Z.]{6} ([A-Za-z0-9][A-Za-z0-9_.-]*)\s/gm
const FILTER_PATTERN = /^\s*[A-Z.|]{2,3} ([A-Za-z0-9][A-Za-z0-9_.-]*)\s/gm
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
      const encodersRun = await this.bridge.run(['-hide_banner', '-encoders'], controller.signal, options)
      const filtersRun = await this.bridge.run(['-hide_banner', '-filters'], controller.signal, options)
      if (encodersRun.code !== 0 || filtersRun.code !== 0) return this.current()
      const versionRun = await this.bridge.run(['-hide_banner', '-version'], controller.signal, options)
      if (versionRun.code !== 0) return this.current()
      const encoders = parseEncoders(encodersRun.logs)
      const filters = parseFilters(filtersRun.logs)
      // 宿主 ffmpeg 日志只转发 stderr，而列表命令把结果打到 stdout；解析为空说明没拿到能力数据，保持未知不隐藏选项
      if (encoders.length === 0 || filters.length === 0) return this.current()
      this.cached = {
        known: true,
        encoders,
        filters,
        version: parseVersion(versionRun.logs)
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
