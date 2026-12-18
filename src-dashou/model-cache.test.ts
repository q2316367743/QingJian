import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  cachedDigest,
  parseVerifyCache,
  rememberDigest,
  verifyModelFile,
  type VerifyCache
} from './model-cache.ts'

function sha(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

test('模型摘要缓存：只在大小与修改时间匹配时复用，忽略坏条目', () => {
  const cache = parseVerifyCache(
    JSON.stringify({
      '/a': { size: 3, mtimeMs: 10, sha256: 'A'.repeat(64) },
      '/bad': { size: '3' },
      '/short': { size: 3, mtimeMs: 10, sha256: 'abc' }
    })
  )
  assert.deepEqual(cache, { '/a': { size: 3, mtimeMs: 10, sha256: 'a'.repeat(64) } })
  assert.equal(cachedDigest(cache, '/a', 3, 10), 'a'.repeat(64))
  assert.equal(cachedDigest(cache, '/a', 4, 10), null)
  assert.equal(cachedDigest(cache, '/a', 3, 11), null)
  rememberDigest(cache, '/b', 5, 20, 'B'.repeat(64))
  assert.equal(cachedDigest(cache, '/b', 5, 20), 'b'.repeat(64))
  assert.deepEqual(parseVerifyCache('not json'), {})
})

test('verifyModelFile：同大小损坏判无效，首次实算、修改后重算', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qj-model-cache-'))
  try {
    const path = join(dir, 'model.bin')
    const good = 'good-model'
    await writeFile(path, good)
    const file = { path: 'model.bin', sizes: { [Buffer.byteLength(good)]: sha(good) }, urls: [] }
    const cache: VerifyCache = {}
    let computed = 0
    const count = (): void => {
      computed += 1
    }
    assert.equal(await verifyModelFile(path, file, cache, count), true)
    assert.equal(computed, 1)
    assert.equal(await verifyModelFile(path, file, cache, count), true)
    assert.equal(computed, 1)

    await writeFile(path, 'evil-model')
    const later = new Date(Date.now() + 2000)
    await utimes(path, later, later)
    assert.equal(await verifyModelFile(path, file, cache, count), false)
    assert.equal(computed, 2)
    assert.equal(
      Object.values(cache).some((entry) => entry.sha256 === sha('evil-model')),
      true
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
