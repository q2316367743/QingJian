import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AsrWord, displayWidth } from './word.ts'
import { formatChineseNumbers } from './numberFormat.ts'
import { applyCorrections, parseWordTable } from './wordTable.ts'
import { splitAsrLines, lineWidth } from './splitLines.ts'
import {
  asrSegmentsFromFile,
  subtitleLinesFromTranscript,
  transcriptFromAsr
} from './transcript.ts'
import {
  buildSrt,
  buildTxt,
  isSubtitleScriptFile,
  isSubtitleSource,
  srtTimestamp,
  subtitleExportFolderName,
  subtitleTitleFileName
} from './subtitle.ts'

function wordsOf(text: string): AsrWord[] {
  return Array.from(text).map((char, index) => new AsrWord(char, index, index + 1))
}

test('SRT 时间戳与导出文本：时分秒毫秒补零，异常值归零', () => {
  assert.equal(srtTimestamp(0), '00:00:00,000')
  assert.equal(srtTimestamp(65.5), '00:01:05,500')
  assert.equal(srtTimestamp(3661.001), '01:01:01,001')
  assert.equal(srtTimestamp(-5), '00:00:00,000')
  assert.equal(srtTimestamp(Number.NaN), '00:00:00,000')
  const lines = [
    { start: 0, end: 1.2, text: '第一句' },
    { start: 1.5, end: 3, text: '第二句' }
  ]
  assert.equal(
    buildSrt(lines),
    '1\n00:00:00,000 --> 00:00:01,200\n第一句\n\n2\n00:00:01,500 --> 00:00:03,000\n第二句\n\n'
  )
  assert.equal(buildTxt(lines), '第一句\n第二句')
})

test('导出目录与标题：按时间命名、清理非法字符、避开保留名', () => {
  assert.equal(
    subtitleExportFolderName(new Date(2026, 10, 29, 18, 30, 5)),
    '非丨已提取_20261129_183005'
  )
  assert.equal(subtitleTitleFileName('a/b:c*?'), 'a_b_c__')
  assert.equal(subtitleTitleFileName('  demo...  '), 'demo')
  assert.equal(subtitleTitleFileName(''), 'video')
  assert.equal(subtitleTitleFileName('CON'), 'CON_')
  assert.equal(subtitleTitleFileName('a\u0001b'), 'ab')
  assert.equal(subtitleTitleFileName('长'.repeat(120)).length, 100)
})

test('来源与口播稿格式：音视频可识别，txt/md/srt 可导入', () => {
  assert.equal(isSubtitleSource('/tmp/a.mp4'), true)
  assert.equal(isSubtitleSource('/tmp/a.MP3'), true)
  assert.equal(isSubtitleSource('/tmp/a.txt'), false)
  assert.equal(isSubtitleScriptFile('/tmp/稿.TXT'), true)
  assert.equal(isSubtitleScriptFile('/tmp/稿.md'), true)
  assert.equal(isSubtitleScriptFile('/tmp/稿.srt'), true)
  assert.equal(isSubtitleScriptFile('/tmp/稿.mp4'), false)
})

test('显示宽度：汉字 1，英文数字空白 0.5', () => {
  assert.equal(displayWidth('中文'), 2)
  assert.equal(displayWidth('ab 1'), 2)
  assert.equal(displayWidth(''), 0)
})

test('汉字数字：明确数量转阿拉伯数字，约数与成语保留', () => {
  assert.equal(formatChineseNumbers(wordsOf('三百二十五个')).map((w) => w.text).join(''), '325个')
  assert.equal(formatChineseNumbers(wordsOf('十秒钟')).map((w) => w.text).join(''), '10秒钟')
  assert.equal(formatChineseNumbers(wordsOf('三四个人')).map((w) => w.text).join(''), '三四个人')
  assert.equal(formatChineseNumbers(wordsOf('第十名')).map((w) => w.text).join(''), '第10名')
  assert.equal(formatChineseNumbers(wordsOf('第一名')).map((w) => w.text).join(''), '第一名')
  assert.equal(formatChineseNumbers(wordsOf('百分之五十')).map((w) => w.text).join(''), '50%')
})

test('常用词表：解析多条错法与常说的词，并在整词上替换、平分时间', () => {
  const table = parseWordTable('店脑板=电脑版\n轻简、轻剑=轻剪\nA I=AI\nDeepSeek\n# 注释')
  assert.equal(table.corrections['店脑板'], '电脑版')
  assert.equal(table.corrections['轻简'], '轻剪')
  assert.equal(table.corrections['轻剑'], '轻剪')
  assert.equal(table.corrections['A I'], 'AI')
  assert.deepEqual(table.terms, ['电脑版', '轻剪', 'AI', 'DeepSeek'])
  const asr = wordsOf('店脑板')
  asr.forEach((word, index) => {
    word.start = index * 0.3
    word.end = (index + 1) * 0.3
  })
  const corrected = applyCorrections(asr, table.corrections)
  assert.equal(corrected.words.map((w) => w.text).join(''), '电脑版')
  assert.equal(corrected.fixes.length, 1)
  assert.equal(corrected.fixes[0]!.from, '店脑板')
  assert.equal(corrected.fixes[0]!.to, '电脑版')
  assert.ok(Math.abs(corrected.words[0]!.start) < 1e-9)
  assert.ok(Math.abs(corrected.words[0]!.end - 0.3) < 1e-9)
})

test('断句：长停顿分成两行，空输入返回空', () => {
  assert.deepEqual(splitAsrLines([]), [])
  const words = wordsOf('你好世界')
  words[1]!.breakAfter = 2
  const lines = splitAsrLines(words)
  assert.equal(lines.length, 2)
  assert.equal(lines.map((line) => line.map((w) => w.text).join('')).join('|'), '你好|世界')
})

test('断句长度约束：默认目标 10 / 上限 14 / 最小 4', () => {
  const plain = splitAsrLines(wordsOf('甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥'))
  const widths = plain.map((line) => lineWidth(line))
  assert.deepEqual(widths, [10, 12])
  assert.ok(widths.every((value) => value >= 4 && value <= 14))

  const broken = wordsOf('甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥')
  broken[3]!.breakAfter = 2
  const shortClause = splitAsrLines(broken).map((line) => lineWidth(line))
  assert.ok(shortClause.every((value) => value >= 4 && value <= 14))
})

test('断句：避开禁用行首字与禁用行尾字', () => {
  const noLineStart = '的地得了着过们吗呢吧啊呀嘛啦呗么儿个些'
  const noLineEnd = '在把被对给和跟与从向往让比用得很最更太第每这那一两几哪'
  const cases = [
    splitAsrLines(wordsOf('甲乙丙丁戊己庚辛的壬癸子丑寅卯辰巳')),
    splitAsrLines(wordsOf('甲乙丙丁戊己庚在辛壬癸子丑寅卯辰巳'))
  ]
  for (const lines of cases) {
    assert.ok(lines.length > 1)
    for (const line of lines) {
      assert.equal(noLineStart.includes(line[0]!.text), false)
      assert.equal(noLineEnd.includes(line[line.length - 1]!.text), false)
    }
  }
})

test('识别结果转逐字稿与字幕：标点回挂、行尾标点不进正文、显示到下一句', () => {
  const segments = asrSegmentsFromFile([
    {
      text: '你好。',
      words: [
        { start: 0, end: 0.4, text: '你' },
        { start: 0.4, end: 0.8, text: '好' }
      ]
    }
  ])
  assert.equal(segments.length, 1)
  const transcript = transcriptFromAsr(segments, { duration: 5 })
  assert.equal(transcript.lines.length, 1)
  assert.equal(transcript.lines[0]!.text, '你好')
  assert.equal(transcript.lines[0]!.punctuated, '你好。')
  assert.equal(transcript.lines[0]!.start, 0)
  assert.equal(transcript.lines[0]!.end, 0.8)

  const two = {
    duration: 5,
    lines: [
      { no: 1, start: 0, end: 1, text: '第一句', punctuated: null, words: [] },
      { no: 2, start: 1.5, end: 2, text: '第二句', punctuated: null, words: [] }
    ]
  }
  const subtitles = subtitleLinesFromTranscript(two)
  assert.equal(subtitles.length, 2)
  assert.equal(subtitles[0]!.end, 1.5)
  assert.equal(subtitles[1]!.end, 2.3)
})
