import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  REVIEW_WORD_EXCEPTIONS,
  REVIEW_WORD_KINDS,
  REVIEW_WORD_LABELS,
  REVIEW_WORDS,
  findReviewWords,
  plainReviewText
} from './rules.ts'

test('敏感词分类与词表：五类词表顺序、标签与归一化文本', () => {
  assert.deepEqual(REVIEW_WORD_KINDS, ['extreme', 'promise', 'traffic', 'swear', 'bait'])
  assert.deepEqual(REVIEW_WORD_LABELS, {
    extreme: '极限用语',
    promise: '效果承诺',
    traffic: '引流',
    swear: '粗口',
    bait: '诱导互动'
  })
  for (const kind of REVIEW_WORD_KINDS) {
    assert.ok(REVIEW_WORDS[kind].length > 0)
  }
  assert.equal(REVIEW_WORD_EXCEPTIONS.includes('第一步'), true)
  assert.equal(REVIEW_WORD_EXCEPTIONS.includes('微信公众号'), true)
  assert.equal(plainReviewText(' A B\tC\n'), 'abc')
  assert.equal(plainReviewText('最 好'), '最好')
})

test('极限用语与例外词：第一步 / 微信公众号 / 绝对值不报，正常说法命中', () => {
  assert.deepEqual(findReviewWords([[0, '这是第一步，最好的产品']]), [
    {
      at: 0,
      word: '最好',
      kind: 'extreme',
      sentence: '这是第一步，最好的产品'
    }
  ])
  for (const sentence of [
    '第一步先打开软件',
    '微信公众号关注一下',
    '这只是绝对值的变化',
    '史上第一好用的办法',
    '最好是这样处理的',
    '最好别这样做',
    '这是其中之一',
    '唯一的区别是颜色'
  ]) {
    assert.deepEqual(findReviewWords([[0, sentence]]), [], sentence)
  }
  assert.equal(findReviewWords([[0, '这是第一']])[0]?.word, '第一')
  assert.equal(findReviewWords([[0, '他是唯一的']])[0]?.word, '唯一')
  assert.equal(findReviewWords([[0, '绝对没问题']])[0]?.word, '绝对')
  assert.equal(findReviewWords([[0, '这个说法很正常']])[0], undefined)
  assert.equal(findReviewWords([[0, '最便宜的价格']])[0]?.kind, 'extreme')
  assert.equal(findReviewWords([[0, '销量冠军']])[0]?.word, '销量冠军')
})

test('效果承诺正则：涨 / 提高 / 提升 / 增长 / 增加 / 翻加数字与百分比或倍', () => {
  const wordOf = (sentence: string): string | undefined =>
    findReviewWords([[0, sentence]]).find((hit) => hit.kind === 'promise')?.word
  assert.equal(wordOf('提高50%'), '提高50%')
  assert.equal(wordOf('提高了 50%'), '提高了 50%')
  assert.equal(wordOf('转化率提升了 30.5% 以上'), '提升了 30.5% 以上')
  assert.equal(wordOf('涨3倍'), '涨3倍')
  assert.equal(wordOf('涨了2倍以上'), '涨了2倍以上')
  assert.equal(wordOf('增长10%'), '增长10%')
  assert.equal(wordOf('增加3.5倍'), '增加3.5倍')
  assert.equal(wordOf('翻了2倍'), '翻了2倍')
  assert.equal(wordOf('稳赚不赔'), '稳赚')
  for (const sentence of ['提高了很多', '涨了', '提升30', '提高50多%，大概', '增加两倍']) {
    assert.equal(wordOf(sentence), undefined, sentence)
  }
})

test('同句同种只报一次且取最先出现的词，不同种类按出现顺序报，保留原句大小写与空格', () => {
  const sameKind = findReviewWords([[0, '最好的、最强的、最火的']])
  assert.equal(sameKind.length, 1)
  assert.equal(sameKind[0]?.word, '最好')
  assert.equal(sameKind[0]?.kind, 'extreme')

  const trafficDedupe = findReviewWords([[0, '微信加V']])
  assert.deepEqual(trafficDedupe, [
    { at: 0, word: '微信', kind: 'traffic', sentence: '微信加V' }
  ])

  const spaced = findReviewWords([[0, '请 加 V 了解']])
  assert.deepEqual(spaced, [
    { at: 0, word: '加 V', kind: 'traffic', sentence: '请 加 V 了解' }
  ])

  const percent = findReviewWords([[0, '保底 100 %']])
  assert.equal(percent[0]?.word, '100 %')
  assert.equal(percent[0]?.kind, 'extreme')

  const ordered = findReviewWords([[0, '最好加V']])
  assert.deepEqual(
    ordered.map((hit) => [hit.kind, hit.word]),
    [
      ['extreme', '最好'],
      ['traffic', '加V']
    ]
  )

  const caseKept = findReviewWords([[0, 'TMD VX']])
  assert.deepEqual(
    caseKept.map((hit) => [hit.kind, hit.word]),
    [
      ['swear', 'TMD'],
      ['traffic', 'VX']
    ]
  )

  const trimmed = findReviewWords([[0, '  最好  ']])
  assert.equal(trimmed[0]?.word, '最好')
  assert.equal(trimmed[0]?.sentence, '最好')

  const bait = findReviewWords([[0, '想要的扣1']])
  assert.equal(bait[0]?.kind, 'bait')
  assert.equal(bait[0]?.word, '扣1')
})

test('不算的词：忽略词归一化匹配，只屏蔽对应说法，其他照报；多句带时间', () => {
  assert.deepEqual(findReviewWords([[0, '最好的产品']], { ignored: ['最好'] }), [])
  assert.deepEqual(findReviewWords([[0, '请加V联系']], { ignored: ['加 V'] }), [])
  assert.deepEqual(findReviewWords([[0, '最好的产品']], { ignored: [' 最 好 '] }), [])
  assert.deepEqual(
    findReviewWords([[0, '最好加V']], { ignored: ['最好'] }).map((hit) => [hit.kind, hit.word]),
    [['traffic', '加V']]
  )

  const multi = findReviewWords([
    [0, '你好'],
    [4.2, '这款产品最好'],
    [9.5, '想买的扣个1']
  ])
  assert.deepEqual(
    multi.map((hit) => [hit.at, hit.kind, hit.word]),
    [
      [4.2, 'extreme', '最好'],
      [9.5, 'bait', '扣个1']
    ]
  )
  assert.deepEqual(findReviewWords([]), [])
  assert.deepEqual(findReviewWords([[0, '今天天气不错']]), [])
})
