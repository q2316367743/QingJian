import { createHash, randomUUID } from 'node:crypto'
import {
  appendFile,
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
  type FileHandle
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { attemptPartPath, createDownloadLease, type DownloadOwner } from './lib/downloadLease'
import {
  parseVerifyCache,
  rememberDigest,
  sha256File,
  verifyModelFile,
  type VerifyCache
} from './model-cache.ts'
import { ASR_PATHS, MODEL_DEFS, onnxMetadata, type ModelFileDef, type PackDef } from './model-defs'
import { EVENTS, type ModelEventPayload, type ModelPackId, type ModelState } from './types'
import type { AsrPaths } from './features/filter/asr.ts'

export { onnxMetadata } from './model-defs'

export const MODEL_PACK_IDS: ModelPackId[] = ['separate', 'denoise', 'vad', 'asr']

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
const EMIT_INTERVAL_MS = 140

type Emit = (name: string, payload: unknown) => void

interface PackRuntime {
  def: PackDef
  root: string
  activePaths: string[]
  state: ModelState
}

function preferredSize(file: ModelFileDef): number {
  return Number(Object.keys(file.sizes)[0] ?? 0)
}

export class ModelManager {
  private readonly packs: Record<ModelPackId, PackRuntime>
  private readonly downloads = createDownloadLease()
  private readonly cachePath: string
  private verifyCache: VerifyCache = {}
  private cacheLoaded = false
  private cacheWrite: Promise<void> = Promise.resolve()
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly emit: Emit
  ) {
    const soundRoot = join(ctx.paths.data, 'models', 'sound-v1')
    const asrRoot = join(ctx.paths.data, 'models', 'asr-v1')
    this.cachePath = join(ctx.paths.data, 'models', 'verify-cache.json')
    this.packs = {
      separate: this.makePack(
        { ...MODEL_DEFS.separate, legacy: { path: join(ctx.paths.data, 'models', 'UVR-MDX-NET-Voc_FT.onnx'), file: MODEL_DEFS.separate.files[0]! } },
        soundRoot
      ),
      denoise: this.makePack(MODEL_DEFS.denoise, soundRoot),
      vad: this.makePack(MODEL_DEFS.vad, soundRoot),
      asr: this.makePack(MODEL_DEFS.asr, asrRoot)
    }
  }

  private makePack(def: PackDef, root: string): PackRuntime {
    return {
      def,
      root,
      activePaths: def.files.map((file) => join(root, file.path)),
      state: {
        ready: false,
        downloading: false,
        progress: 0,
        received: 0,
        total: def.total,
        error: '',
        notice: ''
      }
    }
  }

  async init(): Promise<void> {
    await this.loadVerifyCache()
    for (const id of MODEL_PACK_IDS) {
      const pack = this.packs[id]
      let ready = true
      for (let index = 0; index < pack.def.files.length; index += 1) {
        const file = pack.def.files[index]!
        const target = join(pack.root, file.path)
        if (await this.fileIsValid(target, file)) {
          pack.activePaths[index] = target
          continue
        }
        const legacy = pack.def.legacy
        if (index === 0 && legacy && (await this.fileIsValid(legacy.path, legacy.file))) {
          // 兼容 v1 已下载的人声分离模型，不重复占磁盘。
          pack.activePaths[index] = legacy.path
          continue
        }
        ready = false
      }
      if (ready) this.markReady(pack)
    }
    await this.cacheWrite
  }

  isReady(pack: ModelPackId): boolean {
    return this.packs[pack]?.state.ready === true
  }

  pathOf(pack: ModelPackId): string {
    return this.packs[pack]?.activePaths[0] ?? ''
  }

  /** 去口误组件全部文件就绪时返回各模型路径，否则返回 null。 */
  asrPaths(): AsrPaths | null {
    const pack = this.packs.asr
    if (!pack.state.ready) return null
    return {
      model: pack.activePaths[ASR_PATHS.model]!,
      tokens: pack.activePaths[ASR_PATHS.tokens]!,
      punctModel: pack.activePaths[ASR_PATHS.punctModel]!,
      punctTokens: pack.activePaths[ASR_PATHS.punctTokens]!,
      vad: pack.activePaths[ASR_PATHS.vad]!
    }
  }

  snapshot(pack: ModelPackId): ModelState {
    const runtime = this.packs[pack]
    return runtime ? { ...runtime.state } : { ready: false, downloading: false, progress: 0, received: 0, total: 0, error: '', notice: '' }
  }

  snapshots(): Record<ModelPackId, ModelState> {
    return {
      separate: this.snapshot('separate'),
      denoise: this.snapshot('denoise'),
      vad: this.snapshot('vad'),
      asr: this.snapshot('asr')
    }
  }

  startDownload(pack: ModelPackId): ModelState {
    const runtime = this.packs[pack]
    if (!runtime) return this.snapshot('separate')
    if (runtime.state.ready || runtime.state.downloading) return { ...runtime.state }
    if (this.downloads.current() !== null) {
      return { ...runtime.state, error: '', notice: '先等当前模型下载完成。' }
    }
    const abort = new AbortController()
    const partPath = attemptPartPath(join(runtime.root, runtime.def.files[0]!.path), randomUUID().slice(0, 8))
    const attempt = this.downloads.acquire(pack, abort, partPath)
    if (attempt === null) return { ...runtime.state }
    runtime.state = {
      ready: false,
      downloading: true,
      progress: 0,
      received: 0,
      total: runtime.def.total,
      error: '',
      notice: ''
    }
    this.emitPack(pack, true)
    void this.download(pack, attempt).catch((error: unknown) => {
      this.downloads.release(attempt)
      const current = this.packs[pack]
      if (current.state.downloading) {
        current.state = {
          ready: false,
          downloading: false,
          progress: 0,
          received: 0,
          total: current.def.total,
          error: '模型下载失败，请检查网络后重试。',
          notice: ''
        }
        this.emitPack(pack, true)
      }
      this.ctx.log(
        `${current.def.title}下载异常：${error instanceof Error ? error.message : String(error)}`,
        'error'
      )
    })
    return { ...runtime.state }
  }

  cancelDownload(pack: ModelPackId): ModelState {
    const runtime = this.packs[pack]
    if (!runtime) return this.snapshot('separate')
    const active = this.downloads.cancel(pack)
    if (active === null) return { ...runtime.state }
    active.abort.abort()
    void unlink(active.partPath).catch(() => undefined)
    runtime.state = { ...runtime.state, downloading: false, progress: 0, received: 0, error: '', notice: '' }
    this.emitPack(pack, true)
    return { ...runtime.state }
  }

  private markReady(pack: PackRuntime): void {
    pack.state = {
      ready: true,
      downloading: false,
      progress: 1,
      received: pack.def.total,
      total: pack.def.total,
      error: '',
      notice: ''
    }
  }

  private async download(packId: ModelPackId, attempt: DownloadOwner): Promise<void> {
    const runtime = this.packs[packId]
    const { def } = runtime
    const { abort } = attempt
    const owned = (): boolean => !abort.signal.aborted && this.downloads.owns(attempt)
    const token = randomUUID().slice(0, 8)
    let completed = 0
    let lastError = ''
    try {
      for (let index = 0; index < def.files.length; index += 1) {
        if (!owned()) return
        const file = def.files[index]!
        const target = join(runtime.root, file.path)
        if (await this.fileIsValid(target, file)) {
          runtime.activePaths[index] = target
          completed += preferredSize(file)
          continue
        }
        await mkdir(dirname(target), { recursive: true })
        const partPath = attemptPartPath(target, token)
        attempt.partPath = partPath
        let saved = false
        for (const url of file.urls) {
          if (!owned()) return
          try {
            runtime.state = { ...runtime.state, received: completed, progress: Math.min(1, completed / def.total) }
            const fetched = await this.fetchUrl(packId, url, partPath, file, abort.signal, completed)
            let size = fetched.size
            let digest = fetched.digest
            const bare = file.bare
            if (bare !== undefined && size === bare.size && digest === bare.sha256) {
              await appendFile(partPath, Buffer.from(onnxMetadata(bare.metadata)))
              size = (await stat(partPath)).size
              digest = await sha256File(partPath)
            }
            if (!owned()) return
            const expected = file.sizes[size]
            if (expected === undefined || expected !== digest) throw new Error('文件校验没通过')
            if (!owned()) return
            await rename(partPath, target)
            if (!owned()) {
              await unlink(target).catch(() => undefined)
              return
            }
            runtime.activePaths[index] = target
            const savedInfo = await stat(target).catch(() => null)
            if (savedInfo !== null && savedInfo.isFile()) {
              rememberDigest(this.verifyCache, target, savedInfo.size, savedInfo.mtimeMs, digest)
              this.queueCacheSave()
            }
            completed += size
            runtime.state = {
              ...runtime.state,
              received: completed,
              progress: Math.min(1, completed / def.total)
            }
            this.emitPack(packId, false)
            saved = true
            break
          } catch (error) {
            lastError = error instanceof Error ? error.message : String(error)
            await unlink(partPath).catch(() => undefined)
            if (!owned()) return
            let host = url
            try {
              host = new URL(url).host
            } catch {
              // 保留原地址用于日志
            }
            this.ctx.log(`${def.title}下载地址不可用：${host}（${lastError}）`, 'warn')
          }
        }
        if (!saved) throw new Error(lastError || '下载失败')
      }
      if (!owned()) return
      this.downloads.release(attempt)
      this.markReady(runtime)
      this.emitPack(packId, true)
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      if (!owned()) return
      this.downloads.release(attempt)
      runtime.state = {
        ready: false,
        downloading: false,
        progress: 0,
        received: 0,
        total: def.total,
        error: '模型下载失败，请检查网络后重试。',
        notice: ''
      }
      this.emitPack(packId, true)
      this.ctx.log(`${def.title}下载异常：${lastError}`, 'error')
    } finally {
      await unlink(attempt.partPath).catch(() => undefined)
    }
  }

  private async fetchUrl(
    packId: ModelPackId,
    url: string,
    partPath: string,
    file: ModelFileDef,
    signal: AbortSignal,
    offset: number
  ): Promise<{ digest: string; size: number }> {
    const runtime = this.packs[packId]
    const maxSize = Math.max(...Object.keys(file.sizes).map(Number))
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
        if (received > maxSize) {
          await reader.cancel().catch(() => undefined)
          throw new Error('文件大小不符')
        }
        hash.update(bytes)
        await handle.write(bytes)
        runtime.state = {
          ...runtime.state,
          progress: Math.min(1, (offset + received) / runtime.def.total),
          received: offset + received
        }
        this.emitPack(packId, false)
      }
    } finally {
      await handle?.close().catch(() => undefined)
    }
    return { digest: hash.digest('hex'), size: received }
  }

  private async fileIsValid(path: string, file: ModelFileDef): Promise<boolean> {
    return verifyModelFile(path, file, this.verifyCache, () => this.queueCacheSave())
  }

  private async loadVerifyCache(): Promise<void> {
    if (this.cacheLoaded) return
    this.cacheLoaded = true
    const raw = await readFile(this.cachePath, 'utf8').catch(() => '')
    if (raw !== '') this.verifyCache = parseVerifyCache(raw)
  }

  private queueCacheSave(): void {
    const body = JSON.stringify(this.verifyCache)
    this.cacheWrite = this.cacheWrite.then(async () => {
      await mkdir(dirname(this.cachePath), { recursive: true }).catch(() => undefined)
      await writeFile(this.cachePath, body, 'utf8').catch(() => undefined)
    })
  }

  private emitPack(packId: ModelPackId, force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    const payload: ModelEventPayload = { packId, ...this.packs[packId].state }
    this.emit(EVENTS.MODEL, payload)
  }
}
