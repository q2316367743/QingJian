import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  convertKindOf,
  defaultConvertKind,
  groupByConvertKind,
  isConvertAudioFile,
  isConvertVideoFile,
  isImageFile
} from './rules-media.ts'
import {
  SQUARE_PIXELS,
  VIDEO_FORMAT_EXTENSIONS,
  convertArgs,
  gaihuaFolderName,
  gaihuaOutputPath,
  gaihuaUsesFolder,
  isAllowedVideoFormat,
  isGaihuaVideo,
  resizeArgs,
  videoSizeFor
} from './rules-video.ts'
import {
  audioConvertArgs,
  audioConvertBaseName,
  audioConvertOutputPath,
  isAllowedAudioFormat
} from './rules-audio.ts'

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

function countOf(args: string[], value: string): number {
  return args.filter((item) => item === value).length
}

test('文件归类：视频 / 音频 / 图片 / PDF 与不支持的扩展名', () => {
  assert.equal(convertKindOf('/a/片子.MP4'), 'video')
  assert.equal(convertKindOf('/a/片子.webm'), 'video')
  assert.equal(convertKindOf('/a/歌.FLAC'), 'audio')
  assert.equal(convertKindOf('/a/歌.opus'), 'audio')
  assert.equal(convertKindOf('/a/图.JPG'), 'image')
  assert.equal(convertKindOf('/a/图.jpeg'), 'image')
  assert.equal(convertKindOf('/a/图.heic'), 'image')
  assert.equal(convertKindOf('/a/图.tiff'), 'image')
  assert.equal(convertKindOf('/a/文档.PDF'), 'pdf')
  assert.equal(convertKindOf('/a/动图.gif'), null)
  assert.equal(convertKindOf('/a/说明.txt'), null)
  assert.equal(isImageFile('/a/图.avif'), true)
  assert.equal(isImageFile('/a/动图.gif'), false)
  assert.equal(isConvertAudioFile('/a/歌.m4a'), true)
  assert.equal(isConvertVideoFile('/a/片子.mov'), true)
})

test('groupByConvertKind / defaultConvertKind：组序固定、数量最多者为默认、数量相同按固定顺序', () => {
  const grouped = groupByConvertKind([
    '/a/1.pdf',
    '/a/2.jpg',
    '/a/3.mp3',
    '/a/4.mp4',
    '/a/5.png',
    '/a/6.txt',
    '/a/7.mp3',
    '/a/8.MP4'
  ])
  assert.deepEqual([...grouped.keys()], ['video', 'audio', 'image', 'pdf'])
  assert.deepEqual(grouped.get('video'), ['/a/4.mp4', '/a/8.MP4'])
  assert.deepEqual(grouped.get('audio'), ['/a/3.mp3', '/a/7.mp3'])
  assert.deepEqual(grouped.get('image'), ['/a/2.jpg', '/a/5.png'])
  assert.deepEqual(grouped.get('pdf'), ['/a/1.pdf'])
  assert.equal(defaultConvertKind(grouped), 'video')
  assert.equal(defaultConvertKind(groupByConvertKind(['/a/1.pdf', '/a/2.pdf', '/a/3.jpg'])), 'pdf')
  assert.equal(defaultConvertKind(groupByConvertKind(['/a/1.jpg', '/a/2.mp3'])), 'audio')
  assert.equal(defaultConvertKind(groupByConvertKind(['/a/1.jpg', '/a/2.pdf'])), 'image')
  const tie = groupByConvertKind(['/a/1.mp3', '/a/2.mp4'])
  assert.equal(defaultConvertKind(tie), 'video')
  assert.equal(defaultConvertKind(groupByConvertKind(['/a/1.txt'])), null)
})

test('视频尺寸与格式：目标尺寸、允许扩展名、批量文件夹名', () => {
  assert.deepEqual(videoSizeFor('9:16'), { ratio: '9:16', width: 1080, height: 1920 })
  assert.deepEqual(videoSizeFor('1:1'), { ratio: '1:1', width: 1080, height: 1080 })
  assert.equal(videoSizeFor('2:1'), null)
  assert.deepEqual(
    [...VIDEO_FORMAT_EXTENSIONS],
    ['.mp4', '.mkv', '.mov', '.gif', '.avi', '.flv', '.wmv']
  )
  for (const ext of ['.mp4', '.mkv', '.mov', '.gif', '.avi', '.flv', '.wmv']) {
    assert.equal(isAllowedVideoFormat(ext), true, ext)
  }
  assert.equal(isAllowedVideoFormat('.webm'), false)
  assert.equal(isGaihuaVideo('a.MP4'), true)
  assert.equal(isGaihuaVideo('a.webm'), true)
  assert.equal(isGaihuaVideo('a.gif'), false)
  const now = new Date(2026, 10, 29, 18, 30, 5)
  assert.equal(gaihuaFolderName({ resize: true, now }), '非丨尺寸_20261129_183005')
  assert.equal(gaihuaFolderName({ resize: false, now }), '非丨格式_20261129_183005')
  assert.equal(gaihuaUsesFolder({ count: 1 }), false)
  assert.equal(gaihuaUsesFolder({ count: 2 }), true)
})

test('gaihuaOutputPath：比例冒号换 x、格式扩展名、冲突编号与不改名原文件', () => {
  const free = (): boolean => false
  assert.equal(
    gaihuaOutputPath('/in/片子.mp4', '/out', { ratio: '9:16', taken: free }),
    join('/out', '片子_9x16.mp4')
  )
  assert.equal(
    gaihuaOutputPath('/in/片子.mp4', '/out', { format: '.mkv', taken: free }),
    join('/out', '片子.mkv')
  )
  assert.equal(
    gaihuaOutputPath('/in/片子.mov', '/out', { format: '.gif', taken: free }),
    join('/out', '片子.gif')
  )
  const taken = new Set<string>([join('/out', '片子.gif'), join('/out', '片子_1.gif')])
  assert.equal(
    gaihuaOutputPath('/in/片子.mp4', '/out', {
      format: '.gif',
      taken: (candidate) => taken.has(candidate)
    }),
    join('/out', '片子_2.gif')
  )
  assert.equal(
    gaihuaOutputPath('/out/片子.mkv', '/out', { format: '.mkv', taken: free }),
    join('/out', '片子_1.mkv')
  )
})

test('resizeArgs：保留全部音轨、等比缩边补黑边、H.264 / VP9 与重试音频', () => {
  const mp4 = resizeArgs({ input: 'in.mp4', output: 'out.mp4', width: 1080, height: 1920 })
  inOrder(
    mp4,
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      'in.mp4',
      '-map',
      '0:V:0',
      '-map',
      '0:a?',
      '-sn',
      '-dn',
      '-vf',
      `${SQUARE_PIXELS},scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1`,
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '20',
      '-maxrate',
      '50M',
      '-bufsize',
      '50M',
      '-profile:v',
      'high',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'copy',
      '-movflags',
      '+faststart',
      'out.mp4'
    ],
    '改尺寸 MP4'
  )
  assert.equal(countOf(mp4, '-map'), 2)

  const reencode = resizeArgs({
    input: 'in.mp4',
    output: 'out.mp4',
    width: 1920,
    height: 1080,
    copyAudio: false
  })
  assert.equal(valueAfter(reencode, '-c:a'), 'aac')
  assert.equal(valueAfter(reencode, '-b:a'), '192k')
  assert.equal(reencode.includes('copy'), false)

  const webm = resizeArgs({ input: 'in.mp4', output: 'out.webm', width: 1080, height: 1920 })
  assert.equal(valueAfter(webm, '-c:v'), 'libvpx-vp9')
  assert.equal(valueAfter(webm, '-crf'), '24')
  assert.equal(valueAfter(webm, '-row-mt'), '1')
  assert.equal(valueAfter(webm, '-cpu-used'), '2')
  assert.equal(valueAfter(webm, '-c:a'), 'copy')
  assert.equal(webm.includes('-movflags'), false)
  const webmReencode = resizeArgs({
    input: 'in.mp4',
    output: 'out.webm',
    width: 1080,
    height: 1920,
    copyAudio: false
  })
  assert.equal(valueAfter(webmReencode, '-c:a'), 'libopus')
  assert.equal(valueAfter(webmReencode, '-b:a'), '160k')
})

test('convertArgs：各目标格式的编码器、音轨策略与快速启动', () => {
  const mp4 = convertArgs({ input: 'in.mov', output: 'out.mp4' })
  inOrder(
    mp4,
    [
      '-loglevel',
      'error',
      '-map',
      '0:V:0',
      '-map',
      '0:a?',
      '-vf',
      SQUARE_PIXELS,
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      'out.mp4'
    ],
    '转格式 MP4'
  )
  assert.equal(countOf(mp4, '-map'), 2)

  for (const ext of ['.mkv', '.mov', '.flv']) {
    const args = convertArgs({ input: 'in.mp4', output: `out${ext}` })
    assert.equal(valueAfter(args, '-c:v'), 'libx264', ext)
    assert.equal(valueAfter(args, '-c:a'), 'aac', ext)
    assert.equal(countOf(args, '-map'), ext === '.flv' ? 2 : 2, ext)
    assert.equal(valueAfter(args, '-map') === '0:V:0', true, ext)
    const maps = args.flatMap((item, index) => (item === '-map' ? [args[index + 1]] : []))
    if (ext === '.flv') assert.deepEqual(maps, ['0:V:0', '0:a:0?'])
    else assert.deepEqual(maps, ['0:V:0', '0:a?'])
    assert.equal(args.includes('-movflags'), ext === '.mov')
  }

  const avi = convertArgs({ input: 'in.mp4', output: 'out.avi' })
  assert.equal(valueAfter(avi, '-c:v'), 'mpeg4')
  assert.equal(valueAfter(avi, '-q:v'), '6')
  assert.equal(valueAfter(avi, '-c:a'), 'libmp3lame')
  assert.equal(valueAfter(avi, '-b:a'), '192k')

  const wmv = convertArgs({ input: 'in.mp4', output: 'out.wmv' })
  assert.equal(wmv.includes('-c:v'), false)
  assert.equal(valueAfter(wmv, '-c:a'), 'wmav2')
  assert.equal(valueAfter(wmv, '-b:a'), '192k')
  assert.equal(wmv.includes('-pix_fmt'), false)
  assert.equal(wmv.includes('-movflags'), false)

  const h265 = convertArgs({ input: 'in.flv', output: 'out.mp4', codec: 'h265' })
  inOrder(h265, ['-c:v', 'libx265', '-crf', '28', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1'], 'H.265 MP4')
  assert.equal(valueAfter(h265, '-c:a'), 'aac')
  assert.equal(h265.includes('-movflags'), true)
  const h265Mkv = convertArgs({ input: 'in.mp4', output: 'out.mkv', codec: 'h265' })
  assert.equal(valueAfter(h265Mkv, '-c:v'), 'libx265')
  assert.equal(h265Mkv.includes('-tag:v'), false)
  const h265Avi = convertArgs({ input: 'in.mp4', output: 'out.avi', codec: 'h265' })
  assert.equal(valueAfter(h265Avi, '-c:v'), 'mpeg4')
})

test('音频格式：八种格式参数、元数据保留与默认码率', () => {
  for (const format of ['mp3', 'aac', 'm4a', 'flac', 'wav', 'alac', 'ogg', 'opus']) {
    assert.equal(isAllowedAudioFormat(format), true, format)
  }
  assert.equal(isAllowedAudioFormat('.mp3'), false)
  assert.equal(isAllowedAudioFormat('mp4'), false)

  const mp3 = audioConvertArgs({ input: 'in.wav', output: 'out.mp3', format: 'mp3' })
  inOrder(
    mp3,
    [
      '-y',
      '-i',
      'in.wav',
      '-vn',
      '-sn',
      '-dn',
      '-acodec',
      'libmp3lame',
      '-ar',
      '44100',
      '-ab',
      '320k',
      '-ac',
      '2',
      '-map_metadata',
      '0',
      'out.mp3'
    ],
    '音频 MP3'
  )
  const aac = audioConvertArgs({ input: 'in.mp3', output: 'out.aac', format: 'aac' })
  inOrder(aac, ['-acodec', 'aac', '-ab', '320k', '-map_metadata', '0'], '音频 AAC')
  const ogg = audioConvertArgs({ input: 'in.mp3', output: 'out.ogg', format: 'ogg' })
  inOrder(ogg, ['-acodec', 'libvorbis', '-ab', '320k'], '音频 OGG')

  const m4a = audioConvertArgs({ input: 'in.mp3', output: 'out.m4a', format: 'm4a' })
  inOrder(m4a, ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-map_metadata', '0'], '音频 M4A')
  const alac = audioConvertArgs({ input: 'in.wav', output: 'out.m4a', format: 'alac' })
  inOrder(alac, ['-c:a', 'alac', '-sample_fmt', 's16p', '-f', 'ipod', '-map_metadata', '0'], '音频 ALAC')
  const alacHigh = audioConvertArgs({
    input: 'in.wav',
    output: 'out.m4a',
    format: 'alac',
    sourceBits: 24
  })
  assert.equal(valueAfter(alacHigh, '-sample_fmt'), 's32p')

  const flac = audioConvertArgs({ input: 'in.wav', output: 'out.flac', format: 'flac' })
  inOrder(flac, ['-c:a', 'flac', '-sample_fmt', 's16'], '音频 FLAC')
  const flacHigh = audioConvertArgs({
    input: 'in.wav',
    output: 'out.flac',
    format: 'flac',
    sourceBits: 24
  })
  assert.equal(valueAfter(flacHigh, '-sample_fmt'), 's32')
  const wav = audioConvertArgs({ input: 'in.mp3', output: 'out.wav', format: 'wav' })
  assert.equal(valueAfter(wav, '-c:a'), 'pcm_s16le')
  assert.equal(valueAfter(wav, '-rf64'), 'auto')
  const wavHigh = audioConvertArgs({
    input: 'in.mp3',
    output: 'out.wav',
    format: 'wav',
    sourceBits: 24
  })
  assert.equal(valueAfter(wavHigh, '-c:a'), 'pcm_s24le')

  const opus = audioConvertArgs({ input: 'in.wav', output: 'out.opus', format: 'opus' })
  inOrder(
    opus,
    [
      '-af',
      'aformat=channel_layouts=mono|stereo|3.0|quad|5.0|5.1|6.1|7.1',
      '-c:a',
      'libopus',
      '-b:a',
      '128k',
      '-vbr',
      'on',
      '-compression_level',
      '10',
      '-map_metadata',
      '0',
      'out.opus'
    ],
    '音频 OPUS'
  )
})

test('音频文件名：扩展名变化标注原格式、同扩展名 ALAC 特殊标注、冲突编号', () => {
  assert.equal(audioConvertBaseName('/a/歌.mp3', 'mp3'), '歌')
  assert.equal(audioConvertBaseName('/a/歌.mp3', 'wav'), '歌 (原格式_mp3)')
  assert.equal(audioConvertBaseName('/a/歌.MP3', 'aac'), '歌 (原格式_mp3)')
  assert.equal(audioConvertBaseName('/a/歌.m4a', 'm4a'), '歌')
  assert.equal(audioConvertBaseName('/a/歌.m4a', 'alac'), '歌 (ALAC)')
  assert.equal(audioConvertBaseName('/a/歌.flac', 'alac'), '歌 (原格式_flac)')

  const free = (): boolean => false
  assert.equal(
    audioConvertOutputPath('/in/歌.mp3', '/out', { format: 'wav', taken: free }),
    join('/out', '歌 (原格式_mp3).wav')
  )
  assert.equal(
    audioConvertOutputPath('/out/歌.m4a', '/out', { format: 'alac', taken: free }),
    join('/out', '歌 (ALAC).m4a')
  )
  assert.equal(
    audioConvertOutputPath('/in/歌.m4a', '/out', { format: 'aac', taken: free }),
    join('/out', '歌 (原格式_m4a).aac')
  )
  const taken = new Set<string>([join('/out', '歌 (原格式_mp3).wav')])
  assert.equal(
    audioConvertOutputPath('/in/歌.mp3', '/out', {
      format: 'wav',
      taken: (candidate) => taken.has(candidate)
    }),
    join('/out', '歌 (原格式_mp3)_1.wav')
  )
  assert.equal(
    audioConvertOutputPath('/out/歌.m4a', '/out', { format: 'm4a', taken: free }),
    join('/out', '歌_1.m4a')
  )
  const alacTaken = new Set<string>([join('/out', '歌 (ALAC).m4a')])
  assert.equal(
    audioConvertOutputPath('/out/歌.m4a', '/out', {
      format: 'alac',
      taken: (candidate) => alacTaken.has(candidate)
    }),
    join('/out', '歌 (ALAC)_1.m4a')
  )
})
