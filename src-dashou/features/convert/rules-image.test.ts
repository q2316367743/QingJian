import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  ICO_ALL_SIZES,
  IMAGE_COMPRESS_EDGE,
  findIccProfile,
  iccIsDisplayP3,
  icoSizesFor,
  imageArgs,
  imageCompressFormat,
  imageFolderName,
  imageFormatMatches,
  imageOutputPath,
  imageTargetFormat
} from './rules-image.ts'

function inOrder(args: string[], needles: string[], label: string): void {
  let from = 0
  for (const needle of needles) {
    const index = args.indexOf(needle, from)
    assert.notEqual(index, -1, `${label} 缺少 ${needle}（从 ${from} 起）：${args.join(' ')}`)
    from = index + 1
  }
}

test('imageTargetFormat：JPG 遇透明改存 PNG，其余保持目标格式', () => {
  assert.equal(imageTargetFormat('jpg', { hasAlpha: true }), 'png')
  assert.equal(imageTargetFormat('jpg', { hasAlpha: false }), 'jpg')
  assert.equal(imageTargetFormat('png', { hasAlpha: true }), 'png')
  assert.equal(imageTargetFormat('png', { hasAlpha: false }), 'png')
  assert.equal(imageTargetFormat('webp', { hasAlpha: true }), 'webp')
  assert.equal(imageTargetFormat('avif', { hasAlpha: true }), 'avif')
  assert.equal(imageTargetFormat('ico', { hasAlpha: true }), 'ico')
})

test('icoSizesFor：按长边取不超过它的常用尺寸，太小时保底 16', () => {
  assert.deepEqual([...ICO_ALL_SIZES], [16, 32, 48, 64, 128, 256])
  assert.deepEqual(icoSizesFor(512), [16, 32, 48, 64, 128, 256])
  assert.deepEqual(icoSizesFor(256), [16, 32, 48, 64, 128, 256])
  assert.deepEqual(icoSizesFor(200), [16, 32, 48, 64, 128])
  assert.deepEqual(icoSizesFor(100), [16, 32, 48, 64])
  assert.deepEqual(icoSizesFor(64), [16, 32, 48, 64])
  assert.deepEqual(icoSizesFor(48), [16, 32, 48])
  assert.deepEqual(icoSizesFor(32), [16, 32])
  assert.deepEqual(icoSizesFor(16), [16])
  assert.deepEqual(icoSizesFor(8), [16])
  assert.deepEqual(icoSizesFor(1), [16])
})

test('imageCompressFormat：AVIF 保持、WebP 或带透明存 WebP、其余照片存 JPG', () => {
  assert.equal(imageCompressFormat('/in/照片.avif', { hasAlpha: false }), 'avif')
  assert.equal(imageCompressFormat('/in/照片.avif', { hasAlpha: true }), 'avif')
  assert.equal(imageCompressFormat('/in/照片.webp', { hasAlpha: false }), 'webp')
  assert.equal(imageCompressFormat('/in/照片.WEBP', { hasAlpha: false }), 'webp')
  assert.equal(imageCompressFormat('/in/照片.png', { hasAlpha: true }), 'webp')
  assert.equal(imageCompressFormat('/in/照片.png', { hasAlpha: false }), 'jpg')
  assert.equal(imageCompressFormat('/in/照片.jpg', { hasAlpha: true }), 'webp')
  assert.equal(imageCompressFormat('/in/照片.jpg', { hasAlpha: false }), 'jpg')
  assert.equal(imageCompressFormat('/in/照片.heic', { hasAlpha: false }), 'jpg')
})

test('imageFormatMatches：jpeg 视作 jpg，其余按目标扩展名比较', () => {
  assert.equal(imageFormatMatches('jpg', '.jpg'), true)
  assert.equal(imageFormatMatches('jpg', '.JPG'), true)
  assert.equal(imageFormatMatches('jpg', '.jpeg'), true)
  assert.equal(imageFormatMatches('jpg', '.png'), false)
  assert.equal(imageFormatMatches('png', '.png'), true)
  assert.equal(imageFormatMatches('png', '.jpeg'), false)
  assert.equal(imageFormatMatches('webp', '.webp'), true)
  assert.equal(imageFormatMatches('avif', '.avif'), true)
  assert.equal(imageFormatMatches('ico', '.ico'), true)
})

test('imageArgs JPG：质量档位与参数顺序', () => {
  const args = imageArgs({ input: 'in.png', output: 'out.jpg', format: 'jpg' })
  inOrder(
    args,
    [
      '-y',
      '-i',
      'in.png',
      '-filter_complex',
      '[0:v:0]sidedata=mode=delete,format=rgb24[o]',
      '-map',
      '[o]',
      '-map_metadata',
      '-1',
      '-frames:v',
      '1',
      '-c:v',
      'mjpeg',
      '-q:v',
      '2',
      '-pix_fmt',
      'yuvj420p',
      '-update',
      '1',
      'out.jpg'
    ],
    'JPG 默认'
  )
  const high = imageArgs({ input: 'a.png', output: 'b.jpg', format: 'jpg', quality: 'high' })
  const balanced = imageArgs({ input: 'a.png', output: 'b.jpg', format: 'jpg', quality: 'balanced' })
  assert.equal(high[high.indexOf('-q:v') + 1], '3')
  assert.equal(balanced[balanced.indexOf('-q:v') + 1], '6')
})

test('imageArgs PNG / WebP：无损参数与质量档位', () => {
  const png = imageArgs({ input: 'a.png', output: 'b.png', format: 'png', hasAlpha: true })
  inOrder(
    png,
    ['[0:v:0]sidedata=mode=delete,format=rgba[o]', '-c:v', 'png', '-pred', 'mixed', '-update', '1', 'b.png'],
    'PNG 透明'
  )
  const pngFlat = imageArgs({ input: 'a.jpg', output: 'b.png', format: 'png' })
  assert.equal(pngFlat.join(' ').includes('format=rgb24[o]'), true)

  const webp = imageArgs({ input: 'a.png', output: 'b.webp', format: 'webp' })
  inOrder(webp, ['-c:v', 'libwebp', '-quality', '92', '-compression_level', '6', 'b.webp'], 'WebP 默认')
  const high = imageArgs({ input: 'a.png', output: 'b.webp', format: 'webp', quality: 'high' })
  const balanced = imageArgs({ input: 'a.png', output: 'b.webp', format: 'webp', quality: 'balanced' })
  assert.equal(high[high.indexOf('-quality') + 1], '90')
  assert.equal(balanced[balanced.indexOf('-quality') + 1], '80')
})

test('imageArgs AVIF：静止图参数、透明拆分与 CRF 档位', () => {
  const solid = imageArgs({ input: 'a.png', output: 'b.avif', format: 'avif' })
  const solidLine = solid.join(' ')
  assert.equal(solidLine.includes('format=yuv444p[o]'), true)
  assert.equal(solid.filter((item) => item === '-map').length, 1)
  inOrder(
    solid,
    ['-c:v', 'libaom-av1', '-still-picture', '1', '-crf', '20', '-cpu-used', '6', 'b.avif'],
    'AVIF'
  )
  const high = imageArgs({ input: 'a.png', output: 'b.avif', format: 'avif', quality: 'high' })
  const balanced = imageArgs({ input: 'a.png', output: 'b.avif', format: 'avif', quality: 'balanced' })
  assert.equal(high[high.indexOf('-crf') + 1], '24')
  assert.equal(balanced[balanced.indexOf('-crf') + 1], '32')

  const alpha = imageArgs({ input: 'a.png', output: 'b.avif', format: 'avif', hasAlpha: true })
  const alphaLine = alpha.join(' ')
  assert.equal(
    alphaLine.includes(',format=yuva444p,split[c][a];[c]format=yuv444p[o];[a]alphaextract[al]'),
    true
  )
  inOrder(alpha, ['-map', '[o]', '-map', '[al]'], 'AVIF 透明双路')
})

test('imageArgs 透明转 JPG 铺白底；Display P3 与缩小长边的滤镜顺序', () => {
  const flat = imageArgs({ input: 'a.png', output: 'b.jpg', format: 'jpg', hasAlpha: true })
  const flatLine = flat.join(' ')
  assert.equal(
    flatLine.includes(
      '[0:v:0]format=rgba,split[fg][ref];[ref]drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:replace=1[bg];[bg][fg]overlay=format=auto,sidedata=mode=delete,format=rgb24[o]'
    ),
    true
  )

  const p3 = imageArgs({ input: 'a.png', output: 'b.jpg', format: 'jpg', displayP3: true })
  const p3Line = p3.join(' ')
  assert.equal(
    p3Line.includes(
      'format=gbrp,zscale=primariesin=smpte432:transferin=iec61966-2-1:matrixin=gbr:rangein=full:primaries=bt709:transfer=iec61966-2-1:matrix=gbr:range=full'
    ),
    true
  )
  const p3Alpha = imageArgs({
    input: 'a.png',
    output: 'b.png',
    format: 'png',
    hasAlpha: true,
    displayP3: true
  })
  assert.equal(p3Alpha.join(' ').includes('format=gbrap,zscale='), true)

  const scaled = imageArgs({ input: 'a.png', output: 'b.jpg', format: 'jpg', maxEdge: 2560 })
  assert.equal(
    scaled
      .join(' ')
      .includes(
        "scale='min(iw,2560)':'min(ih,2560)':force_original_aspect_ratio=decrease:flags=lanczos"
      ),
    true
  )
})

test('imageArgs 网格重试、ICO 多尺寸与单帧约束', () => {
  const tiled = imageArgs({ input: 'a.heic', output: 'b.jpg', format: 'jpg', tileGrid: 0 })
  assert.equal(tiled.join(' ').includes('[0:g:0]'), true)
  assert.equal(IMAGE_COMPRESS_EDGE, 2560)

  const ico = imageArgs({
    input: 'a.png',
    output: 'b.ico',
    format: 'ico',
    iconSizes: [16, 32]
  })
  const icoLine = ico.join(' ')
  assert.equal(
    icoLine.includes(
      '[0:v:0]sidedata=mode=delete,format=rgba,scale=32:32:force_original_aspect_ratio=decrease:flags=lanczos,pad=32:32:(ow-iw)/2:(oh-ih)/2:color=black@0,split=2[s0][s1];[s0]scale=16:16:flags=lanczos[o0];[s1]scale=32:32:flags=lanczos[o1]'
    ),
    true
  )
  inOrder(
    ico,
    ['-map', '[o0]', '-map', '[o1]', '-map_metadata', '-1', '-frames:v', '1', '-c:v', 'png', '-f', 'ico', 'b.ico'],
    'ICO 双尺寸'
  )

  const allIcons = imageArgs({ input: 'a.png', output: 'b.ico', format: 'ico' })
  assert.equal(allIcons.filter((item) => item === '-map').length, ICO_ALL_SIZES.length)
  inOrder(allIcons, ['-map', '[o0]', '-map', '[o5]'], 'ICO 全尺寸')
})

test('imageOutputPath / imageFolderName：压小后缀、冲突编号、避免覆盖原图', () => {
  const free = (): boolean => false
  assert.equal(
    imageOutputPath('/in/海报.PNG', '/out', { action: 'format', format: 'jpg', taken: free }),
    join('/out', '海报.jpg')
  )
  assert.equal(
    imageOutputPath('/in/海报.png', '/out', { action: 'compress', format: 'webp', taken: free }),
    join('/out', '海报_压缩.webp')
  )
  assert.equal(
    imageOutputPath('/in/图标.png', '/out', { action: 'ico', format: 'ico', taken: free }),
    join('/out', '图标.ico')
  )
  const taken = new Set<string>([join('/out', '海报.jpg'), join('/out', '海报_1.jpg')])
  assert.equal(
    imageOutputPath('/in/海报.png', '/out', {
      action: 'format',
      format: 'jpg',
      taken: (candidate) => taken.has(candidate)
    }),
    join('/out', '海报_2.jpg')
  )
  assert.equal(
    imageOutputPath('/out/图片.png', '/out', { action: 'format', format: 'png', taken: free }),
    join('/out', '图片_1.png')
  )
  assert.equal(
    imageFolderName(new Date(2026, 10, 29, 18, 30, 5)),
    '非丨图片_20261129_183005'
  )
})

test('findIccProfile / iccIsDisplayP3：识别常见 Display P3 基色坐标', () => {
  const head = new Uint8Array(150)
  const view = new DataView(head.buffer)
  view.setUint32(0, 150)
  for (let index = 0; index < 4; index += 1) {
    head[36 + index] = 'acsp'.charCodeAt(index)
  }
  const found = findIccProfile(head)
  assert.notEqual(found, null)
  assert.equal(found?.length, 150)
  assert.equal(findIccProfile(new Uint8Array(8)), null)

  const icc = new Uint8Array(200)
  const data = new DataView(icc.buffer)
  data.setUint32(128, 2)
  const tag = (entry: number, name: string, offset: number, value: number): void => {
    for (let index = 0; index < 4; index += 1) icc[entry + index] = name.charCodeAt(index)
    data.setUint32(entry + 4, offset)
    data.setUint32(offset + 8, Math.round(value * 65536))
  }
  tag(132, 'rXYZ', 160, 0.515)
  tag(144, 'gXYZ', 172, 0.292)
  assert.equal(iccIsDisplayP3(icc), true)

  data.setUint32(160 + 8, Math.round(0.6 * 65536))
  assert.equal(iccIsDisplayP3(icc), false)
  assert.equal(iccIsDisplayP3(new Uint8Array(100)), false)
})
