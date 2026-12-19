import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ReviewIssue, ReviewKind } from '../../contracts/review.ts'
import {
  REVIEW_EDGE_SECONDS,
  REVIEW_EARLY_PAUSE,
  REVIEW_EARLY_WINDOW,
  REVIEW_LOUDNESS,
  REVIEW_PAD,
  REVIEW_PEAK,
  REVIEW_PEAK_RISK,
  REVIEW_QUIET,
  REVIEW_LOUD,
  REVIEW_UNEVEN,
  emptyReviewSignals,
  joinReviewSpans,
  mergeReviewSignals,
  parseReviewPicture,
  parseReviewSound,
  reviewCounts,
  reviewIssues,
  reviewPictureArgs,
  reviewSoundArgs,
  type ReviewMedia,
  type ReviewSignals
} from './rules.ts'


const baseMedia: ReviewMedia = {
  duration: 30,
  hasVideo: true,
  hasAudio: true,
  width: 1920,
  height: 1080,
  fps: 30,
  videoBitRate: 5_000_000,
  videoCodec: 'h264',
  colorTransfer: null,
  tags: {}
}

function signals(overrides: Partial<ReviewSignals> = {}): ReviewSignals {
  return { ...emptyReviewSignals(), loudness: -16, range: 5, truePeak: -2, ...overrides }
}

function kinds(issues: readonly ReviewIssue[]): ReviewKind[] {
  return issues.map((issue) => issue.kind)
}

function issueOf(issues: readonly ReviewIssue[], kind: ReviewKind): ReviewIssue {
  const found = issues.find((issue) => issue.kind === kind)
  assert.ok(found, `没有找到 ${kind}`)
  return found
}

function near(actual: number | null | undefined, expected: number): void {
  assert.ok(actual !== null && actual !== undefined && Math.abs(actual - expected) < 1e-9)
}

test('声音日志解析：静音开闭对的合并、未闭合补到时长、Summary 数值与特殊值', () => {
  const log = [
    '[silencedetect @ 0x1] silence_start: 0.8',
    '[silencedetect @ 0x1] silence_end: 1.7 | silence_duration: 0.9',
    '[silencedetect @ 0x1] silence_start: 1.74',
    '[silencedetect @ 0x1] silence_end: 2.2 | silence_duration: 0.46',
    '[silencedetect @ 0x1] silence_start: 3.25',
    'I: -33.0 LUFS',
    '[Parsed_ebur128_0 @ 0x2] Summary:',
    '',
    '  Integrated loudness:',
    '    I:         -16.2 LUFS',
    '    Threshold: -26.3 LUFS',
    '',
    '  Loudness range:',
    '    LRA:         5.4 LU',
    '    Threshold: -36.1 LUFS',
    '',
    '  True peak:',
    '    Peak:       -1.5 dBFS'
  ].join('\n')
  const parsed = parseReviewSound(log, { duration: 10 })
  assert.equal(parsed.loudness, -16.2)
  assert.equal(parsed.range, 5.4)
  assert.equal(parsed.truePeak, -1.5)
  assert.deepEqual(parsed.silences, [
    [0.8, 2.2],
    [3.25, 10]
  ])
  assert.deepEqual(parsed.blacks, [])
  assert.deepEqual(parsed.freezes, [])

  // 未闭合静音在时长内补满，超出检查长度则不补。
  const open = parseReviewSound('silence_start: 6.5\n', { duration: 10 })
  assert.deepEqual(open.silences, [[6.5, 10]])
  assert.deepEqual(parseReviewSound('silence_start: 6.5\n', { duration: 5 }).silences, [])
  // 静音开始段不以 0 开头时夹到 0；没有开始标记的结束行被忽略。
  assert.deepEqual(
    parseReviewSound('silence_start: -1\nsilence_end: 0.5\nsilence_end: 2\n', { duration: 10 }).silences,
    [[0, 0.5]]
  )

  // 全静音的 -70 与 -inf / inf 都当没有值；长静音间隔不小于 0.05 不合并。
  const silent = parseReviewSound(
    [
      '[Parsed_ebur128_0 @ 0x2] Summary:',
      '    I:         -70.0 LUFS',
      '    LRA:         0.0 LU',
      '    Peak:       -inf dBFS'
    ].join('\n'),
    { duration: 10 }
  )
  assert.equal(silent.loudness, null)
  assert.equal(silent.range, 0)
  assert.equal(silent.truePeak, null)

  const gap = parseReviewSound(
    'silence_start: 1\nsilence_end: 2\nsilence_start: 2.06\nsilence_end: 3\n',
    { duration: 10 }
  )
  assert.deepEqual(gap.silences, [
    [1, 2],
    [2.06, 3]
  ])
  assert.equal(
    parseReviewSound('Summary:\n    Peak:       inf dBFS\n', { duration: 10 }).truePeak,
    null
  )
})

test('画面日志解析：黑屏与静帧段、结尾分析偏移、未闭合静帧补到段尾与合并', () => {
  const log = [
    '[blackdetect @ 0x1] black_start:0.5 black_end:1.2 black_duration:0.7',
    '[blackdetect @ 0x1] black_start:1.22 black_end:1.5 black_duration:0.28',
    '[freezedetect @ 0x2] freeze_start: 2.0',
    '[freezedetect @ 0x2] freeze_end: 3.250',
    '[freezedetect @ 0x2] freeze_start: 4.5',
    '[freezedetect @ 0x2] freeze_end: 4.6'
  ].join('\n')
  const head = parseReviewPicture(log, { end: 12 })
  assert.deepEqual(head.blacks, [[0.5, 1.5]])
  assert.deepEqual(head.freezes, [
    [2, 3.25],
    [4.5, 4.6]
  ])

  // 结尾段的时间加上偏移，未闭合的静帧补到这一段结束（不超过 end 时不补）。
  const tail = parseReviewPicture('freeze_start: 1.25\nblack_start:0.2 black_end:0.4\n', {
    offset: 10,
    end: 22
  })
  assert.deepEqual(tail.freezes, [[11.25, 22]])
  assert.deepEqual(tail.blacks, [[10.2, 10.4]])
  assert.deepEqual(parseReviewPicture('freeze_start: 5\n', { offset: 10, end: 14 }).freezes, [])
})

test('片段合并与检查参数：排序、间隔小于 0.05 合并、丢弃空段', () => {
  assert.deepEqual(
    joinReviewSpans([
      [5, 6],
      [1, 1],
      [0.8, 1.7],
      [1.74, 2.2],
      [2.2, 2.2],
      [3, 4]
    ]),
    [
      [0.8, 2.2],
      [3, 4],
      [5, 6]
    ]
  )
  assert.deepEqual(
    joinReviewSpans([
      [2.06, 3],
      [1, 2]
    ]),
    [
      [1, 2],
      [2.06, 3]
    ]
  )

  assert.equal(REVIEW_EDGE_SECONDS, 12)
  assert.deepEqual(reviewSoundArgs('/a.mp4'), [
    '-hide_banner',
    '-nostats',
    '-i',
    '/a.mp4',
    '-map',
    '0:a:0',
    '-af',
    'ebur128=peak=true:framelog=quiet,silencedetect=n=-45dB:d=0.4',
    '-f',
    'null',
    '-'
  ])
  const headArgs = reviewPictureArgs('/a.mp4')
  assert.equal(headArgs.includes('-ss'), false)
  assert.deepEqual(headArgs.slice(headArgs.indexOf('-t'), headArgs.indexOf('-t') + 2), [
    '-t',
    '12.000'
  ])
  assert.equal(headArgs[headArgs.indexOf('-vf') + 1], 'scale=240:-2,blackdetect=d=0.2:pix_th=0.10,freezedetect=n=0.003:d=1')
  const tailArgs = reviewPictureArgs('/a.mp4', { from: 8.5, seconds: 5 })
  assert.deepEqual(tailArgs.slice(tailArgs.indexOf('-ss'), tailArgs.indexOf('-ss') + 4), [
    '-ss',
    '8.500',
    '-t',
    '5.000'
  ])

  const merged = mergeReviewSignals(
    { ...emptyReviewSignals(), loudness: -16, silences: [[0, 1]] },
    { ...emptyReviewSignals(), loudness: -12, range: 4, truePeak: -1, blacks: [[2, 3]] }
  )
  assert.equal(merged.loudness, -16)
  assert.equal(merged.range, 4)
  assert.equal(merged.truePeak, -1)
  assert.deepEqual(merged.silences, [[0, 1]])
  assert.deepEqual(merged.blacks, [[2, 3]])
})

test('声音问题：太响 / 偏小给增益，峰值、忽大忽小互斥，没声音与没查成', () => {
  const pool = [REVIEW_LOUDNESS, REVIEW_PEAK, REVIEW_QUIET, REVIEW_LOUD, REVIEW_PEAK_RISK, REVIEW_UNEVEN, REVIEW_EARLY_WINDOW, REVIEW_EARLY_PAUSE, REVIEW_PAD]
  assert.equal(pool.length, 9)
  const clean = reviewIssues(baseMedia, { sound: signals() })
  assert.deepEqual(kinds(clean), ['landscape'])
  assert.deepEqual(reviewCounts(clean), { fixCount: 0, lookCount: 0, clean: true })

  const loud = issueOf(reviewIssues(baseMedia, { sound: signals({ loudness: -9.5 }) }), 'loud')
  assert.equal(loud.level, 'fix')
  assert.equal(loud.title, '声音太响')
  assert.equal(loud.action, '调到正常音量')
  near(loud.gain, -6.5)

  const quiet = issueOf(reviewIssues(baseMedia, { sound: signals({ loudness: -20.2 }) }), 'quiet')
  assert.equal(quiet.title, '声音偏小')
  near(quiet.gain, 4.2)

  const peak = issueOf(
    reviewIssues(baseMedia, { sound: signals({ loudness: -16, truePeak: -0.4 }) }),
    'peak'
  )
  assert.equal(peak.action, '压住最响的地方，别的不动')
  assert.equal(
    kinds(reviewIssues(baseMedia, { sound: signals({ loudness: -16, truePeak: -0.5 }) })).includes('peak'),
    false
  )

  // 忽大忽小优先，声音太响不再单独报；LRA 恰好 15 时照常判太响。
  const uneven = reviewIssues(baseMedia, { sound: signals({ loudness: -9.5, range: 16 }) })
  assert.equal(kinds(uneven).includes('uneven'), true)
  assert.equal(kinds(uneven).includes('loud'), false)
  const atRange = reviewIssues(baseMedia, { sound: signals({ loudness: -9.5, range: 15 }) })
  assert.equal(kinds(atRange).includes('uneven'), false)
  assert.equal(kinds(atRange).includes('loud'), true)
  // 响度落在 [-19, -11] 内不判。
  assert.equal(kinds(reviewIssues(baseMedia, { sound: signals({ loudness: -11 }) })).includes('loud'), false)
  assert.equal(kinds(reviewIssues(baseMedia, { sound: signals({ loudness: -19 }) })).includes('quiet'), false)

  const silentTrack = issueOf(
    reviewIssues(baseMedia, { sound: signals({ loudness: null }) }),
    'noSound'
  )
  assert.equal(silentTrack.level, 'look')
  assert.equal(silentTrack.title, '没有声音')
  assert.equal(silentTrack.detail, '整条都没声音，看看是不是忘了开麦')

  const noAudio = { ...baseMedia, hasAudio: false }
  const noTrack = issueOf(reviewIssues(noAudio), 'noSound')
  assert.equal(noTrack.detail, '文件里没有声音，看看是不是导出时漏了')

  // 声音没查成时不拿空数据当“没问题”或“没有声音”。
  const unchecked = reviewIssues(baseMedia, {
    sound: emptyReviewSignals(),
    soundChecked: false
  })
  assert.equal(kinds(unchecked).includes('noSound'), false)
})

test('开头与停顿：黑屏 / 定格 / 静音从 0 起且互相吸收，长停顿剪中间', () => {
  const empty = emptyReviewSignals()

  // 结尾截断边界：到 d-1 的黑屏不判开头；短于 0.2 秒、离 0 超过 0.1 秒也不判。
  const headBlack = reviewIssues(baseMedia, {
    sound: signals(),
    head: { ...empty, blacks: [[0, 0.5]] }
  })
  const black = issueOf(headBlack, 'headBlack')
  assert.equal(black.title, '开头 0.5 秒黑屏')
  assert.deepEqual(black.cut, [0, 0.5])
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, duration: 10 }, {
      sound: signals(),
      head: { ...empty, blacks: [[0, 9]] }
    })).includes('headBlack'),
    false
  )
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals(),
      head: { ...empty, blacks: [[0, 0.1]] }
    })).includes('headBlack'),
    false
  )
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals(),
      head: { ...empty, blacks: [[0.15, 0.5]] }
    })).includes('headBlack'),
    false
  )

  // 定格与黑屏同时命中时只报黑屏；定格剪到结束前 0.05 秒。
  const freezeOnly = reviewIssues(baseMedia, {
    sound: signals(),
    head: { ...empty, freezes: [[0, 2]] }
  })
  const freeze = issueOf(freezeOnly, 'headFreeze')
  assert.equal(freeze.title, '开头 2.0 秒画面不动')
  assert.deepEqual(freeze.cut, [0, 1.95])
  const both = reviewIssues(baseMedia, {
    sound: signals(),
    head: { ...empty, blacks: [[0, 0.5]], freezes: [[0, 2]] }
  })
  assert.equal(kinds(both).includes('headFreeze'), false)
  assert.equal(kinds(both).includes('headBlack'), true)
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals(),
      head: { ...empty, freezes: [[0, 0.9]] }
    })).includes('headFreeze'),
    false
  )

  // 开头静音剪掉并留一点气口。
  const headSilence = issueOf(
    reviewIssues(baseMedia, {
      sound: signals({ silences: [[0, 1.5]] })
    }),
    'headSilence'
  )
  assert.equal(headSilence.title, '开头 1.5 秒没声音')
  assert.equal(headSilence.action, '剪掉，留一点点气口')
  near(headSilence.cut?.[1], 1.35)
  // 黑屏已经把这段剪掉的不再单独报静音。
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals({ silences: [[0, 1.5]] }),
      head: { ...empty, blacks: [[0, 1.5]] }
    })).includes('headSilence'),
    false
  )
  // 静音比画面多出 0.3 秒以上才补报。
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals({ silences: [[0, 2.5]] }),
      head: { ...empty, blacks: [[0, 2]] }
    })).includes('headSilence'),
    true
  )
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals({ silences: [[0, 0.7]] })
    })).includes('headSilence'),
    false
  )

  // 开头 8 秒内长停顿：剪中间，两边各留 0.15；同一段只报一次。
  const pauseOut = reviewIssues(baseMedia, {
    sound: signals({ silences: [[1.2, 3], [4, 6]] })
  })
  const pauses = pauseOut.filter((issue) => issue.kind === 'earlyPause')
  assert.equal(pauses.length, 1)
  assert.equal(pauses[0]?.title, '开头停顿太长')
  assert.equal(pauses[0]?.detail, '第 1.2～3.0 秒有 1.8 秒没声音，前几秒最容易被划走')
  near(pauses[0]?.cut?.[0], 1.35)
  near(pauses[0]?.cut?.[1], 2.85)
  assert.equal(
    kinds(reviewIssues({ ...baseMedia, duration: 10 }, {
      sound: signals({ silences: [[1, 2.5]] }),
      head: { ...empty, blacks: [[0, 0.5]] }
    })).includes('earlyPause'),
    true
  )
  // 恰好 0.1 秒开始、恰好 8 秒开始、短于 1.5 秒、到结尾附近都不判。
  const tooLateCases: [number, number][][] = [
    [[0.1, 2]],
    [[8, 10]],
    [[1.2, 2.6]],
    [[27, 30]]
  ]
  for (const spans of tooLateCases) {
    const out = reviewIssues(baseMedia, { sound: signals({ silences: spans }) })
    assert.equal(kinds(out).includes('earlyPause'), false)
  }
})

test('结尾问题：黑屏优先、定格只在没声音覆盖到结尾或无声时剪', () => {
  const empty = emptyReviewSignals()
  const black = issueOf(
    reviewIssues(baseMedia, {
      sound: signals(),
      tail: { ...empty, blacks: [[28, 30]] }
    }),
    'tailBlack'
  )
  assert.equal(black.title, '结尾 2.0 秒黑屏')
  assert.deepEqual(black.cut, [28, 30])

  const both = reviewIssues(baseMedia, {
    sound: signals(),
    tail: { ...empty, blacks: [[28, 30]], freezes: [[27, 30]] }
  })
  assert.equal(kinds(both).includes('tailFreeze'), false)
  assert.equal(kinds(both).includes('tailBlack'), true)

  // 讲着话的定格不剪；静音覆盖到结尾或文件没有声音才剪。
  const noQuiet = reviewIssues(baseMedia, {
    sound: signals(),
    tail: { ...empty, freezes: [[27, 30]] }
  })
  assert.equal(kinds(noQuiet).includes('tailFreeze'), false)
  const quietTail = issueOf(
    reviewIssues(baseMedia, {
      sound: signals({ silences: [[27, 30]] }),
      tail: { ...empty, freezes: [[27, 30]] }
    }),
    'tailFreeze'
  )
  assert.equal(quietTail.title, '结尾 3.0 秒画面不动、没声音')
  near(quietTail.cut?.[0], 27.05)
  assert.deepEqual(quietTail.cut?.[1], 30)
  const silentVideo = issueOf(
    reviewIssues({ ...baseMedia, hasAudio: false }, {
      tail: { ...empty, freezes: [[27, 30]] }
    }),
    'tailFreeze'
  )
  assert.equal(silentVideo.level, 'fix')

  // 条件边界：短于 1.5 秒、在 1 秒内结束、离结尾超过 0.15 秒都不判。
  const shortTailCases: [number, number][][] = [
    [[27, 28.4]],
    [[20, 25]],
    [[27, 29.8]]
  ]
  for (const spans of shortTailCases) {
    const out = reviewIssues(baseMedia, {
      sound: signals({ silences: [[27, 30]] }),
      tail: { ...empty, freezes: spans }
    })
    assert.equal(kinds(out).includes('tailFreeze'), false)
  }
  assert.equal(
    kinds(reviewIssues(baseMedia, {
      sound: signals(),
      tail: { ...empty, blacks: [[0, 30]] }
    })).includes('tailBlack'),
    false
  )
})