import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  normalizeQuickTime,
  pcmPeaks,
  quickBlocks,
  quickCutError,
  quickExportError,
  quickFileName,
  quickKeptSegments,
  quickNameCandidate,
  quickResolution,
  quickSegmentsDuration,
  quickSegmentsToPieces,
  quickWaveArgs,
  toggleQuickBlock,
  withQuickCut,
  withoutQuickCut,
  type QuickSegment
} from './rules.ts'

test('切点校验：边界、距离与已有切点', () => {
  const duration = 20
  assert.equal(quickCutError(Number.NaN, duration, []), '切点位置不对，请重试。')
  assert.equal(quickCutError(0, duration, []), '这里不能切，请换个位置。')
  assert.equal(quickCutError(20, duration, []), '这里不能切，请换个位置。')
  assert.equal(quickCutError(0.05, duration, []), '这里离边缘太近，请换个位置。')
  assert.equal(quickCutError(19.95, duration, []), '这里离边缘太近，请换个位置。')
  assert.equal(quickCutError(5, duration, [5]), '离已有的切点太近了，请换个位置。')
  assert.equal(quickCutError(5.05, duration, [5]), '离已有的切点太近了，请换个位置。')
  assert.equal(quickCutError(5.2, duration, [5]), null)
  assert.equal(quickCutError(0.05, 0.15, []), '这个视频太短，没法再切了。')
  assert.equal(normalizeQuickTime(1.23456), 1.235)
})

test('插入切点：按时间排序，切开的已删分块继续保持删除', () => {
  assert.deepEqual(withQuickCut([], [false], 3), { cuts: [3], removed: [false, false] })
  assert.deepEqual(withQuickCut([], [true], 3), { cuts: [3], removed: [true, true] })
  assert.deepEqual(withQuickCut([2, 4], [false, true, false], 3), {
    cuts: [2, 3, 4],
    removed: [false, true, true, false]
  })
  assert.deepEqual(withQuickCut([2, 4], [true, false], 1), {
    cuts: [1, 2, 4],
    removed: [true, true, false, false]
  })
})

test('移除切点：只有两侧都删掉时合并后的分块才保持删除', () => {
  const mixed = withoutQuickCut([2, 4], [false, true, false], 0)
  assert.deepEqual(mixed, { cuts: [4], removed: [false, false] })
  const bothRemoved = withoutQuickCut([2, 4], [true, true, true], 0)
  assert.deepEqual(bothRemoved, { cuts: [4], removed: [true, true] })
  const rightRemoved = withoutQuickCut([2, 4], [false, false, true], 1)
  assert.deepEqual(rightRemoved, { cuts: [2], removed: [false, false] })
  assert.throws(() => withoutQuickCut([2], [false, false], 1), /找不到要移除的切点/)
})

test('切换分块删除状态：越界报错', () => {
  assert.deepEqual(toggleQuickBlock([false, true], 0), [true, true])
  assert.deepEqual(toggleQuickBlock([false, true], 1), [false, false])
  assert.throws(() => toggleQuickBlock([false], 1), /找不到这一段/)
  assert.throws(() => toggleQuickBlock([false], -1), /找不到这一段/)
})

test('分块与保留段：按切点切出区间，并过滤已删分块', () => {
  const blocks = quickBlocks([3, 6], [false, true, false], 10)
  assert.deepEqual(blocks, [
    { index: 0, start: 0, end: 3, removed: false },
    { index: 1, start: 3, end: 6, removed: true },
    { index: 2, start: 6, end: 10, removed: false }
  ])
  assert.deepEqual(quickKeptSegments([3, 6], [false, true, false], 10), [
    { start: 0, end: 3 },
    { start: 6, end: 10 }
  ])
  assert.equal(quickSegmentsDuration(quickKeptSegments([3, 6], [false, true, false], 10)), 7)
})

test('导出校验：至少要保留一段，且不超过片段上限', () => {
  assert.equal(quickExportError([]), '至少要保留一段视频。')
  const many: QuickSegment[] = Array.from({ length: 61 }, (_, index) => ({
    start: index,
    end: index + 0.5
  }))
  assert.equal(quickExportError(many), '保留的片段太多，可以少切几刀再试。')
  assert.equal(quickExportError(many.slice(0, 60)), null)
})

test('默认命名与重名避让', () => {
  const now = new Date(2026, 11, 21, 15, 30, 45)
  assert.equal(quickFileName(now), '快剪视频_20261221_153045.mp4')
  const early = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(quickFileName(early), '快剪视频_20260102_030405.mp4')
  const base = '快剪视频_20261221_153045.mp4'
  assert.equal(quickNameCandidate(base, 0), base)
  assert.equal(quickNameCandidate(base, 1), '快剪视频_20261221_153045_2.mp4')
  assert.equal(quickNameCandidate(base, 2), '快剪视频_20261221_153045_3.mp4')
  assert.equal(quickNameCandidate('无扩展名', 1), '无扩展名_2')
})

test('保留段转成渲染片段：带上音轨、偏移与偶数化分辨率', () => {
  const segments: QuickSegment[] = [
    { start: 1.5, end: 4 },
    { start: 8, end: 9.25 }
  ]
  const pieces = quickSegmentsToPieces(
    '/tmp/a.mp4',
    { hasAudio: true, startOffset: 0.2, width: 1081, height: 1921 },
    segments
  )
  assert.deepEqual(
    pieces.map((piece) => [
      piece.input,
      piece.start,
      piece.duration,
      piece.hasAudio,
      piece.startOffset,
      piece.width,
      piece.height
    ]),
    [
      ['/tmp/a.mp4', 1.5, 2.5, true, 0.2, 1081, 1921],
      ['/tmp/a.mp4', 8, 1.25, true, 0.2, 1081, 1921]
    ]
  )
  assert.deepEqual(quickResolution({ hasAudio: true, startOffset: 0, width: 1081, height: 1921 }), [
    1080,
    1920
  ])
  assert.deepEqual(quickResolution({ hasAudio: false, startOffset: 0 }), [1080, 1920])
})

test('波形解码参数：带可选偏移与时长限制，输出单声道 PCM', () => {
  const plain = quickWaveArgs('/tmp/a.mp4', '/tmp/wave.pcm', 0, 5)
  assert.equal(plain.includes('-ss'), false)
  assert.equal(plain[plain.indexOf('-t') + 1], '5.000')
  assert.equal(plain[plain.indexOf('-acodec') + 1], 'pcm_s16le')
  assert.equal(plain[plain.indexOf('-ar') + 1], '4000')
  const offset = quickWaveArgs('/tmp/a.mp4', '/tmp/wave.pcm', 1.2, 3)
  assert.equal(offset[offset.indexOf('-ss') + 1], '1.200')
})

test('PCM 峰值：按桶取最大值并相对归一化，静音保持为零', () => {
  const bytes = new Uint8Array(8)
  const view = new DataView(bytes.buffer)
  view.setInt16(0, -32768, true)
  view.setInt16(2, 0, true)
  view.setInt16(4, 16384, true)
  view.setInt16(6, 0, true)
  assert.deepEqual(pcmPeaks(bytes, 2), [1, 0.5])
  const silence = new Uint8Array(8)
  assert.deepEqual(pcmPeaks(silence, 2), [0, 0])
  assert.deepEqual(pcmPeaks(new Uint8Array(0), 2), [])
})
