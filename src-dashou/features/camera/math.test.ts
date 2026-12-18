import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  K_SYNC_SAMPLE_RATE as sr,
  SyncEnvelope,
  SyncMemoryAudio,
  syncFft,
  syncGccPhat,
  syncMatch
} from './math.ts'
import { syncPlace, syncRefine, type SyncEdge } from './rules.ts'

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

/** 合成长一点的随机底噪，用来直接搭时间线。 */
function noise(seconds: number, seed: number): Float64Array {
  const rnd = seeded(seed)
  const out = new Float64Array(Math.round(seconds * sr))
  for (let i = 0; i < out.length; i += 1) out[i] = rnd() * 2 - 1
  return out
}

test('FFT 与直接算的一致，反变换回原来的数', () => {
  const rnd = seeded(3)
  const x = new Float64Array(16)
  for (let i = 0; i < 16; i += 1) x[i] = rnd()
  const re = new Float64Array(x)
  const im = new Float64Array(16)
  syncFft(re, im)
  for (let k = 0; k < 16; k += 1) {
    let r = 0
    let i = 0
    for (let t = 0; t < 16; t += 1) {
      r += x[t]! * Math.cos((2 * Math.PI * k * t) / 16)
      i -= x[t]! * Math.sin((2 * Math.PI * k * t) / 16)
    }
    assert.ok(Math.abs(re[k]! - r) < 1e-9, `实部第 ${k} 项`)
    assert.ok(Math.abs(im[k]! - i) < 1e-9, `虚部第 ${k} 项`)
  }
  syncFft(re, im, true)
  for (let t = 0; t < 16; t += 1) {
    assert.ok(Math.abs(re[t]! / 16 - x[t]!) < 1e-9, `反变换第 ${t} 项`)
  }
})

test('声音起伏曲线：同样节奏、不同音色和底噪，找得到位置，细对到 1 毫秒以内', () => {
  const src = scene(80)
  const mic = record(src, 0, 80, { noise: 0.005 })
  const clip = record(src, 47.3, 20, { muffled: true, noise: 0.04, gain: 0.4 })
  const match = syncMatch(envelope(mic), envelope(clip))
  assert.notEqual(match, null)
  assert.ok(Math.abs(match!.offset - 47.3) <= 0.01, `粗略位置 ${match!.offset}`)
  assert.equal(match!.alternative, null)
  const map = syncRefine(new SyncMemoryAudio(mic), new SyncMemoryAudio(clip), match!.offset)
  assert.ok(Math.abs(map.a - 47.3) <= 0.001, `细对位置 ${map.a}`)
  assert.ok(Math.abs(map.b - 1) <= 0.0005, `时钟快慢 ${map.b}`)
})

test('只重叠一部分也对得上，前后都行', () => {
  const src = scene(80)
  const a = record(src, 10, 40)
  const b = record(src, 35, 40, { muffled: true, seed: 9 })
  const match = syncMatch(envelope(a), envelope(b))
  assert.notEqual(match, null)
  assert.ok(Math.abs(match!.offset - 25) <= 0.01, `正向 ${match!.offset}`)
  assert.ok(Math.abs(match!.overlap - 15) <= 0.1, `重叠 ${match!.overlap}`)
  const back = syncMatch(envelope(b), envelope(a))
  assert.notEqual(back, null)
  assert.ok(Math.abs(back!.offset + 25) <= 0.01, `反向 ${back!.offset}`)
})

test('别的场的声音对不上', () => {
  const src = scene(40, 1)
  const otherSrc = scene(30, 99)
  const mic = record(src, 0, 40)
  const other = record(otherSrc, 0, 30)
  assert.equal(syncMatch(envelope(mic), envelope(other)), null)
})

test('同一段说了两遍：两处差不多像时标拿不准，给出第二处', () => {
  const src = scene(44, 1)
  const twice = new Float64Array(src)
  twice.set(src.subarray(8 * sr, 20 * sr), 30 * sr)
  const mic = record(twice, 0, 44, { noise: 0.005 })
  const clip = record(twice, 9, 10, { noise: 0.03, seed: 4 })
  const match = syncMatch(envelope(mic), envelope(clip))
  assert.notEqual(match, null)
  assert.notEqual(match!.alternative, null)
  const spots = [match!.offset, match!.alternative!].sort((x, y) => x - y)
  assert.ok(Math.abs(spots[0]! - 9) <= 0.02, `第一处 ${spots[0]}`)
  assert.ok(Math.abs(spots[1]! - 31) <= 0.02, `第二处 ${spots[1]}`)
})

test('GCC-PHAT 细对精确到零点几个采样点（正反方向）', () => {
  const x = noise(1, 12345)
  const shift = 4.5
  const delayed = new Float64Array(x.length)
  for (let i = 0; i < x.length; i += 1) {
    const p = i - shift
    const j = Math.floor(p)
    const f = p - j
    delayed[i] = j >= 0 && j + 1 < x.length ? x[j]! * (1 - f) + x[j + 1]! * f : 0
  }
  const backward = syncGccPhat(x, delayed, 64)
  assert.ok(Math.abs(backward + shift) <= 0.02, `落后 ${backward}`)
  const advanced = syncGccPhat(delayed, x, 64)
  assert.ok(Math.abs(advanced - shift) <= 0.02, `提前 ${advanced}`)
})

test('搭时间线：合成四路声音选出最长的视频当参考，拿不准处按投票聚类并可改选', () => {
  const master = noise(50, 2026)
  const slice = (start: number, seconds: number): SyncMemoryAudio =>
    new SyncMemoryAudio(master.subarray(Math.round(start * sr), Math.round((start + seconds) * sr)))
  // 真实位置：0 号 20 秒、1 号 0 秒（最长视频，当参考）、2 号 5 秒、3 号 12 秒（录音）
  const audio = [slice(20, 10), slice(0, 30), slice(5, 15), slice(12, 25)]
  const edge = (a: number, b: number, offset: number, score: number): SyncEdge => ({
    a,
    b,
    match: { offset, r: 0.9, score, second: 0, overlap: 10, alternative: null }
  })
  const edges = [
    edge(1, 3, 12, 50),
    edge(1, 2, 5, 40),
    edge(1, 0, 20, 30),
    edge(3, 0, 8, 35)
  ]
  const layout = syncPlace(audio, [true, true, true, false], edges)
  assert.equal(layout.reference, 1)
  assert.deepEqual(
    layout.places.map((place) => (place === null ? null : Math.round(place.start * 1000) / 1000)),
    [20, 0, 5, 12]
  )
  assert.equal(layout.places[3]!.parent, 1)
  assert.equal(layout.places[2]!.parent, 1)
  assert.deepEqual(layout.places[0]!.parent, 3)

  // 拿不准：三票在 35 秒（分数 12+8 归一处）和 20 秒（分数 14）两处，后者够近所以标拿不准。
  const votesMaster = noise(50, 7)
  const voteSlice = (start: number, seconds: number): SyncMemoryAudio =>
    new SyncMemoryAudio(votesMaster.subarray(Math.round(start * sr), Math.round((start + seconds) * sr)))
  const voteAudio = [voteSlice(0, 50), voteSlice(10, 40), voteSlice(20, 30), voteSlice(35, 15)]
  const voteEdges = [
    edge(0, 1, 10, 100),
    edge(0, 2, 20, 80),
    edge(0, 3, 35, 12),
    edge(1, 3, 25, 8),
    edge(2, 3, 0, 14)
  ]
  const first = syncPlace(voteAudio, [true, true, true, true], voteEdges)
  const piece = first.places[3]!
  assert.equal(piece.choices.length, 2)
  assert.equal(piece.chosen, 0)
  assert.ok(Math.abs(piece.choices[0]! - 35) <= 0.01, `第一处 ${piece.choices[0]}`)
  assert.ok(Math.abs(piece.choices[1]! - 20) <= 0.1, `第二处 ${piece.choices[1]}`)
  assert.equal(piece.start, piece.choices[0])
  const other = syncPlace(voteAudio, [true, true, true, true], voteEdges, {
    choices: new Map([[3, 1]])
  })
  const switched = other.places[3]!
  assert.equal(switched.chosen, 1)
  assert.equal(switched.start, switched.choices[1])
  assert.ok(Math.abs(switched.start - 20) <= 0.1, `改选后的位置 ${switched.start}`)
})
