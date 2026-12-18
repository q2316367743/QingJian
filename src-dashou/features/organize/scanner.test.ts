import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { TIDY_TRASH_FOLDER, makeTidyFile } from './rules.ts'
import type { SidecarRunOptions } from '../../sidecar.ts'
import {
  confirmOrganizeContent,
  listOrganizePaths,
  organizeCacheKey,
  organizeFullHash,
  organizeSameContent,
  organizeVadKey,
  parseOrganizeProbe,
  readOrganizeRaw,
  scanOrganize,
  type OrganizeCacheEntry,
  type OrganizeScanRuntime
} from './scanner.ts'

test('organizeCacheKey：路径、大小与四舍五入的修改时间', () => {
  assert.equal(organizeCacheKey('/a/b.mp4', 123, 1_000.4), '/a/b.mp4|123|1000')
  assert.equal(organizeCacheKey('/a/b.mp4', 123, 1_000.5), '/a/b.mp4|123|1001')
  assert.equal(organizeVadKey(null), null)
  assert.equal(organizeVadKey('  '), null)
  assert.equal(organizeVadKey('/models/vad/silero.onnx'), 'vad:/models/vad/silero.onnx')
})

test('parseOrganizeProbe：时长、尺寸、音轨、机型与拍摄时间', () => {
  const videoLog = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'in.mp4':",
    '  Metadata:',
    '    major_brand     : isom',
    '    com.apple.quicktime.model: iPhone 15 Pro',
    '    com.apple.quicktime.creationdate: 2024-05-01T12:30:00+0800',
    '  Duration: 00:01:02.50, start: 0.000000, bitrate: 123 kb/s',
    '  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv, bt709), 1920x1080, 30 fps, 30 tbr',
    '  Stream #0:1[0x2](und): Audio: aac (LC), 44100 Hz, stereo, fltp, 128 kb/s'
  ].join('\n')
  const video = parseOrganizeProbe(videoLog)
  assert.equal(video.duration, 62.5)
  assert.equal(video.width, 1920)
  assert.equal(video.height, 1080)
  assert.equal(video.hasAudio, true)
  assert.equal(video.camera, 'iPhone 15 Pro')
  assert.equal(video.shot, Date.parse('2024-05-01T12:30:00+0800'))

  const androidLog = [
    '  Metadata:',
    '    model           : Pixel 8',
    '    creation_time   : 2024-06-01T00:00:00Z',
    '  Duration: 00:00:10.00, start: 0.000000, bitrate: 500 kb/s',
    '  Stream #0:0: Video: h264, yuv420p, 1080x1920, 30 fps'
  ].join('\n')
  const android = parseOrganizeProbe(androidLog)
  assert.equal(android.camera, 'Pixel 8')
  assert.equal(android.shot, Date.parse('2024-06-01T00:00:00Z'))
  assert.equal(android.duration, 10)
  assert.equal(android.hasAudio, false)

  const photoLog = [
    "Input #0, image2, from 'p.jpg':",
    '  Duration: 00:00:00.04, start: 0.000000, bitrate: 100 kb/s',
    '  Stream #0:0: Video: mjpeg, yuv420p, 3000x2000, 25 fps'
  ].join('\n')
  const photo = parseOrganizeProbe(photoLog)
  assert.equal(photo.duration, 0.04)
  assert.equal(photo.width, 3000)
  assert.equal(photo.height, 2000)
  assert.equal(photo.hasAudio, false)
  assert.equal(photo.camera, null)
  assert.equal(photo.shot, null)

  const badDate = parseOrganizeProbe(
    '    com.apple.quicktime.creationdate: 不是时间\n  Duration: 00:00:01.00'
  )
  assert.equal(badDate.shot, null)
  assert.equal(badDate.camera, null)
  assert.equal(badDate.width, null)
  assert.equal(badDate.hasAudio, false)
  const empty = parseOrganizeProbe('')
  assert.equal(empty.duration, 0)
  assert.equal(empty.width, null)
})

test('listOrganizePaths：忽略规则、跳过范围、深度 3 与待删目录', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-organize-list-'))
  try {
    const put = async (rel: string, content = ''): Promise<void> => {
      const path = join(root, rel)
      await mkdir(join(path, '..'), { recursive: true })
      await writeFile(path, content)
    }
    await put('a.mp4')
    await put('A.JPG')
    await put('录音.m4a')
    await put('.隐藏.mp4')
    await put('x.txt')
    await put('非剪写入中_片段.mp4')
    await put('y.download')
    await put('z.part')
    await put('s.tmp')
    await put('子目录/b.png')
    await put('子目录/.忽略.hidden.mp4')
    await put('子目录/deep1/deep2/e.mov')
    await put('子目录/deep1/deep2/deep3/f.mp4')
    await put('X.app/c.mov')
    await put('相册.photoslibrary/d.mov')
    await put(`${TIDY_TRASH_FOLDER}/trash.mp4`)

    const { loose, others } = await listOrganizePaths(root)
    assert.deepEqual([...loose].sort(), [join(root, 'A.JPG'), join(root, 'a.mp4'), join(root, '录音.m4a')].sort())
    assert.deepEqual(others.sort(), [
      join(root, '子目录', 'b.png'),
      join(root, '子目录', 'deep1', 'deep2', 'e.mov')
    ].sort())

    const emptyDir = await mkdtemp(join(tmpdir(), 'qj-organize-empty-'))
    try {
      assert.deepEqual(await listOrganizePaths(emptyDir), { loose: [], others: [] })
      assert.deepEqual(await listOrganizePaths(join(emptyDir, '不存在')), { loose: [], others: [] })
    } finally {
      await rm(emptyDir, { recursive: true, force: true })
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('文件内容校验：完整哈希、同内容判断、raw 读取与补齐重复确认', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-organize-hash-'))
  try {
    const h1 = join(root, 'h1.bin')
    const h2 = join(root, 'h2.bin')
    const h3 = join(root, 'h3.bin')
    const empty = join(root, 'empty.bin')
    const raw = join(root, 'raw.bin')
    await writeFile(h1, 'hello raw')
    await writeFile(h2, 'hello raw')
    await writeFile(h3, 'hellp raw')
    await writeFile(empty, '')
    await writeFile(raw, Buffer.from([1, 2, 3, 4]))

    const expected = createHash('sha1').update('hello raw').digest('hex')
    assert.equal(await organizeFullHash(h1), expected)
    assert.equal(await organizeFullHash(h2), expected)
    assert.notEqual(await organizeFullHash(h3), expected)

    assert.equal(await organizeSameContent(h1, h2), true)
    assert.equal(await organizeSameContent(h1, h1), false)
    assert.equal(await organizeSameContent(h1, h3), false)
    assert.equal(await organizeSameContent(h1, empty), false)

    const rawBuffer = await readOrganizeRaw(raw)
    assert.ok(rawBuffer)
    assert.deepEqual([...rawBuffer], [1, 2, 3, 4])
    assert.equal(await readOrganizeRaw(empty), null)
    assert.equal(await readOrganizeRaw(join(root, '没有.bin')), null)
    assert.equal(await readOrganizeRaw(root), null)

    const a = makeTidyFile({
      path: h1,
      root,
      size: 9,
      added: 1,
      shot: null,
      width: null,
      height: null,
      duration: 0,
      camera: null,
      speech: null,
      quick: 'same-head',
      full: null,
      prints: []
    })
    const b = makeTidyFile({
      path: h2,
      root,
      size: 9,
      added: 2,
      shot: null,
      width: null,
      height: null,
      duration: 0,
      camera: null,
      speech: null,
      quick: 'same-head',
      full: null,
      prints: []
    })
    const solo = makeTidyFile({
      path: h3,
      root,
      size: 9,
      added: 3,
      shot: null,
      width: null,
      height: null,
      duration: 0,
      camera: null,
      speech: null,
      quick: 'other-head',
      full: null,
      prints: []
    })
    await confirmOrganizeContent([a, b, solo])
    assert.equal(a.full, expected)
    assert.equal(b.full, expected)
    assert.equal(solo.full, null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('scanOrganize：装上识别组件后补算说话占比，命中新缓存不再重算', async () => {
  const base = await mkdtemp(join(tmpdir(), 'qj-organize-vad-'))
  try {
    const root = join(base, '素材')
    const work = join(base, 'work')
    await mkdir(root)
    await mkdir(work)
    const audio = join(root, '采访.m4a')
    await writeFile(audio, Buffer.from('fake audio data'))
    const info = await stat(audio)
    const baseKey = organizeCacheKey(audio, info.size, info.mtimeMs)
    const vadKey = organizeVadKey('/models/vad/silero.onnx')
    assert.ok(vadKey)
    const readyKey = `${baseKey}|${vadKey}`
    const cache = new Map<string, OrganizeCacheEntry>()
    let vadCalls = 0
    let extractCalls = 0
    const runtimeOf = (vadModelPath: string | null): OrganizeScanRuntime => ({
      ctx: { log: () => undefined },
      bridge: {
        async run(args: string[]) {
          if (args[args.length - 2] === '-y') {
            extractCalls += 1
            const pcm = args[args.length - 1]
            if (pcm !== undefined) await writeFile(pcm, Buffer.alloc(6400, 1))
          }
          return { code: 0, logs: '' }
        }
      },
      sidecar: {
        async run(_args: string[], options: SidecarRunOptions) {
          vadCalls += 1
          options.onLog?.('SPEECH 0.8')
          return { code: 0, signal: null, stderr: '', aborted: false }
        }
      },
      tempRoot: work,
      vadModelPath,
      cache,
      usedKeys: new Set<string>(),
      onProgress: () => undefined,
      signal: new AbortController().signal
    })

    const before = runtimeOf(null)
    const first = await scanOrganize(before, root)
    assert.equal(first.length, 1)
    assert.equal(first[0]?.speech, null)
    assert.equal(vadCalls, 0)
    assert.equal(cache.get(baseKey)?.speech, null)
    assert.deepEqual([...before.usedKeys], [baseKey])
    const extractsBeforeReady = extractCalls

    const ready = runtimeOf('/models/vad/silero.onnx')
    const second = await scanOrganize(ready, root)
    assert.equal(second[0]?.speech, 0.8)
    assert.equal(vadCalls, 1)
    assert.equal(extractCalls, extractsBeforeReady + 1)
    const extractsAfterSecond = extractCalls
    assert.equal(cache.get(readyKey)?.speech, 0.8)
    assert.deepEqual([...ready.usedKeys], [readyKey])

    for (const key of [...cache.keys()]) if (!ready.usedKeys.has(key)) cache.delete(key)
    const unavailable = runtimeOf(null)
    const kept = await scanOrganize(unavailable, root)
    assert.equal(kept[0]?.speech, 0.8)
    assert.equal(vadCalls, 1)
    assert.equal(extractCalls, extractsAfterSecond)
    assert.deepEqual([...unavailable.usedKeys], [readyKey])

    const third = runtimeOf('/models/vad/silero.onnx')
    const again = await scanOrganize(third, root)
    assert.equal(again[0]?.speech, 0.8)
    assert.equal(vadCalls, 1)
    assert.equal(extractCalls, extractsAfterSecond)
    assert.deepEqual([...third.usedKeys], [readyKey])

    cache.clear()
    const legacyEntry: OrganizeCacheEntry = {
      added: Math.round(info.birthtimeMs > 0 ? info.birthtimeMs : info.ctimeMs),
      shot: null,
      width: null,
      height: null,
      duration: 0,
      camera: null,
      speech: 0.6,
      quick: 'old-quick',
      full: null,
      prints: []
    }
    cache.set(baseKey, legacyEntry)
    const legacy = runtimeOf('/models/vad/silero.onnx')
    const reused = await scanOrganize(legacy, root)
    assert.equal(reused[0]?.speech, 0.6)
    assert.equal(vadCalls, 1)
    assert.equal(cache.get(readyKey)?.speech, 0.6)
    assert.deepEqual([...legacy.usedKeys], [readyKey])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
