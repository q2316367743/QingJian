import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import type { Stats } from 'node:fs'
import { mkdir, open, readdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg'
import type { SidecarRunner } from '../../sidecar'
import { CanceledError, canceledError } from '../../lib/util.ts'
import { parseConvertProbe } from '../convert/probe.ts'
import {
  TIDY_TRASH_FOLDER,
  makeTidyFile,
  tidyIgnored,
  tidyMediaOf,
  tidyProbeArgs,
  tidyPrint,
  type TidyFile
} from './rules.ts'

/** 扫描：递归 3 层、子目录最多 1500 个文件；只认媒体扩展名，散放在根目录的才算“一批”。 */
export const ORGANIZE_DEPTH = 3
export const ORGANIZE_MAX_OTHERS = 1500
const QUICK_BYTES = 64 * 1024
const CHUNK_LIMIT = 8 * 1024 * 1024

export interface OrganizeCacheEntry {
  added: number
  shot: number | null
  width: number | null
  height: number | null
  duration: number
  camera: string | null
  speech: number | null
  quick: string | null
  full: string | null
  prints: string[]
}

export interface OrganizeScanRuntime {
  ctx: Pick<PluginContext, 'log'>
  bridge: Pick<FfmpegBridge, 'run'>
  sidecar: Pick<SidecarRunner, 'run'>
  tempRoot: string
  /** 识别组件就绪时传模型路径；未就绪为 null，说话占比留空。 */
  vadModelPath: string | null
  cache: Map<string, OrganizeCacheEntry>
  usedKeys: Set<string>
  onProgress: (done: number, total: number) => void
  signal: AbortSignal
}

export function organizeCacheKey(path: string, size: number, mtimeMs: number, vadKey: string | null = null): string {
  const base = `${path}|${size}|${Math.round(mtimeMs)}`
  return vadKey === null ? base : `${base}|${vadKey}`
}

/** 识别组件就绪时把模型路径纳入缓存键，装了或换了模型后不会沿用旧条目的空说话占比。 */
export function organizeVadKey(vadModelPath: string | null): string | null {
  const model = (vadModelPath ?? '').trim()
  return model === '' ? null : `vad:${model}`
}

function entryOf(f: TidyFile): OrganizeCacheEntry {
  return {
    added: f.added,
    shot: f.shot,
    width: f.width,
    height: f.height,
    duration: f.duration,
    camera: f.camera,
    speech: f.speech,
    quick: f.quick,
    full: f.full,
    prints: f.prints.map((p) => Buffer.from(p).toString('base64'))
  }
}

function fileFromEntry(path: string, root: string, size: number, entry: OrganizeCacheEntry): TidyFile {
  const prints = entry.prints.map((item) => new Uint8Array(Buffer.from(item, 'base64'))).filter((item) => item.length === 32)
  return makeTidyFile({
    path,
    root,
    size,
    added: entry.added,
    shot: entry.shot,
    width: entry.width,
    height: entry.height,
    duration: entry.duration,
    camera: entry.camera,
    speech: entry.speech,
    quick: entry.quick,
    full: entry.full,
    prints
  })
}

/** 列出根目录里散放的媒体文件（loose）和子目录里的其他媒体文件（others）。 */
export async function listOrganizePaths(root: string): Promise<{ loose: string[]; others: string[] }> {
  const loose: string[] = []
  const others: string[] = []
  const walk = async (dir: string, level: number): Promise<void> => {
    if (others.length >= ORGANIZE_MAX_OTHERS) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      if (tidyIgnored(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (level >= ORGANIZE_DEPTH) continue
        if (entry.name.endsWith('.app') || entry.name.endsWith('.photoslibrary')) continue
        if (entry.name === TIDY_TRASH_FOLDER) continue
        if (others.length >= ORGANIZE_MAX_OTHERS) continue
        await walk(full, level + 1)
        continue
      }
      if (!entry.isFile()) continue
      if (tidyMediaOf(entry.name) === null) continue
      if (level === 0) loose.push(full)
      else if (others.length < ORGANIZE_MAX_OTHERS) others.push(full)
    }
  }
  await walk(root, 0)
  return { loose, others }
}

interface ProbeMeta {
  duration: number
  width: number | null
  height: number | null
  hasAudio: boolean
  camera: string | null
  shot: number | null
}

function tagValue(log: string, names: readonly string[]): string | null {
  for (const line of log.split(/\r?\n/)) {
    const matched = /^\s*([A-Za-z0-9_.:-]+)\s*:\s*(.+?)\s*$/.exec(line)
    if (matched === null) continue
    const key = (matched[1] ?? '').toLowerCase()
    if (names.includes(key)) {
      const value = (matched[2] ?? '').trim()
      if (value !== '') return value
    }
  }
  return null
}

export function parseOrganizeProbe(log: string): ProbeMeta {
  const probe = parseConvertProbe(log)
  const cameraText = tagValue(log, ['com.apple.quicktime.model', 'com.android.model', 'model'])
  const shotText = tagValue(log, ['com.apple.quicktime.creationdate', 'creation_time'])
  let shot: number | null = null
  if (shotText !== null) {
    const parsed = Date.parse(shotText)
    if (Number.isFinite(parsed)) shot = parsed
  }
  return {
    duration: probe?.durationSeconds ?? 0,
    width: probe?.width ?? null,
    height: probe?.height ?? null,
    hasAudio: probe?.hasAudio ?? false,
    camera: cameraText,
    shot
  }
}

async function quickOf(path: string, size: number): Promise<string> {
  const hash = createHash('sha1')
  hash.update(`${size}|`)
  const handle = await open(path, 'r')
  try {
    const headLength = Math.min(QUICK_BYTES, size)
    if (headLength > 0) {
      const head = Buffer.alloc(headLength)
      await handle.read(head, 0, headLength, 0)
      hash.update(head)
    }
    if (size > QUICK_BYTES * 2) {
      const tail = Buffer.alloc(QUICK_BYTES)
      await handle.read(tail, 0, QUICK_BYTES, size - QUICK_BYTES)
      hash.update(tail)
    }
  } finally {
    await handle.close().catch(() => undefined)
  }
  return hash.digest('hex')
}

/** 完整内容 SHA-1；按块读，支持取消。 */
export async function organizeFullHash(path: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha1')
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
    if (signal?.aborted) throw canceledError()
    hash.update(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return hash.digest('hex')
}

/** 读临时 raw 文件（17×16 灰度，272 字节）；单次上限 8MB。 */
export async function readOrganizeRaw(path: string): Promise<Buffer | null> {
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size === 0 || info.size > CHUNK_LIMIT) return null
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(info.size)
      let offset = 0
      while (offset < info.size) {
        const read = await handle.read(buffer, offset, Math.min(CHUNK_LIMIT, info.size - offset), offset)
        if (read.bytesRead <= 0) break
        offset += read.bytesRead
      }
      return offset === info.size ? buffer : null
    } finally {
      await handle.close().catch(() => undefined)
    }
  } catch {
    return null
  }
}

function isSameFile(a: Stats, b: Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino
}

/** 两个文件内容是否完全一样：不是同一个文件、大小相同、完整哈希一致。 */
export async function organizeSameContent(a: string, b: string, signal?: AbortSignal): Promise<boolean> {
  const [sa, sb] = await Promise.all([stat(a), stat(b)])
  if (!sa.isFile() || !sb.isFile() || sa.size !== sb.size || isSameFile(sa, sb)) return false
  const [ha, hb] = await Promise.all([organizeFullHash(a, signal), organizeFullHash(b, signal)])
  return ha === hb
}

async function speechRatio(runtime: OrganizeScanRuntime, pcm: string): Promise<number | null> {
  const model = runtime.vadModelPath
  if (model === null) return null
  try {
    const info = await stat(pcm)
    if (info.size < 3200) return 0
  } catch {
    return null
  }
  let ratio: number | null = null
  try {
    const outcome = await runtime.sidecar.run(['vad', pcm, model], {
      signal: runtime.signal,
      onProgress: () => undefined,
      onLog: (line) => {
        if (line.startsWith('SPEECH ')) {
          const value = Number(line.slice(7).trim())
          if (Number.isFinite(value)) ratio = Math.min(1, Math.max(0, value))
        }
      }
    })
    if (runtime.signal.aborted) throw canceledError()
    if (outcome.code === 0 && ratio !== null) return ratio
  } catch (error) {
    if (error instanceof CanceledError || runtime.signal.aborted) throw canceledError()
    runtime.ctx.log('整理：识别组件暂时用不了，这一批先把口播和成片按文件名与分辨率判断。', 'warn')
    runtime.vadModelPath = null
    return null
  }
  runtime.ctx.log('整理：识别组件没有给出说话占比，这一批先把口播和成片按文件名与分辨率判断。', 'warn')
  return null
}

async function extractAndPrint(
  runtime: OrganizeScanRuntime,
  path: string,
  work: string,
  media: TidyFile['media'],
  meta: ProbeMeta
): Promise<{ prints: Uint8Array[]; speech: number | null }> {
  const outs: string[] = []
  if (media !== 'audio') {
    const count = media === 'video' ? 3 : 1
    for (let i = 0; i < count; i += 1) outs.push(join(work, `frame-${i}.raw`))
  }
  const pcm = media !== 'photo' ? join(work, 'audio.pcm') : null
  try {
    if (media === 'audio') {
      const result = await runtime.bridge.run(
        ['-hide_banner', '-nostats', '-v', 'error', '-i', path, '-t', '90', '-ac', '1', '-ar', '16000', '-f', 's16le', '-y', pcm ?? ''],
        runtime.signal,
        { timeoutMs: 60_000, maxLogBytes: 16 * 1024 }
      )
      if (runtime.signal.aborted) throw canceledError()
      if (result.code !== 0) return { prints: [], speech: null }
    } else {
      const args = tidyProbeArgs(path, {
        duration: meta.duration,
        outs,
        pcm: media === 'video' && meta.hasAudio ? pcm : null
      })
      const result = await runtime.bridge.run(args, runtime.signal, {
        timeoutMs: 60_000,
        maxLogBytes: 16 * 1024
      })
      if (runtime.signal.aborted) throw canceledError()
      if (result.code !== 0) return { prints: [], speech: null }
    }
    const prints: Uint8Array[] = []
    for (const out of outs) {
      const raw = await readOrganizeRaw(out)
      if (raw === null || raw.length < 17 * 16) {
        prints.length = 0
        break
      }
      prints.push(tidyPrint(raw))
    }
    if (prints.length !== outs.length) prints.length = 0
    let speech: number | null = null
    if (pcm !== null) {
      if (media === 'audio' || meta.hasAudio) speech = await speechRatio(runtime, pcm)
    }
    return { prints, speech }
  } finally {
    for (const out of [...outs, ...(pcm === null ? [] : [pcm])]) {
      await rm(out, { force: true }).catch(() => undefined)
    }
  }
}

async function readOne(
  runtime: OrganizeScanRuntime,
  path: string,
  root: string,
  work: string,
  mtimeMs: number,
  stats: Stats
): Promise<TidyFile> {
  const media = tidyMediaOf(path) ?? 'photo'
  const size = stats.size
  const baseKey = organizeCacheKey(path, size, mtimeMs)
  const vadKey = organizeVadKey(runtime.vadModelPath)
  const key = organizeCacheKey(path, size, mtimeMs, vadKey)
  const cached = runtime.cache.get(key)
  if (cached !== undefined) { runtime.usedKeys.add(key); return fileFromEntry(path, root, size, cached) }
  if (vadKey !== null) {
    // 旧缓存可能已经算过说话占比（例如识别组件就绪时写入这里），可以继续用；为空则按当前模型重算。
    const prior = runtime.cache.get(baseKey)
    if (prior !== undefined && prior.speech !== null) {
      runtime.cache.set(key, prior); runtime.usedKeys.add(key)
      return fileFromEntry(path, root, size, prior)
    }
  } else {
    // 组件暂时不可用时，仍可沿用之前装好时算出的说话占比；不用重算，也不丢这份缓存。
    const prefix = `${baseKey}|vad:`
    for (const [cachedKey, entry] of runtime.cache) {
      if (cachedKey.startsWith(prefix) && entry.speech !== null) {
        runtime.usedKeys.add(cachedKey)
        return fileFromEntry(path, root, size, entry)
      }
    }
  }
  let meta: ProbeMeta = { duration: 0, width: null, height: null, hasAudio: false, camera: null, shot: null }
  try {
    const probed = await runtime.bridge.run(['-hide_banner', '-i', path], runtime.signal, {
      timeoutMs: 30_000,
      maxLogBytes: 32 * 1024
    })
    if (runtime.signal.aborted) throw canceledError()
    meta = parseOrganizeProbe(probed.logs)
  } catch (error) {
    if (error instanceof CanceledError || runtime.signal.aborted) throw canceledError()
    // 读不到媒体信息时不阻断扫描：按文件名判断，缺的字段留空。
  }
  const added = stats.birthtimeMs > 0 ? Math.round(stats.birthtimeMs) : Math.round(stats.ctimeMs)
  let quick: string | null = null
  try {
    quick = await quickOf(path, size)
  } catch {
    quick = null
  }
  let extracted: { prints: Uint8Array[]; speech: number | null } = { prints: [], speech: null }
  try {
    extracted = await extractAndPrint(runtime, path, work, media, meta)
  } catch (error) {
    if (error instanceof CanceledError || runtime.signal.aborted) throw canceledError()
    // 抽帧或识别失败只让这一项退化为按文件名判断。
  }
  const file = makeTidyFile({
    path,
    root,
    size,
    added,
    shot: meta.shot,
    width: media === 'audio' ? null : meta.width,
    height: media === 'audio' ? null : meta.height,
    duration: media === 'photo' ? 0 : meta.duration,
    camera: meta.camera,
    speech: extracted.speech,
    quick,
    full: null,
    prints: extracted.prints,
    media
  })
  const finalKey = organizeCacheKey(path, size, mtimeMs, organizeVadKey(runtime.vadModelPath))
  runtime.usedKeys.add(finalKey)
  runtime.cache.set(finalKey, entryOf(file))
  return file
}

/** 同一批里有 quick 一样的文件时再算一次完整哈希，确认是不是真的一模一样。 */
export async function confirmOrganizeContent(files: TidyFile[], signal?: AbortSignal): Promise<void> {
  const groups = new Map<string, TidyFile[]>()
  for (const f of files) {
    if (f.quick === null) continue
    const key = `${f.size}|${f.quick}`
    const list = groups.get(key)
    if (list === undefined) groups.set(key, [f])
    else list.push(f)
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    for (const f of group) {
      if (signal?.aborted) throw canceledError()
      if (f.full === null) {
        try {
          f.full = await organizeFullHash(f.path, signal)
        } catch (error) {
          if (error instanceof CanceledError || signal?.aborted) throw canceledError()
        }
      }
    }
  }
}

/** 扫一个目录：列出散放与子目录媒体 → 读元数据/抽帧/识别 → 补齐重复确认。 */
export async function scanOrganize(runtime: OrganizeScanRuntime, root: string): Promise<TidyFile[]> {
  const { loose, others } = await listOrganizePaths(root)
  const paths = [...loose, ...others]
  const valid: Array<{ path: string; stats: Stats }> = []
  for (const path of paths) {
    try {
      const info = await stat(path)
      if (info.isFile() && info.size > 0) valid.push({ path, stats: info })
    } catch {
      // 扫描途中被移走或读不到的文件跳过。
    }
  }
  const total = valid.length
  runtime.onProgress(0, total)
  if (total === 0) return []
  const slots: Array<TidyFile | null> = new Array<TidyFile | null>(total).fill(null)
  let next = 0
  let done = 0
  const workerCount = Math.min(3, valid.length)
  const runWorker = async (worker: number): Promise<void> => {
    const work = join(runtime.tempRoot, `w${worker}`)
    await mkdir(work, { recursive: true }).catch(() => undefined)
    for (;;) {
      if (runtime.signal.aborted) throw canceledError()
      const index = next
      next += 1
      const item = valid[index]
      if (item === undefined) return
      let file: TidyFile
      try {
        file = await readOne(runtime, item.path, root, work, item.stats.mtimeMs, item.stats)
      } catch (error) {
        if (error instanceof CanceledError || runtime.signal.aborted) throw canceledError()
        runtime.ctx.log(`整理：有一个文件读不了，已跳过（${basename(item.path)}）。`, 'warn')
        file = makeTidyFile({
          path: item.path,
          root,
          size: item.stats.size,
          added: Math.round(item.stats.mtimeMs),
          shot: null,
          width: null,
          height: null,
          duration: 0,
          camera: null,
          speech: null,
          quick: null,
          full: null,
          prints: []
        })
      }
      slots[index] = file
      done += 1
      runtime.onProgress(done, total)
    }
  }
  await Promise.all(Array.from({ length: workerCount }, (_, worker) => runWorker(worker)))
  if (runtime.signal.aborted) throw canceledError()
  const files = slots.filter((f): f is TidyFile => f !== null)
  await confirmOrganizeContent(files, runtime.signal)
  if (runtime.signal.aborted) throw canceledError()
  return files
}

export { isSameFile }
