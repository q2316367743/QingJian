import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  K_SYNC_SAMPLE_RATE as sr,
  SyncEnvelope,
  SyncMemoryAudio
} from './math.ts'
import {
  syncDevice,
  syncFolderName,
  syncLanes,
  syncOutputNames,
  syncDecodeArgs,
  syncTimeLabel,
  isCameraOutputPath,
  SYNC_CHECK_NAME
} from './naming.ts'
import {
  syncCheckGrid,
  syncCheckFilter,
  syncPreviewArgs,
  syncSegments,
  syncVideoLaneFilter,
  syncAudioLaneFilter
} from './filters.ts'
import {
  syncLayoutTotal,
  syncMatchAll,
  syncPlace,
  syncPlaceUnsure
} from './rules.ts'
import { cameraFont } from './run.ts'

function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** 合成一场“现场声音”：音节长短、响度、音色、停顿都随机，像说话。 */
function scene(seconds: number, seed = 1): Float64Array {
  const rnd = seeded(seed)
  const n = Math.round(seconds * sr)
  const out = new Float64Array(n)
  let t = 0
  while (t < n) {
    const on = Math.round((0.08 + rnd() * 0.25) * sr)
    const amp = 0.1 + rnd() * 0.6
    const f1 = 300 + rnd() * 900
    const f2 = 1200 + rnd() * 1800
    for (let i = 0; i < on && t + i < n; i += 1) {
      const env = Math.sin((Math.PI * i) / on)
      const phase = t + i
      const s =
        Math.sin((2 * Math.PI * f1 * phase) / sr) +
        0.6 * Math.sin((2 * Math.PI * f2 * phase) / sr)
      out[t + i] = amp * env * (0.7 * s + 0.5 * (rnd() * 2 - 1))
    }
    const pause = rnd() < 0.15 ? 0.4 + rnd() * 0.6 : 0.03 + rnd() * 0.2
    t += on + Math.round(pause * sr)
  }
  return out
}

interface RecordOptions {
  gain?: number
  noise?: number
  muffled?: boolean
  drift?: number
  seed?: number
}

/** 一台设备录到的：从现场第 from 秒起录 seconds 秒；可以变闷、加回声底噪、时钟快慢。 */
function record(src: Float64Array, from: number, seconds: number, options: RecordOptions = {}): Float64Array {
  const { gain = 0.8, noise = 0.02, muffled = false, drift = 1, seed = 7 } = options
  const rnd = seeded(seed)
  const n = Math.round(seconds * drift * sr)
  const out = new Float64Array(n)
  let prev = 0
  for (let i = 0; i < n; i += 1) {
    const pos = from * sr + i / drift
    const j = Math.floor(pos)
    const f = pos - j
    const at = (k: number): number =>
      k >= 0 && k + 1 < src.length ? src[k]! * (1 - f) + src[k + 1]! * f : 0
    let x = at(j) + 0.35 * at(j - Math.round(0.045 * sr))
    if (muffled) {
      prev = prev * 0.7 + x * 0.3
      x = prev
    }
    out[i] = gain * x + noise * (rnd() * 2 - 1)
  }
  return out
}

function envelope(x: Float64Array): Float32Array {
  const e = new SyncEnvelope()
  for (let i = 0; i < x.length; i += 65536) {
    e.add(x.subarray(i, Math.min(x.length, i + 65536)))
  }
  return e.close()
}

test('挂时间线：和录音不重叠的片段靠别的机位挂上；录音的时钟快慢测得出来', () => {
  const src = scene(150)
  const files = [
    record(src, 0, 60, { noise: 0.004, drift: 1.0002, seed: 1 }),
    record(src, 70, 80, { noise: 0.004, drift: 1.0002, seed: 2 }),
    record(src, 40, 70, { muffled: true, gain: 0.5, noise: 0.03, seed: 3 }),
    record(src, 62, 6, { gain: 0.6, noise: 0.02, seed: 4 }),
    record(src, 5, 30, { gain: 0.6, noise: 0.02, seed: 5 }),
    record(scene(20, 42), 0, 20, { seed: 6 })
  ]
  const audio = files.map((file) => new SyncMemoryAudio(file))
  const video = [false, false, true, true, true, true]
  const edges = syncMatchAll(files.map(envelope))
  const layout = syncPlace(audio, video, edges)
  assert.equal(layout.reference, 2)
  const truth: Array<number | null> = [0, 70, 40, 62, 5, null]
  truth.forEach((expected, i) => {
    const place = layout.places[i]
    if (expected === null) {
      assert.equal(place, null, `第 ${i} 个不该对上`)
    } else {
      assert.notEqual(place, null, `第 ${i} 个应该对上`)
      assert.ok(Math.abs(place!.start - expected) <= 0.002, `第 ${i} 个起点 ${place!.start}`)
    }
  })
  assert.ok(Math.abs(layout.places[1]!.scale - 1 / 1.0002) <= 0.00005, `录音时钟 ${layout.places[1]!.scale}`)
  assert.notEqual(layout.places[3]!.parent, 0)
  assert.notEqual(layout.places[3]!.parent, 1)
  const total = syncLayoutTotal(layout, files.map((file) => file.length / sr))
  assert.ok(Math.abs(total - 150) <= 0.05, `时间线总长 ${total}`)
  const without = syncPlace(audio, video, edges, { dropped: new Set([4]) })
  assert.equal(without.places[4], null)
  assert.ok(Math.abs(without.places[3]!.start - 62) <= 0.002, `去掉一个后 ${without.places[3]!.start}`)
})

test('混进一个毫不相干、又最长的视频：不拿它当起点，原来对得上的照样对上', () => {
  const src = scene(80)
  const files = [
    record(src, 10, 12, { gain: 0.6, noise: 0.02, seed: 1 }),
    record(src, 14, 9, { gain: 0.6, noise: 0.02, seed: 2 }),
    record(scene(30, 77), 0, 18, { seed: 3 }),
    record(scene(30, 78), 0, 16, { seed: 4 })
  ]
  const audio = files.map((file) => new SyncMemoryAudio(file))
  const edges = syncMatchAll(files.map(envelope))
  const layout = syncPlace(audio, [true, true, true, true], edges)
  assert.notEqual(layout.places[0], null)
  assert.notEqual(layout.places[1], null)
  assert.ok(Math.abs(layout.places[1]!.start - layout.places[0]!.start - 4) <= 0.002)
  assert.equal(layout.places[2], null)
  assert.equal(layout.places[3], null)
})

test('拿不准的文件可以换成第二处', () => {
  const src = scene(52)
  const twice = new Float64Array(src)
  twice.set(src.subarray(8 * sr, 20 * sr), 30 * sr)
  const files = [
    record(twice, 0, 42, { noise: 0.005 }),
    record(twice, 9, 10, { noise: 0.03, seed: 4 })
  ]
  const audio = files.map((file) => new SyncMemoryAudio(file))
  const edges = syncMatchAll(files.map(envelope))
  const first = syncPlace(audio, [false, true], edges)
  const unsure = first.places.findIndex((place) => place !== null && syncPlaceUnsure(place))
  assert.ok(unsure >= 0, '应该有一处拿不准')
  const other = syncPlace(audio, [false, true], edges, { choices: new Map([[unsure, 1]]) })
  const a = Math.round(first.places[1]!.start - first.places[0]!.start)
  const b = Math.round(other.places[1]!.start - other.places[0]!.start)
  assert.notEqual(a, b)
  assert.deepEqual([a, b].sort((x, y) => x - y), [9, 31])
})

test('分设备：子文件夹、机型、文件名开头与画面大小', () => {
  assert.equal(syncDevice({ path: '/x/机位1/a.mp4', video: true, folder: '机位1' }).key, 'dir:机位1')
  const iphone = syncDevice({
    path: '/x/IMG_1.MOV',
    video: true,
    tags: { 'com.apple.quicktime.make': 'Apple', 'com.apple.quicktime.model': 'iPhone 15 Pro' },
    width: 1080,
    height: 1920
  })
  assert.equal(iphone.name, 'iPhone 15 Pro')
  const sony = syncDevice({
    path: '/x/C0001.MP4',
    video: true,
    tags: { make: 'Sony', model: 'ZV-E10' }
  })
  assert.equal(sony.name, 'Sony ZV-E10')
  const a = syncDevice({ path: '/x/DSC_0031.MOV', video: true, width: 1920, height: 1080 })
  const b = syncDevice({ path: '/x/DSC_0032.MOV', video: true, width: 1920, height: 1080 })
  const c = syncDevice({ path: '/x/IMG_2101.MOV', video: true, width: 1920, height: 1080 })
  assert.equal(a.key, b.key)
  assert.notEqual(a.key, c.key)
  assert.equal(a.name, null)
})

test('分行：录音在前；叠在一起的同型号拆成两行；没名字的起名', () => {
  const lanes = syncLanes([
    { index: 0, key: 'p', name: 'iPhone 15', video: true, start: 0, end: 50 },
    { index: 1, key: 'p', name: 'iPhone 15', video: true, start: 10, end: 40 },
    { index: 2, key: 'p', name: 'iPhone 15', video: true, start: 60, end: 90 },
    { index: 3, key: 'm', name: null, video: false, start: 0, end: 100 },
    { index: 4, key: 'd', name: null, video: true, start: 5, end: 20 }
  ])
  assert.deepEqual(lanes.map((lane) => lane.name), ['录音', 'iPhone 15', '机位 A', 'iPhone 15 2'])
  assert.deepEqual(lanes[1]!.files, [0, 2])
  assert.deepEqual(lanes[3]!.files, [1])
})

test('同一个子文件夹里录音和视频分开成行，录音那行叫“名字 录音”', () => {
  const lanes = syncLanes([
    { index: 0, key: '相机', name: '相机', video: false, start: 0, end: 30 },
    { index: 1, key: '相机', name: '相机', video: true, start: 2, end: 14 },
    { index: 2, key: '手机', name: '手机', video: true, start: 5, end: 14 }
  ])
  assert.deepEqual(
    lanes.map((lane) => [lane.name, lane.video]),
    [
      ['相机 录音', false],
      ['相机', true],
      ['手机', true]
    ]
  )
})

test('出文件名：换掉怪字符，避免重名和拼屏名，录音用 wav', () => {
  const lanes: Array<{ name: string; video: boolean }> = [
    { name: '对齐检查', video: true },
    { name: 'A?B', video: true },
    { name: 'A_B', video: true },
    { name: '手机', video: true },
    { name: '手机 2', video: true },
    { name: '手机', video: true },
    { name: '录音', video: false }
  ]
  const names = syncOutputNames(lanes)
  assert.deepEqual(names, [
    '对齐检查 2.mp4',
    'A_B.mp4',
    'A_B 2.mp4',
    '手机.mp4',
    '手机 2.mp4',
    '手机 3.mp4',
    '录音.wav'
  ])
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, names.length)
  assert.ok(!names.includes(SYNC_CHECK_NAME))
})

test('成品文件夹名、声音解码参数、时长文案与成品目录识别', () => {
  assert.equal(syncFolderName(new Date(2026, 11, 19, 18, 3, 5)), '非丨机位导出_20261219_180305')
  const args = syncDecodeArgs('/x/录音.wav', '/tmp/a.pcm')
  assert.deepEqual(args.slice(args.indexOf('-ar'), args.indexOf('-f')), ['-ar', '8000'])
  assert.ok(args.includes('s16le'))
  assert.ok(args.includes('pcm_s16le'))
  assert.equal(args[args.length - 1], '/tmp/a.pcm')
  assert.equal(syncTimeLabel(3723), '1:02:03')
  assert.equal(syncTimeLabel(125), '02:05')
  assert.equal(syncTimeLabel(-5), '00:00')
  assert.equal(isCameraOutputPath('/x/非丨机位导出_20261219_180305/对齐检查.mp4'), true)
  assert.equal(isCameraOutputPath('/x/普通文件夹/对齐检查.mp4'), false)
})

test('一行排成空、片段、空……长度加起来正好是整条时间线', () => {
  const segs = syncSegments(
    [
      { start: 2, duration: 10 },
      { start: 30, duration: 5 },
      { start: 11, duration: 4 }
    ],
    { fps: 30000 / 1001, total: 40 }
  )
  assert.deepEqual(segs.map((segment) => segment.clip), [null, 0, 2, null, 1, null])
  const frames = segs.reduce((sum, segment) => sum + segment.frames, 0)
  const samples = segs.reduce((sum, segment) => sum + segment.samples, 0)
  assert.equal(frames, Math.round((40 * 30000) / 1001))
  assert.equal(samples, Math.round((frames * 48000 * 1001) / 30000))
  assert.equal(
    segs[1]!.frames,
    Math.round((11 * 30000) / 1001) - Math.round((2 * 30000) / 1001)
  )
})

test('视频与录音滤镜：段数、总帧数、黑屏静音、补帧与录音加快', () => {
  const segs = syncSegments([{ start: 1, duration: 2 }], { fps: 30, total: 4 })
  assert.equal(segs.length, 3)
  assert.deepEqual(segs.map((segment) => segment.frames), [30, 60, 30])
  const filter = syncVideoLaneFilter(
    segs,
    [{ hasAudio: true, pre: null, tempo: 1 }],
    { width: 1080, height: 1920, fps: 30 }
  )
  assert.ok(filter.includes('color=c=black:s=1080x1920:r=30,trim=end_frame=30'))
  assert.ok(filter.includes('[0:v]setpts=PTS-STARTPTS,fps=30'))
  assert.ok(filter.includes('trim=end_frame=60'))
  assert.ok(filter.includes('concat=n=3:v=1:a=1[v][a]'))
  const blacks = filter.match(/color=c=black:s=1080x1920:r=30,trim=end_frame=(\d+)/g) ?? []
  assert.equal(blacks.length, 2)
  const total = [...filter.matchAll(/trim=end_frame=(\d+)/g)].reduce(
    (sum, match) => sum + Number(match[1]),
    0
  )
  assert.equal(total, 120)

  const audioSegs = syncSegments([{ start: 0, duration: 2 }], { fps: 48000, total: 3 })
  const audio = syncAudioLaneFilter(audioSegs, [{ hasAudio: true, pre: null, tempo: 1.0002 }])
  assert.ok(audio.includes('asetrate=48009.6000,aresample=48000'))
  assert.ok(audio.includes('atrim=end_sample=96000'))
  assert.ok(audio.includes('atrim=end_sample=48000'))
  assert.ok(audio.includes('concat=n=2:v=0:a=1[a]'))
})

test('拼屏检查：按格拼接、设备名转义、没在录提示、时间码与单格/无字体降级', () => {
  assert.deepEqual(syncCheckGrid(4, true), { cols: 4, rows: 1, tileW: 360, tileH: 640 })
  assert.deepEqual(syncCheckGrid(4, false), { cols: 2, rows: 2, tileW: 640, tileH: 360 })
  const check = syncCheckFilter({
    names: ['iPhone 15', '机位 A', '录:音'],
    recording: [[[0, 10]], [], [[2, 3]]],
    portrait: true,
    font: '/f.ttc'
  })
  assert.ok(check.includes('xstack=inputs=3:layout=0_0|360_0|720_0'))
  assert.ok(check.includes("text='录 音'"))
  assert.ok(check.includes("enable='not(0)'"))
  assert.ok(check.includes("text='%{pts\\:hms}'"))
  assert.ok(check.includes('pad=iw:ih+56:0:56:color=0x18181b'))

  const single = syncCheckFilter({
    names: ['机位 A'],
    recording: [[[0, 5]]],
    portrait: false,
    font: null
  })
  assert.ok(single.includes('[t0]null,pad=iw:ih+56:0:56:color=0x18181b,format=yuv420p[v]'))
  assert.ok(!single.includes('xstack'))
  assert.ok(!single.includes('drawtext'))
})

test('试听参数：截取画面配另一路声音，缩到 1280 内，AAC 192k 取最短', () => {
  const args = syncPreviewArgs({
    video: '/x/a.mp4',
    videoFrom: 1.25,
    audio: '/x/b.wav',
    audioFrom: -0.5,
    seconds: 15,
    output: '/tmp/p.mp4',
    encode: ['-c:v', 'libx264']
  })
  assert.deepEqual(args.slice(0, 9), ['-y', '-loglevel', 'error', '-ss', '1.250', '-t', '15.000', '-i', '/x/a.mp4'])
  assert.equal(args[args.indexOf('-ss', 7)], '-ss')
  assert.equal(args[args.indexOf('-ss', 7) + 1], '0.000')
  assert.ok(args.includes("scale='min(1280,iw)':-2,format=yuv420p"))
  assert.equal(args[args.indexOf('-b:a') + 1], '192k')
  assert.deepEqual(args.slice(-4), ['-shortest', '-movflags', '+faststart', '/tmp/p.mp4'])
  assert.equal(args[args.length - 1], '/tmp/p.mp4')
})


test('能力未知或已知缺 drawtext 时不画名字与时间码', () => {
  assert.equal(cameraFont({ known: false, encoders: [], filters: [], version: '' }), null)
  assert.equal(cameraFont({ known: true, encoders: [], filters: ['xstack'], version: '' }), null)
})
