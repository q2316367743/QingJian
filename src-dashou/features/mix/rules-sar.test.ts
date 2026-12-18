import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseConvertProbe } from '../convert/probe.ts'
import { parseSplitProbe } from '../split/media.ts'
import {
  fitMontagePiece,
  montageResolution,
  type MontageClip,
  type MontagePiece
} from './rules.ts'

test('非方形像素素材：SAR 还原显示宽高并按显示比例排版', () => {
  const dvLog = [
    "Input #0, mpeg, from 'dv.mpg':",
    '  Duration: 00:00:12.00, start: 0.000000, bitrate: 4000 kb/s',
    '  Stream #0:0: Video: mpeg2video, yuv420p, 720x576 [SAR 64:45 DAR 16:9], 25 fps, 25 tbr',
    '  Stream #0:1: Audio: mp2, 48000 Hz, stereo, s16'
  ].join('\n')
  const dv = parseConvertProbe(dvLog)
  assert.ok(dv !== null)
  assert.equal(dv.width, 720)
  assert.equal(dv.height, 576)
  assert.ok(Math.abs(dv.sampleAspect - 64 / 45) < 1e-9)
  assert.equal(dv.displayWidth, 1024)
  assert.equal(dv.displayHeight, 576)

  const split = parseSplitProbe(dvLog)
  assert.ok(split !== null)
  assert.equal(split.width, 720)
  assert.equal(split.height, 576)
  assert.equal(split.displayWidth, 1024)
  assert.equal(split.displayHeight, 576)

  const rotatedLog = [
    '  Duration: 00:00:08.00, start: 0.000000, bitrate: 4000 kb/s',
    '  Stream #0:0: Video: mpeg2video, yuv420p, 720x576 [SAR 64:45 DAR 16:9], 25 fps',
    '    Metadata:',
    '      rotate          : 90'
  ].join('\n')
  const rotated = parseConvertProbe(rotatedLog)
  assert.equal(rotated?.width, 576)
  assert.equal(rotated?.height, 720)
  assert.equal(rotated?.displayWidth, 576)
  assert.equal(rotated?.displayHeight, 1024)

  const metadataLog = [
    '  Duration: 00:00:05.00, start: 0.000000, bitrate: 1000 kb/s',
    '  Stream #0:0: Video: h264, yuv420p, 720x576, 25 fps',
    '    Metadata:',
    '      sample_aspect_ratio : 16:15'
  ].join('\n')
  const metadataSar = parseConvertProbe(metadataLog)
  assert.equal(metadataSar?.displayWidth, 768)
  assert.equal(metadataSar?.displayHeight, 576)

  const dvClip: MontageClip = {
    path: '/m/dv.mpg',
    relativePath: 'dv.mpg',
    duration: 10,
    width: 1024,
    height: 576,
    hasAudio: true,
    startOffset: 0
  }
  const portraitClip: MontageClip = {
    path: '/m/portrait.mp4',
    relativePath: 'portrait.mp4',
    duration: 6,
    width: 1080,
    height: 1920,
    hasAudio: true,
    startOffset: 0
  }
  assert.deepEqual(montageResolution([dvClip, portraitClip]), [1024, 576])

  const dvPiece: MontagePiece = {
    input: '/m/dv.mpg',
    start: 0,
    duration: 3,
    width: 1024,
    height: 576
  }
  assert.equal(fitMontagePiece(0, dvPiece, 1024, 576, false), 'scale=1024:576')

  const portraitPiece: MontagePiece = {
    input: '/m/portrait.mp4',
    start: 0,
    duration: 3,
    width: 1080,
    height: 1920
  }
  assert.equal(
    fitMontagePiece(1, portraitPiece, 1024, 576, false),
    'scale=324:576,pad=1024:576:(ow-iw)/2:(oh-ih)/2:color=black'
  )
})
