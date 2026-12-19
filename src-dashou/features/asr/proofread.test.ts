import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Transcript, TranscriptLine } from './transcript.ts'
import {
  aiProofread,
  applyProofread,
  kProofreadBatchLines,
  parseProofread,
  proofreadMessages,
  proofreadRecord,
  validateProofreadFix,
  type ProofreadFix
} from './proofread.ts'

function lineOf(no: number, text: string, start = 0): TranscriptLine {
  const words = Array.from(text).map((char, index) => ({
    start: start + index * 0.25,
    end: start + (index + 1) * 0.25,
    text: char
  }))
  return { no, start, end: start + words.length * 0.25, text, punctuated: null, words }
}

function transcriptOf(...lines: TranscriptLine[]): Transcript {
  return { lines, duration: 10 }
}

test('校对消息：带上常用词、口播稿与编号字幕', () => {
  const messages = proofreadMessages([lineOf(1, '用店脑板剪视频')], {
    script: '  用电脑版剪视频  ',
    terms: ['电脑版', '轻剪']
  })
  assert.equal(messages.length, 2)
  assert.equal(messages[0]!.role, 'system')
  const user = messages[1]!.content
  assert.ok(user.includes('【常用词】\n电脑版、轻剪'))
  assert.ok(user.includes('【口播稿】\n用电脑版剪视频'))
  assert.ok(user.includes('【字幕】\n[1] 用店脑板剪视频'))
  const plain = proofreadMessages([lineOf(1, '你好')])[1]!.content
  assert.equal(plain.includes('【口播稿】'), false)
  assert.equal(plain.includes('【常用词】'), false)
})

test('解析校对结果：容忍前后解释，过滤不合格条目，格式错误抛错', () => {
  const parsed = parseProofread(
    '好的：{"fixes":[{"line":"2","from":" 店脑板 ","to":"电脑版 ","why":"同音"},{"line":3,"from":1,"to":"x"},"bad"]} 以上。'
  )
  assert.equal(parsed.length, 1)
  assert.deepEqual(parsed[0], { line: 2, from: '店脑板', to: '电脑版', why: '同音' })
  assert.throws(() => parseProofread('没有 JSON'))
  assert.throws(() => parseProofread('{不是 json}'))
  assert.throws(() => parseProofread('{"result":[]}'))
  assert.deepEqual(parseProofread('{"fixes":[]}'), [])
})

test('校对校验：拦截删字、纯标点、改数字、改字数与改写', () => {
  const line = lineOf(1, '我用店脑板写字，版本2很好')
  const base: ProofreadFix = { line: 1, from: '店脑板', to: '电脑版', why: '同音' }
  assert.equal(validateProofreadFix(base, null, ''), '没有这一句')
  assert.equal(validateProofreadFix({ ...base, from: '' }, line, ''), '不能删字或凭空加字')
  assert.ok(validateProofreadFix({ ...base, from: '不存在' }, line, '')!.includes('没有'))
  assert.equal(validateProofreadFix({ ...base, to: '店 脑 板' }, line, ''), '只改了标点或空格')
  assert.equal(validateProofreadFix({ line: 1, from: '2', to: '3', why: '' }, line, ''), '改了数字')
  assert.equal(validateProofreadFix({ ...base, to: '电脑' }, line, ''), '字数变了，像是改写')
  assert.equal(validateProofreadFix({ ...base, to: '电脑' }, line, '电脑'), null)
  assert.equal(validateProofreadFix(base, line, ''), null)
  assert.equal(
    validateProofreadFix({ line: 1, from: '店脑板写字', to: '电脑版做字', why: '' }, line, ''),
    null
  )
})

test('应用校对：通过的字替换且时间不动，没落在整字上的拒绝', () => {
  const transcript = transcriptOf(lineOf(1, '我用店脑板写字', 2))
  const outcome = applyProofread(transcript, [
    { line: 1, from: '店脑板', to: '电脑版', why: '同音' },
    { line: 1, from: '店脑', to: '电脑', why: '重复' },
    { line: 9, from: '店脑板', to: '电脑版', why: '越界' }
  ])
  assert.equal(outcome.applied.length, 1)
  assert.equal(outcome.rejected.length, 2)
  const applied = outcome.applied[0]!
  assert.equal(applied.line, 1)
  assert.equal(applied.time, 2.5)
  assert.equal(applied.before, '我用店脑板写字')
  assert.equal(applied.after, '我用电脑版写字')
  const line = outcome.transcript.lines[0]!
  assert.equal(line.text, '我用电脑版写字')
  assert.equal(line.words.map((w) => w.text).join(''), '我用电脑版写字')
  assert.equal(line.words[2]!.start, 2.5)
  assert.equal(line.words[4]!.start, 3)
  assert.equal(line.words[4]!.end, 3.25)
  assert.equal(transcript.lines[0]!.text, '我用店脑板写字')
})

test('批量校对：答错重问一次，两次都错跳过；进度回传', async () => {
  const transcript = transcriptOf(lineOf(1, '用店脑板剪视频'), lineOf(2, '今天天气不错', 3))
  let calls = 0
  const progress: [number, number][] = []
  const fixes = await aiProofread(
    transcript,
    async () => {
      calls += 1
      if (calls === 1) return '格式不对'
      return '{"fixes":[{"line":1,"from":"店脑板","to":"电脑版","why":"同音"}]}'
    },
    { onProgress: (done, total) => progress.push([done, total]) }
  )
  assert.equal(calls, 2)
  assert.equal(fixes.length, 1)
  assert.deepEqual(progress, [
    [0, 1],
    [1, 1]
  ])

  let badCalls = 0
  const none = await aiProofread(transcript, async () => {
    badCalls += 1
    return '不是 JSON'
  })
  assert.equal(badCalls, 2)
  assert.deepEqual(none, [])
})

test('批量校对：超过一批时分别调用，取消时抛出停止结论', async () => {
  const lines: TranscriptLine[] = []
  for (let i = 1; i <= kProofreadBatchLines + 1; i++) lines.push(lineOf(i, '一句话', i))
  const progress: [number, number][] = []
  let calls = 0
  await aiProofread(
    transcriptOf(...lines),
    async () => {
      calls += 1
      return '{"fixes":[]}'
    },
    { onProgress: (done, total) => progress.push([done, total]) }
  )
  assert.equal(calls, 2)
  assert.deepEqual(progress, [
    [0, 2],
    [1, 2],
    [2, 2]
  ])

  const controller = new AbortController()
  controller.abort()
  await assert.rejects(
    aiProofread(transcriptOf(lineOf(1, '你好')), async () => '{"fixes":[]}', {
      signal: controller.signal
    }),
    /已停止/
  )
})

test('校对记录：按来源分段并带时间，没有改动不出文件', () => {
  assert.equal(proofreadRecord({}), null)
  const record = proofreadRecord({
    wordFixes: [{ time: 2, from: '店脑板', to: '电脑版' }],
    scriptFixes: [{ time: 65, from: 'deep sike', to: 'DeepSeek' }],
    scriptName: '稿.txt',
    aiFixes: [{ time: 3661, from: '他', to: '它' }],
    aiModel: '智能校对'
  })
  assert.ok(record !== null)
  assert.ok(record.includes('按常用词纠正表改了 1 处：\n\n00:00:02  店脑板 → 电脑版'))
  assert.ok(record.includes('按口播稿《稿.txt》改了 1 处识别错字'))
  assert.ok(record.includes('按口播稿《稿.txt》改了 1 处识别错字（读音相同、或英文数字写法不同的地方；说的和稿子不一样的没有动）：\n\n00:01:05  deep sike → DeepSeek'))
  assert.ok(record.includes('AI 校对（智能校对）改了 1 处：\n\n01:01:01  他 → 它'))

  const unnamed = proofreadRecord({
    aiFixes: [{ time: 1, from: '他', to: '它' }],
    aiModel: null
  })
  assert.ok(unnamed !== null)
  assert.ok(unnamed.includes('AI 校对改了 1 处：\n\n00:00:01  他 → 它'))
  assert.equal(unnamed.includes('（智能校对）'), false)
})
