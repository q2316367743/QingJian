import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  defaultWatermarkStyle,
  legacyWatermarkStyle,
  watermarkStyleWith
} from '../../contracts/watermark.ts'
import { clearWatermarkTemp, overlayWriteError, storeWatermarkOverlay } from './overlay.ts'
import {
  fixedWatermarkPosition,
  perCyclePosition,
  pngSize,
  watermarkArgs,
  watermarkBaseFilter,
  watermarkFilterGraph,
  watermarkOverlayFilter,
  watermarkPreviewFrameArgs,
  watermarkRotateFilter,
  WATERMARK_HDR_TO_SDR_FILTER,
  watermarkZoomCrop
} from './rules.ts'

test('随机叠加位置：按周期序号伪随机、落在中间一半、按画面 clamp、按节奏定时显示', () => {
  const style = defaultWatermarkStyle()
  const filter = watermarkOverlayFilter(perCyclePosition(3), { style })
  assert.ok(filter.includes('floor(t/5)+3'))
  assert.ok(filter.includes("enable='lt(mod(t,5),2)'"))
  assert.ok(filter.includes("x='clip(W/4+("))
  assert.ok(filter.includes(')*W/2-w/2,0,max(0,W-w))'))
  assert.ok(filter.includes(')*H/2-h/2,0,max(0,H-h))'))
  assert.ok(filter.includes('12.9898') && filter.includes('78.233'))
  const other = watermarkOverlayFilter(perCyclePosition(4), { style, timed: false })
  assert.equal(other.includes('enable='), false)
  assert.ok(other.includes('floor(t/5)+4'))
  assert.ok(filter !== other)
})

test('固定九宫格位置：贴边留短边 4% 并 clip，正中居中', () => {
  const base = watermarkStyleWith(defaultWatermarkStyle(), { placement: 'fixed' })
  const topLeft = watermarkOverlayFilter(perCyclePosition(3), {
    style: { ...base, anchor: 'topLeft' },
    timed: false
  })
  assert.equal(
    topLeft,
    "overlay=x='clip(min(W,H)*0.04,0,max(0,W-w))':y='clip(min(W,H)*0.04,0,max(0,H-h))'"
  )
  const bottomRight = watermarkOverlayFilter(perCyclePosition(3), {
    style: { ...base, anchor: 'bottomRight' },
    timed: false
  })
  assert.equal(
    bottomRight,
    "overlay=x='clip(W-w-min(W,H)*0.04,0,max(0,W-w))':y='clip(H-h-min(W,H)*0.04,0,max(0,H-h))'"
  )
  const center = watermarkOverlayFilter(perCyclePosition(3), {
    style: { ...base, anchor: 'center' },
    timed: true
  })
  assert.ok(center.startsWith("overlay=x='clip((W-w)/2,0,max(0,W-w))':y='clip((H-h)/2,0,max(0,H-h))'"))
  assert.ok(center.includes('enable='))
  const fixedPoint = watermarkOverlayFilter(fixedWatermarkPosition(0.5, 0), {
    style: defaultWatermarkStyle(),
    timed: false
  })
  assert.ok(fixedPoint.includes("W/4+(0.5000)*W/2-w/2"))
  assert.ok(fixedPoint.includes("H/4+(0.0000)*H/2-h/2"))
})

test('平铺与一直显示：从左上角盖满且不受时间开关影响', () => {
  const style = defaultWatermarkStyle()
  const tile = watermarkOverlayFilter(perCyclePosition(7), {
    style: { ...style, placement: 'tile', always: true }
  })
  assert.equal(tile, "overlay=x='0':y='0'")
  const always = watermarkOverlayFilter(perCyclePosition(7), {
    style: { ...style, always: true }
  })
  assert.equal(always.includes('enable='), false)
  assert.ok(always.includes('floor(t/5)+7'))
  const custom = watermarkOverlayFilter(perCyclePosition(7), {
    style: { ...style, show: 4, hide: 6 }
  })
  assert.ok(custom.includes("enable='lt(mod(t,10),4)'"))
  assert.ok(custom.includes('floor(t/10)+7'))
})

test('滤镜图：底图偶数化、非平铺缩放旋转与透明度、平铺 scale2ref、HDR 10 位与转普通画面', () => {
  const style = defaultWatermarkStyle()
  const one = watermarkFilterGraph({
    style,
    seed: 7,
    overlayWidth: 186,
    overlayHeight: 120
  })
  assert.ok(one.base.includes('[0:V:0]scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1[base]'))
  assert.ok(one.prepare.includes('scale=186:120:flags=lanczos'))
  assert.ok(one.prepare.includes(watermarkRotateFilter(style)))
  assert.ok(one.prepare.includes('colorchannelmixer=aa=0.5'))
  assert.ok(one.graph.endsWith('format=yuv420p[v]'))
  assert.ok(one.graph.includes('overlay=x='))
  const tile = watermarkFilterGraph({
    style: { ...style, placement: 'tile' },
    seed: 1
  })
  assert.ok(tile.prepare === '[1:v]format=rgba,colorchannelmixer=aa=0.5[wm0];')
  assert.ok(tile.graph.includes('[wm0][base]scale2ref[wm][fit];[fit][wm]'))
  assert.ok(!tile.graph.includes('rotate='))
  const hdr = watermarkFilterGraph({ style, seed: 1, keepHdr: true, toSdr: true })
  assert.ok(hdr.base.includes(WATERMARK_HDR_TO_SDR_FILTER))
  assert.ok(hdr.base.includes('format=yuv420p10le'))
  assert.ok(hdr.graph.includes(':format=yuv420p10'))
  assert.ok(hdr.graph.endsWith('format=yuv420p10le[v]'))
  assert.ok(watermarkBaseFilter({ keepHdr: false }).includes('setsar=1[base]'))
})

test('成片参数：编码段、音频拷贝或 AAC、无音轨不带音频、mp4 族加 faststart', () => {
  const input = '/src/a.mov'
  const output = '/out/a_水印.mp4'
  const overlayPng = '/tmp/wm.png'
  const style = defaultWatermarkStyle()
  const copy = watermarkArgs({
    input,
    overlayPng,
    output,
    encoder: 'x264',
    seed: 5,
    style,
    copyAudio: true,
    hasAudio: true
  })
  assert.deepEqual(copy.slice(0, 6), ['-y', '-loglevel', 'error', '-i', input, '-i'])
  assert.equal(copy[6], overlayPng)
  const joined = copy.join(' ')
  assert.ok(joined.includes('-map [v] -map 0:a?'))
  assert.ok(joined.includes('-c:v libx264'))
  assert.ok(joined.includes('-crf 20'))
  assert.ok(joined.includes('-c:a copy'))
  assert.ok(!joined.includes('-c:a aac'))
  assert.ok(joined.includes('-movflags +faststart'))
  assert.equal(copy[copy.length - 1], output)

  const aac = watermarkArgs({
    input,
    overlayPng,
    output: '/out/a.mkv',
    encoder: 'x264',
    seed: 5,
    style,
    copyAudio: false,
    hasAudio: true
  }).join(' ')
  assert.ok(aac.includes('-c:a aac -b:a 192k'))
  assert.ok(!aac.includes('-movflags'))

  const silent = watermarkArgs({
    input,
    overlayPng,
    output: '/out/a.mp4',
    encoder: 'x264',
    seed: 5,
    style: legacyWatermarkStyle(),
    copyAudio: false,
    hasAudio: false
  })
  const silentJoined = silent.join(' ')
  assert.ok(silentJoined.includes('-an'))
  assert.ok(!silentJoined.includes('0:a?'))
  assert.ok(!silentJoined.includes('-c:a'))
  assert.ok(silentJoined.includes('-movflags +faststart'))
})

test('预览抽帧：默认长边 1280，看原大小不缩小；时间保留三位小数', () => {
  const full = watermarkPreviewFrameArgs({
    input: '/v/a.mp4',
    output: '/tmp/p.jpg',
    seconds: 12.345,
    fullSize: true
  })
  const fullFilter = full[full.indexOf('-filter_complex') + 1]!
  assert.ok(fullFilter.endsWith('setsar=1[base];[base]null[v]'))
  assert.ok(full.includes('-ss'))
  assert.equal(full[full.indexOf('-ss') + 1], '12.345')
  assert.equal(full[full.length - 1], '/tmp/p.jpg')
  const preview = watermarkPreviewFrameArgs({
    input: '/v/a.mp4',
    output: '/tmp/p.jpg',
    seconds: 0,
    toSdr: true
  })
  const filter = preview[preview.indexOf('-filter_complex') + 1]!
  assert.ok(filter.includes(WATERMARK_HDR_TO_SDR_FILTER))
  assert.ok(
    filter.includes(
      "scale=w='if(gte(iw,ih),min(iw,1280),-2)':h='if(gte(iw,ih),-2,min(ih,1280))',setsar=1[v]"
    )
  )
})

test('PNG 尺寸读取：按文件头大端读宽高，非法/过短返回空', () => {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, 1280)
  view.setUint32(20, 720)
  assert.deepEqual(pngSize(bytes), { width: 1280, height: 720 })
  assert.equal(pngSize(bytes.slice(0, 12)), null)
  const bad = bytes.slice()
  bad[0] = 0
  assert.equal(pngSize(bad), null)
})

test('看原大小裁切：按水印位置取一块，固定九宫格/随机/平铺/小画面都不出界', () => {
  const base = defaultWatermarkStyle()
  const random = watermarkZoomCrop({
    style: base,
    frameWidth: 3840,
    frameHeight: 2160,
    viewWidth: 800,
    viewHeight: 440,
    x: 0.5,
    y: 0.5
  })
  assert.deepEqual(random, { width: 800, height: 440, x: 1520, y: 860 })
  const corner = watermarkZoomCrop({
    style: base,
    frameWidth: 3840,
    frameHeight: 2160,
    viewWidth: 800,
    viewHeight: 440,
    x: 0,
    y: 1
  })
  assert.deepEqual(corner, { width: 800, height: 440, x: 560, y: 1400 })
  const fixed = watermarkStyleWith(base, { placement: 'fixed' })
  assert.deepEqual(
    watermarkZoomCrop({
      style: { ...fixed, anchor: 'topLeft' },
      frameWidth: 3840,
      frameHeight: 2160,
      viewWidth: 800,
      viewHeight: 440,
      x: 0,
      y: 0
    }),
    { width: 800, height: 440, x: 0, y: 0 }
  )
  assert.deepEqual(
    watermarkZoomCrop({
      style: { ...fixed, anchor: 'bottomRight' },
      frameWidth: 3840,
      frameHeight: 2160,
      viewWidth: 800,
      viewHeight: 440,
      x: 0,
      y: 0
    }),
    { width: 800, height: 440, x: 3040, y: 1720 }
  )
  assert.equal(
    watermarkZoomCrop({
      style: { ...fixed, anchor: 'top' },
      frameWidth: 3840,
      frameHeight: 2160,
      viewWidth: 800,
      viewHeight: 440,
      x: 0,
      y: 0
    }).y,
    0
  )
  assert.equal(
    watermarkZoomCrop({
      style: { ...base, placement: 'tile' },
      frameWidth: 3840,
      frameHeight: 2160,
      viewWidth: 800,
      viewHeight: 440,
      x: 0,
      y: 1
    }).x,
    1520
  )
  assert.deepEqual(
    watermarkZoomCrop({
      style: base,
      frameWidth: 640,
      frameHeight: 360,
      viewWidth: 800,
      viewHeight: 440,
      x: 0,
      y: 0
    }),
    { width: 640, height: 360, x: 0, y: 0 }
  )
})

test('覆盖图同 key 重复写入：原子替换为最新内容，清理后临时目录移除', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qj-watermark-overlay-'))
  const overlays = new Map<string, string>()
  const overlayDir = join(dir, 'overlays')
  const key = 'wm_1_repeat'
  try {
    await storeWatermarkOverlay(overlayDir, overlays, { key, data: fakePng(320, 180) })
    const target = overlays.get(key)!
    const first = await readFile(target)
    await storeWatermarkOverlay(overlayDir, overlays, { key, data: fakePng(640, 360) })
    const second = await readFile(target)
    assert.equal(first.readUInt32BE(16), 320)
    assert.equal(first.readUInt32BE(20), 180)
    assert.equal(second.readUInt32BE(16), 640)
    assert.equal(second.readUInt32BE(20), 360)
    await clearWatermarkTemp(dir, overlays)
    assert.equal(overlays.size, 0)
    await assert.rejects(stat(dir))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('覆盖图写入失败映射为中文结论，不透传路径或系统错误消息', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qj-watermark-overlay-'))
  const blocked = join(dir, 'occupied')
  await writeFile(blocked, 'x')
  try {
    await assert.rejects(
      storeWatermarkOverlay(blocked, new Map(), { key: 'wm_1', data: fakePng(10, 10) }),
      (error: unknown) => {
        assert.ok(error instanceof Error)
        assert.ok(/[\u3400-\u9fff]/.test(error.message))
        assert.equal(error.message.includes(dir), false)
        assert.equal(error.message.includes('EEXIST'), false)
        return true
      }
    )
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
    assert.equal(overlayWriteError(full).message, '磁盘空间不足，请清理后重试。')
    const unknown = overlayWriteError(new Error(`EACCES: permission denied, open '${blocked}'`))
    assert.equal(unknown.message, '水印图还没准备好，请稍后再试。')
    assert.equal(unknown.message.includes(blocked), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

function fakePng(width: number, height: number): string {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return Buffer.from(bytes).toString('base64')
}
