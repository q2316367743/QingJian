import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  FILTER_MODE_PARAMS,
  RmsAnalyzer,
  countRemovedSegments,
  detectVoiceSegments,
  estimateFilteredDuration,
  filterBasePath,
  filterLevels,
  filterOutputPath,
  filterWorth,
  isFilterOutput,
  validSegments,
  type VoiceSegment
} from './rules.ts'
import {
  buildFilterComplex,
  filterAsrAudioArgs,
  filterAudioArgs,
  filterDetectAudioArgs,
  filterOutputExtension,
  filterVideoArgs,
  withPatchInputs
} from './rules-complex.ts'
import {
  buildPatchedFilterComplex,
  estimatePieces,
  evenGainDb,
  insertCut,
  patchCut,
  patchedPieces
} from './rules-patch.ts'
import { FILTER_DEFAULT_MODE } from '../../contracts/filter.ts'
import {
  dropRetakes,
  findRetakes,
  joinSpokenWords,
  loosePinyin,
  spellingSimilarity
} from './rules-retake.ts'
import { planFilterItem } from './execute.ts'
import { buildEstimates, emptySegments, isTakenFilterItem, type FilterWorkItem } from './work.ts'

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

test('RmsAnalyzer 双声道按左右能量平均防反相', () => {
  const stereo = new Int16Array(2000)
  for (let i = 0; i < 1000; i += 1) {
    stereo[2 * i] = 16384
    stereo[2 * i + 1] = -16384
  }
  const rms = new RmsAnalyzer(SR)
  rms.addStereoInt16(stereo)
  const values = rms.close()
  assert.ok(values.length > 0)
  assert.ok(values.some((value) => value > 0.3))
})

test('三种模式对 0.5 秒停顿的分段与边界吸附', () => {
  const samples = pcm([
    [0.2, 0],
    [0.8, 0.1],
    [0.5, 0],
    [0.7, 0.1],
    [0.2, 0]
  ])
  const rms = analyze(samples)
  const levels = filterLevels(rms)
  assert.equal(levels.separable, true)
  const total = samples.length

  const steady = detectVoiceSegments(rms, { sampleRate: SR, totalSamples: total, mode: 'steady', levels })
  const refined = detectVoiceSegments(rms, { sampleRate: SR, totalSamples: total, mode: 'refined', levels })
  const compact = detectVoiceSegments(rms, { sampleRate: SR, totalSamples: total, mode: 'compact', levels })

  assert.equal(steady.length, 1, '稳健模式合并 0.5 秒停顿')
  assert.equal(refined.length, 2, '精炼模式剪掉 0.5 秒停顿')
  assert.equal(compact.length, 2, '紧凑模式剪掉 0.5 秒停顿')
  for (const [start, end] of [...steady, ...refined, ...compact]) {
    assert.ok(start >= 0 && end <= total / SR + 1e-6)
    assert.ok(end - start >= 0.03)
  }
  // 第一段说话从 0.2 秒开始，头部留白后应落在 0.1~0.2 秒附近。
  assert.ok(Math.abs(refined[0]![0] - 0.2) <= 0.1)
  // 段间保留至少最小空档。
  assert.ok(refined[1]![0] - refined[0]![1] > 0.3)
})

test('时长预估误差不超过 0.2 秒且计数含首尾空档', () => {
  const samples = pcm([
    [0.3, 0],
    [1.0, 0.1],
    [0.6, 0],
    [0.9, 0.1],
    [0.3, 0]
  ])
  const total = samples.length / SR
  const rms = analyze(samples)
  const segments = detectVoiceSegments(rms, {
    sampleRate: SR,
    totalSamples: samples.length,
    mode: 'refined'
  })
  assert.equal(segments.length, 2)
  const estimated = estimateFilteredDuration(segments, total, 'refined')
  const expected =
    segments.reduce((sum, [s, e]) => sum + (e - s), 0) + FILTER_MODE_PARAMS.refined.gapKeep
  assert.ok(Math.abs(estimated - expected) < 1e-9)
  // 独立按合成规则推算：两段说话 1.0/0.9 秒 + 两次首尾留白 0.32 秒 + 保留间隔。
  assert.ok(Math.abs(estimated - 2.23) <= 0.2, `预估 ${estimated}`)
  assert.equal(countRemovedSegments(segments, total), 3)
  assert.equal(filterWorth(total - estimated, total), true)
  assert.equal(filterWorth(0.2, 60), false)
  assert.equal(filterWorth(0.4, 100), false)
  assert.equal(filterWorth(0.6, 20), true)
  assert.equal(filterWorth(1, 200), false)
  assert.deepEqual(validSegments([[-1, 0.5], [0.2, 99], [1, 1.01]], 2), [[0, 0.5], [0.2, 2]])
})

test('静音素材分不出停顿', () => {
  const rms = analyze(pcm([[0.5, 0]]))
  const levels = filterLevels(rms)
  assert.equal(levels.silent, true)
  assert.equal(levels.separable, false)
})

test('buildFilterComplex 生成 split/atrim/afade/tpad/concat', () => {
  const segments: VoiceSegment[] = [
    [0.5, 1.5],
    [2, 3.25]
  ]
  const audio = buildFilterComplex(segments, 4, 'refined', { video: false })
  assert.ok(audio !== null)
  assert.equal((audio!.match(/atrim=start=/g) ?? []).length, 2)
  assert.equal((audio!.match(/afade=t=in/g) ?? []).length, 2)
  assert.match(audio!, /asplit=2\[as0\]\[as1\]/)
  assert.match(audio!, /apad=pad_dur=0\.010000/)
  assert.match(audio!, /concat=n=2:v=0:a=1\[aout\]/)
  assert.ok(!audio!.includes('[vs'))
  assert.equal(buildFilterComplex([], 4, 'refined', { video: false }), null)

  const video = buildFilterComplex(segments, 4, 'steady', {
    video: true,
    frameRate: 29.97,
    videoTailPad: 0.2
  })
  assert.ok(video !== null)
  assert.match(video!, /\[0:V:0\]fps=29\.970000:start_time=0,tpad=stop_mode=clone:stop_duration=0\.200000/)
  assert.match(video!, /concat=n=2:v=1:a=1\[vcat\]\[aout\]/)
  assert.match(video!, /scale=trunc\(iw\*sar\/2\)\*2:trunc\(ih\/2\)\*2,setsar=1\[vout\]/)
})

test('参数与输出格式矩阵', () => {
  const detect = filterDetectAudioArgs('in.mp4', 'raw.pcm')
  assert.equal(detect[detect.length - 1], 'raw.pcm')
  assert.ok(detect.includes('s16le'))
  assert.ok(detect.includes('44100'))
  assert.equal(detect.filter((item) => item === '2').length, 1)
  const asr = filterAsrAudioArgs('in.mp4', 'asr.pcm')
  assert.ok(asr.includes('16000'))
  assert.equal(asr.filter((item) => item === '1').length, 1)

  const v = filterVideoArgs('in.mov', 'out.mp4', { kind: 'new', file: 'f.txt' })
  assert.ok(v.includes('-/filter_complex'))
  assert.ok(v.includes('-filter_complex_script') === false)
  assert.ok(v.includes('+faststart'))
  const old = filterVideoArgs('in.mov', 'out.mkv', { kind: 'old', file: 'f.txt' })
  assert.ok(old.includes('-filter_complex_script'))
  assert.ok(!old.includes('+faststart'))
  const inline = filterVideoArgs('in.mov', 'out.mp4', { kind: 'inline', text: 'x' })
  assert.ok(inline.includes('-filter_complex'))

  const matrix: Array<[string, string, string?]> = [
    ['a.wav', 'pcm_s16le'],
    ['a.flac', 'flac'],
    ['a.mp3', 'libmp3lame'],
    ['a.ogg', 'libvorbis'],
    ['a.opus', 'libopus'],
    ['a.wma', 'wmav2'],
    ['a.m4a', 'aac'],
    ['a.xyz', 'aac']
  ]
  for (const [name, codec] of matrix) {
    const args = filterAudioArgs('in.mp4', name, { kind: 'inline', text: 'x' })
    const at = args.indexOf('-c:a')
    assert.equal(args[at + 1], codec, name)
  }
  const hi = filterAudioArgs('in.mp4', 'a.wav', { kind: 'inline', text: 'x' }, { sourceBits: 24 })
  assert.ok(hi.includes('pcm_s24le'))
  const hiFlac = filterAudioArgs('in.mp4', 'a.flac', { kind: 'inline', text: 'x' }, { sourceBits: 24 })
  assert.ok(hiFlac.includes('s32'))

  assert.equal(filterOutputExtension('a.webm', { video: true }), '.mp4')
  assert.equal(filterOutputExtension('a.mkv', { video: true }), '.mkv')
  assert.equal(filterOutputExtension('a.mp3', { video: false }), '.mp3')
  assert.equal(filterOutputExtension('a.mp4', { video: false }), '.m4a')

  const withPatch = withPatchInputs(['-y', '-i', 'src.mp4', '-map', '[aout]'], ['p1.wav', 'p2.wav'])
  assert.deepEqual(withPatch, ['-y', '-i', 'src.mp4', '-i', 'p1.wav', '-i', 'p2.wav', '-map', '[aout]'])
})

test('输出命名冲突、批量目录识别与公共目录', () => {
  const taken = new Set<string>()
  const one = filterOutputPath('/a/口播.mp4', '/a', 'steady', {
    extension: '.mp4',
    taken: (path) => taken.has(path)
  })
  assert.equal(one, join('/a', '口播_稳健.mp4'))
  taken.add(one)
  const two = filterOutputPath('/a/口播.mp4', '/a', 'steady', {
    extension: '.mp4',
    taken: (path) => taken.has(path)
  })
  assert.equal(two, join('/a', '口播_稳健_1.mp4'))
  // 名字刚好等于原文件时也加序号。
  const already = filterOutputPath('/a/clip.mp4', '/a', 'refined', {
    extension: '.mp4',
    taken: () => false
  })
  assert.equal(already, join('/a', 'clip_精炼.mp4'))
  const patched = filterOutputPath('/a/口播.mp4', '/a', null, {
    extension: '.mp4',
    taken: () => false
  })
  assert.equal(patched, join('/a', '口播_已补录.mp4'))

  assert.equal(isFilterOutput('/a/口播_稳健.mp4'), true)
  assert.equal(isFilterOutput('/a/口播_紧凑_2.mp4'), true)
  assert.equal(isFilterOutput('/a/口播.mp4'), false)
  assert.equal(isFilterOutput('/a/已过滤_素材/口播.mp4', { root: '/a' }), true)
  assert.equal(isFilterOutput('/a/非丨过滤导出_2026/口播.mp4', { root: '/a' }), true)
  assert.equal(isFilterOutput('/a/非丨过滤导出_2026/子目录/口播.mp4', { root: '/a' }), true)
  assert.equal(isFilterOutput('/a/clip_补录_01.wav', { root: '/a' }), true)
  assert.equal(isFilterOutput('/a/clip_补录_01.wav'), false)
  assert.equal(isFilterOutput('/a/clip_已补录.mp4', { root: '/a' }), true)

  assert.equal(filterBasePath(['/a/b/1.mp4', '/a/b/2.mp4']), '/a/b')
  assert.equal(filterBasePath(['/a/b/1.mp4', '/a/c/2.mp4']), '/a')
  assert.equal(filterBasePath(['/a/1.mp4']), '/a')
})

test('去口误：拼音归并、相似度与加入词', () => {
  assert.equal(loosePinyin('张'), loosePinyin('章'))
  assert.equal(loosePinyin('南'), loosePinyin('兰'))
  assert.equal(spellingSimilarity('sherpa', 'sherpo') > 0.6, true)
  assert.equal(joinSpokenWords(['今天', '我们', 'AI', '2026', '开始']), '今天我们 AI 2026 开始')
})

test('findRetakes 识别停顿后的重说并剪掉前一遍', () => {
  const sentence = ['今天', '我们', '一起', '看看', '这个']
  const words = [
    ...sentence.map((text, i) => ({ start: i * 0.25, end: i * 0.25 + 0.2, text })),
    { start: 1.75, end: 1.95, text: '今天' },
    ...sentence.slice(1).map((text, i) => ({ start: 2 + i * 0.25, end: 2 + i * 0.25 + 0.2, text: text })),
    { start: 3.25, end: 3.45, text: '视频' }
  ]
  const retakes = findRetakes({ lines: [{ words }] })
  assert.equal(retakes.length, 1)
  assert.equal(retakes[0]!.start, 0)
  assert.equal(retakes[0]!.dropped, '今天我们一起看看这个')
  assert.equal(retakes[0]!.kept, '今天我们一起看看这个')
  assert.equal(retakes[0]!.before, 0)
  assert.equal(retakes[0]!.lastDropped, 1)
  assert.ok(Math.abs(retakes[0]!.seconds - 1.75) < 1e-9)

  const plain = sentence.map((text, i) => ({ start: i * 0.3, end: i * 0.3 + 0.25, text }))
  assert.deepEqual(findRetakes({ lines: [{ words: plain }] }), [])

  const rms = analyze(pcm([[2, 0.1]]))
  const segments: VoiceSegment[] = [[0, 2]]
  const dropped = dropRetakes(segments, retakes, { rms, sampleRate: SR })
  // 重说在原片前 2 秒内，剪掉前一遍。
  assert.ok(dropped.every(([s, e]) => s >= 0 && e <= 2.2))
})

test('补录：替换、插入与删除边界', () => {
  const rms = analyze(pcm([[1, 0.1], [0.5, 0], [2, 0.1]]))
  const cut = patchCut(rms, { start: 1.15, end: 1.4, before: 0.9, after: 1.7, sampleRate: SR })
  assert.ok(cut.start <= 1.15 && cut.end >= 1.35)
  assert.ok(cut.start >= 1.0 && cut.end <= 1.5)
  const insertAt = insertCut(rms, 1.05, SR)
  assert.ok(insertAt >= 0.8 && insertAt <= 1.3)

  const segments: VoiceSegment[] = [
    [0.05, 1],
    [1.5, 3]
  ]
  // 替换 [0.5, 1]
  const replaced = patchedPieces(segments, [{ start: 0.5, end: 1, seconds: 0.6 }], { duration: 3.5 })
  assert.deepEqual(
    replaced.map((piece) => piece.kind),
    ['source', 'patch', 'source']
  )
  assert.equal(replaced[0]!.kind === 'source' && replaced[0]!.end, 0.5)
  assert.equal(replaced[2]!.kind === 'source' && replaced[2]!.start, 1.5)
  assert.ok(Math.abs(estimatePieces(replaced, 'refined') - 2.55) < 1e-9)

  // 在 1.2 秒处插入
  const inserted = patchedPieces(segments, [{ start: 1.2, end: 1.2, seconds: 0.8 }], { duration: 3.5 })
  assert.deepEqual(
    inserted.map((piece) => piece.kind),
    ['source', 'patch', 'source']
  )
  assert.equal(inserted[1]!.kind === 'patch' && inserted[1]!.still, true)
  assert.ok(inserted[1]!.kind === 'patch' && inserted[1]!.from === 1)

  // 替换短于残余阈值时整段删除
  const removed = patchedPieces([[0.1, 0.2], [2, 2.5]], [{ start: 0.1, end: 0.2, seconds: 0.1 }], {
    duration: 3
  })
  assert.equal(removed.some((piece) => piece.kind === 'source' && piece.start === 0.1), false)

  // 插入落在替换区间内时按近端排序
  const both = patchedPieces(
    segments,
    [
      { start: 0.5, end: 1, seconds: 0.6 },
      { start: 0.95, end: 0.95, seconds: 0.2 }
    ],
    { duration: 3.5 }
  )
  assert.deepEqual(both.map((piece) => piece.kind), ['source', 'patch', 'patch', 'source'])

  // 换补录：mode=null 时估算不保留段间空档
  const pieces = patchedPieces(segments, [], { duration: 3.5 })
  assert.ok(Math.abs(estimatePieces(pieces, null) - (segments[0]![1] - segments[0]![0] + segments[1]![1] - segments[1]![0])) < 1e-9)
  assert.ok(estimatePieces(pieces, 'steady') > estimatePieces(pieces, null))
})

test('补录增益与滤镜脚本', () => {
  assert.equal(evenGainDb({ integrated: -16 }), 0)
  assert.equal(evenGainDb({ integrated: -16.3 }), 0)
  assert.equal(evenGainDb({ integrated: -25 }), 9)
  assert.equal(evenGainDb({ integrated: -80 }), 24)
  assert.equal(evenGainDb({ integrated: -80, silent: true }), 0)
  assert.equal(evenGainDb(null), 0)

  const pieces = patchedPieces(
    [[0.1, 1], [2, 3]],
    [
      { start: 0.6, end: 1, seconds: 0.5 },
      { start: 1.5, end: 1.5, seconds: 0.4 }
    ],
    { duration: 3.5 }
  )
  const script = buildPatchedFilterComplex(pieces, 'refined', {
    video: true,
    channels: 2,
    sampleRate: 48000,
    frameRate: 30
  })
  assert.ok(script !== null)
  assert.match(script!, /aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo/)
  assert.match(script!, /\[1:a:0\]aresample=48000/)
  assert.match(script!, /\[2:a:0\]aresample=48000,pan=stereo\|c0=c0\|c1=c0/)
  assert.match(script!, /trim=start=0\.600000:end=1\.000000,setpts=\(PTS-STARTPTS\)\*1\.25000000/)
  assert.match(script!, /tpad=stop_mode=clone:stop_duration=0\.700000/)
  assert.match(script!, /concat=n=4:v=1:a=1\[vcat\]\[aout\]/)
  assert.match(script!, /\[vcat\]scale=trunc\(iw\*sar\/2\)\*2:trunc\(ih\/2\)\*2,setsar=1\[vout\]/)

  const mono = buildPatchedFilterComplex(pieces, null, { video: false, channels: 1, sampleRate: 48000 })
  assert.ok(mono !== null)
  assert.match(mono!, /channel_layouts=mono/)
  assert.ok(!mono!.includes('pan=stereo'))
  assert.match(mono!, /concat=n=4:v=0:a=1\[aout\]/)
  assert.equal(buildPatchedFilterComplex([], 'steady', { video: false, channels: 2 }), null)
})

test('批量目录与过滤输出跳过规则', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qj-filter-'))
  const sub = join(dir, '素材')
  mkdirSync(sub)
  writeFileSync(join(sub, 'a.mp4'), 'x')
  assert.equal(isFilterOutput(join(sub, 'a.mp4'), { root: dir }), false)
  assert.equal(isFilterOutput(join(sub, 'a_稳健.mp4'), { root: dir }), true)
  assert.equal(filterBasePath([join(sub, 'a.mp4'), join(sub, 'b.mp4')]), sub)
})

test('过滤计划：分不出停顿只换补录，不剪停顿也不去口误', () => {  const make = (overrides: Partial<FilterWorkItem> = {}): FilterWorkItem => {
    const base = emptySegments()
    base.refined = [[0, 1], [2, 3]]
    return {
      path: '/tmp/a.mp4',
      name: 'a.mp4',
      relative: 'a.mp4',
      kind: 'video',
      size: 100,
      duration: 3.5,
      usable: true,
      problem: '',
      noPauses: false,
      silent: false,
      levels: null,
      rms: [],
      totalSamples: 0,
      segments: base,
      estimates: buildEstimates(base, 3.5),
      retakes: [],
      retakesView: [],
      listened: false,
      patches: [],
      channels: 2,
      frameRate: 30,
      videoTailPad: 0,
      sourceBits: 16,
      ...overrides
    }
  }
  const normal = make()
  assert.equal(isTakenFilterItem(normal, 'refined'), true)
  assert.equal(isTakenFilterItem(normal, null), false)
  const cut = planFilterItem(normal, { mode: 'refined', dropRetakes: false })
  assert.equal(cut.mode, 'refined')
  assert.equal(cut.worth, true)
  assert.ok(cut.estimated < normal.duration)
  assert.ok(cut.removedSegments > 0)
  assert.equal(cut.pieces, null)

  const unclear = make({ noPauses: true })
  assert.equal(isTakenFilterItem(unclear, 'refined'), false)
  assert.equal(planFilterItem(unclear, { mode: 'refined', dropRetakes: true }).worth, false)
  assert.equal(planFilterItem(unclear, { mode: 'refined', dropRetakes: true }).mode, null)

  const patch = { id: 'p', path: '/tmp/p.wav', name: 'p.wav', kind: 'insert' as const, start: 1, end: 1, seconds: 0.4 }
  const patched = make({ noPauses: true, patches: [patch] })
  assert.equal(isTakenFilterItem(patched, 'refined'), true)
  assert.equal(isTakenFilterItem(patched, null), true)
  const onlyPatch = planFilterItem(patched, { mode: 'refined', dropRetakes: true })
  assert.equal(onlyPatch.mode, null)
  assert.equal(onlyPatch.worth, true)
  assert.ok(onlyPatch.pieces !== null && onlyPatch.pieces.length === 3)
  assert.ok(Math.abs(onlyPatch.estimated - (patched.duration + 0.4)) < 0.001)
})

test('首次无保存模式默认用稳健', () => {
  assert.equal(FILTER_DEFAULT_MODE, 'steady')
})
