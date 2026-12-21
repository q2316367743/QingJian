import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MERGE_MAX_CLIPS, MERGE_MIN_CLIPS } from '../../contracts/merge.ts'
import {
  mergeClipsToPieces,
  mergeFileName,
  mergeNameCandidate,
  mergeResolution,
  mergeStartError,
  type MergeClip
} from './rules.ts'

function clip(name: string, duration: number, width?: number, height?: number): MergeClip {
  return {
    path: `/tmp/${name}`,
    name,
    duration,
    hasAudio: true,
    startOffset: 0,
    width,
    height
  }
}

test('合并数量校验：至少两个、最多六十个', () => {
  assert.equal(MERGE_MIN_CLIPS, 2)
  assert.equal(MERGE_MAX_CLIPS, 60)
  assert.equal(mergeStartError(0), '至少选择两个视频才能合并。')
  assert.equal(mergeStartError(1), '至少选择两个视频才能合并。')
  assert.equal(mergeStartError(Number.NaN), '至少选择两个视频才能合并。')
  assert.equal(mergeStartError(2), null)
  assert.equal(mergeStartError(60), null)
  assert.equal(mergeStartError(61), '一次最多合并 60 个视频。')
})

test('合并默认文件名：合并视频_YYYYMMDD_HHMMSS.mp4', () => {
  const now = new Date(2026, 11, 21, 15, 30, 45)
  assert.equal(mergeFileName(now), '合并视频_20261221_153045.mp4')
  const early = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(mergeFileName(early), '合并视频_20260102_030405.mp4')
})

test('同名避让：首个保持原名，之后在扩展名前追加序号', () => {
  const base = '合并视频_20261221_153045.mp4'
  assert.equal(mergeNameCandidate(base, 0), base)
  assert.equal(mergeNameCandidate(base, 1), '合并视频_20261221_153045_2.mp4')
  assert.equal(mergeNameCandidate(base, 2), '合并视频_20261221_153045_3.mp4')
  assert.equal(mergeNameCandidate('无扩展名', 1), '无扩展名_2')
})

test('片段生成：保持用户顺序并带上音轨、偏移与显示宽高', () => {
  const clips = [clip('b.mp4', 4, 1920, 1080), clip('a.mp4', 3, 1080, 1920)]
  const pieces = mergeClipsToPieces(clips)
  assert.equal(pieces.length, 2)
  assert.deepEqual(
    pieces.map((piece) => [piece.input, piece.start, piece.duration, piece.hasAudio, piece.width, piece.height]),
    [
      ['/tmp/b.mp4', 0, 4, true, 1920, 1080],
      ['/tmp/a.mp4', 0, 3, true, 1080, 1920]
    ]
  )
})

test('画布取总时长最长的显示尺寸并偶数化', () => {
  const clips = [
    clip('a.mp4', 2, 1081, 1921),
    clip('b.mp4', 5, 1280, 720),
    clip('c.mp4', 2, 1280, 720)
  ]
  assert.deepEqual(mergeResolution(clips), [1280, 720])
  assert.deepEqual(mergeResolution([clip('a.mp4', 3, 1081, 1921)]), [1080, 1920])
})

test('画布并列时取用户顺序靠前者，全未知回退 1080×1920', () => {
  const clips = [clip('b.mp4', 4, 1280, 720), clip('a.mp4', 4, 1920, 1080)]
  assert.deepEqual(mergeResolution(clips), [1280, 720])
  const reversed = [clip('b.mp4', 4, 1280, 720), clip('a.mp4', 4, 1920, 1080)].reverse()
  assert.deepEqual(mergeResolution(reversed), [1920, 1080])
  assert.deepEqual(mergeResolution([clip('a.mp4', 3), clip('b.mp4', 3)]), [1080, 1920])
})
