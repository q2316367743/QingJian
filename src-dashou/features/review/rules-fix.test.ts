import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ReviewIssue, ReviewKind } from '../../contracts/review.ts'
import { HDR_HLG, hdrToSdrFilter, type ReviewMedia } from './rules.ts'
import { ReviewFix } from './rules-fix.ts'

const LIMITER = 'alimiter=limit=0.841:attack=5:release=60:level=false:latency=true'

const av: ReviewMedia = {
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

const videoOnly: ReviewMedia = { ...av, hasAudio: false }
const audioOnly: ReviewMedia = {
  ...av,
  hasVideo: false,
  width: null,
  height: null,
  fps: null,
  videoBitRate: null,
  videoCodec: null
}

function issue(kind: ReviewKind, extra: Partial<ReviewIssue> = {}): ReviewIssue {
  return {
    kind,
    level: 'fix',
    title: '',
    detail: '',
    action: null,
    cut: null,
    hits: [],
    gain: null,
    ...extra
  }
}

function trimIssues(): ReviewIssue[] {
  return [
    issue('headBlack', { cut: [0, 1] }),
    issue('earlyPause', { cut: [4, 5] }),
    issue('tailBlack', { cut: [9, 10] })
  ]
}

test('ReviewFix 勾选过滤与保留段：cut 合并、间隙留段、整段剪掉返回 null', () => {
  const onlyFix = new ReviewFix('/v/clip.mp4', av, [
    issue('hdr'),
    issue('lowQuality', { level: 'look' })
  ])
  assert.deepEqual(onlyFix.issues.map((item) => item.kind), ['hdr'])
  assert.equal(onlyFix.sourceCodec, null)
  assert.equal(onlyFix.keep, null)
  assert.equal(onlyFix.duration, 30)

  const media: ReviewMedia = { ...av, duration: 20 }
  const trimmed = new ReviewFix('/v/clip.mp4', media, [
    issue('headBlack', { cut: [0, 1] }),
    issue('headFreeze', { cut: [3, 4] }),
    issue('earlyPause', { cut: [4.02, 5] }),
    issue('tailBlack', { cut: [10, 11] }),
    issue('location')
  ])
  assert.deepEqual(trimmed.keep, [
    [1, 3],
    [5, 10],
    [11, 20]
  ])
  assert.equal(trimmed.duration, 16)

  // 剪到结束的段保留；只剩不到 0.05 秒的尾段不留。
  const single = new ReviewFix('/v/clip.mp4', { ...av, duration: 10 }, [
    issue('headBlack', { cut: [0, 2] })
  ])
  assert.deepEqual(single.keep, [[2, 10]])
  assert.equal(single.duration, 8)
  const almostAll = new ReviewFix('/v/clip.mp4', { ...av, duration: 10 }, [
    issue('headBlack', { cut: [0, 9.96] })
  ])
  assert.equal(almostAll.keep, null)
  assert.equal(almostAll.duration, 10)

  // 全剪或剪过头不产生保留段，返回 null。
  for (const cut of [
    [0, 10],
    [0, 20]
  ] as [number, number][]) {
    const all = new ReviewFix('/v/clip.mp4', { ...av, duration: 10 }, [
      issue('headBlack', { cut })
    ])
    assert.equal(all.keep, null)
    assert.equal(all.duration, 10)
  }
  // 没有带 cut 的可修项时保持原样。
  assert.equal(new ReviewFix('/v/clip.mp4', av, [issue('platformMark')]).keep, null)
})

test('ReviewFix 声音滤镜：uneven 拉平、loud/quiet 调增益、peak 压限，无音轨不动', () => {
  assert.equal(new ReviewFix('/v/clip.mp4', videoOnly, [issue('uneven')]).soundFilter, null)
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('uneven')]).soundFilter,
    'loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000'
  )
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('uneven'), issue('loud', { gain: -6.5 })]).soundFilter,
    'loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000'
  )
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('loud', { gain: -6.5 })]).soundFilter,
    `volume=-6.50dB,${LIMITER}`
  )
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('quiet', { gain: 4.2 })]).soundFilter,
    `volume=4.20dB,${LIMITER}`
  )
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('peak')]).soundFilter,
    LIMITER
  )
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('loud', { gain: -3 }), issue('peak')]).soundFilter,
    `volume=-3.00dB,${LIMITER}`
  )
  assert.equal(new ReviewFix('/v/clip.mp4', av, [issue('platformMark')]).soundFilter, null)
})

test('ReviewFix 编码判定矩阵：剪段 / HDR / 换容器 / 可拷贝编码与去信息', () => {
  const sameContainer = new ReviewFix('/v/clip.mp4', av, [issue('platformMark')], {
    sourceCodec: 'h264'
  })
  assert.equal(sameContainer.encodeVideo, false)
  assert.equal(sameContainer.encodeAudio, false)
  assert.equal(sameContainer.stripInfo, true)
  assert.equal(sameContainer.filterScript(), null)

  const infoOnly = new ReviewFix('/v/clip.mp4', av, [issue('hdr')], { sourceCodec: 'h264' })
  assert.equal(infoOnly.stripInfo, false)
  assert.equal(infoOnly.encodeVideo, true)
  assert.equal(infoOnly.encodeAudio, false)

  const hdr = new ReviewFix(
    '/v/clip.mp4',
    { ...av, colorTransfer: HDR_HLG.ffmpegName },
    [issue('hdr')],
    { sourceCodec: 'h264' }
  )
  assert.equal(hdr.encodeVideo, true)
  assert.equal(hdr.encodeAudio, false)

  // 换容器（MKV / AVI → MP4）：音频总是重编码，画面仅当编码不可直接拷时才重编码。
  const mkvCopy = new ReviewFix('/v/clip.mkv', av, [issue('platformMark')], {
    sourceCodec: 'h264'
  })
  assert.equal(mkvCopy.encodeVideo, false)
  assert.equal(mkvCopy.encodeAudio, true)
  assert.equal(mkvCopy.stripInfo, true)
  assert.equal(mkvCopy.filterScript(), '[0:a:0]anull[aout]')

  for (const codec of ['h264', 'hevc', 'mpeg4', 'av1']) {
    const copyable = new ReviewFix('/v/clip.avi', av, [issue('platformMark')], {
      sourceCodec: codec
    })
    assert.equal(copyable.encodeVideo, false, codec)
    assert.equal(copyable.encodeAudio, true, codec)
  }
  for (const codec of ['vp9', 'vp8', 'h265', 'mpeg2video', null]) {
    const reencode = new ReviewFix('/v/clip.mkv', av, [issue('platformMark')], {
      sourceCodec: codec
    })
    assert.equal(reencode.encodeVideo, true, String(codec))
    assert.equal(reencode.encodeAudio, true, String(codec))
  }

  // 大小写不同但容器不变；没有音频的换容器只重编码画面。
  const upper = new ReviewFix('/v/clip.MOV', av, [issue('platformMark')], { sourceCodec: 'vp9' })
  assert.equal(upper.encodeVideo, false)
  assert.equal(upper.encodeAudio, false)
  const videoMkv = new ReviewFix('/v/clip.mkv', videoOnly, [issue('platformMark')], {
    sourceCodec: 'vp9'
  })
  assert.equal(videoMkv.encodeVideo, true)
  assert.equal(videoMkv.encodeAudio, false)
  assert.equal(videoMkv.filterScript(), '[0:v:0]format=yuv420p[vout]')

  // 有剪段时画面与声音都重编码（按各自轨道存在与否）。
  const cutVideo = new ReviewFix('/v/clip.mp4', av, [issue('headBlack', { cut: [0, 2] })], {
    sourceCodec: 'h264'
  })
  assert.equal(cutVideo.encodeVideo, true)
  assert.equal(cutVideo.encodeAudio, true)
  const cutAudio = new ReviewFix('/v/clip.mp4', audioOnly, [issue('headBlack', { cut: [0, 2] })])
  assert.equal(cutAudio.encodeVideo, false)
  assert.equal(cutAudio.encodeAudio, true)
  const cutPicture = new ReviewFix('/v/clip.mp4', videoOnly, [issue('headBlack', { cut: [0, 2] })])
  assert.equal(cutPicture.encodeVideo, true)
  assert.equal(cutPicture.encodeAudio, false)

  const location = new ReviewFix('/v/clip.mp4', av, [issue('location')], { sourceCodec: 'h264' })
  assert.equal(location.stripInfo, true)
  assert.equal(location.encodeVideo, false)
  assert.equal(location.encodeAudio, false)
})

test('ReviewFix 滤镜脚本：单段裁剪、多段拼接、换容器补 anull、HDR 转普通画面', () => {
  const single = new ReviewFix('/v/clip.mp4', { ...av, duration: 10 }, [
    issue('headBlack', { cut: [0, 2] })
  ])
  assert.equal(
    single.filterScript(),
    [
      '[0:v:0]trim=start=2.000:end=10.000,setpts=PTS-STARTPTS,format=yuv420p[vout]',
      '[0:a:0]atrim=start=2.000:end=10.000,asetpts=PTS-STARTPTS[aout]'
    ].join(';\n')
  )

  const multi = new ReviewFix('/v/clip.mp4', { ...av, duration: 10 }, [
    ...trimIssues(),
    issue('uneven')
  ])
  assert.deepEqual(multi.keep, [
    [1, 4],
    [5, 9]
  ])
  assert.equal(
    multi.filterScript(),
    [
      '[0:v:0]trim=start=1.000:end=4.000,setpts=PTS-STARTPTS[v0];[0:a:0]atrim=start=1.000:end=4.000,asetpts=PTS-STARTPTS[a0];[0:v:0]trim=start=5.000:end=9.000,setpts=PTS-STARTPTS[v1];[0:a:0]atrim=start=5.000:end=9.000,asetpts=PTS-STARTPTS[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[vc][ac];',
      '[vc]format=yuv420p[vout]',
      '[ac]loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000[aout]'
    ].join(';\n')
  )

  const multiVideo = new ReviewFix('/v/clip.mp4', { ...videoOnly, duration: 10 }, trimIssues())
  assert.equal(
    multiVideo.filterScript(),
    [
      '[0:v:0]trim=start=1.000:end=4.000,setpts=PTS-STARTPTS[v0];[0:v:0]trim=start=5.000:end=9.000,setpts=PTS-STARTPTS[v1];[v0][v1]concat=n=2:v=1:a=0[vc];',
      '[vc]format=yuv420p[vout]'
    ].join(';\n')
  )

  const gainAudio = new ReviewFix('/v/clip.mp4', audioOnly, [issue('loud', { gain: -6.5 })])
  assert.equal(gainAudio.filterScript(), `[0:a:0]volume=-6.50dB,${LIMITER}[aout]`)

  const anull = new ReviewFix('/v/clip.mkv', audioOnly, [issue('platformMark')])
  assert.equal(anull.filterScript(), '[0:a:0]anull[aout]')

  const hdr = new ReviewFix(
    '/v/clip.mp4',
    { ...videoOnly, colorTransfer: HDR_HLG.ffmpegName },
    [issue('hdr')]
  )
  assert.equal(
    hdr.filterScript(),
    `[0:v:0]${hdrToSdrFilter(HDR_HLG)},format=yuv420p[vout]`
  )
  assert.equal(
    new ReviewFix('/v/clip.mp4', av, [issue('platformMark')], { sourceCodec: 'h264' }).filterScript(),
    null
  )
})

test('ReviewFix FFmpeg 参数：拷贝与重编码、滤镜脚本、元数据清理、仅 mp4/mov/m4v 快速起播', () => {
  const copy = new ReviewFix('/v/clip.mp4', av, [issue('platformMark')], {
    sourceCodec: 'h264'
  })
  assert.deepEqual(copy.args('/out/clip_审过.mp4'), [
    '-y',
    '-loglevel',
    'error',
    '-i',
    '/v/clip.mp4',
    '-map',
    '0:v:0',
    '-map',
    '0:a:0',
    '-c:v',
    'copy',
    '-c:a',
    'copy',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '1024',
    '-movflags',
    '+faststart',
    '/out/clip_审过.mp4'
  ])

  const full = new ReviewFix(
    '/v/clip.mp4',
    { ...av, colorTransfer: HDR_HLG.ffmpegName },
    [issue('hdr'), issue('loud', { gain: -6.5 })],
    { sourceCodec: 'h264' }
  )
  assert.deepEqual(full.args('/out/clip_审过.mov', { script: '/tmp/fix_0.txt' }), [
    '-y',
    '-loglevel',
    'error',
    '-i',
    '/v/clip.mp4',
    '-/filter_complex',
    '/tmp/fix_0.txt',
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-map_metadata',
    '0',
    '-map_chapters',
    '-1',
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '1024',
    '-movflags',
    '+faststart',
    '/out/clip_审过.mov'
  ])

  const remux = new ReviewFix('/v/clip.mkv', av, [issue('platformMark')], {
    sourceCodec: 'h264'
  })
  assert.deepEqual(remux.args('/out/clip_审过.mp4', { script: '/tmp/s.txt' }), [
    '-y',
    '-loglevel',
    'error',
    '-i',
    '/v/clip.mkv',
    '-/filter_complex',
    '/tmp/s.txt',
    '-map',
    '0:v:0',
    '-map',
    '[aout]',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '1024',
    '-movflags',
    '+faststart',
    '/out/clip_审过.mp4'
  ])

  const video = new ReviewFix(
    '/v/clip.mp4',
    { ...videoOnly, colorTransfer: HDR_HLG.ffmpegName },
    [issue('hdr')]
  )
  const videoArgs = video.args('/out/clip_审过.mp4', { script: '/tmp/v.txt' })
  assert.equal(videoArgs.includes('[aout]'), false)
  assert.equal(videoArgs.includes('-c:a'), false)
  assert.equal(videoArgs[videoArgs.indexOf('-map') + 1], '[vout]')

  const audio = new ReviewFix('/v/clip.mp4', audioOnly, [issue('loud', { gain: 4.2 })])
  const audioArgs = audio.args('/out/clip_审过.mkv', { script: '/tmp/a.txt' })
  assert.equal(audioArgs.includes('-c:v'), false)
  assert.equal(audioArgs.includes('[vout]'), false)
  assert.equal(audioArgs[audioArgs.indexOf('-map') + 1], '[aout]')
  assert.equal(audioArgs.includes('-movflags'), false)
  assert.equal(audioArgs[audioArgs.indexOf('-map_metadata') + 1], '0')
  assert.equal(audioArgs[audioArgs.length - 1], '/out/clip_审过.mkv')
})
