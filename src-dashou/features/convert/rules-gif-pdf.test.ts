import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  DEFAULT_GIF_PROFILES,
  FALLBACK_GIF_PROFILES,
  GIF_SIZE_LIMIT_BYTES,
  PHONE_MASK_HEIGHT,
  PHONE_MASK_WIDTH,
  formatMegabytes,
  gifArgs,
  gifDurationCap,
  gifFallbackProgressBounds,
  gifPaletteArgs,
  gifProfileProgressBounds,
  isWithinGifSizeLimit,
  shouldApplyPhoneMask,
  shrinkGifLimit
} from './rules-gif.ts'
import {
  PDF_ACTIONS,
  pdfActionToImage,
  pdfFolderName,
  pdfOutputPath,
  pdfPageSuffix,
  pdfPageSizeForImage,
  pdfRenderSize
} from './rules-pdf.ts'

function inOrder(args: string[], needles: string[], label: string): void {
  let from = 0
  for (const needle of needles) {
    const index = args.indexOf(needle, from)
    assert.notEqual(index, -1, `${label} 缺少 ${needle}（从 ${from} 起）：${args.join(' ')}`)
    from = index + 1
  }
}

function valueAfter(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag)
  return index < 0 ? undefined : args[index + 1]
}

test('GIF 体积上限：严格小于 10MB，档位与兜底档顺序固定', () => {
  assert.equal(GIF_SIZE_LIMIT_BYTES, 10_000_000)
  assert.equal(isWithinGifSizeLimit(9_999_999), true)
  assert.equal(isWithinGifSizeLimit(10_000_000), false)
  assert.equal(isWithinGifSizeLimit(150, 200), true)
  assert.equal(isWithinGifSizeLimit(200, 200), false)
  assert.equal(DEFAULT_GIF_PROFILES.length, 8)
  assert.deepEqual(DEFAULT_GIF_PROFILES[0], {
    fps: 12,
    width: 540,
    colors: 128,
    bayerScale: 5,
    label: 'balanced'
  })
  assert.deepEqual(DEFAULT_GIF_PROFILES[DEFAULT_GIF_PROFILES.length - 1], {
    fps: 4,
    width: 280,
    colors: 32,
    bayerScale: 3,
    label: 'last-resort'
  })
  assert.deepEqual(FALLBACK_GIF_PROFILES, [
    { fps: 4, width: 280, colors: 32, bayerScale: 3, label: 'last-resort' },
    { fps: 2, width: 240, colors: 16, bayerScale: 3, label: 'duration-cap-small' },
    { fps: 2, width: 200, colors: 8, bayerScale: 2, label: 'duration-cap-ultra' }
  ])
  for (let index = 1; index < DEFAULT_GIF_PROFILES.length; index += 1) {
    const prev = DEFAULT_GIF_PROFILES[index - 1]
    const current = DEFAULT_GIF_PROFILES[index]
    if (prev && current) {
      assert.equal(current.fps <= prev.fps, true, `第 ${index + 1} 档帧率应不升`)
      assert.equal(current.width <= prev.width, true, `第 ${index + 1} 档宽度应不升`)
      assert.equal(current.colors <= prev.colors, true, `第 ${index + 1} 档颜色数应不升`)
    }
  }
})

test('gifDurationCap：按体积比例估时长、留 8% 余量、至少 1 秒且不超过原时长', () => {
  const close = (actual: number, expected: number): void => {
    assert.equal(Math.abs(actual - expected) < 1e-9, true, `${actual} 应接近 ${expected}`)
  }
  close(gifDurationCap(30, 20_000_000), 13.8)
  close(gifDurationCap(5, 20_000_000), 2.3)
  assert.equal(gifDurationCap(30, 5_000_000), 30)
  assert.equal(gifDurationCap(0, 20_000_000), 1.0)
  assert.equal(gifDurationCap(30, 0), 1.0)
  assert.equal(gifDurationCap(0.5, 100_000_000), 1.0)
  close(gifDurationCap(10, 20_000_000, 10_000_000), 4.6)
})

test('GIF 进度区间：第一档 5→78、其余平分至 95；截短阶段单调到 99', () => {
  assert.deepEqual(gifProfileProgressBounds(1), [5, 78])
  let previousEnd = 5
  for (let index = 1; index <= DEFAULT_GIF_PROFILES.length; index += 1) {
    const [start, end] = gifProfileProgressBounds(index)
    assert.equal(start >= previousEnd || index === 1, true, `第 ${index} 档起点`)
    assert.equal(start <= end, true, `第 ${index} 档区间有序`)
    assert.equal(end <= 95, true, `第 ${index} 档终点不超过 95`)
    previousEnd = end
  }
  assert.deepEqual(gifProfileProgressBounds(DEFAULT_GIF_PROFILES.length), [92, 95])
  assert.equal(gifProfileProgressBounds(20)[1], 95)

  let fallbackPreviousEnd = 95
  for (let attempt = 0; attempt < 9; attempt += 1) {
    const [start, end] = gifFallbackProgressBounds(attempt)
    assert.equal(start >= fallbackPreviousEnd, true, `第 ${attempt} 次截短起点`)
    assert.equal(start <= end, true, `第 ${attempt} 次截短有序`)
    assert.equal(end <= 99, true, `第 ${attempt} 次截短终点`)
    fallbackPreviousEnd = end
  }
  assert.deepEqual(gifFallbackProgressBounds(0), [95, 95])
  assert.deepEqual(gifFallbackProgressBounds(8), [98, 99])
  assert.deepEqual(gifFallbackProgressBounds(0, 4), [95, 96])
  assert.deepEqual(gifFallbackProgressBounds(3, 4), [98, 99])
  assert.deepEqual(gifFallbackProgressBounds(0, 1), [95, 99])
})

test('GIF 辅助：MB 文案、截短步长与手机屏遮罩判定', () => {
  assert.equal(formatMegabytes(10_000_000), '10.00MB')
  assert.equal(formatMegabytes(9_876_543), '9.88MB')
  assert.equal(formatMegabytes(0), '0.00MB')
  assert.equal(shrinkGifLimit(10), 8.2)
  assert.equal(shrinkGifLimit(1.2), 1.0)
  assert.equal(shrinkGifLimit(1), 1)
  assert.equal(shrinkGifLimit(100), 82)

  assert.equal(shouldApplyPhoneMask(PHONE_MASK_WIDTH, PHONE_MASK_HEIGHT), true)
  assert.equal(shouldApplyPhoneMask(1532, 3038), true)
  assert.equal(shouldApplyPhoneMask(1528, 3034), true)
  assert.equal(shouldApplyPhoneMask(1533, 3036), false)
  assert.equal(shouldApplyPhoneMask(1530, 3039), false)
  assert.equal(shouldApplyPhoneMask(1080, 1920), false)
})

test('gifPaletteArgs / gifArgs：两遍调色盘、截短时长与透明铺白', () => {
  const profile = DEFAULT_GIF_PROFILES[0]
  assert.notEqual(profile, undefined)
  if (profile === undefined) return
  const palette = gifPaletteArgs({
    input: 'in.mp4',
    palette: 'pal.png',
    width: 1080,
    height: 1920,
    profile
  })
  assert.deepEqual(palette, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    'in.mp4',
    '-filter_complex',
    "[0:V:0]setpts=PTS-STARTPTS,scale=trunc(iw*sar/2)*2:ih,setsar=1,fps=12,scale='min(540,iw)':-1:flags=lanczos,format=rgb24,palettegen=max_colors=128:reserve_transparent=0",
    '-frames:v',
    '1',
    '-update',
    '1',
    'pal.png'
  ])
  assert.equal(palette.includes('-t'), false)

  const capped = gifPaletteArgs({
    input: 'in.mp4',
    palette: 'pal.png',
    width: 1080,
    height: 1920,
    profile,
    durationLimit: 8,
    startOffset: 2
  })
  assert.equal(valueAfter(capped, '-t'), '11.000')
  const cappedIndex = capped.indexOf('-t')
  assert.equal(cappedIndex < capped.indexOf('-i'), true)
  assert.equal(
    capped.join(' ').includes('setpts=PTS-STARTPTS,trim=duration=8.000,scale='),
    true
  )

  const alpha = gifArgs({
    input: 'in.mp4',
    palette: 'pal.png',
    output: 'out.gif',
    width: 1080,
    height: 1920,
    profile,
    alpha: true,
    durationLimit: 5
  })
  inOrder(alpha, ['-i', 'in.mp4', '-i', 'pal.png', '-filter_complex'], '透明 GIF')
  assert.equal(valueAfter(alpha, '-t'), '6.000')
  assert.equal(alpha.includes('-loop'), true)
  assert.equal(valueAfter(alpha, '-loop'), '0')
  assert.equal(alpha[alpha.length - 1], 'out.gif')
  const alphaFilter = valueAfter(alpha, '-filter_complex') ?? ''
  assert.equal(
    alphaFilter.includes(
      "format=rgba[fg];color=c=white:s=1080x1920:r=12[bg];[bg][fg]overlay=shortest=1,scale='min(540,iw)':-1:flags=lanczos,format=rgb24[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5"
    ),
    true
  )

  const phone = gifArgs({
    input: 'in.mp4',
    palette: 'pal.png',
    output: 'out.gif',
    width: PHONE_MASK_WIDTH,
    height: PHONE_MASK_HEIGHT,
    profile: FALLBACK_GIF_PROFILES[1] ?? profile
  })
  const phoneFilter = valueAfter(phone, '-filter_complex') ?? ''
  assert.equal(phoneFilter.includes("format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt("), true)
  assert.equal(phoneFilter.includes('color=c=white:s=1530x3036:r=2[bg]'), true)
  assert.equal(phoneFilter.includes("[bg][fg]overlay=shortest=1,scale='min(240,iw)'"), true)
})

test('PDF 动作映射、目录名、页码后缀与输出路径冲突', () => {
  assert.deepEqual(
    PDF_ACTIONS.map((item) => item.action),
    ['toJpg', 'toPng', 'split', 'merge']
  )
  assert.equal(pdfActionToImage('toJpg'), true)
  assert.equal(pdfActionToImage('toPng'), true)
  assert.equal(pdfActionToImage('split'), false)
  assert.equal(pdfActionToImage('merge'), false)

  const now = new Date(2026, 10, 29, 18, 30, 5)
  assert.equal(pdfFolderName(now), '非丨PDF_20261129_183005')

  assert.equal(pdfPageSuffix(1, 1), '')
  assert.equal(pdfPageSuffix(3, 5), '_第03页')
  assert.equal(pdfPageSuffix(1, 10), '_第01页')
  assert.equal(pdfPageSuffix(7, 100), '_第007页')
  assert.equal(pdfPageSuffix(12, 1000), '_第0012页')

  const free = (): boolean => false
  assert.equal(
    pdfOutputPath('/in/报告.pdf', '/out', { suffix: pdfPageSuffix(3, 5), extension: '.jpg', taken: free }),
    join('/out', '报告_第03页.jpg')
  )
  assert.equal(
    pdfOutputPath('/in/报告.pdf', '/out', { suffix: '', extension: '.pdf', taken: free }),
    join('/out', '报告.pdf')
  )
  const taken = new Set<string>([join('/out', '报告_第03页.jpg'), join('/out', '报告_第03页_1.jpg')])
  assert.equal(
    pdfOutputPath('/in/报告.pdf', '/out', {
      suffix: pdfPageSuffix(3, 5),
      extension: '.jpg',
      taken: (candidate) => taken.has(candidate)
    }),
    join('/out', '报告_第03页_2.jpg')
  )
  assert.equal(
    pdfOutputPath('/out/报告.pdf', '/out', { suffix: '', extension: '.pdf', taken: free }),
    join('/out', '报告_1.pdf')
  )
  assert.equal(
    pdfOutputPath('/out/合同.pdf', '/out', { suffix: '', extension: '.pdf', taken: free }),
    join('/out', '合同_1.pdf')
  )
})

test('PDF 页面尺寸：200 DPI 换算、长边 6000 封顶与图片页长边 842 点', () => {
  assert.deepEqual(pdfRenderSize(595, 842), [1653, 2339])
  assert.deepEqual(pdfRenderSize(1000, 2000), [2778, 5556])
  assert.deepEqual(pdfRenderSize(10000, 5000), [6000, 3000])
  assert.deepEqual(pdfRenderSize(595, 842, { dpi: 72 }), [595, 842])
  assert.deepEqual(pdfRenderSize(595, 842, { maxEdge: 1000 }), [707, 1000])
  assert.deepEqual(pdfRenderSize(0.1, 0.1), [1, 1])

  assert.deepEqual(pdfPageSizeForImage(2000, 1000), [842, 421])
  assert.deepEqual(pdfPageSizeForImage(1000, 2000), [421, 842])
  assert.deepEqual(pdfPageSizeForImage(1000, 1000), [842, 842])
  assert.deepEqual(pdfPageSizeForImage(1920, 1080), [842, 473.625])
  assert.deepEqual(pdfPageSizeForImage(0, 100), [595, 842])
  assert.deepEqual(pdfPageSizeForImage(-5, 100), [595, 842])
  assert.deepEqual(pdfPageSizeForImage(100, 0), [595, 842])
})
