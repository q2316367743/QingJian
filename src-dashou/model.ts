import { createHash } from 'node:crypto'
import { mkdir, open, rename, stat, unlink, type FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { EVENTS, type ModelState } from './types'

export const MODEL_FILENAME = 'UVR-MDX-NET-Voc_FT.onnx'
export const MODEL_SIZE = 66_762_795
export const MODEL_SHA256 = 'e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d95a00fad4'

/** 三个镜像都提供带元数据的完整模型；只认大小与摘要完全一致的结果。 */
const MIRRORS = [
  'https://modelscope.cn/models/k2-fsa/sherpa-onnx-models/resolve/master/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
  'https://hf-mirror.com/k2-fsa/sherpa-onnx-models/resolve/main/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/UVR-MDX-NET-Voc_FT.onnx'
]

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
const EMIT_INTERVAL_MS = 140

type Emit = (name: string, payload: unknown) => void

export class ModelManager {
  readonly filePath: string
  private state: ModelState = {
    ready: false,
    downloading: false,
    progress: 0,
    received: 0,
    total: MODEL_SIZE,
    error: ''
  }
  private controller: AbortController | null = null
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly emit: Emit
  ) {
    this.filePath = join(ctx.paths.data, 'models', MODEL_FILENAME)
  }

  async init(): Promise<void> {
    const ready = await this.fileIsValid()
    this.state.ready = ready
    if (ready) {
      this.state.progress = 1
      this.state.received = MODEL_SIZE
    }
  }

  isReady(): boolean {
    return this.state.ready
  }

  snapshot(): ModelState {
    return { ...this.state }
  }

  startDownload(): ModelState {
    if (this.state.ready || this.state.downloading) return this.snapshot()
    const controller = new AbortController()
    this.controller = controller
    this.state = {
      ready: false,
      downloading: true,
      progress: 0,
      received: 0,
      total: MODEL_SIZE,
      error: ''
    }
    this.emitModel(true)
    void this.download(controller).catch((error: unknown) => {
      this.ctx.log(`模型下载异常：${error instanceof Error ? error.message : String(error)}`, 'warn')
    })
    return this.snapshot()
  }

  cancelDownload(): ModelState {
    const controller = this.controller
    if (!controller) return this.snapshot()
    this.controller = null
    controller.abort()
    this.state = { ...this.state, downloading: false, error: '' }
    this.emitModel(true)
    return this.snapshot()
  }

  private async download(controller: AbortController): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const partPath = `${this.filePath}.part`
    let lastMirrorError = ''
    for (const mirror of MIRRORS) {
      if (controller.signal.aborted) return
      try {
        await this.fetchMirror(mirror, partPath, controller.signal)
        if (controller.signal.aborted) return
        await rename(partPath, this.filePath)
        if (this.controller === controller) {
          this.controller = null
          this.state = {
            ready: true,
            downloading: false,
            progress: 1,
            received: MODEL_SIZE,
            total: MODEL_SIZE,
            error: ''
          }
          this.emitModel(true)
        }
        return
      } catch (error) {
        lastMirrorError = error instanceof Error ? error.message : String(error)
        await unlink(partPath).catch(() => undefined)
        if (controller.signal.aborted) return
        this.ctx.log(`模型下载镜像不可用：${new URL(mirror).host}（${lastMirrorError}）`, 'warn')
      }
    }
    if (this.controller !== controller) return
    this.controller = null
    this.ctx.log(`模型下载全部镜像失败：${lastMirrorError}`, 'error')
    this.state = {
      ready: false,
      downloading: false,
      progress: 0,
      received: 0,
      total: MODEL_SIZE,
      error: '模型下载失败，请检查网络后重试。'
    }
    this.emitModel(true)
  }

  private async fetchMirror(
    url: string,
    partPath: string,
    signal: AbortSignal
  ): Promise<void> {
    const response = await fetch(url, {
      signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT }
    })
    if (!response.ok || !response.body) {
      throw new Error(`HTTP ${response.status}`)
    }
    const hash = createHash('sha256')
    let received = 0
    let handle: FileHandle | null = null
    try {
      handle = await open(partPath, 'w')
      const reader = response.body.getReader()
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        const bytes = chunk.value
        received += bytes.length
        if (received > MODEL_SIZE) {
          await reader.cancel().catch(() => undefined)
          throw new Error('文件大小不符')
        }
        hash.update(bytes)
        await handle.write(bytes)
        this.state = { ...this.state, progress: received / MODEL_SIZE, received }
        this.emitModel(false)
      }
      if (received !== MODEL_SIZE) throw new Error(`文件大小不符（${received}）`)
      const digest = hash.digest('hex')
      if (digest !== MODEL_SHA256) throw new Error('文件摘要不符')
    } finally {
      await handle?.close().catch(() => undefined)
    }
  }

  private async fileIsValid(): Promise<boolean> {
    try {
      const info = await stat(this.filePath)
      return info.isFile() && info.size === MODEL_SIZE
    } catch {
      return false
    }
  }

  private emitModel(force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    this.emit(EVENTS.MODEL, this.snapshot())
  }
}
