import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  K_WATERMARK_CYCLE_SECONDS,
  defaultWatermarkStyle,
  legacyWatermarkStyle,
  watermarkLooksSameAs,
  watermarkPresetName,
  watermarkPresetsFromJson,
  watermarkPresetsWith,
  watermarkStyleFromJson,
  watermarkStyleToJson,
  watermarkStyleWith
} from '../../contracts/watermark.ts'
import {
  isWatermarkImage,
  isWatermarkOverlayKey,
  isWatermarkVideo,
  watermarkBatchBaseName,
  watermarkBatchEntryName,
  watermarkBatchFolder,
  watermarkBatchNames,
  watermarkCanCopyAudio,
  watermarkCycleSeconds,
  watermarkFontSize,
  watermarkImageSize,
  watermarkOutputExtension,
  watermarkSingleName,
  watermarkStyledFontSize,
  watermarkUniqueName,
  formatFileSize
} from './rules.ts'

test('水印字号：中文按 1 字宽，其它按 0.55，面积约画面 1/150，限制 12~400', () => {
  const expected = Math.sqrt(1080 * 1920 / 150 / (2 * 1.25))
  assert.ok(Math.abs(watermarkFontSize(1080, 1920, '测试') - expected) < 0.01)
  assert.ok(watermarkFontSize(1000, 1000, 'a') > watermarkFontSize(1000, 1000, 'ab'))
  assert.equal(watermarkFontSize(0, 0, '字'), 12)
  assert.equal(watermarkFontSize(100, 100, ''), 12)
  assert.equal(watermarkFontSize(10, 10, '字'), 12)
  const huge = watermarkFontSize(100000, 100000, '字')
  assert.equal(huge, 400)
  const style = watermarkStyleWith(defaultWatermarkStyle(), { scale: 2 })
  assert.ok(Math.abs(watermarkStyledFontSize(style, 1080, 1920, '测试') - expected * 2) < 0.02)
  const tile = watermarkStyleWith(style, { placement: 'tile', scale: 1 })
  assert.ok(
    Math.abs(watermarkStyledFontSize(tile, 1080, 1920, '测试') - expected * 0.6) < 0.02
  )
})

test('周期：一直显示固定 5 秒，否则显示加隐藏；默认 5 秒、显示 2 秒、隐藏 3 秒', () => {
  const base = defaultWatermarkStyle()
  assert.equal(base.show, 2)
  assert.equal(base.hide, 3)
  assert.equal(watermarkCycleSeconds(base), 5)
  assert.equal(watermarkCycleSeconds(watermarkStyleWith(base, { show: 4, hide: 6 })), 10)
  assert.equal(watermarkCycleSeconds({ ...base, always: true }), K_WATERMARK_CYCLE_SECONDS)
})

test('图片水印大小：面积约画面 1/60、长边不超短边 90%（平铺 45%）、支持倍数与 1 像素兜底', () => {
  const style = defaultWatermarkStyle()
  const size = watermarkImageSize(style, 1080, 1920, 500, 500)
  assert.ok(Math.abs(size.width - 185.9) < 0.1 && Math.abs(size.height - 185.9) < 0.1)
  const doubled = watermarkImageSize({ ...style, scale: 2 }, 1080, 1920, 500, 500)
  assert.ok(Math.abs(doubled.width - size.width * 2) < 0.2)
  const tile = watermarkImageSize(
    { ...style, placement: 'tile' },
    1080,
    1920,
    500,
    500
  )
  assert.ok(Math.abs(tile.width - size.width * 0.6) < 0.2)
  const banner = watermarkImageSize(style, 1080, 1920, 2000, 10)
  assert.ok(Math.abs(banner.height - 4.86) < 0.01)
  const tileBanner = watermarkImageSize({ ...style, placement: 'tile' }, 1080, 1920, 2000, 10)
  assert.ok(Math.abs(tileBanner.width - 486) < 0.5)
  assert.deepEqual(watermarkImageSize(style, 0, 0, 500, 500), { width: 1, height: 1 })
})

test('输出扩展名与命名：保留 mp4/mov/mkv，其它输出 mp4；单文件与批量文件夹时间戳', () => {
  assert.equal(watermarkOutputExtension('/v/a.MOV'), '.mov')
  assert.equal(watermarkOutputExtension('/v/a.mkv'), '.mkv')
  assert.equal(watermarkOutputExtension('/v/a.rmvb'), '.mp4')
  assert.equal(watermarkOutputExtension('/v/a.wmv'), '.mp4')
  const now = new Date(2026, 10, 29, 8, 5, 3)
  assert.equal(watermarkSingleName('/v/采访.mp4', now), '采访_水印_20261129_080503.mp4')
  assert.equal(watermarkSingleName('/v/老片.rmvb', now), '老片_水印_20261129_080503.mp4')
  assert.equal(watermarkSingleName('/v/坏:名?.mp4', now), '坏_名__水印_20261129_080503.mp4')
  assert.equal(watermarkBatchFolder(now), '水印视频_20261129_080503')
  assert.equal(watermarkBatchBaseName('/v/采访.MOV'), '采访_水印')
  assert.equal(watermarkBatchEntryName('/v/老片.rmvb'), '老片_水印.mp4')
})

test('批量重名追加 _1、_2（大小写不敏感），单个成品重名找空位', () => {
  assert.deepEqual(watermarkBatchNames(['/a/采访.mp4', '/b/采访.MP4', '/c/采访.mp4']), [
    '采访_水印.mp4',
    '采访_水印_1.mp4',
    '采访_水印_2.mp4'
  ])
  const exists = (name: string): boolean => name === 'a_水印.mp4' || name === 'a_水印_1.mp4'
  assert.equal(watermarkUniqueName('a_水印.mp4', exists), 'a_水印_2.mp4')
  const always = (): boolean => true
  assert.equal(watermarkUniqueName('a.mp4', (name) => name !== 'a_3.mp4'), 'a_3.mp4')
  assert.throws(() => watermarkUniqueName('a.mp4', always))
})

test('格式类型判断：视频 15 种扩展名、图片 4 种，叠图 key 只留安全片段', () => {
  assert.equal(isWatermarkVideo('/a.mkv'), true)
  assert.equal(isWatermarkVideo('/a.M2TS'), true)
  assert.equal(isWatermarkVideo('/a.mp3'), false)
  assert.equal(isWatermarkImage('/a.png'), true)
  assert.equal(isWatermarkImage('/a.jpeg'), true)
  assert.equal(isWatermarkImage('/a.gif'), false)
  assert.equal(isWatermarkVideo('/a.mp4'), true)
  assert.equal(isWatermarkOverlayKey('wm_abc-1'), true)
  assert.equal(isWatermarkOverlayKey('../x'), false)
  assert.equal(isWatermarkOverlayKey(''), false)
})

test('样式默认与序列化：默认值与飞剪一致；越界收拢；非法字段回退', () => {
  const base = defaultWatermarkStyle()
  assert.equal(base.color, 0xffffff)
  assert.equal(base.opacity, 0.5)
  assert.equal(base.scale, 1)
  assert.equal(base.angle, 21)
  assert.equal(base.bold, false)
  assert.equal(base.edge, 'shadow')
  assert.equal(base.placement, 'roam')
  assert.equal(base.anchor, 'bottomRight')
  assert.equal(base.density, 'normal')
  assert.equal(base.always, false)
  assert.equal(legacyWatermarkStyle().color, 0x000000)
  assert.equal(legacyWatermarkStyle().edge, 'none')
  assert.deepEqual(watermarkStyleFromJson(watermarkStyleToJson(base)), base)

  const parsed = watermarkStyleFromJson({
    color: 0xff0000,
    opacity: 5,
    scale: 0,
    angle: 99,
    bold: 'yes',
    edge: 'nope',
    placement: 'fixed',
    anchor: 'top',
    density: 'dense',
    always: true,
    show: 0,
    hide: 999
  })
  assert.equal(parsed.color, 0xff0000)
  assert.equal(parsed.opacity, 1)
  assert.equal(parsed.scale, 0.5)
  assert.equal(parsed.angle, 45)
  assert.equal(parsed.bold, false)
  assert.equal(parsed.edge, 'shadow')
  assert.equal(parsed.placement, 'fixed')
  assert.equal(parsed.anchor, 'top')
  assert.equal(parsed.density, 'dense')
  assert.equal(parsed.always, true)
  assert.equal(parsed.show, 1)
  assert.equal(parsed.hide, 120)
  assert.deepEqual(watermarkStyleFromJson('bad'), base)
  assert.equal(watermarkStyleFromJson({ color: -1 }).color, 0xffffff)
  assert.equal(watermarkStyleFromJson({ color: 0x1ffffff }).color, 0xffffff)
})

test('预览是否一样：节奏和随机位置不影响；固定位置看九宫格；摆法或外观变化要重画', () => {
  const base = defaultWatermarkStyle()
  assert.equal(watermarkLooksSameAs(base, { ...base, show: 5, hide: 10, always: true }), true)
  assert.equal(watermarkLooksSameAs(base, { ...base, opacity: 0.7 }), false)
  assertEqualsFixed()
  function assertEqualsFixed(): void {
    const fixed = watermarkStyleWith(base, { placement: 'fixed', anchor: 'topLeft' })
    assert.equal(watermarkLooksSameAs(fixed, { ...fixed, anchor: 'bottomRight' }), false)
    assert.equal(watermarkLooksSameAs(fixed, { ...fixed, show: 1 }), true)
    assert.equal(watermarkLooksSameAs(fixed, { ...fixed, placement: 'roam' }), false)
  }
})

test('预设名称：空白折叠、trim、按可见字符截 12 个，表情与旗帜不拆半', () => {
  assert.equal(watermarkPresetName('  右下角\n白字  '), '右下角 白字')
  assert.equal(watermarkPresetName('一二三四五六七八九十一二三四'), '一二三四五六七八九十一二')
  assert.equal(watermarkPresetName('   '), '')
  assert.equal(
    watermarkPresetName('一二三四五六七八九十一👨‍👩‍👧‍👦🇨🇳'),
    '一二三四五六七八九十一👨‍👩‍👧‍👦'
  )
})

test('预设保存：同名替换、满 12 套拒新但可换同名；读取跳过坏项/空名/重名并最多 12 套', () => {
  const style = defaultWatermarkStyle()
  let presets: { name: string; style: typeof style }[] = []
  for (let i = 0; i < 12; i += 1) {
    presets = watermarkPresetsWith(presets, {
      name: `样式${i}`,
      style: { ...style, opacity: 0.1 * (i + 1) }
    })!
  }
  assert.equal(presets.length, 12)
  assert.equal(watermarkPresetsWith(presets, { name: '第十三套', style }), null)
  const replaced = watermarkPresetsWith(presets, { name: '样式3', style: { ...style, bold: true } })
  assert.equal(replaced!.length, 12)
  assert.equal(replaced![3]!.style.bold, true)
  assert.equal(presets[3]!.style.bold, false)

  const raw = [
    { name: '  白字  ', style: { color: 0xffffff } },
    { name: '', style: {} },
    'bad',
    { name: '白字', style: {} },
    { name: '黑字', style: { opacity: 0.2 } }
  ]
  const loaded = watermarkPresetsFromJson(raw)
  assert.deepEqual(
    loaded.map((item) => item.name),
    ['白字', '黑字']
  )
  assert.equal(loaded[0]!.style.color, 0xffffff)
  assert.equal(loaded[1]!.style.opacity, 0.2)
  assert.deepEqual(watermarkPresetsFromJson('x'), [])
  assert.equal(watermarkPresetsFromJson(Array(20).fill({ name: 'x', style: {} })).length, 1)
  const many = Array.from({ length: 20 }, (_, i) => ({ name: `p${i}`, style: {} }))
  assert.equal(watermarkPresetsFromJson(many).length, 12)
})

test('音频拷贝规则：未知按可拷贝；mkv 都可；mp4 族只留常见编码', () => {
  assert.equal(watermarkCanCopyAudio(null, '/out/a.mp4'), true)
  assert.equal(watermarkCanCopyAudio('flac', '/out/a.mkv'), true)
  assert.equal(watermarkCanCopyAudio('aac', '/out/a.mp4'), true)
  assert.equal(watermarkCanCopyAudio('mp3', '/out/a.MOV'), true)
  assert.equal(watermarkCanCopyAudio('flac', '/out/a.mp4'), false)
  assert.equal(watermarkCanCopyAudio('wmav2', '/out/a.mov'), false)
})

test('文件大小显示：两位小数，按 B/KB/MB/GB/TB 换单位', () => {
  assert.equal(formatFileSize(0), '0.00 B')
  assert.equal(formatFileSize(1536), '1.50 KB')
  assert.equal(formatFileSize(12.34 * 1024 * 1024), '12.34 MB')
})
