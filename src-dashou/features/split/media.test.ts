import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { test } from 'node:test'
import type { SplitResult } from '../../contracts/split.ts'
import { listSplitVideos, parseSplitProbe, splitSecondsLabel } from './media.ts'
import { revealSplitPath, type SplitRevealRuntime } from './reveal.ts'

const FULL_LOG = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'a.mp4':
  Metadata:
    major_brand     : isom
  Duration: 00:00:10.50, start: 0.000000, bitrate: 1200 kb/s
  Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 1920x1080, 29.97 fps, 29.97 tbr, 30k tbn
    Metadata:
      DURATION        : 00:00:09.500000000
  Stream #0:1(und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s
`

test('探测解析：容器与画面时长、起点偏移、帧率与音轨', () => {
  const parsed = parseSplitProbe(FULL_LOG)
  assert.ok(parsed !== null)
  assert.equal(parsed.hasVideo, true)
  assert.equal(parsed.hasAudio, true)
  assert.equal(parsed.width, 1920)
  assert.equal(parsed.height, 1080)
  assert.equal(parsed.durationSeconds, 10.5)
  assert.equal(parsed.videoDurationSeconds, 9.5)
  assert.equal(parsed.startOffset, 0)
  assert.equal(parsed.frameRate, '29.97')
  assert.ok(Math.abs(parsed.fps - 29.97) < 1e-9)

  const offsetLog = `Input #0, mov, from 'b.mp4':
  Duration: 00:00:10.50, start: 0.000000, bitrate: 1200 kb/s
  Stream #0:0: Video: h264, yuv420p, 1280x720, 29.97 fps, start 0.500000
    Metadata:
      DURATION        : 00:00:09.000000000
  Stream #0:1: Audio: aac, 44100 Hz, mono
`
  const offset = parseSplitProbe(offsetLog)
  assert.ok(offset !== null)
  assert.equal(offset.startOffset, 0.5)
  assert.equal(offset.videoDurationSeconds, 9)
  assert.equal(offset.hasAudio, true)
  assert.equal(offset.width, 1280)
  assert.equal(offset.height, 720)

  const noFpsLog = `Input #0, mov, from 'c.mp4':
  Duration: 00:00:04.00, start: 0.000000, bitrate: 500 kb/s
  Stream #0:0: Video: h264, yuv420p, 640x360
`
  const noFps = parseSplitProbe(noFpsLog)
  assert.ok(noFps !== null)
  assert.equal(noFps.hasVideo, true)
  assert.equal(noFps.hasAudio, false)
  assert.equal(noFps.frameRate, '30')
  assert.equal(noFps.fps, 30)
  assert.equal(noFps.durationSeconds, 4)
  assert.equal(noFps.videoDurationSeconds, 0)

  const audioOnly = parseSplitProbe(`Input #0, mp3, from 'a.mp3':
  Duration: 00:00:03.00, start: 0.000000, bitrate: 64 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, mono, fltp, 64 kb/s
`)
  assert.ok(audioOnly !== null)
  assert.equal(audioOnly.hasVideo, false)
  assert.equal(audioOnly.hasAudio, true)
  assert.equal(audioOnly.frameRate, '30')
  assert.equal(audioOnly.width, 0)
  assert.equal(audioOnly.height, 0)
  assert.equal(parseSplitProbe('garbage'), null)
})

test('时长文案：不足 10 秒保留一位小数，其余取整', () => {
  assert.equal(splitSecondsLabel(4.24), '4.2 秒')
  assert.equal(splitSecondsLabel(9.4), '9.4 秒')
  assert.equal(splitSecondsLabel(10), '10 秒')
  assert.equal(splitSecondsLabel(12.6), '13 秒')
  assert.equal(splitSecondsLabel(0), '0.0 秒')
  assert.equal(splitSecondsLabel(-2), '0.0 秒')
  assert.equal(splitSecondsLabel(Number.NaN), '0.0 秒')
})

test('文件夹输入只取第一层视频并按文件名自然排序', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qj-split-list-'))
  writeFileSync(join(dir, 'b10.mp4'), 'x')
  writeFileSync(join(dir, 'a2.MOV'), 'x')
  writeFileSync(join(dir, 'a10.mp4'), 'x')
  writeFileSync(join(dir, '.hidden.mp4'), 'x')
  writeFileSync(join(dir, 'notes.txt'), 'x')
  mkdirSync(join(dir, 'sub'))
  writeFileSync(join(dir, 'sub', 'zz.mp4'), 'x')
  const videos = await listSplitVideos(dir, true)
  assert.deepEqual(videos.map((item) => basename(item)), ['a2.MOV', 'a10.mp4', 'b10.mp4'])
  assert.deepEqual(await listSplitVideos('/x/single.mp4', false), ['/x/single.mp4'])
  assert.deepEqual(await listSplitVideos(join(dir, 'not-a-dir'), true), [])
})

test('分割结果显示白名单：只允许成品片段或结果目录', async () => {
  const root = mkdtempSync(join(tmpdir(), 'qj-split-reveal-'))
  const outDir = join(root, 'out')
  mkdirSync(outDir)
  const clip = join(outDir, 'a_part1.mp4')
  const other = join(root, 'other.txt')
  writeFileSync(clip, 'x')
  writeFileSync(other, 'x')
  const result: SplitResult = {
    folder: outDir,
    folderName: 'out',
    clips: [
      {
        name: 'a_part1.mp4',
        output: clip,
        source: join(root, 'a.mp4'),
        start: 0,
        end: 1,
        speed: 1
      }
    ],
    errors: [],
    notes: [],
    cpuFallbackClips: 0,
    canceled: false
  }
  const seen: string[] = []
  const runtime: SplitRevealRuntime = {
    opener: {
      revealItemInDir: async (path: string) => {
        seen.push(path)
      }
    }
  }
  await revealSplitPath(runtime, result, clip)
  await revealSplitPath(runtime, result, outDir)
  assert.deepEqual(seen, [resolve(clip), resolve(outDir)])
  await assert.rejects(revealSplitPath(runtime, result, other), /找不到要显示的文件/)
  await assert.rejects(revealSplitPath(runtime, result, root), /找不到要显示的文件/)
  await assert.rejects(revealSplitPath(runtime, result, ''), /找不到要显示的文件/)
  await assert.rejects(revealSplitPath(runtime, null, clip), /没有可以显示的结果/)
  await assert.rejects(revealSplitPath(runtime, { ...result, canceled: true }, clip), /没有可以显示的结果/)

  const missing = join(outDir, 'gone.mp4')
  const missingResult: SplitResult = {
    ...result,
    clips: [{ ...result.clips[0]!, name: 'gone.mp4', output: missing }]
  }
  await assert.rejects(revealSplitPath(runtime, missingResult, missing), /找不到相关文件/)
})
