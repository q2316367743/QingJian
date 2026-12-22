import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { RmsAnalyzer, filterHopLength, filterLevels } from './rules.ts'
import {
  buildPatchedFilterComplex,
  insertCut,
  matchGainDb,
  patchGainDb,
  patchNeighbors,
  patchedPieces,
  referenceLevels,
  resolvePatchSpan
} from './rules-patch.ts'
import { patchDetectAudioArgs } from './media.ts'
import {
  isPatchCopy,
  isRecordedWav,
  parseWavFormat,
  patchTranscodeArgs,
  resolvePickerPath
} from './patch-files.ts'

const SR = 44100

/** 生成单声道 16-bit PCM：数组项是 [秒数, 振幅]。 */
function pcm(parts: ReadonlyArray<readonly [number, number]>): Int16Array {
  const length = parts.reduce((sum, [seconds]) => sum + Math.round(seconds * SR), 0)
  const out = new Int16Array(length)
  let at = 0
  for (const [seconds, amp] of parts) {
    const count = Math.round(seconds * SR)
    for (let i = 0; i < count; i += 1) out[at + i] = Math.round(amp * 32767)
    at += count
  }
  return out
}

function analyze(samples: Int16Array): number[] {
  const rms = new RmsAnalyzer(SR)
  rms.addInt16(samples)
  return rms.close()
}

test('补录切口：替换走 patchCut、插入走 insertCut，并取邻近原片边界', () => {
  const rms = analyze(
    pcm([
      [0.5, 0.1],
      [0.5, 0],
      [0.5, 0.1],
      [0.5, 0],
      [0.5, 0.1]
    ])
  )
  const neighbors = patchNeighbors(
    [
      [0, 0.5],
      [1, 1.5],
      [2, 2.5]
    ],
    1,
    1.5,
    2.5
  )
  assert.deepEqual(neighbors, { before: 0.5, after: 2 })
  const replaced = resolvePatchSpan(rms, {
    kind: 'replace',
    start: 1,
    end: 1.5,
    seconds: 0.5,
    duration: 2.5,
    before: neighbors.before,
    after: neighbors.after
  })
  assert.ok(replaced.start < 1 && replaced.end > 1.5)
  assert.ok(replaced.end - replaced.start > 0.5)
  assert.equal(replaced.seconds, 0.5)

  const inserted = resolvePatchSpan(rms, {
    kind: 'insert',
    start: 1.05,
    end: 1.05,
    seconds: 0.4,
    duration: 2.5
  })
  assert.equal(inserted.end, inserted.start)
  assert.equal(inserted.start, insertCut(rms, 1.05, SR))
  assert.ok(inserted.start < 1.05)
})

test('补录响度对齐：原片局部语音电平与飞剪 matchGainDb，立体声先 pan 再量', () => {
  const hop = filterHopLength(SR) / SR
  const rms: number[] = []
  for (let i = 0; i < Math.floor(90 / hop); i += 1) {
    const t = i * hop
    rms.push(t >= 40 && t < 50 ? 0.5 : t < 40 ? 0.05 : 0.0005)
  }
  const near = referenceLevels(rms, { start: 44, end: 46 })
  const manual = filterLevels(rms.slice(Math.floor((44 - 15) / hop), Math.ceil((46 + 15) / hop)))
  assert.equal(near.speechDb, manual.speechDb)
  assert.equal(near.floorDb, manual.floorDb)
  assert.ok(referenceLevels(rms, { start: 20, end: 22 }).speechDb < near.speechDb)
  const mono = referenceLevels(rms, { start: 44, end: 46, channels: 1 })
  assert.ok(Math.abs(mono.speechDb - near.speechDb - 3.01) < 1e-9)

  const far = [...Array<number>(5000).fill(0.0005), ...Array<number>(5000).fill(0.2)]
  assert.equal(referenceLevels(far, { start: 10, end: 11 }).speechDb, filterLevels(far).speechDb)

  assert.equal(matchGainDb(-16, -25), 9)
  assert.equal(matchGainDb(-20, -10), -10)
  assert.equal(matchGainDb(-16, -16.3), 0.3)
  assert.equal(matchGainDb(-10, -50), 24)
  assert.equal(matchGainDb(-50, -10), -24)
  assert.equal(matchGainDb(-16, -60.1), 0)
  assert.equal(matchGainDb(-80, -20), 0)
  assert.equal(matchGainDb(Number.NaN, -20), 0)
  assert.equal(patchGainDb({ speechDb: -16 }, null), 0)

  // 同样电平：立体声原片按差值 6dB，不加单声道补偿；单声道原片多 3.01dB。
  const source = Array.from({ length: 4000 }, (_, i) => (i % 10 === 0 ? 0.001 : 0.1))
  const take = filterLevels(Array.from({ length: 1000 }, (_, i) => (i % 10 === 0 ? 0.001 : 0.05)))
  assert.equal(patchGainDb(referenceLevels(source, { start: 1, end: 2, channels: 2 }), take), 6)
  assert.equal(patchGainDb(referenceLevels(source, { start: 1, end: 2, channels: 1 }), take), 9)

  const detectArgs = patchDetectAudioArgs('patch.wav', 'patch.s16le')
  assert.ok(detectArgs.includes('pan=stereo|c0=c0|c1=c0'))
  assert.equal(detectArgs[detectArgs.indexOf('-ar') + 1], '48000')
  assert.ok(detectArgs.includes('s16le'))
  assert.ok(detectArgs.includes('pcm_s16le'))

  const pieces = patchedPieces([[0.1, 1]], [{ start: 0.5, end: 1, seconds: 0.5 }], { duration: 1.5 })
  const boosted = buildPatchedFilterComplex(pieces, 'refined', {
    video: false,
    channels: 1,
    sampleRate: 48000,
    patchGainsDb: [9]
  })
  assert.ok(boosted !== null)
  assert.match(
    boosted!,
    /aformat=sample_fmts=fltp:channel_layouts=mono,volume=9\.0dB,alimiter=limit=0\.841:attack=2:release=60:level=false,apad/
  )
  const stereo = buildPatchedFilterComplex(pieces, 'refined', {
    video: false,
    channels: 2,
    sampleRate: 48000,
    patchGainsDb: [6]
  })
  assert.ok(stereo !== null)
  assert.match(
    stereo!,
    /\[1:a:0\]aresample=48000,pan=stereo\|c0=c0\|c1=c0,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=6\.0dB,alimiter=limit=0\.841:attack=2:release=60:level=false,apad/
  )
  const lowered = buildPatchedFilterComplex(pieces, 'refined', {
    video: false,
    channels: 1,
    sampleRate: 48000,
    patchGainsDb: [-4.5]
  })
  assert.ok(lowered !== null)
  assert.match(lowered!, /volume=-4\.5dB,apad/)
  assert.ok(!lowered!.includes('alimiter'))
  const unchanged = buildPatchedFilterComplex(pieces, 'refined', {
    video: false,
    channels: 1,
    sampleRate: 48000,
    patchGainsDb: [0]
  })
  assert.ok(unchanged !== null)
  assert.ok(!unchanged!.includes('volume='))
})

test('补录 WAV 校验、转码参数与 picker 白名单', () => {
  const header = (format: number, channels: number, sampleRate: number, bits: number): Uint8Array => {
    const bytes = new Uint8Array(44)
    const putId = (offset: number, text: string): void => {
      for (let i = 0; i < 4; i += 1) bytes[offset + i] = text.charCodeAt(i)
    }
    const putU16 = (offset: number, value: number): void => {
      bytes[offset] = value & 0xff
      bytes[offset + 1] = (value >> 8) & 0xff
    }
    const putU32 = (offset: number, value: number): void => {
      bytes[offset] = value & 0xff
      bytes[offset + 1] = (value >> 8) & 0xff
      bytes[offset + 2] = (value >> 16) & 0xff
      bytes[offset + 3] = (value >> 24) & 0xff
    }
    putId(0, 'RIFF')
    putU32(4, 36)
    putId(8, 'WAVE')
    putId(12, 'fmt ')
    putU32(16, 16)
    putU16(20, format)
    putU16(22, channels)
    putU32(24, sampleRate)
    putU32(28, (sampleRate * channels * bits) / 8)
    putU16(32, (channels * bits) / 8)
    putU16(34, bits)
    putId(36, 'data')
    putU32(40, 0)
    return bytes
  }
  const recorded = parseWavFormat(header(1, 2, 44100, 16))
  assert.deepEqual(recorded, { format: 1, channels: 2, sampleRate: 44100, bits: 16 })
  assert.equal(isRecordedWav(recorded), true)
  assert.equal(isPatchCopy(recorded), false)
  assert.equal(isPatchCopy(parseWavFormat(header(1, 1, 48000, 16))), true)
  assert.equal(isRecordedWav(parseWavFormat(header(3, 1, 48000, 32))), false)
  assert.equal(parseWavFormat(new Uint8Array([1, 2, 3])), null)

  const args = patchTranscodeArgs('in.wav', 'out.wav')
  assert.ok(args.includes('48000'))
  assert.ok(args.includes('pcm_s16le'))
  assert.ok(args.includes('wav'))

  const picked = resolve('/tmp/picked.wav')
  const allowed = new Set([picked])
  assert.equal(resolvePickerPath(allowed, '/tmp/picked.wav'), picked)
  assert.throws(() => resolvePickerPath(allowed, '/etc/passwd'), /请重新选择这段录音/)
  assert.throws(() => resolvePickerPath(allowed, '../etc/passwd'), /请重新选择这段录音/)
  assert.throws(() => resolvePickerPath(allowed, ''), /先选择已有录音/)
})
