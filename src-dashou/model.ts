import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, mkdir, open, rename, stat, unlink, type FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { attemptPartPath, createDownloadLease, type DownloadOwner } from './lib/downloadLease'
import { EVENTS, type ModelEventPayload, type ModelPackId, type ModelState } from './types'

export const MODEL_PACK_IDS: ModelPackId[] = ['separate', 'denoise', 'vad']

interface BareFile {
  size: number
  sha256: string
  metadata: Array<[string, string]>
}

interface ModelFileDef {
  /** models/sound-v1/ 下的相对路径 */
  path: string
  /** 可接受的「文件大小 → SHA-256」 */
  sizes: Record<number, string>
  urls: string[]
  bare?: BareFile
}

interface PackDef {
  id: ModelPackId
  title: string
  file: ModelFileDef
  legacyPath?: string
  total: number
}

const DPDFNET: ModelFileDef = {
  path: 'denoise/dpdfnet2_48khz_hr.onnx',
  sizes: {
    10493337: '7f0575a5cec0ba4ffd8f8bd657e06d007e4ccdd955d76faab922b9d3291dc14b',
    10596848: '0b399f8a58dc4d70d8cd97541f5c39869406145193b957d00a03b66070944928'
  },
  urls: [
    'https://hf-mirror.com/Ceva-IP/DPDFNet/resolve/main/onnx/dpdfnet2_48khz_hr.onnx',
    'https://huggingface.co/Ceva-IP/DPDFNet/resolve/main/onnx/dpdfnet2_48khz_hr.onnx',
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/dpdfnet2_48khz_hr.onnx'
  ]
}

/**
 * 整理判断口播 / 成片用的 silero VAD（约 630 KB，与飞剪随包版本字节一致）。
 */
const SILERO_VAD: ModelFileDef = {
  path: 'vad/silero_vad.onnx',
  sizes: {
    643854: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'
  },
  urls: [
    'https://gh-proxy.com/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    'https://ghproxy.net/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx'
  ]
}

/**
 * sherpa-onnx 用的 UVR Voc_FT 末尾多了 305 字节说明信息；官方原版没有，下载到原版时
 * 补上 `onnxMetadata` 后与转好的版本字节一致（大小与 SHA-256 都相同）。
 */
const VOC_FT: ModelFileDef = {
  path: 'separate/UVR-MDX-NET-Voc_FT.onnx',
  sizes: {
    66762795: 'e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d95a00fad4'
  },
  bare: {
    size: 66762490,
    sha256: '534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111',
    metadata: [
      ['model_type', 'UVR'],
      ['model_name', 'UVR-MDX-NET-Voc_FT'],
      ['sample_rate', '44100'],
      ['comment', 'This model is downloaded from https://github.com/TRvlvr/model_repo/releases'],
      ['n_fft', '6144'],
      ['center', '1'],
      ['window_type', 'hann'],
      ['win_length', '6144'],
      ['hop_length', '1024'],
      ['dim_t', '256'],
      ['dim_f', '3072'],
      ['dim_c', '4'],
      ['stems', '2']
    ]
  },
  urls: [
    'https://modelscope.cn/models/k2-fsa/sherpa-onnx-models/resolve/master/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
    'https://hf-mirror.com/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx',
    'https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx',
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
    'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx'
  ]
}

/** ONNX 文件元数据（metadata_props）条目字节：字段 14、长度、键、值；每项须短于 128 字节。 */
export function onnxMetadata(entries: Array<[string, string]>): Uint8Array {
  const out: number[] = []
  const encoder = new TextEncoder()
  for (const [key, value] of entries) {
    const k = Array.from(encoder.encode(key))
    const v = Array.from(encoder.encode(value))
    const body = [0x0a, k.length, ...k, 0x12, v.length, ...v]
    if (k.length > 127 || v.length > 127 || body.length > 127) {
      throw new Error(`说明信息太长：${key}`)
    }
    out.push(0x72, body.length, ...body)
  }
  return Uint8Array.from(out)
}

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36'
const EMIT_INTERVAL_MS = 140

type Emit = (name: string, payload: unknown) => void

interface PackRuntime {
  def: PackDef
  targetPath: string
  activePath: string
  state: ModelState
}

export class ModelManager {
  private readonly packs: Record<ModelPackId, PackRuntime>
  private readonly downloads = createDownloadLease()
  private lastEmit = 0

  constructor(
    private readonly ctx: PluginContext,
    private readonly emit: Emit
  ) {
    const root = join(ctx.paths.data, 'models', 'sound-v1')
    this.packs = {
      separate: this.makePack(
        {
          id: 'separate',
          title: '人声分离模型',
          file: VOC_FT,
          legacyPath: join(ctx.paths.data, 'models', 'UVR-MDX-NET-Voc_FT.onnx'),
          total: Math.max(...Object.keys(VOC_FT.sizes).map(Number))
        },
        root
      ),
      denoise: this.makePack(
        {
          id: 'denoise',
          title: '降噪模型',
          file: DPDFNET,
          total: Math.max(...Object.keys(DPDFNET.sizes).map(Number))
        },
        root
      ),
      vad: this.makePack(
        {
          id: 'vad',
          title: '识别组件',
          file: SILERO_VAD,
          total: Math.max(...Object.keys(SILERO_VAD.sizes).map(Number))
        },
        root
      )
    }
  }

  private makePack(def: PackDef, root: string): PackRuntime {
    const targetPath = join(root, def.file.path)
    return {
      def,
      targetPath,
      activePath: targetPath,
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
    for (const id of MODEL_PACK_IDS) {
      const pack = this.packs[id]
      if (await this.fileIsValid(pack.targetPath, pack.def.file)) {
        pack.activePath = pack.targetPath
        this.markReady(pack)
        continue
      }
      if (pack.def.legacyPath && (await this.fileIsValid(pack.def.legacyPath, pack.def.file))) {
        // 兼容 v1 已下载的人声分离模型，不重复占磁盘。
        pack.activePath = pack.def.legacyPath
        this.markReady(pack)
      }
    }
  }

  isReady(pack: ModelPackId): boolean {
    return this.packs[pack].state.ready
  }

  pathOf(pack: ModelPackId): string {
    return this.packs[pack].activePath
  }

  snapshot(pack: ModelPackId): ModelState {
    return { ...this.packs[pack].state }
  }

  snapshots(): Record<ModelPackId, ModelState> {
    return {
      separate: this.snapshot('separate'),
      denoise: this.snapshot('denoise'),
      vad: this.snapshot('vad')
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
    const partPath = attemptPartPath(runtime.targetPath, randomUUID().slice(0, 8))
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
    const { abort, partPath } = attempt
    const owned = (): boolean => !abort.signal.aborted && this.downloads.owns(attempt)
    let lastError = ''
    try {
      await mkdir(dirname(runtime.targetPath), { recursive: true })
      for (const url of def.file.urls) {
        if (!owned()) return
        try {
          const fetched = await this.fetchUrl(packId, url, partPath, abort.signal)
          let size = fetched.size
          let digest = fetched.digest
          const bare = def.file.bare
          if (bare !== undefined && size === bare.size && digest === bare.sha256) {
            await appendFile(partPath, Buffer.from(onnxMetadata(bare.metadata)))
            size = (await stat(partPath)).size
            digest = await sha256File(partPath)
          }
          if (!owned()) return
          const expected = def.file.sizes[size]
          if (expected === undefined || expected !== digest) throw new Error('文件校验没通过')
          if (!owned()) return
          await rename(partPath, runtime.targetPath)
          if (!owned()) {
            await unlink(runtime.targetPath).catch(() => undefined)
            return
          }
          this.downloads.release(attempt)
          runtime.activePath = runtime.targetPath
          runtime.state = {
            ready: true,
            downloading: false,
            progress: 1,
            received: size,
            total: def.total,
            error: '',
            notice: ''
          }
          this.emitPack(packId, true)
          return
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
      if (!owned()) return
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
      this.downloads.release(attempt)
      this.ctx.log(`${def.title}全部下载地址失败：${lastError}`, 'error')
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
      await unlink(partPath).catch(() => undefined)
    }
  }

  private async fetchUrl(
    packId: ModelPackId,
    url: string,
    partPath: string,
    signal: AbortSignal
  ): Promise<{ digest: string; size: number }> {
    const runtime = this.packs[packId]
    const maxSize = Math.max(...Object.keys(runtime.def.file.sizes).map(Number))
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
          progress: Math.min(1, received / runtime.def.total),
          received
        }
        this.emitPack(packId, false)
      }
    } finally {
      await handle?.close().catch(() => undefined)
    }
    return { digest: hash.digest('hex'), size: received }
  }

  private async fileIsValid(path: string, file: ModelFileDef): Promise<boolean> {
    try {
      const info = await stat(path)
      return info.isFile() && file.sizes[info.size] !== undefined
    } catch {
      return false
    }
  }

  private emitPack(packId: ModelPackId, force: boolean): void {
    const now = Date.now()
    if (!force && now - this.lastEmit < EMIT_INTERVAL_MS) return
    this.lastEmit = now
    const payload: ModelEventPayload = { packId, ...this.packs[packId].state }
    this.emit(EVENTS.MODEL, payload)
  }
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return hash.digest('hex')
}
