import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  H264_ENCODERS,
  K_SHOT_MIN_GAP,
  encoderInfo,
  encoderTestArgs,
  hardwareEncoderCandidates,
  h264EncodeArgs,
  intervalSegments,
  isSplitVideo,
  naturalCompare,
  parseFrameRate,
  parseSceneTimes,
  randomDurations,
  randomSpeed,
  sceneDetectArgs,
  segmentBaseName,
  segmentDuration,
  segmentFrames,
  segmentsFromDurations,
  shotSegments,
  smartIntervals,
  splitFolderName,
  subclipArgs,
  uniqueSegmentName,
  type H264Encoder,
  type SplitRng
} from './rules.ts'
import {
  SPLIT_DEFAULT_SENSITIVITY,
  SHOT_SENSITIVITIES,
  isShotSensitivity,
  isSplitMode,
  shotSensitivityLabel,
  splitDurationError,
  splitDurationInputError,
  splitModeOption
} from '../../contracts/split.ts'

function fixedRng(value: number): SplitRng {
  return {
    nextDouble: () => value,
    nextInt: (bound: number) => Math.min(bound - 1, Math.max(0, Math.floor(value * bound)))
  }
}

test('随机时长：非法区间报错、短于下限返回空、不可整分时按最少超出均分', () => {
  assert.throws(() => randomDurations(10, 0, 5, fixedRng(0.5)), /时长区间无效：0 ~ 5/)
  assert.throws(() => randomDurations(10, 6, 5, fixedRng(0.5)), /时长区间无效：6 ~ 5/)
  assert.deepEqual(randomDurations(3, 4, 5, fixedRng(0.5)), [])
  assert.deepEqual(randomDurations(4, 4, 5, fixedRng(0.5)), [4])
  assert.deepEqual(randomDurations(12, 4, 5, fixedRng(0)), [4, 4, 4])
  assert.deepEqual(randomDurations(11, 6, 10, fixedRng(0.5)), [5.5, 5.5])
  assert.deepEqual(randomDurations(9, 5, 6, fixedRng(0.5)), [4.5, 4.5])
})

test('随机时长：总和保持不变，分段长度落在合理区间且确实随机', () => {
  const rng = fixedRng(0.37)
  for (let trial = 0; trial < 200; trial += 1) {
    const total = 20 + (trial % 180)
    const min = 3
    const max = 7
    const durations = randomDurations(total, min, max, rng)
    assert.ok(durations.length > 0)
    const sum = durations.reduce((acc, value) => acc + value, 0)
    assert.ok(Math.abs(sum - total) < 1e-6, `sum ${sum} should match ${total}`)
    for (const duration of durations) {
      assert.ok(Number.isFinite(duration) && duration > 0)
      assert.ok(duration <= max + 1e-6, `duration ${duration} exceeds max`)
      assert.ok(duration >= min - 1e-6, `duration ${duration} below min`)
    }
  }
  const lengths = new Set<number>()
  for (let trial = 0; trial < 30; trial += 1) {
    const durations = randomDurations(180, 3, 6, fixedRng(0.1 + trial * 0.03))
    assert.ok(Math.abs(durations.reduce((acc, value) => acc + value, 0) - 180) < 1e-6)
    for (const duration of durations) {
      assert.ok(duration >= 3 - 1e-6 && duration <= 6 + 1e-6)
    }
    lengths.add(durations.length)
  }
  assert.ok(lengths.size > 3, '不同随机数应切出不同段数')
})

test('连续时长转片段与随机变速范围', () => {
  assert.deepEqual(segmentsFromDurations([1, 2.5, 0.5]), [
    { start: 0, end: 1 },
    { start: 1, end: 3.5 },
    { start: 3.5, end: 4 }
  ])
  assert.equal(segmentDuration({ start: 2, end: 5 }), 3)

  assert.equal(randomSpeed(false, fixedRng(0.5)), 1)
  assert.equal(randomSpeed(true, fixedRng(0)), 0.95)
  assert.equal(randomSpeed(true, fixedRng(1)), 1.05)
  for (let trial = 0; trial < 100; trial += 1) {
    const speed = randomSpeed(true, fixedRng(trial / 100))
    assert.ok(speed >= 0.95 && speed <= 1.05)
    assert.equal(speed, Number(speed.toFixed(4)))
  }
})

test('导出目录与片段命名沿用飞剪规则', () => {
  const now = new Date(2026, 10, 29, 18, 30, 5)
  assert.equal(splitFolderName('duration', now), '非丨按时长分割_20261129183005')
  assert.equal(splitFolderName('shot', now), '非丨按镜头分割_20261129183005')
  assert.equal(segmentBaseName('/a/b/采访 01.mp4', 'duration', 3), '采访 01_part3')
  assert.equal(segmentBaseName('/a/b/采访 01.MOV', 'shot', 2), '采访 01_shot2')
  const taken = new Set(['采访_part1.mp4', '采访_part1 [1].mp4'])
  assert.equal(uniqueSegmentName('采访_part1', (name) => taken.has(name)), '采访_part1 [2].mp4')
  assert.equal(uniqueSegmentName('采访_part1', () => false), '采访_part1.mp4')
})

test('视频扩展名、自然排序与帧率解析', () => {
  assert.equal(isSplitVideo('/a/b.MP4'), true)
  assert.equal(isSplitVideo('/a/b.mov'), true)
  assert.equal(isSplitVideo('/a/b.m2ts'), true)
  assert.equal(isSplitVideo('/a/b.txt'), false)
  assert.equal(isSplitVideo('/a/b'), false)

  const names = ['clip10.mp4', 'clip2.mp4', 'clip1.mp4', 'Clip3.mp4', 'a2.mp4', 'a02.mp4']
  assert.deepEqual([...names].sort(naturalCompare), [
    'a2.mp4',
    'a02.mp4',
    'clip1.mp4',
    'clip2.mp4',
    'Clip3.mp4',
    'clip10.mp4'
  ])
  assert.equal(naturalCompare('a2', 'a02'), 0)
  assert.equal(naturalCompare('A', 'a'), 0)

  assert.equal(parseFrameRate('25/1'), 25)
  assert.ok(Math.abs(parseFrameRate('30000/1001') - 29.97002997002997) < 1e-9)
  assert.equal(parseFrameRate('60'), 60)
  assert.equal(parseFrameRate(null), 30)
  assert.equal(parseFrameRate(undefined), 30)
  assert.equal(parseFrameRate(''), 30)
  assert.equal(parseFrameRate('0/0'), 30)
  assert.equal(parseFrameRate('abc'), 30)
  assert.equal(parseFrameRate('-25/1'), 30)
})

test('镜头切点：合并过近切点、忽略越界与极短视频', () => {
  assert.equal(K_SHOT_MIN_GAP, 1.5)
  assert.deepEqual(shotSegments([3, 3.8, 7, 12.6], 13), [
    { start: 0, end: 3 },
    { start: 3, end: 7 },
    { start: 7, end: 13 }
  ])
  assert.deepEqual(shotSegments([2, 2.9], 10), [
    { start: 0, end: 2 },
    { start: 2, end: 10 }
  ])
  assert.deepEqual(shotSegments([12, 40], 700), [
    { start: 0, end: 12 },
    { start: 12, end: 40 },
    { start: 40, end: 700 }
  ])
  assert.deepEqual(shotSegments([], 20), [])
  assert.deepEqual(shotSegments([0.5, 1], 1), [])
  assert.deepEqual(shotSegments([-1, 0, 25], 20), [])

  const denseTimes = Array.from({ length: 80 }, (_, index) => (index + 1) * 2)
  assert.equal(shotSegments(denseTimes, 162).length, 81)
})

test('兜底固定间隔随视频时长变化，片尾太短并入上一段', () => {
  assert.deepEqual(smartIntervals(22), [0, 5, 10, 15, 22])
  assert.deepEqual(smartIntervals(23), [0, 5, 10, 15, 20, 23])
  assert.deepEqual(smartIntervals(11), [0, 5, 11])
  assert.deepEqual(smartIntervals(40), [0, 10, 20, 30, 40])
  assert.deepEqual(smartIntervals(61), [0, 15, 30, 45, 61])
  assert.deepEqual(smartIntervals(200), [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200])
  assert.deepEqual(smartIntervals(700).slice(0, 3), [0, 30, 60])
  assert.equal(smartIntervals(700).at(-2), 660)
  assert.equal(smartIntervals(700).at(-1), 700)

  assert.deepEqual(intervalSegments(11), [
    { start: 0, end: 5 },
    { start: 5, end: 11 }
  ])
  assert.deepEqual(intervalSegments(0.8), [])
  assert.deepEqual(intervalSegments(1), [])
})

test('旧版 scene 检测参数与元数据时间解析', () => {
  const args = sceneDetectArgs('/in.mp4')
  assert.equal(args[0], '-i')
  assert.equal(args[1], '/in.mp4')
  assert.ok(args.includes("-vf"))
  assert.ok(args.includes("select='gt(scene,0.300)',metadata=print"))
  assert.ok(sceneDetectArgs('/in.mp4', { threshold: 0.45 }).includes("select='gt(scene,0.450)',metadata=print"))

  const lines = [
    'frame:0 pts:0 pts_time:0',
    'Parsed_metadata_1: pts_time:2.500',
    'Parsed_metadata_2: pts_time:2.5',
    'Parsed_metadata: pts_time:9.000',
    'other line pts_time:7.000',
    'Parsed_metadata_0: pts_time:1.000'
  ]
  assert.deepEqual(parseSceneTimes(lines), [1, 2.5, 9])
})

test('时长表单与数值校验文案一致', () => {
  assert.equal(splitDurationInputError('', '5'), '请输入最小和最大时长！')
  assert.equal(splitDurationInputError('3', '   '), '请输入最小和最大时长！')
  assert.equal(splitDurationInputError('1.5', '5'), '时长必须为整数！')
  assert.equal(splitDurationInputError('3', '5s'), '时长必须为整数！')
  assert.equal(splitDurationInputError('5', '3'), '最小时长不能大于最大时长！')
  assert.equal(splitDurationInputError('0', '3'), '时长必须大于0！')
  assert.equal(splitDurationInputError('-2', '5'), '时长必须大于0！')
  assert.equal(splitDurationInputError(' 3 ', '5'), null)
  assert.equal(splitDurationInputError('5', '5'), null)

  assert.equal(splitDurationError(Number.NaN, 5), '时长必须为整数！')
  assert.equal(splitDurationError(3, 4.5), '时长必须为整数！')
  assert.equal(splitDurationError(5, 3), '最小时长不能大于最大时长！')
  assert.equal(splitDurationError(0, 3), '时长必须大于0！')
  assert.equal(splitDurationError(3, 5), null)
})

test('模式与灵敏度契约保持一致', () => {
  assert.equal(isSplitMode('duration'), true)
  assert.equal(isSplitMode('shot'), true)
  assert.equal(isSplitMode('other'), false)
  assert.equal(splitModeOption('duration').partWord, 'part')
  assert.equal(splitModeOption('shot').partWord, 'shot')
  assert.equal(splitModeOption('duration').folderPrefix, '非丨按时长分割')
  assert.equal(SPLIT_DEFAULT_SENSITIVITY, 'medium')
  assert.deepEqual(SHOT_SENSITIVITIES.map((item) => item.label), ['低', '中', '高'])
  assert.equal(shotSensitivityLabel('low'), '低')
  assert.equal(shotSensitivityLabel('high'), '高')
  assert.equal(isShotSensitivity('medium'), true)
  assert.equal(isShotSensitivity('max'), false)
})

test('编码器候选、探测参数与编码参数', () => {
  assert.deepEqual(hardwareEncoderCandidates({ isWindows: false, isMacOS: true }), ['videoToolbox'])
  assert.deepEqual(hardwareEncoderCandidates({ isWindows: true, isMacOS: false }), [
    'nvenc',
    'amf',
    'qsv'
  ])
  assert.deepEqual(hardwareEncoderCandidates({ isWindows: false, isMacOS: false }), [])
  assert.equal(Object.keys(H264_ENCODERS).length, 5)
  assert.equal(encoderInfo('x264').ffmpegName, 'libx264')
  assert.equal(encoderInfo('x264').isHardware, false)
  assert.equal(encoderInfo('videoToolbox').isHardware, true)
  assert.deepEqual(encoderTestArgs('videoToolbox'), [
    '-f',
    'lavfi',
    '-i',
    'nullsrc=s=256x256:d=1',
    '-c:v',
    'h264_videotoolbox',
    '-f',
    'null',
    '-'
  ])
  assert.equal(encoderTestArgs('x264', { hevc: true })[5], 'libx265')

  const x264 = h264EncodeArgs('x264')
  assert.deepEqual(x264, ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-threads', '4'])
  assert.deepEqual(h264EncodeArgs('x264', { crf: 20 }), [
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-threads',
    '4'
  ])
  assert.deepEqual(h264EncodeArgs('x264', { hevc: true }), [
    '-c:v',
    'libx265',
    '-preset',
    'veryfast',
    '-crf',
    '25',
    '-x265-params',
    'log-level=error:pools=4',
    '-tag:v',
    'hvc1'
  ])

  const nvenc = h264EncodeArgs('nvenc')
  assert.equal(nvenc[1], 'h264_nvenc')
  assert.equal(nvenc[nvenc.indexOf('-preset') + 1], 'fast')
  assert.ok(nvenc.includes('-b:v'))
  assert.equal(nvenc[nvenc.indexOf('-b:v') + 1], '5M')
  assert.equal(nvenc[nvenc.indexOf('-maxrate') + 1], '8M')
  assert.equal(nvenc[nvenc.indexOf('-bufsize') + 1], '10M')
  assert.equal(h264EncodeArgs('amf').includes('-quality'), true)
  assert.equal(h264EncodeArgs('qsv')[h264EncodeArgs('qsv').indexOf('-preset') + 1], 'medium')

  const vt = h264EncodeArgs('videoToolbox')
  assert.equal(vt[1], 'h264_videotoolbox')
  assert.equal(vt.includes('-preset'), false)
  assert.equal(vt[vt.indexOf('-b:v') + 1], '5M')
  const vtHevc = h264EncodeArgs('videoToolbox', { hevc: true })
  assert.equal(vtHevc[1], 'hevc_videotoolbox')
  assert.equal(vtHevc.slice(-2).join(' '), '-tag:v hvc1')
})

test('片段帧边界与重新编码参数（预卷、帧精确、变速、音轨）', () => {
  assert.deepEqual(segmentFrames({ start: 26.9, end: 31 }, 30), [807, 930])
  assert.deepEqual(segmentFrames({ start: 0, end: 0.01 }, 30), [0, 1])
  assert.deepEqual(segmentFrames({ start: 1, end: 1 }, 30), [30, 31])

  const mid = subclipArgs({
    input: '/in.mp4',
    segment: { start: 26.9, end: 31 },
    output: '/out.mp4',
    encoder: 'x264',
    fps: 30
  })
  assert.deepEqual(mid.slice(0, 6), ['-y', '-loglevel', 'error', '-ss', '23.9', '-t'])
  assert.equal(mid[6], '8.083333')
  assert.equal(mid[mid.indexOf('-i') + 1], '/in.mp4')
  const midFc = mid[mid.indexOf('-filter_complex') + 1]
  assert.equal(
    midFc,
    '[0:v]trim=start=2.983333:end=7.083333,setpts=PTS-STARTPTS,crop=trunc(iw/2)*2:trunc(ih/2)*2[v];[0:a]atrim=start=3:end=7.1,asetpts=PTS-STARTPTS[a]'
  )
  assert.ok(mid.includes('-map'))
  assert.equal(mid[mid.indexOf('-map') + 1], '[v]')
  assert.equal(mid.filter((item) => item === '-map').length, 2)
  assert.ok(mid.includes('yuv420p'))
  assert.equal(mid[mid.indexOf('-c:a') + 1], 'aac')
  assert.equal(mid[mid.indexOf('-b:a') + 1], '128k')
  assert.equal(mid[mid.indexOf('-movflags') + 1], '+faststart')
  assert.equal(mid.at(-1), '/out.mp4')

  const start = subclipArgs({
    input: '/in.mp4',
    segment: { start: 0, end: 2 },
    output: '/out.mp4',
    encoder: 'x264',
    fps: 30,
    hasAudio: false
  })
  assert.equal(start.includes('-ss'), false)
  assert.equal(start[start.indexOf('-t') + 1], '2.983333')
  assert.equal(
    start[start.indexOf('-filter_complex') + 1],
    '[0:v]trim=start=0:end=1.983333,setpts=PTS-STARTPTS,crop=trunc(iw/2)*2:trunc(ih/2)*2[v]'
  )
  assert.ok(start.includes('-an'))
  assert.equal(start.includes('-c:a'), false)
  assert.equal(start.includes('[0:a]'), false)

  const fast = subclipArgs({
    input: '/in.mp4',
    segment: { start: 10, end: 12 },
    output: '/out.mp4',
    encoder: 'x264',
    speed: 1.05
  })
  const fastFc = fast[fast.indexOf('-filter_complex') + 1]
  assert.equal(fast[fast.indexOf('-ss') + 1], '7')
  assert.equal(fast[fast.indexOf('-t') + 1], '6')
  assert.equal(
    fastFc,
    '[0:v]trim=start=3:end=5,setpts=PTS-STARTPTS,crop=trunc(iw/2)*2:trunc(ih/2)*2,setpts=PTS/1.0500[v];[0:a]atrim=start=3:end=5,asetpts=PTS-STARTPTS,atempo=1.0500[a]'
  )

  const slowMute = subclipArgs({
    input: '/in.mp4',
    segment: { start: 0, end: 2 },
    output: '/out.mp4',
    encoder: 'x264',
    fps: 30,
    speed: 0.95,
    hasAudio: false
  })
  const slowFc = slowMute[slowMute.indexOf('-filter_complex') + 1]
  assert.match(slowFc, /setpts=PTS\/0\.9500\[v\]$/)
  assert.equal(slowFc.includes('atempo'), false)
  assert.ok(slowMute.includes('-an'))

  const plain = subclipArgs({
    input: '/in.mp4',
    segment: { start: 1, end: 6 },
    output: '/out.mp4',
    encoder: 'x264'
  })
  const plainFc = plain[plain.indexOf('-filter_complex') + 1]
  assert.equal(
    plainFc,
    '[0:v]trim=start=1:end=6,setpts=PTS-STARTPTS,crop=trunc(iw/2)*2:trunc(ih/2)*2[v];[0:a]atrim=start=1:end=6,asetpts=PTS-STARTPTS[a]'
  )
  assert.equal(plainFc.includes('atempo'), false)
  assert.equal(plain.includes('-ss'), false)
  assert.equal(plain[plain.indexOf('-t') + 1], '7')

  const offset = subclipArgs({
    input: '/in.mp4',
    segment: { start: 5, end: 7 },
    output: '/out.mp4',
    encoder: 'x264',
    startOffset: 100
  })
  assert.equal(offset[offset.indexOf('-ss') + 1], '102')
  assert.equal(offset[offset.indexOf('-t') + 1], '6')
  assert.equal(
    offset[offset.indexOf('-filter_complex') + 1],
    '[0:v]trim=start=3:end=5,setpts=PTS-STARTPTS,crop=trunc(iw/2)*2:trunc(ih/2)*2[v];[0:a]atrim=start=3:end=5,asetpts=PTS-STARTPTS[a]'
  )

  const hevc = subclipArgs({
    input: '/in.mp4',
    segment: { start: 1, end: 2 },
    output: '/out.mp4',
    encoder: 'x264',
    hevc: true
  })
  assert.ok(hevc.includes('libx265'))
  assert.ok(hevc.includes('-tag:v'))
  const encoders: H264Encoder[] = ['nvenc', 'amf', 'qsv', 'videoToolbox', 'x264']
  for (const encoder of encoders) {
    const args = subclipArgs({
      input: '/in.mp4',
      segment: { start: 0, end: 1 },
      output: '/out.mp4',
      encoder
    })
    assert.equal(args.at(-1), '/out.mp4')
    assert.equal(args[args.indexOf('-pix_fmt') + 1], 'yuv420p')
  }
})
