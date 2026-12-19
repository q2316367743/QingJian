import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { PhoneModel } from '../../contracts/frame-phone.ts'
import {
  frameCollageDuration,
  frameVideoEnd,
  parseFrameProbe,
  probeFrameVideo,
  type FrameProbe
} from './probe.ts'
import { framedVideoArgs } from './rules.ts'

function fakeBridge(
  runs: Array<{ code: number; logs: string }>,
  seen: string[][] = []
): Pick<FfmpegBridge, 'run'> {
  let index = 0
  return {
    async run(args: string[]) {
      seen.push(args.slice())
      const next = runs[index] ?? { code: 1, logs: '' }
      index += 1
      return next
    }
  }
}

function probeOf(fields: Partial<FrameProbe>): FrameProbe {
  return {
    hasVideo: true,
    duration: null,
    videoDuration: null,
    videoStartOffset: 0,
    displayWidth: 1920,
    displayHeight: 1080,
    colorTransfer: null,
    frameRate: 30,
    ...fields
  }
}

test('视频探测：缺流级 DURATION 时补测流时长，已有流时长不重复测，失败回退容器时长', async () => {
  const containerOnly = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'clip.mp4':",
    '  Duration: 00:00:10.00, start: 0.000000, bitrate: 1200 kb/s',
    '  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv), 1920x1080, 30 fps, 30 tbr',
    '  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo, fltp, 192 kb/s'
  ].join('\n')
  const parsed = parseFrameProbe(containerOnly)
  assert.equal(parsed?.duration, 10)
  assert.equal(parsed?.videoDuration, null)

  const seen: string[][] = []
  const bridge = fakeBridge(
    [
      { code: 0, logs: containerOnly },
      { code: 0, logs: 'out_time_us=7200000\nout_time_ms=7200000\nprogress=end' }
    ],
    seen
  )
  const probe = await probeFrameVideo(bridge, '/tmp/clip.mp4', new AbortController().signal)
  assert.equal(probe?.duration, 10)
  assert.equal(probe?.videoDuration, 7.2)
  assert.equal(seen.length, 2)
  assert.ok(seen[1]?.includes('-map'))
  assert.ok(seen[1]?.includes('0:V:0'))
  assert.equal(probe === null ? null : frameVideoEnd(probe), 7.2)

  const model = PhoneModel.standard()
  const videoArgs = framedVideoArgs({
    input: '/tmp/clip.mp4',
    mask: '/tmp/m.png',
    frame: '/tmp/f.png',
    output: '/tmp/out.mov',
    model,
    copyAudio: false,
    videoEnd: probe === null ? null : frameVideoEnd(probe)
  })
  assert.equal(videoArgs[videoArgs.indexOf('-t') + 1], '7.200000')

  const streamDuration = [
    "Input #0, matroska,webm, from 'delay.mkv':",
    '  Duration: 00:00:05.00, start: 0.000000, bitrate: 500 kb/s',
    '  Stream #0:0: Video: h264, yuv420p, 1280x720, 30 fps, start 2.000000',
    '    Metadata:',
    '      DURATION        : 00:00:03.500000000'
  ].join('\n')
  const seenRich: string[][] = []
  const richBridge = fakeBridge([{ code: 0, logs: streamDuration }], seenRich)
  const rich = await probeFrameVideo(richBridge, '/tmp/delay.mkv', new AbortController().signal)
  assert.equal(rich?.videoDuration, 3.5)
  assert.equal(rich?.videoStartOffset, 2)
  assert.equal(seenRich.length, 1)
  assert.equal(rich === null ? null : frameVideoEnd(rich), 5.5)

  const seenFail: string[][] = []
  const failBridge = fakeBridge(
    [
      { code: 0, logs: containerOnly },
      { code: 1, logs: 'failed' }
    ],
    seenFail
  )
  const fallback = await probeFrameVideo(
    failBridge,
    '/tmp/clip.mp4',
    new AbortController().signal
  )
  assert.equal(seenFail.length, 2)
  assert.equal(fallback?.videoDuration, null)
  assert.equal(fallback === null ? null : frameVideoEnd(fallback), null)
  const noTruncate = framedVideoArgs({
    input: '/tmp/clip.mp4',
    mask: '/tmp/m.png',
    frame: '/tmp/f.png',
    output: '/tmp/out.mov',
    model,
    videoEnd: fallback === null ? null : frameVideoEnd(fallback)
  })
  assert.equal(noTruncate.includes('-t'), false)
})

test('视频拼贴背景时长：优先各流时长，缺失回退容器时长，取最长一路', () => {
  assert.equal(
    frameCollageDuration([
      probeOf({ duration: 10, videoDuration: 7.2 }),
      probeOf({ duration: 8, videoDuration: null }),
      probeOf({ duration: 6, videoDuration: 9.5 })
    ]),
    9.5
  )
  assert.equal(
    frameCollageDuration([
      probeOf({ duration: 10, videoDuration: null }),
      probeOf({ duration: 12, videoDuration: null })
    ]),
    12
  )
  assert.equal(frameCollageDuration([probeOf({ duration: null, videoDuration: null })]), 0)
})
