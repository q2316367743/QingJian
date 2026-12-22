import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ReviewIssue, ReviewWordHit } from '../../contracts/review.ts'
import {
  HDR_HLG,
  REVIEW_OUTPUT_SUFFIX,
  emptyReviewSignals,
  isReviewOutput,
  reviewCounts,
  reviewHasLocation,
  reviewIssues,
  reviewLowQuality,
  reviewMediaView,
  reviewOutputExtension,
  reviewOutputPath,
  reviewPlatformMark,
  sortReviewIssues,
  type ReviewMedia,
  type ReviewSignals
} from './rules.ts'

const baseMedia: ReviewMedia = {
  duration: 30,
  hasVideo: true,
  hasAudio: true,
  width: 1920,
  height: 1080,
  fps: 30,
  videoBitRate: 5_000_000,
  videoCodec: 'h264',
  colorTransfer: null,
  tags: {}
}

function signals(overrides: Partial<ReviewSignals> = {}): ReviewSignals {
  return { ...emptyReviewSignals(), loudness: -16, range: 5, truePeak: -2, ...overrides }
}

function kinds(issues: readonly ReviewIssue[]): string[] {
  return issues.map((issue) => issue.kind)
}

function issueOf(issues: readonly ReviewIssue[], kind: string): ReviewIssue {
  const found = issues.find((issue) => issue.kind === kind)
  assert.ok(found, `没有找到 ${kind}`)
  return found
}

test('文件信息与画面问题：平台编号、地点、HDR、低画质、低帧率、横屏与敏感词', () => {
  const empty = emptyReviewSignals()
  const tagged = issueOf(
    reviewIssues({ ...baseMedia, tags: { comment: ' vid:v0200fg10000abcdef ' } }, { sound: signals() }),
    'platformMark'
  )
  assert.equal(tagged.level, 'fix')
  assert.equal(tagged.title, '带着抖音的视频编号')
  assert.equal(tagged.action, '清掉')
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, tags: { description: 'VID:v1234567890' } }, { sound: signals() })).includes('platformMark'),
    true
  )
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, tags: { comment: 'vid:v123' } }, { sound: signals() })).includes('platformMark'),
    false
  )
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, tags: { title: 'vid:v1234567890' } }, { sound: signals() })).includes('platformMark'),
    false
  )
  assert.equal(reviewPlatformMark({ Comment: 'vid:vabcdefghij' }), '抖音')
  assert.equal(reviewPlatformMark({ comment: 'hello' }), null)
  assert.equal(reviewPlatformMark({ title: 'vid:v1234567890' }), null)

  assert.equal(reviewHasLocation({ location: 'x' }), true)
  assert.equal(reviewHasLocation({ 'Location-eng': 'x' }), true)
  assert.equal(reviewHasLocation({ location_accuracy: '10' }), false)
  assert.equal(reviewHasLocation({ date: 'x' }), false)
  const location = issueOf(
    reviewIssues({ ...baseMedia, tags: { location: 'x' } }, { sound: signals() }),
    'location'
  )
  assert.equal(location.title, '带着拍摄地点')
  assert.equal(location.action, '清掉')

  const hdr = issueOf(
    reviewIssues({ ...baseMedia, colorTransfer: HDR_HLG.ffmpegName }, { sound: signals() }),
    'hdr'
  )
  assert.equal(hdr.level, 'fix')
  assert.equal(hdr.title, 'HDR 视频')
  assert.equal(hdr.action, '转成普通画面')
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, colorTransfer: 'bt709' }, { sound: signals() })).includes('hdr'),
    false
  )

  // 低画质：短边低于 720，或码率低于阈值（HEVC/AV1/VP9 按六成算）；缺字段不判。
  const lowRes = reviewLowQuality({ ...baseMedia, width: 640, height: 480 })
  assert.equal(lowRes, '640×480，尺寸太小，发出去会糊；有原片就用原片')
  assert.equal(reviewLowQuality({ ...baseMedia, width: 1280, height: 720, videoBitRate: 1.2e6 }), '1280×720，画面像是被平台压过，有原片就用原片')
  assert.equal(reviewLowQuality({ ...baseMedia, width: 1280, height: 720, videoBitRate: 1.5e6 }), null)
  assert.equal(reviewLowQuality({ ...baseMedia, width: 1920, height: 1080, videoBitRate: 2.0e6 }) !== null, true)
  assert.equal(reviewLowQuality({ ...baseMedia, width: 1920, height: 1080, videoBitRate: 2.5e6 }), null)
  for (const codec of ['hevc', 'h265', 'av1', 'vp9']) {
    assert.equal(
      reviewLowQuality({ ...baseMedia, width: 1920, height: 1080, videoBitRate: 1.4e6, videoCodec: codec }) !== null,
      true
    )
    assert.equal(
      reviewLowQuality({ ...baseMedia, width: 1920, height: 1080, videoBitRate: 1.5e6, videoCodec: codec }),
      null
    )
  }
  assert.equal(reviewLowQuality({ ...baseMedia, width: 1280, height: 720, videoBitRate: null }), null)
  assert.equal(reviewLowQuality({ ...baseMedia, width: null, height: 720 }), null)
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, width: 640, height: 360 }, { sound: signals() })).includes('lowQuality'),
    true
  )

  const lowFps = issueOf(
    reviewIssues({ ...baseMedia, fps: 10 }, { sound: signals() }),
    'lowFps'
  )
  assert.equal(lowFps.level, 'look')
  assert.equal(lowFps.title, '画面太卡')
  assert.equal(lowFps.detail, '画面动起来一顿一顿的，看着不连贯')
  assert.equal(kinds(reviewIssues({ ...baseMedia, fps: 23 }, { sound: signals() })).includes('lowFps'), false)
  assert.equal(kinds(reviewIssues({ ...baseMedia, fps: 1 }, { sound: signals() })).includes('lowFps'), false)
  assert.equal(kinds(reviewIssues({ ...baseMedia, fps: 1.5 }, { sound: signals() })).includes('lowFps'), true)
  assert.equal(kinds(reviewIssues({ ...baseMedia, fps: null }, { sound: signals() })).includes('lowFps'), false)

  const landscape = issueOf(reviewIssues(baseMedia, { sound: signals() }), 'landscape')
  assert.equal(landscape.level, 'info')
  assert.equal(landscape.detail, '1920×1080，发抖音、视频号会上下留黑边')
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, width: 1080, height: 1920 }, { sound: signals() })).includes('landscape'),
    false
  )

  const hits: ReviewWordHit[] = [{ at: 1, word: '最好', kind: 'extreme', sentence: '最好' }]
  const words = issueOf(
    reviewIssues(baseMedia, { sound: signals(), hits }),
    'words'
  )
  assert.equal(words.level, 'look')
  assert.equal(words.title, '口播里 1 处敏感说法')
  assert.deepEqual(words.hits, hits)
  assert.equal(kinds(reviewIssues(baseMedia, { sound: signals(), hits: [] })).includes('words'), false)

  // 没有画面时不判画面项。
  const audioOnly = reviewIssues({ ...baseMedia, hasVideo: false, width: null, height: null, fps: null }, { sound: signals() })
  assert.deepEqual(audioOnly, [])
  assert.equal(empty.loudness, null)
})

test('问题排序与结论计数：能修 → 要你看 → 知道就行，信息级不算问题', () => {
  const empty = emptyReviewSignals()
  const media: ReviewMedia = {
    ...baseMedia,
    colorTransfer: HDR_HLG.ffmpegName,
    tags: { comment: 'vid:v0200fg10000abcdef', location: 'x' }
  }
  const issues = reviewIssues(media, {
    sound: signals({ range: 16 }),
    head: { ...empty, blacks: [[0, 0.5]] },
    tail: { ...empty, blacks: [[28, 30]] },
    hits: [{ at: 1, word: '最好', kind: 'extreme', sentence: '最好' }]
  })
  assert.deepEqual(kinds(issues), [
    'uneven',
    'headBlack',
    'tailBlack',
    'platformMark',
    'location',
    'hdr',
    'words',
    'landscape'
  ])
  assert.deepEqual(issues.map((issue) => issue.level), [
    'fix',
    'fix',
    'fix',
    'fix',
    'fix',
    'fix',
    'look',
    'info'
  ])
  assert.deepEqual(reviewCounts(issues), { fixCount: 6, lookCount: 1, clean: false })
  assert.deepEqual(reviewCounts(issues.filter((issue) => issue.level === 'info')), {
    fixCount: 0,
    lookCount: 0,
    clean: true
  })

  const shuffled: ReviewIssue[] = [
    ...issues.filter((issue) => issue.level === 'info'),
    ...issues.filter((issue) => issue.level === 'look'),
    ...issues.filter((issue) => issue.level === 'fix')
  ]
  assert.deepEqual(kinds(sortReviewIssues(shuffled)), kinds(issues))
  assert.deepEqual(reviewMediaView(media), {
    duration: 30,
    hasVideo: true,
    hasAudio: true,
    width: 1920,
    height: 1080,
    fps: 30
  })
  assert.deepEqual(reviewMediaView({ duration: 5, hasVideo: false, hasAudio: true }), {
    duration: 5,
    hasVideo: false,
    hasAudio: true,
    width: null,
    height: null,
    fps: null
  })
})

test('成品命名与识别：保留小写容器、冲突加序号、避免把成品再审一遍', () => {
  assert.equal(REVIEW_OUTPUT_SUFFIX, '审过')
  assert.equal(reviewOutputExtension('/x/clip.mp4'), '.mp4')
  assert.equal(reviewOutputExtension('/x/clip.MOV'), '.mov')
  assert.equal(reviewOutputExtension('/x/clip.m4v'), '.m4v')
  assert.equal(reviewOutputExtension('/x/clip.mkv'), '.mp4')
  assert.equal(reviewOutputExtension('/x/clip.MP4'), '.mp4')
  assert.equal(reviewOutputExtension('/x/noext'), '.mp4')

  assert.equal(
    reviewOutputPath('/v/clip.mov', '/out', () => false),
    join('/out', 'clip_审过.mov')
  )
  const taken = new Set([join('/out', 'clip_审过.mp4'), join('/out', 'clip_审过_1.mp4')])
  assert.equal(
    reviewOutputPath('/v/clip.mkv', '/out', (candidate) => taken.has(candidate)),
    join('/out', 'clip_审过_2.mp4')
  )
  assert.throws(
    () => reviewOutputPath('/v/clip.mkv', '/out', () => true),
    /同名文件太多/
  )
  // 跳过已占用名后继续往后找。
  const input = '/out/clip_审过_1.mp4'
  assert.equal(
    reviewOutputPath(
      input,
      '/out',
      (candidate) => candidate === join('/out', 'clip_审过_1_审过.mp4')
    ),
    join('/out', 'clip_审过_1_审过_1.mp4')
  )

  assert.equal(isReviewOutput('/x/clip_审过.mp4'), true)
  assert.equal(isReviewOutput('/x/clip_审过_12.mov'), true)
  assert.equal(isReviewOutput('/x/clip_审过_x.mp4'), false)
  assert.equal(isReviewOutput('/x/审过.mp4'), false)
  assert.equal(isReviewOutput('/x/clip审过.mp4'), false)
})
