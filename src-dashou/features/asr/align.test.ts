import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AsrWord } from './word.ts'
import {
  alignScript,
  cleanScript,
  kScriptMinCoverage,
  retimeWords,
  scriptWordsOf
} from './align.ts'

function wordsOf(text: string, interval = 0.25): AsrWord[] {
  return Array.from(text).map(
    (char, index) => new AsrWord(char, index * interval, (index + 1) * interval)
  )
}

test('口播稿清理：去掉 Markdown、SRT 序号与时间、画面说明', () => {
  const raw = [
    '# 标题',
    '1',
    '00:00:00,000 --> 00:00:01,000',
    '**今天** 我们 [看这里](https://example.com)',
    '【镜头】（画面：展示产品）',
    '> 结尾'
  ].join('\n')
  assert.equal(cleanScript(raw), '标题\n今天 我们 看这里\n结尾')
})

test('对稿改错：同音错字按稿子改，时间留在原片位置', () => {
  const input = wordsOf('我们今天去店脑板买好东西')
  const aligned = alignScript(input, '我们今天去电脑版买好东西')
  assert.equal(
    aligned.words.map((w) => w.text).join(''),
    '我们今天去电脑版买好东西'
  )
  assert.ok(aligned.fixes.length >= 2)
  assert.ok(aligned.fixes.some((fix) => fix.from === '店' && fix.to === '电'))
  assert.ok(aligned.fixes.some((fix) => fix.from === '板' && fix.to === '版'))
  const original = input[5]!
  const fixed = aligned.words[5]!
  assert.equal(fixed.start, original.start)
  assert.equal(fixed.end, original.end)
})

test('对稿不改：读音不同不按稿子改，稿子对不上时整句不动', () => {
  const input = wordsOf('我们今天去书店买东西')
  const aligned = alignScript(input, '我们今天去书店写文章')
  assert.equal(aligned.words.map((w) => w.text).join(''), '我们今天去书店买东西')
  assert.equal(aligned.fixes.length, 0)

  const short = wordsOf('你好')
  const mismatch = alignScript(short, '完全无关的内容')
  assert.equal(mismatch.words, short)
  assert.equal(mismatch.fixes.length, 0)
  assert.ok(mismatch.coverage < kScriptMinCoverage)
})

test('对稿改错：英文写法不同且读音相近时按稿子改', () => {
  const words: AsrWord[] = []
  let time = 0
  const add = (text: string): void => {
    const duration = 0.25
    words.push(new AsrWord(text, time, time + duration))
    time += duration
  }
  for (const char of '我用') add(char)
  add('deep')
  add('sike')
  for (const char of '做字幕很方便') add(char)
  const aligned = alignScript(words, '我用DeepSeek做字幕很方便')
  assert.equal(
    aligned.words.map((w) => w.text).join(''),
    '我用DeepSeek做字幕很方便'
  )
  assert.equal(aligned.fixes.length, 1)
  assert.equal(aligned.fixes[0]!.from, 'deep sike')
  assert.equal(aligned.fixes[0]!.to, 'DeepSeek')
})

test('重排时间：几个词按字数分到原来的时间段，末尾标点沿用识别结果', () => {
  const asr = wordsOf('嗯', 0.25)
  asr[0]!.start = 1
  asr[0]!.end = 2
  asr[0]!.punct = '。'
  asr[0]!.breakAfter = 2
  const out = retimeWords(scriptWordsOf('电脑版'), asr)
  assert.equal(out.map((w) => w.text).join(''), '电脑版')
  assert.ok(Math.abs(out[0]!.start - 1) < 1e-9)
  assert.ok(Math.abs(out[out.length - 1]!.end - 2) < 1e-9)
  assert.equal(out[out.length - 1]!.punct, '。')
  assert.equal(out[out.length - 1]!.breakAfter, 2)
})
