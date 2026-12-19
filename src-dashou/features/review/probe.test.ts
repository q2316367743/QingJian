import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { HDR_HLG, HDR_PQ, hdrTransferOf } from './hdr.ts'
import { parseReviewProbe, probeReviewMedia, probeToMedia } from './probe.ts'
import { reviewTranscriptLines } from './listen.ts'

const videoLog = [
  "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'clip.mp4':",
  '  Metadata:',
  '    major_brand     : isom',
  '    minor_version   : 512',
  '    compatible_brands: isomiso2avc1mp41',
  '    comment         : vid:v0200fg10000abcdef',
  '    location        : +31.23+121.47/',
  '    location-accuracy: 10',
  '    creation_time   : 2026-01-01T00:00:00.000000Z',
  '  Duration: 00:00:30.50, start: 0.000000, bitrate: 4800 kb/s',
  '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 4000 kb/s, 30 fps, 30 tbr, 15360 tbn, 60 tbc (default)',
  '    Metadata:',
  '      handler_name    : VideoHandler',
  '      vendor_id       : [0][0][0][0]',
  '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s (default)',
  '    Metadata:',
  '      handler_name    : SoundHandler'
].join('\n')

test('探测日志解析：时长、显示尺寸、帧率、码率、编码、色彩、音频与说明信息', () => {
  const probe = parseReviewProbe(videoLog)
  assert.ok(probe !== null)
  assert.equal(probe.duration, 30.5)
  assert.equal(probe.hasVideo, true)
  assert.equal(probe.hasAudio, true)
  assert.equal(probe.width, 1920)
  assert.equal(probe.height, 1080)
  assert.equal(probe.fps, 30)
  assert.equal(probe.videoBitRate, 4_000_000)
  assert.equal(probe.videoCodec, 'h264')
  assert.equal(probe.colorTransfer, null)
  assert.equal(probe.tags.major_brand, 'isom')
  assert.equal(probe.tags.minor_version, '512')
  assert.equal(probe.tags.compatible_brands, 'isomiso2avc1mp41')
  assert.equal(probe.tags.comment, 'vid:v0200fg10000abcdef')
  assert.equal(probe.tags.location, '+31.23+121.47/')
  assert.equal(probe.tags['location-accuracy'], '10')
  assert.equal(probe.tags.creation_time, '2026-01-01T00:00:00.000000Z')
  // 时长 / 流内部字段不当成说明信息。
  assert.equal(probe.tags.duration, undefined)
  assert.equal(probe.tags.start, undefined)
  assert.equal(probe.tags.bitrate, undefined)
  assert.equal(probe.tags.handler_name, undefined)
  assert.equal(probe.tags.bit_rate, undefined)

  assert.deepEqual(probeToMedia(probe), {
    duration: 30.5,
    hasVideo: true,
    hasAudio: true,
    width: 1920,
    height: 1080,
    fps: 30,
    videoBitRate: 4_000_000,
    videoCodec: 'h264',
    colorTransfer: null,
    tags: probe.tags
  })

  // 同名说明信息合在一起（文件与流各写一份时）。
  const duplicated = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'dup.mp4':",
      '  Metadata:',
      '    comment         : line1',
      '  Duration: 00:00:05.00, start: 0.000000, bitrate: 100 kb/s',
      '  Stream #0:0: Video: h264, yuv420p, 1920x1080, 30 fps',
      '    Metadata:',
      '      comment         : line2'
    ].join('\n')
  )
  assert.equal(duplicated?.tags.comment, 'line1\nline2')
})

test('探测细节：旋转转正、奇数尺寸取偶、分数帧率、字段优先与 HDR 传输特性', () => {
  const rotated = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'rot.mov':",
      '  Duration: 00:00:10.00, start: 0.000000, bitrate: 2000 kb/s',
      '  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv), 1080x1920, 30000/1001 fps, 1000 kb/s (default)',
      '    Side data:',
      '      displaymatrix: rotation of -90.00 degrees'
    ].join('\n')
  )
  assert.ok(rotated !== null)
  assert.equal(rotated.width, 1920)
  assert.equal(rotated.height, 1080)
  assert.equal(rotated.videoBitRate, 1_000_000)
  assert.ok(rotated.fps !== null && Math.abs(rotated.fps - 30000 / 1001) < 1e-9)
  assert.equal(rotated.hasAudio, false)
  assert.deepEqual(rotated.tags, {})

  const odd = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'odd.mp4':",
      '  Duration: 00:00:04.00, start: 0.000000, bitrate: 1000 kb/s',
      '  Stream #0:0: Video: h264, yuv420p, 1279x719, 30 fps'
    ].join('\n')
  )
  assert.equal(odd?.width, 1280)
  assert.equal(odd?.height, 720)

  // 字段形态的帧率与显式色彩传输优先；缺码率留 null。
  const explicit = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'field.mp4':",
      '  Duration: 00:00:06.00, start: 0.000000, bitrate: 3000 kb/s',
      '  Stream #0:0: Video: HEVC (Main), yuv420p10le(tv, bt2020), 3840x2160, 60 fps',
      '    Metadata:',
      '      avg_frame_rate: 24/1',
      '      color_transfer: ARIB-STD-B67'
    ].join('\n')
  )
  assert.ok(explicit !== null)
  assert.equal(explicit.videoCodec, 'hevc')
  assert.equal(explicit.fps, 24)
  assert.equal(explicit.colorTransfer, HDR_HLG.ffmpegName)
  assert.equal(explicit.videoBitRate, null)
  assert.equal(hdrTransferOf(explicit.colorTransfer), HDR_HLG)

  // 没有显式字段时从视频行里的 HDR 传输名识别。
  const guessed = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'hdr.mp4':",
      '  Duration: 00:00:05.00, start: 0.000000, bitrate: 3000 kb/s',
      `  Stream #0:0[0x1](und): Video: hevc (Main 10), yuv420p10le(tv, ${HDR_PQ.ffmpegName}), 3840x2160, 30 fps, 2000 kb/s`
    ].join('\n')
  )
  assert.equal(guessed?.colorTransfer, HDR_PQ.ffmpegName)
  assert.equal(hdrTransferOf(guessed?.colorTransfer), HDR_PQ)
})

test('探测缺失与纯音频：缺字段留 null 不猜，没有时长或日志无法识别返回 null', () => {
  const audio = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'voice.m4a':",
      '  Duration: 00:01:05.25, start: 0.000000, bitrate: 128 kb/s',
      '  Stream #0:0[0x1](und): Audio: aac (LC), 44100 Hz, mono, fltp, 64 kb/s'
    ].join('\n')
  )
  assert.deepEqual(audio, {
    duration: 65.25,
    hasVideo: false,
    hasAudio: true,
    width: null,
    height: null,
    fps: null,
    videoBitRate: null,
    videoCodec: null,
    colorTransfer: null,
    tags: {}
  })

  const noSize = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'nosize.mp4':",
      '  Duration: 00:00:05.00, start: 0.000000, bitrate: 100 kb/s',
      '  Stream #0:0: Video: h264, yuv420p'
    ].join('\n')
  )
  assert.equal(noSize?.duration, 5)
  assert.equal(noSize?.hasVideo, false)
  assert.equal(noSize?.width, null)
  assert.equal(noSize?.fps, null)
  assert.equal(noSize?.videoBitRate, null)
  assert.equal(noSize?.videoCodec, null)

  const noDuration = parseReviewProbe(
    [
      "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'x.mp4':",
      '  Stream #0:0: Video: h264, yuv420p, 1920x1080, 30 fps'
    ].join('\n')
  )
  assert.equal(noDuration, null)
  assert.equal(parseReviewProbe('not a media log'), null)
  assert.equal(parseReviewProbe(''), null)
})

test('探测执行与转写行：传给桥的参数与非零日志照常解析，取消时抛取消错误', async () => {
  const seen: { args: string[]; options: unknown }[] = []
  const bridge: Pick<FfmpegBridge, 'run'> = {
    async run(args, _signal, options) {
      seen.push({ args: args.slice(), options })
      return { code: 1, logs: videoLog }
    }
  }
  const controller = new AbortController()
  const probe = await probeReviewMedia(bridge, '/v/clip.mp4', controller.signal)
  assert.equal(seen.length, 1)
  assert.deepEqual(seen[0]?.args, ['-hide_banner', '-i', '/v/clip.mp4'])
  assert.deepEqual(seen[0]?.options, { timeoutMs: 30_000, maxLogBytes: 64 * 1024 })
  assert.equal(probe?.duration, 30.5)

  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(
    probeReviewMedia(
      { async run() { return { code: 0, logs: videoLog } } },
      '/v/clip.mp4',
      aborted.signal
    ),
    (error: unknown) => error instanceof Error && error.name === 'CanceledError'
  )

  const lines = reviewTranscriptLines({
    lines: [
      {
        text: ' 你好，世界。 ',
        words: [
          { start: 0.5, end: 1, text: '你好' },
          { start: 1, end: 1.5, text: '世界' }
        ]
      },
      {
        text: '   ',
        words: [
          { start: 0, end: 0.2, text: ' ' },
          { start: 1.2, end: 1.5, text: '啊' }
        ]
      },
      { text: '', words: [] },
      { text: '   ', words: [] },
      { text: '', words: [{ start: -0.5, end: 1, text: '负' }] },
      { text: ' 有字 ', words: [] },
      { text: '后一句', words: [{ start: 2.5, end: 3, text: '后' }] }
    ]
  })
  assert.deepEqual(lines, [
    [0.5, '你好，世界。'],
    [0, '啊'],
    [0, '负'],
    [0, '有字'],
    [2.5, '后一句']
  ])
})
