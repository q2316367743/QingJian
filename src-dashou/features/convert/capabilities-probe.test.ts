import assert from 'node:assert/strict'
import { test } from 'node:test'
import { capabilitiesAllow, type ConvertCapabilities } from '../../contracts/convert.ts'
import { parseEncoders, parseFilters, parseVersion } from './capabilities.ts'
import { parseConvertProbe, parseVideoOnlyDuration } from './probe.ts'

test('能力日志解析：编码器、滤镜与版本号', () => {
  const encodersLog = [
    'Encoders:',
    ' V..... = Video',
    ' ------',
    ' V....D aac                  AAC (Advanced Audio Coding)',
    ' V....D libx264              libx264 H.264 / AVC',
    ' V..... libvpx-vp9           libvpx VP9',
    ' A....D libopus              Opus',
    ' A....D aac                  duplicated line'
  ].join('\n')
  assert.deepEqual(parseEncoders(encodersLog), ['aac', 'libx264', 'libvpx-vp9', 'libopus'])

  const legacyFiltersLog = [
    'Filters:',
    ' ... palettegen            V->V       Generate palette for another input',
    ' ... paletteuse            VV->V      Use a palette to downsample',
    ' .S. scale                 V->V       Scale the input video size',
    ' T.. alimiter             A->A       Limit the audio signal',
    ' ..  broken'
  ].join('\n')
  assert.deepEqual(parseFilters(legacyFiltersLog), ['palettegen', 'paletteuse', 'scale', 'alimiter'])

  const ffmpeg9FiltersLog = [
    'Filters:',
    '  T.. = Timeline support',
    '  .S. = Slice threading',
    '  A = Audio input/output',
    '  ------',
    ' TS aap               AA->A      Apply Affine Projection',
    ' .. palettegen        V->V       Find the optimal palette',
    ' .. paletteuse        VV->V      Use a palette to downsample',
    ' .S acrossover        A->N       Split audio into per-bands streams',
    ' T. alimiter          A->A       Audio lookahead limiter'
  ].join('\n')
  assert.deepEqual(parseFilters(ffmpeg9FiltersLog), [
    'aap',
    'palettegen',
    'paletteuse',
    'acrossover',
    'alimiter'
  ])
  assert.deepEqual(parseEncoders(''), [])
  assert.deepEqual(parseFilters(''), [])

  assert.equal(parseVersion('ffmpeg version 7.1.1 Copyright (c) 2000-2025'), '7.1.1')
  assert.equal(parseVersion('no version here'), '')
})

test('capabilitiesAllow：未探测不拦、探测后缺编码器或滤镜则隐藏', () => {
  const unknown: ConvertCapabilities = { known: false, encoders: [], filters: [], version: '' }
  const known: ConvertCapabilities = {
    known: true,
    encoders: ['libx264', 'aac', 'gif'],
    filters: ['palettegen', 'paletteuse'],
    version: '7.1.1'
  }
  const incomplete: ConvertCapabilities = { known: true, encoders: [], filters: [], version: '' }
  assert.equal(capabilitiesAllow(unknown, { encoders: ['libx264', 'aac'] }), true)
  assert.equal(capabilitiesAllow(incomplete, { encoders: ['libx264', 'aac'] }), true)
  assert.equal(capabilitiesAllow(incomplete, { filters: ['palettegen'] }), true)
  assert.equal(capabilitiesAllow(known, undefined), true)
  assert.equal(capabilitiesAllow(known, { encoders: ['libx264', 'aac'] }), true)
  assert.equal(capabilitiesAllow(known, { encoders: ['libx264', 'libopus'] }), false)
  assert.equal(capabilitiesAllow(known, { encoders: ['gif'], filters: ['palettegen', 'paletteuse'] }), true)
  assert.equal(capabilitiesAllow(known, { encoders: ['gif'], filters: ['paletteuse', 'zscale'] }), false)
})

test('parseConvertProbe：时长、尺寸、音轨、旋转交换宽高、透明与 P3 提示', () => {
  const videoLog = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'in.mp4':",
    '  Metadata:',
    '    major_brand     : isom',
    '  Duration: 00:01:02.50, start: 0.000000, bitrate: 123 kb/s',
    '  Stream #0:0[0x1](und): Video: h264 (High), yuv420p(tv, bt709), 1920x1080, 30 fps, 30 tbr',
    '    Metadata:',
    '      rotate          : 90',
    '  Stream #0:1[0x2](und): Audio: aac (LC), 44100 Hz, stereo, fltp, 128 kb/s'
  ].join('\n')
  const video = parseConvertProbe(videoLog)
  assert.notEqual(video, null)
  assert.equal(video?.durationSeconds, 62.5)
  assert.equal(video?.hasAudio, true)
  assert.equal(video?.channels, 2)
  assert.equal(video?.sampleRate, 44100)
  assert.equal(video?.width, 1080)
  assert.equal(video?.height, 1920)
  assert.equal(video?.rotation, 90)
  assert.equal(video?.alphaChannel, false)
  assert.equal(video?.displayP3Hint, false)
  assert.equal(video?.videoDurationSeconds, null)
  assert.equal(video?.videoStartOffset, 0)

  const streamLog = [
    "Input #0, matroska,webm, from 'delay.mkv':",
    '  Duration: 00:00:05.00, start: 0.000000, bitrate: 500 kb/s',
    '  Stream #0:0: Video: h264, yuv420p, 1280x720, 30 fps, start 2.000000',
    '    Metadata:',
    '      DURATION        : 00:00:03.500000000',
    '  Stream #0:1: Audio: aac, 44100 Hz, stereo, fltp'
  ].join('\n')
  const streamed = parseConvertProbe(streamLog)
  assert.equal(streamed?.durationSeconds, 5)
  assert.equal(streamed?.videoDurationSeconds, 3.5)
  assert.equal(streamed?.videoStartOffset, 2)
  assert.equal(parseVideoOnlyDuration('out_time_us=1920000\nout_time_ms=1920000\nprogress=end'), 1.92)
  assert.equal(parseVideoOnlyDuration('no progress'), null)

  const alphaP3Log = [
    "Input #0, mov,mp4, from 'a.mov':",
    '  Duration: 00:00:05.00, start: 0.000000, bitrate: 1000 kb/s',
    '  Stream #0:0: Video: hevc (Main 10), yuva444p12le(tv, smpte432, progressive), 1080x1920, 25 fps'
  ].join('\n')
  const alphaP3 = parseConvertProbe(alphaP3Log)
  assert.equal(alphaP3?.width, 1080)
  assert.equal(alphaP3?.height, 1920)
  assert.equal(alphaP3?.alphaChannel, true)
  assert.equal(alphaP3?.displayP3Hint, true)
  assert.equal(alphaP3?.durationSeconds, 5)
  assert.equal(alphaP3?.hasAudio, false)

  const rotationLog = [
    '  Duration: 00:00:10.00, start: 0.000000, bitrate: 500 kb/s',
    '  Stream #0:0: Video: h264, yuv420p, 1920x1080, 30 fps',
    '    Metadata:',
    '      displaymatrix: rotation of -90.00 degrees'
  ].join('\n')
  const rotated = parseConvertProbe(rotationLog)
  assert.equal(rotated?.rotation, -90)
  assert.equal(rotated?.width, 1080)
  assert.equal(rotated?.height, 1920)

  const audioLog = [
    "Input #0, mp3, from 'a.mp3':",
    '  Duration: 00:03:20.00, start: 0.000000, bitrate: 320 kb/s',
    '  Stream #0:0: Audio: pcm_s16le, 48000 Hz, stereo, s16, 1536 kb/s'
  ].join('\n')
  const audio = parseConvertProbe(audioLog)
  assert.equal(audio?.durationSeconds, 200)
  assert.equal(audio?.hasAudio, true)
  assert.equal(audio?.channels, 2)
  assert.equal(audio?.sampleRate, 48000)
  assert.equal(audio?.bits, 16)
  assert.equal(audio?.width, null)
  assert.equal(audio?.height, null)

  assert.equal(parseConvertProbe('not an ffmpeg log'), null)
})
