import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PhoneModel,
  argbToCss,
  phoneBrands,
  phoneLayoutOf,
  phoneModelByFrameKey,
  phoneSpecById,
  phoneSpecs
} from '../../contracts/frame-phone.ts'
import {
  TRANSPARENT_CANDIDATES,
  framedImageArgs,
  framedVideoArgs,
  hdrToSdrFilter,
  hdrToSdrTestArgs,
  hdrTransferOf,
  isProtectImage,
  isProtectVideo,
  roundedMaskArgs,
  screenChain,
  transparentTestArgs,
  transparentVideoArgs
} from './rules.ts'
import {
  collageShrink,
  framedBatchFolder,
  framedImageShrink,
  framedOutputName,
  imageCollageArgs,
  imageCollageLayout,
  imageCollageName,
  kCollageTargetBytes,
  kFramedImageTargetBytes,
  parseFrameRate,
  pngSizeOf,
  scalePngArgs,
  videoCollageArgs,
  videoCollageLayout,
  videoCollageName
} from './rules-collage.ts'
import { parseFrameProbe } from './probe.ts'

function baseModel(): PhoneModel {
  return PhoneModel.parse('iphone16pro/沙漠色钛金属')
}

function filterOf(args: string[]): string {
  const index = args.indexOf('-filter_complex')
  return index >= 0 ? args[index + 1] ?? '' : ''
}

function vfOf(args: string[]): string {
  const index = args.indexOf('-vf')
  return index >= 0 ? args[index + 1] ?? '' : ''
}

test('机型数据：iPhone 16 Pro 尺寸与屏幕出血，全部机型配色布局合法', () => {
  const spec = phoneSpecById('iphone16pro')
  assert.ok(spec !== null)
  assert.equal(spec.finishes.length, 4)
  const model = new PhoneModel(spec)
  assert.equal(model.frameWidth, 1326)
  assert.equal(model.frameHeight, 2742)
  assert.equal(model.screenX, 58)
  assert.equal(model.screenY, 58)
  assert.equal(model.screenWidth, 1210)
  assert.equal(model.screenHeight, 2626)
  assert.equal(model.cornerRadius, 188)

  for (const item of phoneSpecs) {
    const layout = phoneLayoutOf(item)
    const minBorder = (item.metal + 0.35) * layout.pxPerMm
    assert.ok(layout.border >= minBorder - 0.01, item.id)
    for (const finish of item.finishes) {
      const portrait = new PhoneModel(item, finish)
      assert.ok(portrait.screenX > 0, item.id)
      assert.ok(portrait.screenY > 0, item.id)
      assert.ok(portrait.screenX + portrait.screenWidth < portrait.frameWidth, item.id)
      assert.ok(portrait.screenY + portrait.screenHeight < portrait.frameHeight, item.id)
      const wide = portrait.orientedFor(1, 0)
      assert.equal(wide.landscape, true)
      assert.ok(wide.screenX > 0, item.id)
      assert.ok(wide.screenX + wide.screenWidth < wide.frameWidth, item.id)
      assert.ok(wide.screenY + wide.screenHeight < wide.frameHeight, item.id)
    }
  }
})

test('横放换算：竖屏点坐标逆时针转 90°，屏幕与圆角保持一致', () => {
  const portrait = baseModel()
  const wide = portrait.orientedFor(1, 0)
  assert.equal(portrait.landscape, false)
  assert.equal(wide.landscape, true)
  assert.equal(wide.frameWidth, portrait.frameHeight)
  assert.equal(wide.frameHeight, portrait.frameWidth)
  assert.equal(wide.screenX, portrait.screenY)
  assert.equal(wide.screenY, portrait.frameWidth - portrait.screenX - portrait.screenWidth)
  assert.equal(wide.screenWidth, portrait.screenHeight)
  assert.equal(wide.screenHeight, portrait.screenWidth)
  assert.equal(wide.cornerRadius, portrait.cornerRadius)

  assert.equal(portrait.orientedFor(120, 200).landscape, false)
  assert.equal(portrait.orientedFor(200, 120).landscape, true)
  assert.equal(portrait.orientedFor(120, 120).landscape, false)
  assert.equal(portrait.orientedFor(null, null).landscape, false)
  assert.equal(wide.orientedFor(200, 120).landscape, true)
})

test('机型清单：id 唯一、配色不重名、品牌顺序固定，key 与 frameKey 解析', () => {
  const ids = new Set<string>()
  for (const spec of phoneSpecs) {
    assert.equal(ids.has(spec.id), false, spec.id)
    ids.add(spec.id)
    const names = new Set(spec.finishes.map((finish) => finish.name))
    assert.equal(names.size, spec.finishes.length, spec.id)
    assert.ok(spec.finishes.length >= 3 && spec.finishes.length <= 5, spec.id)
  }
  assert.deepEqual(phoneBrands, ['苹果', '小米', '华为', 'vivo', 'OPPO', '荣耀', '一加'])

  const standard = PhoneModel.standard()
  assert.equal(PhoneModel.parse(null).key, standard.key)
  assert.equal(PhoneModel.parse('ios').key, standard.key)
  assert.equal(PhoneModel.parse('').key, standard.key)

  const first = new PhoneModel(phoneSpecs[0]!)
  assert.equal(PhoneModel.parse(first.key).key, first.key)

  const xiaomi = phoneSpecById('xiaomi15')
  assert.ok(xiaomi !== null)
  const xiaomiModel = PhoneModel.parse('xiaomi15/金色')
  assert.equal(xiaomiModel.spec.id, 'xiaomi15')
  assert.equal(xiaomiModel.finish.name, xiaomi?.finishes[0]?.name)

  const picked = new PhoneModel(baseModel().spec, baseModel().spec.finishes[1])
  assert.equal(picked.key, `iphone16pro/${picked.finish.name}`)
  assert.equal(picked.frameKey, 'iphone16pro_1')
  assert.equal(picked.orientedFor(1, 0).frameKey, 'iphone16pro_1_横')
  assert.equal(PhoneModel.parse(picked.key).finish.name, picked.finish.name)
})

test('壳图 key 校验：只认清单机型与有效配色序号，带横放标记', () => {
  const portrait = phoneModelByFrameKey('iphone16pro_0')
  assert.ok(portrait !== null)
  assert.equal(portrait?.spec.id, 'iphone16pro')
  assert.equal(portrait?.landscape, false)
  const landscape = phoneModelByFrameKey('iphone16pro_3_横')
  assert.ok(landscape !== null)
  assert.equal(landscape?.finish.name, baseModel().spec.finishes[3]?.name)
  assert.equal(landscape?.landscape, true)
  assert.equal(phoneModelByFrameKey('iphone16pro_4'), null)
  assert.equal(phoneModelByFrameKey('iphone16pro_0_x'), null)
  assert.equal(phoneModelByFrameKey('unknown_0'), null)
  assert.equal(phoneModelByFrameKey(null), null)
  assert.equal(argbToCss(0x80ffffff, 0.5), 'rgba(255, 255, 255, 0.2510)')
})

test('扩展名判断：图片与视频各认各的扩展名，大小写不敏感', () => {
  assert.equal(isProtectImage('/a/b.WEBP'), true)
  assert.equal(isProtectImage('/a/b.png'), true)
  assert.equal(isProtectImage('/a/b.heic'), false)
  assert.equal(isProtectImage('/a/b.mp4'), false)
  assert.equal(isProtectVideo('/a/b.flv'), true)
  assert.equal(isProtectVideo('/a/b.MOV'), true)
  assert.equal(isProtectVideo('/a/b.webm'), false)
  assert.equal(isProtectVideo('/a/b.jpg'), false)
})

test('图片拼贴布局：2~3 张横排、横放上下排、4 张以上网格，间距 50', () => {
  assert.deepEqual(imageCollageLayout(3, 100, 200), {
    width: 400,
    height: 200,
    positions: [
      { x: 0, y: 0 },
      { x: 150, y: 0 },
      { x: 300, y: 0 }
    ]
  })
  assert.deepEqual(imageCollageLayout(3, 200, 100), {
    width: 200,
    height: 400,
    positions: [
      { x: 0, y: 0 },
      { x: 0, y: 150 },
      { x: 0, y: 300 }
    ]
  })
  assert.deepEqual(imageCollageLayout(5, 100, 200), {
    width: 400,
    height: 450,
    positions: [
      { x: 0, y: 0 },
      { x: 150, y: 0 },
      { x: 300, y: 0 },
      { x: 0, y: 250 },
      { x: 150, y: 250 }
    ]
  })
  const args = imageCollageArgs({
    inputs: ['/tmp/a.png', '/tmp/b.png'],
    width: 400,
    height: 200,
    positions: [
      { x: 0, y: 0 },
      { x: 150, y: 0 }
    ],
    output: '/tmp/out.png'
  })
  const filters = filterOf(args)
  assert.ok(args.includes('-frames:v'))
  assert.ok(args.includes('-update'))
  assert.ok(filters.includes('overlay=0:0:format=auto'))
  assert.ok(filters.includes('overlay=150:0:format=auto'))
  assert.ok(filters.includes('[c2]'))
  const scaled = imageCollageArgs({
    inputs: ['/tmp/a.png'],
    width: 300,
    height: 200,
    positions: [{ x: 0, y: 0 }],
    output: '/tmp/out.png',
    scale: 0.5,
    itemWidth: 100
  })
  assert.ok(filterOf(scaled).includes('[0:v]scale=100:-1:flags=lanczos[s0]'))
  const scalePng = scalePngArgs({ input: '/tmp/a.png', output: '/tmp/b.png', scale: 0.45 })
  assert.ok(vfOf(scalePng).includes("scale='max(100,trunc(iw*0.4500))':-1:flags=lanczos"))
})

test('视频拼贴布局：2 个上下居中、3 个上一下二、4 个田字格，越界报错', () => {
  const model = baseModel()
  const two = videoCollageLayout([16 / 9, 9 / 16], model)
  assert.equal(two.length, 2)
  for (const tile of two) {
    assert.equal(tile.width % 2, 0)
    assert.equal(tile.height % 2, 0)
    assert.ok(tile.x >= model.screenX)
    assert.ok(tile.y >= model.screenY)
    assert.ok(tile.x + tile.width <= model.screenX + model.screenWidth)
    assert.ok(tile.y + tile.height <= model.screenY + model.screenHeight)
  }
  const center = model.screenX + model.screenWidth / 2
  assert.ok(Math.abs(two[1]!.x + two[1]!.width / 2 - center) <= 2)

  const three = videoCollageLayout([9 / 16, 9 / 16, 9 / 16], model)
  assert.equal(three.length, 3)
  assert.ok(three[0]!.y < three[1]!.y)
  assert.equal(three[1]!.y, three[2]!.y)
  assert.ok(three[1]!.x < three[2]!.x)

  const four = videoCollageLayout([1, 1, 1, 1], model)
  assert.equal(four.length, 4)
  for (const tile of four) {
    assert.equal(tile.width % 2, 0)
    assert.equal(tile.height % 2, 0)
  }
  assert.equal(four[0]!.y, four[1]!.y)
  assert.equal(four[2]!.x, four[0]!.x)

  const badMessage = (error: unknown): boolean =>
    error instanceof Error && error.message.includes('视频拼贴功能支持 2–4 个视频')
  assert.throws(() => videoCollageLayout([1], model), badMessage)
  assert.throws(() => videoCollageLayout([1, 1, 1, 1, 1], model), badMessage)
})

test('视频拼贴参数：圆角贴格、eof_action=pass、HDR 逐路处理、无音轨', () => {
  const model = baseModel()
  const tiles = videoCollageLayout([9 / 16, 9 / 16, 9 / 16], model)
  const args = videoCollageArgs({
    videos: ['/tmp/a.mp4', '/tmp/b.mp4', '/tmp/c.mp4'],
    masks: ['/tmp/m1.png', '/tmp/m2.png', '/tmp/m3.png'],
    tiles,
    frame: '/tmp/frame.png',
    model,
    durationSeconds: 3,
    fps: 30,
    output: '/tmp/out.mov',
    toSdr: [null, 'pq', null]
  })
  const filters = filterOf(args)
  assert.ok(filters.includes('eof_action=pass'))
  assert.ok(filters.includes('d=3.000:r=30.000'))
  assert.ok(args.includes('-an'))
  assert.equal(args.includes('-loop'), false)
  assert.ok(filters.includes(`[1:V:0]setpts=PTS-STARTPTS,${hdrToSdrFilter('pq')},`))
  const firstSegment = filters.slice(0, filters.indexOf(';[1:V:0]'))
  assert.equal(firstSegment.includes('crop='), false)

  const make = (fps: number): string =>
    videoCollageArgs({
      videos: ['/tmp/a.mp4', '/tmp/b.mp4'],
      masks: ['/tmp/m1.png', '/tmp/m2.png'],
      tiles: videoCollageLayout([16 / 9, 9 / 16], model),
      frame: '/tmp/frame.png',
      model,
      durationSeconds: 3,
      fps,
      output: '/tmp/out.mov'
    }).join(' ')
  assert.ok(make(120).includes('d=3.000:r=60.000'))
  assert.ok(make(0).includes('d=3.000:r=30.000'))
  assert.ok(make(60).includes('d=3.000:r=60.000'))
})

test('输出命名：按时间戳拼出单图/单视频/批量文件夹/组合/视频拼贴', () => {
  const now = new Date(2026, 10, 29, 8, 5, 3)
  assert.equal(framedOutputName('/a/采访.png', now, { video: false }), '已加壳_采访_20261129080503.png')
  assert.equal(framedOutputName('/a/采访.mp4', now, { video: true }), '已加壳_采访_20261129080503.mov')
  assert.equal(framedBatchFolder(now, { video: false }), '非丨已处理完毕_20261129080503')
  assert.equal(framedBatchFolder(now, { video: true }), '视频丨已处理完毕_20261129080503')
  assert.equal(imageCollageName(now), '已加壳_组合_20261129080503.png')
  assert.equal(videoCollageName(now), '视频拼贴_20261129080503.mov')
})

test('体积压缩比例：单图按 1.95MB 目标、拼贴按 2MB×0.95 目标并限制首轮下限', () => {
  assert.equal(kFramedImageTargetBytes, Math.floor(1.95 * 1024 * 1024))
  assert.equal(kCollageTargetBytes, Math.floor(2 * 1024 * 1024 * 0.95))
  assert.ok(Math.abs(framedImageShrink(kFramedImageTargetBytes * 4) - 0.45) < 1e-9)
  assert.equal(framedImageShrink(1000, { firstPass: false }), 0.8)
  assert.ok(Math.abs(collageShrink(kCollageTargetBytes * 100) - 0.5) < 1e-9)
  assert.ok(Math.abs(collageShrink(kCollageTargetBytes * 4) - 0.5) < 1e-9)
  assert.ok(
    Math.abs(collageShrink(kCollageTargetBytes * 4, { firstPass: false }) - 0.45) < 1e-9
  )
  assert.ok(
    Math.abs(collageShrink(kCollageTargetBytes * 100, { firstPass: false }) - 0.09) < 1e-9
  )
})

test('圆角蒙版与单图滤镜链：geq 距离场、缩放裁切铺满、透明底叠壳', () => {
  const model = baseModel()
  const maskArgs = roundedMaskArgs({
    width: 500,
    height: 300,
    radius: 60,
    output: '/tmp/mask.png'
  })
  const geq = vfOf(maskArgs)
  assert.ok(maskArgs.includes('-frames:v'))
  assert.ok(geq.includes('geq=lum='))
  assert.ok(geq.includes('max(max(60-X,X-(W-1-60)),0)'))
  assert.ok(geq.includes('max(max(60-Y,Y-(H-1-60)),0)'))

  const args = framedImageArgs({
    input: '/tmp/in.png',
    mask: '/tmp/mask.png',
    frame: '/tmp/frame.png',
    output: '/tmp/out.png',
    model
  })
  const filters = filterOf(args)
  assert.ok(
    filters.startsWith(
      '[0:V:0]scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=1210:2626:force_original_aspect_ratio=increase:flags=lanczos,crop=1210:2626'
    )
  )
  assert.ok(filters.includes('alphamerge[ar];[ar]pad=1326:2742:58:58'))
  assert.ok(filters.includes('[1:v]format=gray,scale=1210:2626'))
  assert.ok(filters.includes('alphaextract'))
  assert.ok(filters.includes('blend=all_mode=multiply'))
  assert.ok(filters.endsWith('[a][2:v]overlay=0:0:format=auto,format=rgba[out]'))
  assert.ok(args.includes('-frames:v'))
  assert.ok(args.includes('-update'))

  const chain = screenChain('0:V:0', '1:v', model, 'x')
  assert.ok(chain.includes('alphamerge[xr];[xr]pad=1326:2742:58:58'))
})

test('透明视频参数：HEVC 画质/码率与 ProRes 4444 回退，试编不带 faststart', () => {
  const quality = transparentVideoArgs('hevcQuality').join(' ')
  assert.ok(quality.includes('-c:v hevc_videotoolbox'))
  assert.ok(quality.includes('-pix_fmt bgra'))
  assert.ok(quality.includes('-alpha_quality 0.9'))
  assert.ok(quality.includes('-q:v 60'))
  assert.ok(quality.includes('-tag:v hvc1'))
  const bitrate = transparentVideoArgs('hevcBitrate').join(' ')
  assert.ok(bitrate.includes('-b:v 8M'))
  assert.ok(bitrate.includes('-alpha_quality 0.9'))
  const prores = transparentVideoArgs('prores')
  assert.ok(prores.join(' ').includes('-c:v prores_ks'))
  assert.ok(prores.join(' ').includes('-profile:v 4444'))
  assert.ok(prores.includes('-q:v'))
  assert.equal(prores[prores.indexOf('-q:v') + 1], '24')
  assert.ok(prores.join(' ').includes('-alpha_bits 8'))

  for (const encoding of TRANSPARENT_CANDIDATES) {
    const testArgs = transparentTestArgs(encoding)
    assert.equal(testArgs.includes('-movflags'), false)
    assert.equal(testArgs.includes('+faststart'), false)
    assert.equal(testArgs[testArgs.length - 1], '-')
  }
})

test('HDR：识别传递函数、转 SDR 滤镜与试编参数，视频先转再套壳', () => {
  assert.equal(hdrTransferOf('arib-std-b67'), 'hlg')
  assert.equal(hdrTransferOf(' SPMTE2084 '), null)
  assert.equal(hdrTransferOf('smpte2084'), 'pq')
  assert.equal(hdrTransferOf('bt709'), null)
  assert.equal(hdrTransferOf(null), null)
  const filter = hdrToSdrFilter('hlg')
  assert.ok(filter.includes('color_trc=arib-std-b67'))
  assert.ok(filter.includes('zscale=t=linear:npl=100'))
  assert.ok(filter.includes('tonemap=tonemap=mobius:desat=0'))
  assert.ok(filter.includes('format=yuv420p'))
  const testArgs = hdrToSdrTestArgs()
  assert.ok(testArgs.includes(filter))
  assert.equal(testArgs[testArgs.length - 1], '-')

  const model = baseModel()
  const videoArgs = framedVideoArgs({
    input: '/tmp/a.mp4',
    mask: '/tmp/m.png',
    frame: '/tmp/f.png',
    output: '/tmp/o.mov',
    model,
    toSdr: 'hlg'
  })
  assert.ok(filterOf(videoArgs).startsWith(`[0:V:0]${hdrToSdrFilter('hlg')},`))
})

test('单视频参数：ProRes/HEVC 收尾、音频拷贝与 AAC 回退、按时长截断', () => {
  const model = baseModel()
  const base = {
    input: '/tmp/a.mp4',
    mask: '/tmp/m.png',
    frame: '/tmp/f.png',
    output: '/tmp/o.mov',
    model
  }
  const prores = framedVideoArgs(base)
  const joined = prores.join(' ')
  assert.ok(joined.includes('-q:v 24'))
  assert.ok(prores.includes('-map'))
  assert.ok(prores.includes('0:a?'))
  assert.ok(prores.includes('-c:a'))
  assert.equal(prores[prores.indexOf('-c:a') + 1], 'copy')
  assert.ok(filterOf(prores).includes("scale='if(gt(max(iw,ih),1280)"))
  assert.ok(joined.includes('-c:v prores_ks'))

  const aac = framedVideoArgs({ ...base, copyAudio: false })
  assert.ok(aac.join(' ').includes('-c:a aac -b:a 128k'))

  const ended = framedVideoArgs({ ...base, videoEnd: 5 })
  assert.ok(ended.join(' ').includes('-t 5.000000'))

  const hevc = framedVideoArgs({ ...base, encoding: 'hevcQuality' })
  assert.ok(hevc.join(' ').includes('-c:v hevc_videotoolbox'))
  assert.equal(filterOf(hevc).includes("if(gt(max(iw,ih),1280)"), false)
})

test('帧率解析与 PNG 尺寸校验：常见帧率与损坏数据兜底', () => {
  assert.ok(Math.abs(parseFrameRate('30000/1001') - 29.97002997) < 1e-6)
  assert.equal(parseFrameRate('29.97'), 29.97)
  assert.equal(parseFrameRate(60), 60)
  assert.equal(parseFrameRate('60/0'), 30)
  assert.equal(parseFrameRate('0'), 30)
  assert.equal(parseFrameRate(''), 30)
  assert.equal(parseFrameRate(null), 30)
  assert.equal(parseFrameRate('abc'), 30)

  const header = new Uint8Array(24)
  header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  header.set([0x49, 0x48, 0x44, 0x52], 12)
  const view = new DataView(header.buffer)
  view.setUint32(16, 1326)
  view.setUint32(20, 2742)
  assert.deepEqual(pngSizeOf(header), { width: 1326, height: 2742 })
  assert.equal(pngSizeOf(new Uint8Array(10)), null)
  const bad = header.slice()
  bad[1] = 0
  assert.equal(pngSizeOf(bad), null)
})

test('探测日志解析：时长、尺寸、HDR 传递函数与帧率', () => {
  const hlgLog = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'clip.mov':
  Duration: 00:00:06.00, start: 0.000000, bitrate: 18000 kb/s
  Stream #0:0[0x1](und): Video: hevc (Main 10), yuv420p10le(tv), 1920x1080, 30 fps, 30 tbr, 600 tbn, color_transfer=arib-std-b67
  Stream #0:1[0x2](und): Audio: aac, 48000 Hz, stereo, fltp, 192 kb/s`
  const hlg = parseFrameProbe(hlgLog)
  assert.ok(hlg !== null)
  assert.equal(hlg?.hasVideo, true)
  assert.equal(hlg?.duration, 6)
  assert.equal(hlg?.displayWidth, 1920)
  assert.equal(hlg?.displayHeight, 1080)
  assert.equal(hlg?.colorTransfer, 'hlg')
  assert.equal(hlg?.frameRate, 30)

  const pqLog = hlgLog
    .replace('30 fps', '30000/1001 fps')
    .replace('color_transfer=arib-std-b67', 'color_transfer=smpte2084')
  const pq = parseFrameProbe(pqLog)
  assert.ok(pq !== null)
  assert.equal(pq?.colorTransfer, 'pq')
  assert.ok(pq?.frameRate !== null && pq?.frameRate !== undefined)
  assert.ok(Math.abs((pq?.frameRate ?? 0) - 29.97002997) < 1e-3)

  assert.equal(parseFrameProbe('not a probe log'), null)
})
