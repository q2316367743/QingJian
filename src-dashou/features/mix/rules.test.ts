import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MIX_DEFAULT_OPTIONS,
  MIX_FILLS,
  MIX_MODES,
  MIX_ORDERS,
  MIX_PACES,
  isMixFill,
  isMixMode,
  isMixOrder,
  isMixPace,
  mergeMixOptions,
  mixModeOption,
  mixPaceOption,
  mixTargetError,
  mixTargetInputError,
  montageCount,
  montageFileName,
  montageFolderName,
  type MixOptions
} from '../../contracts/mix.ts'
import {
  fitMontagePiece,
  montageArgs,
  montageResolution,
  planMontage,
  selectMontageFiles,
  splitMontageOutputs,
  type MixRng,
  type MontageClip,
  type MontagePiece
} from './rules.ts'

function seeded(seed: number): MixRng {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  return {
    nextDouble: next,
    nextInt: (bound: number) => Math.floor(next() * bound)
  }
}

function clip(
  relativePath: string,
  duration: number,
  options: { w?: number; h?: number; audio?: boolean } = {}
): MontageClip {
  const base: MontageClip = {
    path: `/m/${relativePath}`,
    relativePath,
    duration,
    hasAudio: options.audio ?? true,
    startOffset: 0
  }
  if (options.w !== undefined && options.h !== undefined) {
    return { ...base, width: options.w, height: options.h }
  }
  return base
}

function simplePlan(plan: readonly (readonly MontagePiece[])[]): Array<Array<{ input: string; start: number; duration: number }>> {
  return plan.map((pieces) =>
    pieces.map((piece) => ({ input: piece.input, start: piece.start, duration: piece.duration }))
  )
}

function filterGraph(args: readonly string[]): string {
  const at = args.indexOf('-filter_complex')
  assert.ok(at >= 0, '缺少 -filter_complex')
  return args[at + 1] ?? ''
}

function containsInOrder(args: readonly string[], expected: readonly string[]): void {
  let cursor = 0
  for (const want of expected) {
    while (cursor < args.length && args[cursor] !== want) cursor += 1
    assert.ok(cursor < args.length, `参数里缺少 ${want}`)
    cursor += 1
  }
}

test('素材收集：第一层和一级子目录，跳过隐藏项并按相对路径自然排序', () => {
  const picked = selectMontageFiles([
    'root.mp4',
    'ignore.txt',
    'A/clip10.mov',
    'A/clip2.mp4',
    'A/deep/nested.mp4',
    'B/clip1.avi',
    '.hidden.mp4',
    'B/a.webm',
    'C/录屏.m4v'
  ])
  assert.deepEqual(picked, [
    'A/clip2.mp4',
    'A/clip10.mov',
    'B/a.webm',
    'B/clip1.avi',
    'C/录屏.m4v',
    'root.mp4'
  ])
  assert.deepEqual(
    selectMontageFiles(['.secret/clip.mp4', 'A/.hidden.mp4', 'A/ok.webm', 'A/b/deep.mp4', 'B\\win.avi']),
    ['A/ok.webm', 'B\\win.avi']
  )
})

test('可合成数量：总时长除以单条时长向下取整并抹平浮点误差', () => {
  assert.equal(montageCount(95, 30), 3)
  assert.equal(montageCount(29, 30), 0)
  assert.equal(montageCount(60, 0), 0)
  assert.equal(montageCount(59.9999999, 20), 3)
  assert.equal(montageCount(100, Number.NaN), 0)
  assert.equal(montageCount(100, Number.POSITIVE_INFINITY), 0)
})

test('目录名、文件名与飞剪默认参数', () => {
  const now = new Date(2026, 10, 29, 18, 3, 5)
  assert.equal(montageFolderName(now), '合成结果_20261129_180305')
  assert.equal(montageFileName(3), 'montage_3.mp4')
  assert.deepEqual(MIX_DEFAULT_OPTIONS, {
    mode: 'smart',
    pace: 'medium',
    skipWaste: true,
    order: 'random',
    fill: 'blur',
    mute: false
  })
  assert.deepEqual(
    MIX_MODES.map((item) => item.id),
    ['smart', 'classic']
  )
  assert.deepEqual(
    MIX_PACES.map((item) => [item.id, item.minSeconds, item.maxSeconds]),
    [
      ['fast', 1.0, 2.0],
      ['medium', 2.0, 4.0],
      ['slow', 4.0, 7.0]
    ]
  )
  assert.deepEqual(
    MIX_ORDERS.map((item) => item.id),
    ['sequence', 'random']
  )
  assert.deepEqual(
    MIX_FILLS.map((item) => item.id),
    ['blur', 'black']
  )
  assert.equal(isMixMode('smart'), true)
  assert.equal(isMixMode('classic'), true)
  assert.equal(isMixMode('other'), false)
  assert.equal(isMixPace('slow'), true)
  assert.equal(isMixPace(2), false)
  assert.equal(isMixOrder('sequence'), true)
  assert.equal(isMixOrder('random'), true)
  assert.equal(isMixOrder('shuffle'), false)
  assert.equal(isMixFill('blur'), true)
  assert.equal(isMixFill('black'), true)
  assert.equal(isMixFill('white'), false)
  assert.equal(mixModeOption('smart').label, '穿插')
  assert.equal(mixModeOption('classic').label, '首尾相接')
  assert.equal(mixPaceOption('medium').hint, '每段 2～4 秒')
})

test('单个成片时长校验文案与参数合并', () => {
  assert.equal(mixTargetInputError(''), '请填写单个合成时长！')
  assert.equal(mixTargetInputError('   '), '请填写单个合成时长！')
  assert.equal(mixTargetInputError('abc'), '请输入有效的时长数值！')
  assert.equal(mixTargetInputError('0'), '合成时长必须大于0！')
  assert.equal(mixTargetInputError('-2'), '合成时长必须大于0！')
  assert.equal(mixTargetInputError('0.5'), '单个合成时长至少 1 秒！')
  assert.equal(mixTargetInputError(' 30 '), null)
  assert.equal(mixTargetInputError('1'), null)

  assert.equal(mixTargetError(Number.NaN), '请输入有效的时长数值！')
  assert.equal(mixTargetError(Number.POSITIVE_INFINITY), '请输入有效的时长数值！')
  assert.equal(mixTargetError(0), '合成时长必须大于0！')
  assert.equal(mixTargetError(0.9), '单个合成时长至少 1 秒！')
  assert.equal(mixTargetError(1), null)
  assert.equal(mixTargetError(30), null)

  assert.deepEqual(mergeMixOptions(MIX_DEFAULT_OPTIONS, null), MIX_DEFAULT_OPTIONS)
  assert.deepEqual(mergeMixOptions(MIX_DEFAULT_OPTIONS, { mode: 'other' }), MIX_DEFAULT_OPTIONS)
  const full: MixOptions = {
    mode: 'classic',
    pace: 'slow',
    skipWaste: false,
    order: 'sequence',
    fill: 'black',
    mute: true
  }
  assert.deepEqual(mergeMixOptions(MIX_DEFAULT_OPTIONS, full), full)
  assert.deepEqual(
    mergeMixOptions(MIX_DEFAULT_OPTIONS, {
      mode: 'classic',
      pace: 5,
      skipWaste: 'yes',
      order: null,
      fill: 'black',
      mute: 1
    }),
    {
      mode: 'classic',
      pace: 'medium',
      skipWaste: true,
      order: 'random',
      fill: 'black',
      mute: false
    }
  )
})

test('首尾相接顺序模式：连续取素材，跨素材接续，零头不用', () => {
  const plan = planMontage(
    [clip('b.mp4', 7), clip('a.mp4', 10), clip('c.mp4', 9)],
    8,
    { order: 'sequence' }
  )
  assert.equal(plan.length, 3)
  assert.deepEqual(simplePlan(plan), [
    [{ input: '/m/a.mp4', start: 0, duration: 8 }],
    [
      { input: '/m/a.mp4', start: 8, duration: 2 },
      { input: '/m/b.mp4', start: 0, duration: 6 }
    ],
    [
      { input: '/m/b.mp4', start: 6, duration: 1 },
      { input: '/m/c.mp4', start: 0, duration: 7 }
    ]
  ])
  for (const pieces of plan) {
    const total = pieces.reduce((sum, piece) => sum + piece.duration, 0)
    assert.ok(Math.abs(total - 8) < 1e-9)
  }
})

test('首尾相接乱序模式：先打乱素材，每条仍然取满', () => {
  const clips = Array.from({ length: 6 }, (_, index) => clip(`c${index + 1}.mp4`, 5))
  const plan = planMontage(clips, 7, { order: 'random', random: seeded(9) })
  assert.equal(plan.length, 4)
  const firstInputs = plan.flatMap((pieces) => pieces).map((piece) => piece.input)
  assert.notDeepEqual(firstInputs, clips.map((item) => item.path))
  for (const pieces of plan) {
    const total = pieces.reduce((sum, piece) => sum + piece.duration, 0)
    assert.ok(Math.abs(total - 7) < 1e-9)
  }
})

test('首尾相接：素材不足一条返回空，零头不丢，记录是否有音轨', () => {
  assert.deepEqual(planMontage([clip('a.mp4', 5)], 8), [])
  const many = Array.from({ length: 200 }, (_, index) => clip(`c${index}.mp4`, 1.008))
  const plan = planMontage(many, 1, { order: 'sequence' })
  assert.equal(plan.length, montageCount(200 * 1.008, 1))
  assert.equal(plan.length, 201)
  for (const pieces of plan) {
    const total = pieces.reduce((sum, piece) => sum + piece.duration, 0)
    assert.ok(Math.abs(total - 1) < 1e-6)
  }
  const silent = planMontage([clip('a.mp4', 5, { audio: false })], 5, { order: 'sequence' })
  assert.equal(silent.length, 1)
  assert.equal(silent[0]?.[0]?.hasAudio, false)
})

test('成片尺寸：取总时长最长的尺寸，奇数取偶，并列取靠前，缺省 1080×1920', () => {
  assert.deepEqual(
    montageResolution([
      clip('a', 20, { w: 1920, h: 1080 }),
      clip('b', 3, { w: 1081, h: 1921 }),
      clip('c', 3, { w: 1080, h: 1920 }),
      clip('d', 3, { w: 1080, h: 1920 })
    ]),
    [1920, 1080]
  )
  assert.deepEqual(montageResolution([clip('a', 3, { w: 1081, h: 1921 })]), [1080, 1920])
  assert.deepEqual(montageResolution([clip('a', 1, { w: 1, h: 1 })]), [2, 2])
  assert.deepEqual(
    montageResolution([clip('a', 5, { w: 1920, h: 1080 }), clip('b', 5)]),
    [1920, 1080]
  )
  assert.deepEqual(
    montageResolution([clip('b', 5), clip('a', 5, { w: 1920, h: 1080 })]),
    [1920, 1080]
  )
  assert.deepEqual(montageResolution([clip('a', 1)]), [1080, 1920])
  assert.deepEqual(montageResolution([]), [1080, 1920])
})

const pieces: MontagePiece[] = [
  { input: '/m/a.mp4', start: 8, duration: 2 },
  { input: '/m/b.mov', start: 0, duration: 6, hasAudio: false }
]

test('FFmpeg 参数：一次命令完成截取、统一尺寸帧率与拼接', () => {
  const args = montageArgs({
    pieces,
    output: '/o/montage_1.mp4',
    width: 1080,
    height: 1920,
    encoder: 'x264'
  })
  containsInOrder(args, ['-ss', '5', '-t', '6', '-i', '/m/a.mp4', '-t', '7', '-i', '/m/b.mov'])
  const filter = filterGraph(args)
  assert.ok(filter.includes('[0:v]trim=start=2.75:end=5,setpts=PTS-3/TB,scale=trunc(iw*sar/2)*2:ih,setsar=1,'))
  assert.ok(
    filter.includes(
      'scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920'
    )
  )
  assert.ok(filter.includes('setsar=1,tpad=stop_mode=clone:stop_duration=2,trim=end_frame=60'))
  assert.ok(filter.includes('[0:a]atrim=start=3:end=5,asetpts=PTS-3/TB,aresample=async=1:first_pts=0'))
  assert.ok(filter.includes('atrim=end_sample=88200'))
  assert.ok(filter.includes('anullsrc=channel_layout=stereo:sample_rate=44100,atrim=end_sample=264600[a1]'))
  assert.ok(filter.includes('[v0][v1]concat=n=2:v=1:a=0[v]'))
  assert.ok(filter.endsWith('[a0][a1]concat=n=2:v=0:a=1[a]'))
  containsInOrder(args, [
    '-map',
    '[v]',
    '-map',
    '[a]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '18'
  ])
  containsInOrder(args, ['-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '/o/montage_1.mp4'])
})

test('FFmpeg 参数：帧数与采样数按整条累计时间分配', () => {
  const many = Array.from({ length: 25 }, (_, index) => ({
    input: `/m/${index}.mp4`,
    start: 0,
    duration: 0.12
  }))
  const args = montageArgs({ pieces: many, output: 'o.mp4', width: 2, height: 2, encoder: 'x264' })
  const filter = filterGraph(args)
  const sum = (pattern: RegExp): number => {
    let total = 0
    for (const match of filter.matchAll(pattern)) {
      total += Number(match[1])
    }
    return total
  }
  assert.equal(sum(/trim=end_frame=(\d+)/g), 90)
  assert.equal(sum(/atrim=end_sample=(\d+)/g), 132300)
})

test('FFmpeg 参数：分到 0 帧的极短片段只留声音，不进画面拼接', () => {
  const tiny: MontagePiece[] = [
    { input: '/m/a.mp4', start: 0, duration: 0.99 },
    { input: '/m/b.mp4', start: 0, duration: 0.008 },
    { input: '/m/c.mp4', start: 0, duration: 0.002 }
  ]
  const filter = filterGraph(
    montageArgs({ pieces: tiny, output: 'o.mp4', width: 2, height: 2, encoder: 'x264' })
  )
  assert.ok(filter.includes('[v0]concat=n=1:v=1:a=0[v]'))
  assert.ok(!filter.includes('[1:v]'))
  assert.ok(!filter.includes('[2:v]'))
  assert.ok(filter.includes('[a0][a1][a2]concat=n=3:v=0:a=1[a]'))
})

test('FFmpeg 参数：画面晚开始的偏移、静音导出、硬件编码与空片段报错', () => {
  const offsetPiece: MontagePiece[] = [
    { input: '/m/w.wmv', start: 10, duration: 2, startOffset: 0.046 }
  ]
  const offsetArgs = montageArgs({
    pieces: offsetPiece,
    output: 'o.mp4',
    width: 2,
    height: 2,
    encoder: 'x264'
  })
  containsInOrder(offsetArgs, ['-ss', '7.046'])
  assert.ok(filterGraph(offsetArgs).includes('[0:v]trim=start=2.75:end=5,setpts=PTS-3/TB'))

  const muteArgs = montageArgs({
    pieces,
    output: 'o.mp4',
    width: 1080,
    height: 1920,
    encoder: 'x264',
    mute: true
  })
  const muteFilter = filterGraph(muteArgs)
  assert.ok(!muteFilter.includes('[a'))
  assert.ok(muteFilter.endsWith('[v0][v1]concat=n=2:v=1:a=0[v]'))
  assert.ok(muteArgs.includes('-an'))
  assert.ok(!muteArgs.includes('[a]'))

  const hwArgs = montageArgs({
    pieces,
    output: 'o.mp4',
    width: 1080,
    height: 1920,
    encoder: 'videoToolbox'
  })
  assert.ok(hwArgs.join(' ').includes('-c:v h264_videotoolbox -b:v 5M'))

  assert.throws(
    () => montageArgs({ pieces: [], output: 'o.mp4', width: 2, height: 2, encoder: 'x264' }),
    /成片没有任何片段/
  )
})

test('画面填充：同比例直接缩放，比例不同垫模糊或留黑，极窄不会缩成 0 宽', () => {
  const argsFor = (piece: MontagePiece, blur = true, width = 1080, height = 1920): string[] =>
    montageArgs({
      pieces: [piece],
      output: '/o.mp4',
      width,
      height,
      encoder: 'x264',
      blurFill: blur
    })

  const same = filterGraph(
    argsFor({ input: '/a.mp4', start: 0, duration: 2, width: 720, height: 1280 })
  )
  assert.ok(same.includes('scale=1080:1920,setsar=1'))
  assert.ok(!same.includes('gblur'))
  assert.ok(!same.includes(',pad='))

  const wide: MontagePiece = { input: '/a.mp4', start: 0, duration: 2, width: 1920, height: 1080 }
  const blur = filterGraph(argsFor(wide))
  assert.ok(blur.includes('gblur'))
  assert.ok(blur.includes('overlay=(W-w)/2:(H-h)/2'))
  assert.ok(blur.includes('[fg0]scale=1080:608[fgs0]'))
  assert.ok(!blur.includes(',pad='))
  const black = filterGraph(argsFor(wide, false))
  assert.ok(black.includes('pad=1080:1920'))
  assert.ok(!black.includes('gblur'))

  const narrow = filterGraph(
    argsFor({ input: '/a.mp4', start: 0, duration: 2, width: 2, height: 1920 }, true, 640, 360)
  )
  assert.ok(narrow.includes('[fg0]scale=2:360[fgs0]'))

  const unknown = filterGraph(argsFor({ input: '/a.mp4', start: 0, duration: 2 }))
  assert.ok(unknown.includes('gblur'))
  assert.equal(
    fitMontagePiece(0, { input: '/a.mp4', start: 0, duration: 2 }, 1080, 1920, false).includes('pad='),
    true
  )
})

test('单条片段过多按上限拆成多条，保持顺序', () => {
  const long = Array.from({ length: 130 }, (_, index) => ({
    input: `/m/${index}.mp4`,
    start: index,
    duration: 1
  }))
  const split = splitMontageOutputs([long])
  assert.deepEqual(
    split.map((group) => group.length),
    [60, 60, 10]
  )
  assert.deepEqual(
    split.map((group) => group[0]?.start),
    [0, 60, 120]
  )
  assert.deepEqual(
    splitMontageOutputs([[long[0]!, long[1]!, long[2]!], [long[3]!, long[4]!]], 2).map(
      (group) => group.map((piece) => piece.start)
    ),
    [[0, 1], [2], [3, 4]]
  )
  assert.equal(splitMontageOutputs([long.slice(0, 3)], 0).length, 3)
})
