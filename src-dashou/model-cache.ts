/** 模型就绪校验的摘要缓存：只在文件大小与修改时间都没变时复用上次实算结果。 */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { ModelFileDef } from './model-defs.ts'

export interface FileDigestStamp {
  size: number
  mtimeMs: number
  sha256: string
}

export type VerifyCache = Record<string, FileDigestStamp>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseVerifyCache(raw: string): VerifyCache {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!isRecord(data)) return {}
  const out: VerifyCache = {}
  for (const [path, value] of Object.entries(data)) {
    if (!isRecord(value)) continue
    const size = value['size']
    const mtimeMs = value['mtimeMs']
    const sha256 = value['sha256']
    if (
      typeof size === 'number' &&
      Number.isFinite(size) &&
      typeof mtimeMs === 'number' &&
      Number.isFinite(mtimeMs) &&
      typeof sha256 === 'string' &&
      /^[0-9a-f]{64}$/i.test(sha256)
    ) {
      out[path] = { size, mtimeMs, sha256: sha256.toLowerCase() }
    }
  }
  return out
}

export function cachedDigest(
  cache: VerifyCache,
  path: string,
  size: number,
  mtimeMs: number
): string | null {
  const entry = cache[path]
  if (entry === undefined) return null
  return entry.size === size && entry.mtimeMs === mtimeMs ? entry.sha256 : null
}

export function rememberDigest(
  cache: VerifyCache,
  path: string,
  size: number,
  mtimeMs: number,
  sha256: string
): void {
  cache[path] = { size, mtimeMs, sha256: sha256.toLowerCase() }
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    hash.update(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return hash.digest('hex')
}

/** 就绪校验：大小命中后按大小+修改时间缓存摘要，首次或变化时实算 SHA-256。 */
export async function verifyModelFile(
  path: string,
  file: ModelFileDef,
  cache: VerifyCache,
  onComputed?: () => void
): Promise<boolean> {
  try {
    const info = await stat(path)
    if (!info.isFile()) return false
    const expected = file.sizes[info.size]
    if (expected === undefined) return false
    let digest = cachedDigest(cache, path, info.size, info.mtimeMs)
    if (digest === null) {
      digest = await sha256File(path)
      rememberDigest(cache, path, info.size, info.mtimeMs, digest)
      onComputed?.()
    }
    return digest.toLowerCase() === expected.toLowerCase()
  } catch {
    return false
  }
}
