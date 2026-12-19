import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { collectSubtitlePaths } from '../../pick.ts'
import { AUDIO_FILE_EXTENSIONS, isAudioFileName } from '../../contracts/media.ts'
import { AUDIO_EXTENSIONS } from '../sound/rules.ts'
import { isSubtitleSource } from '../asr/subtitle.ts'
import { readSubtitleScriptFile } from './script.ts'

test('口播稿读取：严格按 UTF-8 解码，非 UTF-8 与空稿给出结论', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-subtitle-script-'))
  try {
    const valid = join(root, 'ok.srt')
    await writeFile(valid, '1\n00:00:00,000 --> 00:00:01,000\n今天天气不错\n', 'utf8')
    const script = await readSubtitleScriptFile(valid)
    assert.equal(script.name, 'ok.srt')
    assert.equal(script.text, '今天天气不错')

    const gbk = join(root, 'gbk.txt')
    await writeFile(gbk, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))
    await assert.rejects(
      readSubtitleScriptFile(gbk),
      (error: unknown) =>
        error instanceof Error &&
        error.message === '读不出这份文字稿，请换一份再试。' &&
        error.cause !== undefined
    )

    const empty = join(root, 'empty.txt')
    await writeFile(empty, '   \n', 'utf8')
    await assert.rejects(readSubtitleScriptFile(empty), /这个文件里没有文字/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('字幕来源收集：音视频作为识别源，口播稿单独收，其余与文件夹跳过', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-subtitle-pick-'))
  try {
    const video = join(root, 'a.mp4')
    const audio = join(root, 'b.WMA')
    const script = join(root, '稿.txt')
    const pdf = join(root, 'c.pdf')
    const folder = join(root, 'dir')
    await mkdir(folder)
    await writeFile(video, '')
    await writeFile(audio, '')
    await writeFile(script, '今天天气不错')
    await writeFile(pdf, '')
    const collected = await collectSubtitlePaths([video, audio, script, pdf, folder, join(root, 'missing.mp4')])
    assert.deepEqual(collected.sources, [resolve(video), resolve(audio)])
    assert.deepEqual(collected.scripts, [resolve(script)])
    assert.equal(collected.skipped, 3)
    assert.equal(isSubtitleSource(audio), true)
    assert.equal(isSubtitleSource(script), false)
    assert.equal(isSubtitleSource(pdf), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('音频扩展名：窗口判断与后台密音同一集合', () => {
  assert.deepEqual([...AUDIO_EXTENSIONS].sort(), [...AUDIO_FILE_EXTENSIONS].sort())
  assert.equal(isAudioFileName('a.wma'), true)
  assert.equal(isAudioFileName('a.AIFF'), true)
  assert.equal(isAudioFileName('a.caf'), true)
  assert.equal(isAudioFileName('a.oga'), true)
  assert.equal(isAudioFileName('a.mp4'), false)
  assert.equal(isAudioFileName('无扩展名'), false)
})
