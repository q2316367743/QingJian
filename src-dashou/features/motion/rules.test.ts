import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  matchMotionViewerLayers,
  motionFrameIndex,
  parseMotionProgressLine,
  type MotionPreview,
  type MotionPlan
} from '../../contracts/motion.ts'
import {
  MOTION_BAD_IMAGE,
  MOTION_BAD_SIZE,
  MOTION_DEFAULT_OPTIONS,
  MOTION_GPU_UNSUPPORTED,
  MOTION_IMAGE_EXTS_LIST,
  MOTION_SIDECAR_UNAVAILABLE,
  MOTION_STILL_LONGEST,
  MOTION_STYLE_CURVES,
  motionErrorReason,
  motionFrameFile,
  motionImageDuration,
  motionInputKind,
  motionIsVideo,
  motionOptionsFromInput,
  motionOutputExt,
  motionOutputStem,
  motionOverallProgress,
  motionPickOption,
  motionPreviewFromJson,
  motionProbeOk,
  motionResolvedCurve,
  motionStillScaleFilter,
  motionStillSize,
  motionVideoFramePaths,
  nextMotionOutputPath,
  roundMotion3,
  toggleMotionFocus
} from './rules.ts'

function makePlan(overrides: Partial<MotionPlan> = {}): MotionPlan {
  return {
    source: 'a.png',
    kind: 'image',
    width: 1920,
    height: 1080,
    duration: 6,
    fps: 30,
    focus: [],
    style: '侧滑',
    amp: '轻',
    curve: '自动',
    look: '深色',
    ...overrides
  }
}

function previewJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    plan: makePlan(),
    fps: 6,
    layers: false,
    frames: [[0.5, 0.5, 1, 0, 0, 0, 0]],
    ...overrides
  })
}

test('运镜输入类型与默认值：截图、录屏扩展名与默认选项', () => {
  assert.equal(motionInputKind('/x/图.PNG'), 'image')
  assert.equal(motionInputKind('/x/图.jpeg'), 'image')
  assert.equal(motionInputKind('/x/图.webp'), 'image')
  assert.equal(motionInputKind('/x/图.heic'), 'image')
  assert.equal(motionInputKind('/x/图.bmp'), 'image')
  assert.equal(motionInputKind('/x/图.tiff'), 'image')
  assert.equal(motionInputKind('/x/录屏.MOV'), 'video')
  assert.equal(motionInputKind('/x/录屏.m4v'), 'video')
  assert.equal(motionInputKind('/x/录屏.mp4'), 'video')
  assert.equal(motionInputKind('/x/动图.gif'), null)
  assert.equal(motionInputKind('/x/没有扩展名'), null)
  assert.equal(motionIsVideo('/x/录屏.mp4'), true)
  assert.equal(motionIsVideo('/x/图.png'), false)
  assert.deepEqual(MOTION_IMAGE_EXTS_LIST, ['png', 'jpg', 'jpeg', 'webp', 'heic', 'bmp', 'tif', 'tiff'])
  assert.deepEqual(MOTION_DEFAULT_OPTIONS, { style: '侧滑', amp: '轻', curve: '自动', look: '深色' })
  assert.equal(MOTION_SIDECAR_UNAVAILABLE.includes('重新安装'), true)
})

test('运镜选项选择：非法值回退，缺省沿用上次，自动曲线按样式映射', () => {
  const previous = { ...MOTION_DEFAULT_OPTIONS }
  assert.equal(motionPickOption('聚光', ['平推', '聚光'] as const, '平推'), '聚光')
  assert.equal(motionPickOption('不存在', ['平推', '聚光'] as const, '平推'), '平推')
  assert.equal(motionPickOption(42, ['平推'] as const, '平推'), '平推')
  assert.deepEqual(motionOptionsFromInput(undefined, previous), previous)
  assert.deepEqual(
    motionOptionsFromInput({ style: '甩镜', amp: '强', curve: '甩', look: '透明' }, previous),
    { style: '甩镜', amp: '强', curve: '甩', look: '透明' }
  )
  assert.deepEqual(
    motionOptionsFromInput({ style: '坏', amp: '超强', curve: '未知', look: '彩色' }, previous),
    previous
  )
  assert.equal(Object.keys(MOTION_STYLE_CURVES).length, 10)
  assert.equal(motionResolvedCurve('侧滑', '自动'), '柔和')
  assert.equal(motionResolvedCurve('聚光', '自动'), '利落')
  assert.equal(motionResolvedCurve('分层浮起', '自动'), '弹性')
  assert.equal(motionResolvedCurve('甩镜', '自动'), '甩')
  assert.equal(motionResolvedCurve('立起', '自动'), '利落')
  assert.equal(motionResolvedCurve('平推', '匀速'), '匀速')
})

test('截图时长按重点块数定时长：6～10 秒，与 CLI 默认一致', () => {
  assert.equal(motionImageDuration(0), 6)
  assert.equal(motionImageDuration(1), 6)
  assert.ok(Math.abs(motionImageDuration(2) - 7.6) < 1e-9)
  assert.ok(Math.abs(motionImageDuration(3) - 9.8) < 1e-9)
  assert.equal(motionImageDuration(4), 10)
  assert.equal(motionImageDuration(20), 10)
  assert.equal(motionImageDuration(-3), 6)
  assert.equal(motionImageDuration(Number.NaN), 6)
})

test('截图上点重点：加一处（0.28 宽自适应框与缩放）再点删除，最多 6 处', () => {
  const base = makePlan({ width: 1000, height: 1000 })
  const first = toggleMotionFocus(base, { u: 0.5, v: 0.5 })
  assert.equal(first.changed, true)
  assert.equal(base.focus.length, 0)
  assert.equal(first.plan.focus.length, 1)
  assert.deepEqual(first.plan.focus[0], {
    t: 0,
    u: 0.5,
    v: 0.5,
    zoom: 2.4,
    box: [0.36, 0.421, 0.28, 0.158]
  })
  assert.equal(roundMotion3(1.23456), 1.235)

  const removed = toggleMotionFocus(first.plan, { u: 0.5, v: 0.5 })
  assert.equal(removed.changed, true)
  assert.equal(removed.plan.focus.length, 0)

  const wide = toggleMotionFocus(makePlan({ width: 4000, height: 1000 }), { u: 0.5, v: 0.5 })
  assert.equal(wide.plan.focus[0]?.box?.[3], 0.5)
  const tall = toggleMotionFocus(makePlan({ width: 100, height: 1000 }), { u: 0.5, v: 0.5 })
  assert.deepEqual(tall.plan.focus[0]?.box, [0.36, 0.44, 0.28, 0.12])
  const invalid = toggleMotionFocus(base, { u: Number.NaN, v: 0.5 })
  assert.equal(invalid.changed, false)

  let plan = base
  const points = [
    [0.1, 0.1],
    [0.5, 0.1],
    [0.9, 0.1],
    [0.1, 0.5],
    [0.5, 0.5],
    [0.9, 0.5]
  ] as const
  for (const [u, v] of points) {
    const next = toggleMotionFocus(plan, { u, v })
    assert.equal(next.changed, true)
    plan = next.plan
  }
  assert.equal(plan.focus.length, 6)
  const seventh = toggleMotionFocus(plan, { u: 0.5, v: 0.75 })
  assert.equal(seventh.changed, false)
  assert.equal(seventh.plan.focus.length, 6)
})

test('成片命名、透明 .mov 与冲突加序号（大小写不敏感）', () => {
  assert.equal(motionOutputStem('/a/b/我的 截图.PNG', '聚光'), '我的 截图_运镜_聚光')
  assert.equal(motionOutputStem('/a/b/a.b.png', '侧滑'), 'a.b_运镜_侧滑')
  assert.equal(motionOutputExt('深色'), '.mp4')
  assert.equal(motionOutputExt('浅色'), '.mp4')
  assert.equal(motionOutputExt('透明'), '.mov')

  const reserved = new Set<string>()
  const existing = new Set([join('/tmp/out', '图_运镜_侧滑.mp4')])
  const exists = (candidate: string): boolean => existing.has(candidate.toLowerCase())
  const first = nextMotionOutputPath('/tmp/out', '/tmp/图.PNG', '侧滑', '深色', reserved, exists)
  assert.equal(first, join('/tmp/out', '图_运镜_侧滑_1.mp4'))
  const second = nextMotionOutputPath('/tmp/out', '/tmp/图.PNG', '侧滑', '深色', reserved, exists)
  assert.equal(second, join('/tmp/out', '图_运镜_侧滑_2.mp4'))
  const clear = nextMotionOutputPath('/tmp/out', '/tmp/图.png', '侧滑', '透明', reserved, (candidate) =>
    candidate === join('/tmp/out', '图_运镜_侧滑.mov')
  )
  assert.equal(clear, join('/tmp/out', '图_运镜_侧滑_1.mov'))
})

test('进度行解析与总进度折算：分析占 30%，渲染按录屏/截图折算', () => {
  assert.deepEqual(parseMotionProgressLine('分析 0.250'), { kind: '分析', value: 0.25 })
  assert.deepEqual(parseMotionProgressLine('进度 1.000\n'), { kind: '进度', value: 1 })
  assert.deepEqual(parseMotionProgressLine('进度 1.5'), { kind: '进度', value: 1 })
  assert.deepEqual(parseMotionProgressLine('分析 -0.2'), { kind: '分析', value: 0 })
  assert.equal(parseMotionProgressLine('进度 abc'), null)
  assert.equal(parseMotionProgressLine('分析'), null)
  assert.equal(parseMotionProgressLine(''), null)
  assert.ok(Math.abs(motionOverallProgress('分析', 0.5, true) - 0.15) < 1e-9)
  assert.ok(Math.abs(motionOverallProgress('进度', 0.5, true) - 0.65) < 1e-9)
  assert.equal(motionOverallProgress('进度', 0.5, false), 0.5)
})

test('错误转结论：显卡不行、读不了、尺寸不支持、写盘失败与去路径', () => {
  assert.equal(motionErrorReason('分析 0.500\n这台电脑的显卡用不了 Metal，没法渲染 3D'), MOTION_GPU_UNSUPPORTED)
  assert.equal(motionErrorReason('显卡坏了'), MOTION_GPU_UNSUPPORTED)
  assert.equal(motionErrorReason('读不了这张图：/tmp/a.png', '/tmp/a.png'), MOTION_BAD_IMAGE)
  assert.equal(motionErrorReason(MOTION_BAD_SIZE), MOTION_BAD_SIZE)
  assert.equal(motionErrorReason('出错了：编码器不支持这个尺寸'), MOTION_BAD_SIZE)
  assert.equal(
    motionErrorReason('编码失败：AVFoundation error'),
    '成片没有存下来，请检查磁盘空间后重试。'
  )
  assert.equal(
    motionErrorReason('编码失败：The file couldn’t be saved because you don’t have permission. /tmp/a.mp4'),
    '成片没有存下来，请检查磁盘空间后重试。'
  )
  assert.equal(
    motionErrorReason('这条线没有成功：/Users/a/图.png', '/Users/a/图.png'),
    '这条线没有成功'
  )
  assert.equal(motionErrorReason('未知的中文错误'), '未知的中文错误')
  assert.equal(motionErrorReason('Error: something bad happened'), '这个文件读不了，请换一个试试。')
  assert.equal(motionErrorReason(''), '运镜没有成功，请再试一次。')
  assert.equal(motionErrorReason('分析 0.500\n进度 1.000'), '运镜没有成功，请再试一次。')
})

test('preview JSON 解析：合法结构通过，缺字段或类型不对给中文结论', () => {
  const preview = motionPreviewFromJson(previewJson())
  assert.equal(preview.fps, 6)
  assert.equal(preview.layers, false)
  assert.equal(preview.plan.style, '侧滑')
  assert.equal(preview.frames.length, 1)

  const full = motionPreviewFromJson(
    previewJson({
      plan: makePlan({
        timeMap: [0, 1.5, 3],
        clicks: [{ t: 0.5, u: 0.25, v: 0.75 }],
        focus: [{ t: 1, u: 0.4, v: 0.6, zoom: 1.8, box: [0.2, 0.3, 0.4, 0.5] }]
      })
    })
  )
  assert.deepEqual(full.plan.timeMap, [0, 1.5, 3])
  assert.deepEqual(full.plan.clicks, [{ t: 0.5, u: 0.25, v: 0.75 }])
  assert.deepEqual(full.plan.focus[0]?.box, [0.2, 0.3, 0.4, 0.5])

  assert.throws(() => motionPreviewFromJson('{'), /预览数据/)
  assert.throws(() => motionPreviewFromJson('[]'), /预览数据/)
  assert.throws(() => motionPreviewFromJson(previewJson({ frames: null })), /预览数据/)
  assert.throws(() => motionPreviewFromJson(previewJson({ frames: [['a']] })), /预览数据/)
  assert.throws(() => motionPreviewFromJson(previewJson({ layers: 'yes' })), /预览数据/)
  const rawWithPlan = (extra: Record<string, unknown>): string =>
    JSON.stringify({ plan: { ...makePlan(), ...extra }, fps: 6, layers: false, frames: [] })
  assert.throws(
    () => motionPreviewFromJson(rawWithPlan({ focus: [{ t: 0, u: 0.5, v: 0.5 }] })),
    /预览数据/
  )
  assert.throws(
    () => motionPreviewFromJson(rawWithPlan({ focus: [{ t: 0, u: 0.5, v: 0.5, zoom: 1, box: [1, 'x'] }] })),
    /预览数据/
  )
})

test('录屏小图帧序号与小图路径：预览帧换算成片帧号后查 timeMap、1:1 回退与边界夹紧', () => {
  // 31 项 timeMap 对应 30fps 成片帧 0..30（每帧 1/10 秒原片）；6fps 预览第 6 帧 = 1 秒 = 成片第 30 帧
  const map = Array.from({ length: 31 }, (_, i) => i / 10)
  const mapped: MotionPreview = motionPreviewFromJson(previewJson({ plan: makePlan({ timeMap: map, fps: 30 }) }))
  assert.equal(motionFrameIndex(mapped, 0, 6, 60), 0)
  assert.equal(motionFrameIndex(mapped, 6, 6, 60), 18)
  assert.equal(motionFrameIndex(mapped, 5, 6, 60), 15)
  assert.equal(motionFrameIndex(mapped, 999, 6, 60), 18)
  assert.equal(motionFrameIndex(mapped, -5, 6, 60), 0)
  assert.equal(motionFrameIndex(mapped, 0, 6, 0), -1)
  assert.equal(motionFrameIndex(mapped, 6, 6, 2), 1)

  const empty: MotionPreview = motionPreviewFromJson(previewJson({ plan: makePlan({ timeMap: [], fps: 30 }) }))
  assert.equal(motionFrameIndex(empty, 6, 6, 24), 6)
  assert.equal(motionFrameIndex(empty, 999, 6, 24), 23)

  const direct: MotionPreview = motionPreviewFromJson(previewJson())
  assert.equal(motionFrameIndex(direct, 15, 6, 24), 15)
  assert.equal(motionFrameIndex(direct, 15, 6, 2), 1)
  assert.equal(motionFrameIndex(direct, 0, 6, 2), 0)

  // 6fps 预览 → 30fps 成片：先乘后除，避免 (idx / 6) * 30 的浮点下溢少算一帧
  const denseMap = Array.from({ length: 1200 }, (_, i) => i / 30)
  const dense: MotionPreview = motionPreviewFromJson(previewJson({ plan: makePlan({ timeMap: denseMap, fps: 30 }) }))
  assert.equal(motionFrameIndex(dense, 49, 30, 1000), 245)
  assert.equal(motionFrameIndex(dense, 98, 30, 1000), 490)
  assert.equal(motionFrameIndex(dense, 101, 30, 1000), 505)
  assert.equal(motionFrameIndex(dense, 193, 30, 1000), 965)
  assert.equal(motionFrameIndex(dense, 196, 30, 1000), 980)
  assert.equal(motionFrameFile('/tmp/frames', 0), join('/tmp/frames', '00001.jpg'))
  assert.equal(motionFrameFile('/tmp/frames', 9), join('/tmp/frames', '00010.jpg'))
  assert.equal(motionVideoFramePaths('/tmp/frames'), join('/tmp/frames', '%05d.jpg'))
})

test('随包程序探测判定与截图标尺：退出码 2 + 中文用法才可用，截图最长边缩到 1600', () => {
  assert.equal(motionProbeOk({ code: 2, stderr: '运镜：把录屏或截图做成 3D 运镜视频\n\n用法：\n  yunjing plan', aborted: false }), true)
  assert.equal(motionProbeOk({ code: 2, stderr: '运镜 用法：', aborted: true }), false)
  assert.equal(motionProbeOk({ code: 1, stderr: '运镜 用法：', aborted: false }), false)
  assert.equal(motionProbeOk({ code: null, stderr: '运镜 用法：', aborted: false }), false)
  assert.equal(motionProbeOk({ code: 2, stderr: '不认识的选项 --ffmpeg', aborted: false }), false)
  assert.equal(motionProbeOk({ code: 2, stderr: '用法：', aborted: false }), false)
  assert.equal(motionProbeOk({ code: 0, stderr: '', aborted: false }), false)

  assert.equal(MOTION_STILL_LONGEST, 1600)
  assert.deepEqual(motionStillSize(3200, 2000), { width: 1600, height: 1000 })
  assert.deepEqual(motionStillSize(1000, 3200), { width: 500, height: 1600 })
  assert.deepEqual(motionStillSize(800, 600), { width: 800, height: 600 })
  assert.deepEqual(motionStillSize(1600, 3200), { width: 800, height: 1600 })
  assert.deepEqual(motionStillSize(1601, 1000), { width: 1600, height: 999 })
  const filter = motionStillScaleFilter()
  assert.equal(filter.includes('1600'), true)
  assert.equal(filter.includes('force_original_aspect_ratio=decrease'), true)
})

test('取景器浮起层按原 focus 索引配对：跳过无框项也不压缩后续层', () => {
  const focus: MotionPlan['focus'] = [
    { t: 0, u: 0.5, v: 0.5, zoom: 1 },
    { t: 1, u: 0.5, v: 0.5, zoom: 1.5, box: [0, 0, 0.2, 0.2] },
    { t: 2, u: 0.5, v: 0.5, zoom: 2, box: [0.2, 0.2, 0.2, 0.2] }
  ]
  const row = [
    0.5, 0.5, 1, 0, 0, 0, 0.1,
    0.11, 1.11, 0.12, 0.13,
    0.21, 1.21, 0.22, 0.23,
    0.31, 1.31, 0.32, 0.33
  ]
  const pairs = matchMotionViewerLayers(focus, row, 3)
  assert.equal(pairs.length, 2)
  assert.equal(pairs[0]?.index, 1)
  assert.deepEqual(pairs[0]?.box, [0, 0, 0.2, 0.2])
  assert.deepEqual(pairs[0]?.layer, { lift: 0.21, scale: 1.21, pull: 0.22, dim: 0.23 })
  assert.equal(pairs[1]?.index, 2)
  assert.deepEqual(pairs[1]?.box, [0.2, 0.2, 0.2, 0.2])
  assert.deepEqual(pairs[1]?.layer, { lift: 0.31, scale: 1.31, pull: 0.32, dim: 0.33 })
  assert.deepEqual(matchMotionViewerLayers(focus, row, 1), [])
  assert.deepEqual(matchMotionViewerLayers(focus, row.slice(0, 15), 3).length, 1)
  assert.deepEqual(matchMotionViewerLayers(focus, undefined, 3), [])
  assert.deepEqual(matchMotionViewerLayers(focus, [0, 0, 1], 3), [])
})
