import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { FilterResult } from '../../contracts/filter.ts'
import { FilterPatchStore, type PatchBridgeRuntime, type PatchStoreRuntime } from './patch-store.ts'
import { revealFilterPath, type FilterRevealRuntime } from './reveal.ts'

function wavHeader(format: number, channels: number, sampleRate: number, bits: number): Buffer {
  const bytes = Buffer.alloc(44)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36, 4)
  bytes.write('WAVE', 8)
  bytes.write('fmt ', 12)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(format, 20)
  bytes.writeUInt16LE(channels, 22)
  bytes.writeUInt32LE(sampleRate, 24)
  bytes.writeUInt32LE((sampleRate * channels * bits) / 8, 28)
  bytes.writeUInt16LE((channels * bits) / 8, 32)
  bytes.writeUInt16LE(bits, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(0, 40)
  return bytes
}

function makeStore(source: string, temp: string): FilterPatchStore {
  const runtime: PatchStoreRuntime = { dialog: { open: async () => [source] }, paths: { temp } }
  const bridge: PatchBridgeRuntime = {
    run: async (args: string[]) => {
      if (args[0] === '-hide_banner') return { code: 0, logs: 'Duration: 00:00:01.25\n' }
      const output = args[args.length - 1]!
      writeFileSync(output, wavHeader(1, 1, 48000, 16))
      return { code: 0, logs: '' }
    }
  }
  return new FilterPatchStore(runtime, bridge)
}

test('过滤结果显示白名单：只允许成品或结果目录，其余按中文结论拒绝', async () => {
  const root = mkdtempSync(join(tmpdir(), 'qj-filter-reveal-'))
  const outDir = join(root, 'out')
  mkdirSync(outDir)
  const outFile = join(outDir, 'a.mp4')
  const other = join(root, 'other.txt')
  writeFileSync(outFile, 'x')
  writeFileSync(other, 'x')
  const row = {
    input: join(root, 'a.mp4'),
    output: outFile,
    name: 'a.mp4',
    relative: 'a.mp4',
    originalSeconds: 1,
    processedSeconds: 1,
    removedSegments: 0,
    untouched: false
  }
  const result: FilterResult = {
    folder: outDir,
    folderName: 'out',
    results: [row],
    errors: [],
    untouched: 0,
    canceled: false
  }
  const seen: string[] = []
  const runtime: FilterRevealRuntime = {
    opener: {
      revealItemInDir: async (path: string) => {
        seen.push(path)
      }
    }
  }
  await revealFilterPath(runtime, result, outFile)
  await revealFilterPath(runtime, result, outDir)
  assert.deepEqual(seen, [resolve(outFile), resolve(outDir)])
  await assert.rejects(revealFilterPath(runtime, result, other), /找不到要显示的文件/)
  await assert.rejects(revealFilterPath(runtime, result, root), /找不到要显示的文件/)
  await assert.rejects(revealFilterPath(runtime, result, ''), /找不到要显示的文件/)
  const missing = join(outDir, 'gone.mp4')
  const missingResult: FilterResult = { ...result, results: [{ ...row, output: missing }] }
  await assert.rejects(revealFilterPath(runtime, missingResult, missing), /找不到相关文件/)
  await assert.rejects(revealFilterPath(runtime, { ...result, canceled: true }, outFile), /没有可以显示的结果/)
  await assert.rejects(revealFilterPath(runtime, null, outFile), /没有可以显示的结果/)
  const wrongFolder: FilterResult = { ...result, folder: outFile, folderName: 'a.mp4' }
  await assert.rejects(revealFilterPath(runtime, wrongFolder, outFile), /找不到要显示的文件夹/)
  assert.equal(seen.length, 2)
  rmSync(root, { recursive: true, force: true })
})

test('补录互斥锁：忙时拒绝并给中文结论，失败或完成都释放', async () => {
  const root = mkdtempSync(join(tmpdir(), 'qj-filter-lock-'))
  const source = join(root, 'take.wav')
  writeFileSync(source, wavHeader(1, 2, 44100, 16))
  const store = makeStore(source, root)
  let finish: () => void = () => undefined
  const first = store.exclusive(
    () =>
      new Promise<number>((resolve) => {
        finish = () => resolve(1)
      })
  )
  assert.equal(store.isBusy, true)
  await assert.rejects(store.exclusive(async () => 2), /正在处理补录，请稍等/)
  finish()
  assert.equal(await first, 1)
  assert.equal(store.isBusy, false)
  await assert.rejects(
    store.exclusive(async () => {
      throw new Error('失败了')
    }),
    /失败了/
  )
  assert.equal(store.isBusy, false)
  assert.equal(await store.exclusive(async () => 2), 2)
  rmSync(root, { recursive: true, force: true })
})

test('补录提交：同一临时拷贝只能原子领取一次，每个补录独立拷贝互不误删', async () => {
  const root = mkdtempSync(join(tmpdir(), 'qj-filter-patch-'))
  const temp = join(root, 'temp')
  mkdirSync(temp)
  const source = join(root, 'take.wav')
  writeFileSync(source, wavHeader(1, 2, 44100, 16))
  const store = makeStore(source, temp)
  const picked = await store.pick()
  assert.equal(picked.canceled, false)
  assert.equal(picked.seconds, 1.25)
  assert.equal(store.isPicked(picked.path), true)

  const results = await Promise.allSettled([store.commit(picked.path), store.commit(picked.path)])
  const fulfilled = results.filter((item) => item.status === 'fulfilled')
  assert.equal(fulfilled.length, 1)
  assert.equal(results.filter((item) => item.status === 'rejected').length, 1)
  const first = fulfilled[0]
  if (first === undefined || first.status !== 'fulfilled') throw new Error('没有补录提交成功。')
  assert.notEqual(first.value.path, picked.path)
  assert.equal(existsSync(first.value.path), true)
  assert.equal(existsSync(picked.path), false)
  assert.equal(store.isPicked(picked.path), false)

  const secondPick = await store.pick()
  assert.equal(secondPick.canceled, false)
  const second = await store.commit(secondPick.path)
  assert.notEqual(second.path, first.value.path)
  assert.equal(existsSync(second.path), true)
  await store.release(first.value.path)
  assert.equal(existsSync(first.value.path), false)
  assert.equal(existsSync(second.path), true)
  await store.clear()
  assert.equal(existsSync(second.path), false)
  rmSync(root, { recursive: true, force: true })
})
