import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  TIDY_ALIKE_DISTANCE,
  TIDY_BATCH_GAP_MS,
  TIDY_TRASH_FOLDER,
  makeTidyFile,
  tidyAlike,
  tidyBatchOf,
  tidyBatches,
  tidyCleanFolder,
  tidyCustomTitle,
  tidyDayPart,
  tidyDefaultFolder,
  tidyDistance,
  tidyFileLoose,
  tidyIgnored,
  tidyKindByLabel,
  tidyKindOf,
  tidyMediaOf,
  tidyPrint,
  tidyProbeArgs,
  tidySame,
  tidyTitle,
  tidyTwo,
  type TidyFile,
  type TidyFileInput
} from './rules.ts'

const ROOT = '/素材'

function file(input: Partial<TidyFileInput> & { path: string }): TidyFile {
  return makeTidyFile({
    root: ROOT,
    size: 100,
    added: 1_000,
    shot: null,
    width: null,
    height: null,
    duration: 0,
    camera: null,
    speech: null,
    quick: null,
    full: null,
    prints: [],
    ...input
  })
}

function bits(count: number): Uint8Array {
  const out = new Uint8Array(32)
  for (let i = 0; i < count; i += 1) out[i >> 3] |= 1 << (i & 7)
  return out
}

test('媒体扩展名、忽略名单与类型标签', () => {
  assert.equal(tidyMediaOf('/a/片.MP4'), 'video')
  assert.equal(tidyMediaOf('/a/片.insv'), 'video')
  assert.equal(tidyMediaOf('/a/图.HEIC'), 'photo')
  assert.equal(tidyMediaOf('/a/图.dng'), 'photo')
  assert.equal(tidyMediaOf('/a/录音.m4a'), 'audio')
  assert.equal(tidyMediaOf('/a/录音.OPUS'), 'audio')
  assert.equal(tidyMediaOf('/a/说明.txt'), null)

  assert.equal(tidyIgnored('.DS_Store'), true)
  assert.equal(tidyIgnored('.hidden.mp4'), true)
  assert.equal(tidyIgnored('~$草稿.docx'), true)
  assert.equal(tidyIgnored('非剪写入中_片段.mp4'), true)
  assert.equal(tidyIgnored('a.download'), true)
  assert.equal(tidyIgnored('A.CRDOWNLOAD'), true)
  assert.equal(tidyIgnored('a.part'), true)
  assert.equal(tidyIgnored('a.partial'), true)
  assert.equal(tidyIgnored('a.tmp'), true)
  assert.equal(tidyIgnored('正常素材.mp4'), false)

  assert.equal(tidyKindByLabel(' 口播 '), 'talk')
  assert.equal(tidyKindByLabel('成片'), 'finished')
  assert.equal(tidyKindByLabel('录音'), 'audio')
  assert.equal(tidyKindByLabel('不存在'), null)
  assert.equal(tidyKindByLabel(''), null)
})

test('tidyKindOf：音频、照片、截图、录屏、口播、成片、实拍、素材', () => {
  assert.equal(tidyKindOf(file({ path: '/a/采访.m4a', camera: 'iPhone' })), 'audio')

  assert.equal(tidyKindOf(file({ path: '/a/截屏 2024.png' })), 'screenshot')
  assert.equal(tidyKindOf(file({ path: '/a/截图_1.jpg' })), 'screenshot')
  assert.equal(tidyKindOf(file({ path: '/a/Screenshot 2024.png' })), 'screenshot')
  assert.equal(tidyKindOf(file({ path: '/a/屏幕截图 1.png' })), 'screenshot')
  assert.equal(tidyKindOf(file({ path: '/a/海边.JPG', camera: 'iPhone 15' })), 'photo')
  assert.equal(
    tidyKindOf(file({ path: '/a/相册.PNG', width: 1290, height: 2796, camera: null })),
    'screenshot'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/相册.JPG', width: 1179, height: 2556, camera: null })),
    'screenshot'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/相册.jpeg', width: 2796, height: 1290, camera: null })),
    'screenshot'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/相册.heic', width: 1290, height: 2796, camera: null })),
    'image'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/相册.png', width: 4000, height: 3000, camera: null })),
    'image'
  )

  for (const path of [
    '/a/ScreenRecording 2024.mov',
    '/a/录屏 1.mp4',
    '/a/屏幕录制.mov',
    '/a/Screen Recording 1.mov'
  ]) {
    assert.equal(tidyKindOf(file({ path, duration: 90, speech: 0.9 })), 'screenRec')
  }
  assert.equal(
    tidyKindOf(file({ path: '/a/画面.mp4', width: 1080, height: 2400, camera: null })),
    'screenRec'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/画面.mp4', width: 1080, height: 2400, camera: 'iPhone' })),
    'footage'
  )

  assert.equal(
    tidyKindOf(file({ path: '/a/口播.mp4', speech: 0.5, camera: null, duration: 60 })),
    'finished'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/口播.mp4', speech: 0.9, camera: null, duration: 59.9 })),
    'talk'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/口播.mov', speech: 0.5, camera: null, duration: 80 })),
    'talk'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/口播.mp4', speech: 0.9, camera: 'iPhone', duration: 80 })),
    'talk'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/口播.mp4', speech: 0.49, camera: 'iPhone' })),
    'footage'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/空镜.mp4', speech: null, camera: null, duration: 80 })),
    'clip'
  )
  assert.equal(
    tidyKindOf(file({ path: '/a/手机.mov', speech: 0.2, camera: 'iPhone', duration: 10 })),
    'footage'
  )
})

test('tidyBatches：按根目录、1 小时切批、最新批在前、只收散放文件', () => {
  const base = 1_700_000_000_000
  const gap = TIDY_BATCH_GAP_MS
  const files = [
    file({ path: `${ROOT}/a.mp4`, added: base, camera: 'iPhone' }),
    file({ path: `${ROOT}/b.mp4`, added: base + gap, speech: 0.8 }),
    file({ path: `${ROOT}/c.mp4`, added: base + gap * 2 + 1, camera: 'iPhone' }),
    file({ path: `${ROOT}/d.mp4`, added: base + gap * 3 + 2 }),
    file({ path: `${ROOT}/子目录/x.mp4`, added: base }),
    file({ path: '/另一处/a.mp4', root: '/另一处', added: base + gap * 4 })
  ]
  const first = files[0]
  const sub = files[4]
  assert.ok(first && sub)
  assert.equal(tidyFileLoose(first), true)
  assert.equal(tidyFileLoose(sub), false)

  const batches = tidyBatches(files)
  assert.equal(batches.length, 4)
  assert.deepEqual(
    batches.map((b) => b.files.map((f) => f.path)),
    [
      ['/另一处/a.mp4'],
      [`${ROOT}/d.mp4`],
      [`${ROOT}/c.mp4`],
      [`${ROOT}/a.mp4`, `${ROOT}/b.mp4`]
    ]
  )
  const oldest = batches[3]
  assert.ok(oldest)
  assert.equal(oldest.id, `${ROOT}/a.mp4|${base}`)
  assert.equal(oldest.start, base)
  assert.equal(oldest.end, base + gap)
  assert.deepEqual(
    [...oldest.counts.entries()],
    [
      ['talk', 1],
      ['footage', 1]
    ]
  )
  assert.deepEqual(
    [...oldest.counts.keys()],
    ['talk', 'footage']
  )

  const custom = tidyBatches(files, gap * 10)
  assert.equal(custom.length, 2)

  const only = tidyBatchOf([file({ path: `${ROOT}/单.mp3`, added: base })])
  assert.equal(only.id, `${ROOT}/单.mp3|${base}`)
  assert.deepEqual([...only.counts.entries()], [['audio', 1]])
})

test('指纹与相似判断：tidyPrint / tidyDistance / 阈值 34 / 时长接近', () => {
  assert.equal(TIDY_ALIKE_DISTANCE, 34)
  const gray = new Uint8Array(17 * 16)
  assert.deepEqual(tidyPrint(gray), new Uint8Array(32))
  assert.deepEqual(tidyPrint(new Uint8Array(10)), new Uint8Array(32))

  gray[1] = 200
  gray[17 * 16 - 1] = 100
  const print = tidyPrint(gray)
  assert.equal(print[0], 1)
  assert.equal(print[31], 128)

  const rising = new Uint8Array(17 * 16)
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 17; x += 1) rising[y * 17 + x] = x * 10
  }
  assert.deepEqual(tidyPrint(rising), new Uint8Array(32).fill(0xff))

  assert.equal(tidyDistance(new Uint8Array(32), bits(34)), 34)
  assert.equal(tidyDistance(bits(5), new Uint8Array(32)), 5)
  assert.equal(tidyDistance(bits(34), bits(34)), 0)
  assert.equal(tidyDistance(new Uint8Array(4), new Uint8Array(4)), 0)

  const sameA = file({ path: '/a/one.mp4', quick: 'q1', full: 'f1' })
  const sameB = file({ path: '/a/two.mp4', quick: 'q1', full: 'f1' })
  assert.equal(tidySame(sameA, sameB), true)
  assert.equal(tidySame(sameA, sameA), false)
  assert.equal(tidySame(sameA, { ...sameB, quick: 'q2' }), false)
  assert.equal(tidySame(sameA, { ...sameB, full: null }), false)
  assert.equal(tidySame(sameA, { ...sameB, media: 'audio' }), false)

  const p0 = bits(0)
  const p34 = bits(34)
  const p35 = bits(35)
  const videoA = file({ path: '/a/a.mp4', duration: 10, prints: [p0] })
  const videoB = file({ path: '/a/b.mp4', duration: 11.5, prints: [p34] })
  assert.equal(tidyAlike(videoA, videoB), 34)
  assert.equal(tidyAlike(videoA, { ...videoB, prints: [p35] }), null)
  assert.equal(tidyAlike(videoA, { ...videoB, duration: 11.51 }), null)
  assert.equal(tidyAlike(videoA, { ...videoB, duration: 10 + 1.5 }), 34)
  assert.equal(tidyAlike(videoA, { ...videoB, prints: [] }), null)
  assert.equal(tidyAlike(videoA, { ...videoB, prints: [p0, p34] }), null)
  assert.equal(tidyAlike(videoA, { ...videoB, media: 'photo' }), null)
  assert.equal(tidyAlike(videoA, { ...videoB, media: 'audio' }), null)
  assert.equal(tidyAlike(videoA, { ...videoB, quick: 'q', full: 'f' }), 34)

  const longA = file({ path: '/a/long1.mp4', duration: 100, prints: [p0] })
  const longB = file({ path: '/a/long2.mp4', duration: 112, prints: [p34] })
  assert.equal(tidyAlike(longA, longB), 34)
  assert.equal(tidyAlike(longA, { ...longB, duration: 113.7 }), null)

  const photosA = file({ path: '/a/p1.jpg', media: 'photo', prints: [p0] })
  const photosB = file({ path: '/a/p2.jpg', media: 'photo', duration: 99, prints: [p34] })
  assert.equal(tidyAlike(photosA, photosB), 34)

  const framesA = file({ path: '/a/v1.mp4', duration: 10, prints: [bits(1), bits(0), bits(2)] })
  const framesB = file({ path: '/a/v2.mp4', duration: 10, prints: [bits(3), bits(34), bits(60)] })
  assert.equal(tidyAlike(framesA, framesB), 34)
  const framesC = file({ path: '/a/v3.mp4', duration: 10, prints: [bits(3), bits(35), bits(60)] })
  assert.equal(tidyAlike(framesA, framesC), null)
})

test('tidyTitle：去掉无意义名字、尾部编号与非法字符，最多 24 字', () => {
  assert.equal(tidyTitle('IMG_4001.JPG'), '')
  assert.equal(tidyTitle('DSC_0001.ARW'), '')
  assert.equal(tidyTitle('VID20240101.mp4'), '')
  assert.equal(tidyTitle('PXL_20240101.jpg'), '')
  assert.equal(tidyTitle('WechatIMG12.jpg'), '')
  assert.equal(tidyTitle('mmexport1700000.jpg'), '')
  assert.equal(tidyTitle('Screenshot 2024-01-01.png'), '')
  assert.equal(tidyTitle('截屏 2024.png'), '')
  assert.equal(tidyTitle('录屏 2024.mp4'), '')
  assert.equal(tidyTitle('550e8400-e29b-41d4-a716-446655440000.mp4'), '')
  assert.equal(tidyTitle('0123456789abcdef01234567.jpg'), '')
  assert.equal(tidyTitle('aBcDeFgHiJkLmNoPqRsTuV.mp4'), '')
  assert.equal(tidyTitle('视频_001.mp4'), '')
  assert.equal(tidyTitle('A12.mp4'), '')
  assert.equal(tidyTitle('12345.mp4'), '')

  assert.equal(tidyTitle('周末去爬山 2.mp4'), '周末去爬山')
  assert.equal(tidyTitle('旅行 (1).mov'), '旅行')
  assert.equal(tidyTitle('我的_01.heic'), '我的')
  assert.equal(tidyTitle('今天 明天:去玩?.mp4'), '今天 明天 去玩')
  assert.equal(tidyTitle('标题。.mp4'), '标题')
  assert.equal(tidyTitle('   .mp4'), '')

  const plain = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五'
  const cutPlain = tidyTitle(`${plain}.mp4`)
  assert.equal(Array.from(cutPlain).length, 24)
  assert.equal(cutPlain, Array.from(plain).slice(0, 24).join(''))

  const afterMid = '一二三四五六七八九十一二，这是后面的内容很长很长很长'
  assert.equal(tidyTitle(`${afterMid}.mp4`), '一二三四五六七八九十一二')

  const beforeMid = '一二三四，五六七八九十一二三四五六七八九十一二三四五六七八九十'
  assert.equal(Array.from(tidyTitle(`${beforeMid}.mp4`)).length, 24)
  assert.ok(tidyTitle(`${beforeMid}.mp4`).startsWith('一二三四，'))

  assert.equal(tidyTitle('短标题.mp4', 2), '短标')
  assert.equal(tidyCustomTitle('  a/b:c   d  。 '), 'a b c d')
  assert.equal(tidyCustomTitle('   。 '), '')
  assert.equal(Array.from(tidyCustomTitle(plain)).length, 24)
})

test('tidyDayPart / tidyTwo / tidyDefaultFolder / tidyCleanFolder', () => {
  const hour = (h: number): number => new Date(2026, 0, 5, h, 30, 0).getTime()
  assert.equal(tidyDayPart(hour(0)), '凌晨')
  assert.equal(tidyDayPart(hour(5)), '凌晨')
  assert.equal(tidyDayPart(hour(6)), '上午')
  assert.equal(tidyDayPart(hour(10)), '上午')
  assert.equal(tidyDayPart(hour(11)), '中午')
  assert.equal(tidyDayPart(hour(12)), '中午')
  assert.equal(tidyDayPart(hour(13)), '下午')
  assert.equal(tidyDayPart(hour(17)), '下午')
  assert.equal(tidyDayPart(hour(18)), '晚上')
  assert.equal(tidyDayPart(hour(23)), '晚上')
  assert.equal(tidyTwo(3), '03')
  assert.equal(tidyTwo(12), '12')

  const batch = tidyBatchOf([file({ path: `${ROOT}/a.mp4`, added: hour(20) })])
  assert.equal(tidyDefaultFolder(batch), '01-05 晚上')

  assert.equal(tidyCleanFolder('  ..旅行??  '), '旅行')
  assert.equal(tidyCleanFolder('旅行:计划/第一天*'), '旅行 计划 第一天')
  assert.equal(tidyCleanFolder(TIDY_TRASH_FOLDER), '待删 2')
  assert.equal(tidyCleanFolder('   '), '')
  assert.equal(tidyCleanFolder('长'.repeat(40)).length, 30)
})

test('tidyProbeArgs：三帧视频 + 可选声音，照片单帧', () => {
  const video = tidyProbeArgs('/in.mp4', {
    duration: 10,
    outs: ['/o1.raw', '/o2.raw', '/o3.raw'],
    pcm: '/p.pcm'
  })
  const joined = video.join(' ')
  assert.equal(video.filter((a) => a === '-ss').length, 3)
  assert.equal(video.filter((a) => a === '-i').length, 3)
  assert.ok(joined.includes('-ss 0.300 -i /in.mp4'))
  assert.ok(joined.includes('-ss 5.000 -i /in.mp4'))
  assert.ok(joined.includes('-ss 9.500 -i /in.mp4'))
  assert.ok(joined.includes('-vf scale=17:16:flags=area,format=gray'))
  assert.ok(joined.includes('-map 0:v:0'))
  assert.ok(joined.includes('-map 1:v:0'))
  assert.ok(joined.includes('-map 2:v:0'))
  assert.ok(joined.includes('-map 0:a:0? -t 90 -ac 1 -ar 16000 -f s16le -y /p.pcm'))

  const shortVideo = tidyProbeArgs('/in.mp4', {
    duration: 0.6,
    outs: ['/a.raw', '/b.raw', '/c.raw'],
    pcm: null
  })
  assert.ok(shortVideo.join(' ').includes('-ss 0.200 -i /in.mp4'))
  assert.ok(shortVideo.join(' ').includes('-ss 0.300 -i /in.mp4'))
  assert.ok(shortVideo.join(' ').includes('-ss 0.100 -i /in.mp4'))
  assert.equal(shortVideo.includes('-map'), true)
  assert.equal(shortVideo.includes('s16le'), false)

  const photo = tidyProbeArgs('/p.jpg', { duration: 0, outs: ['/only.raw'] })
  assert.equal(photo.includes('-ss'), false)
  assert.equal(photo.filter((a) => a === '-i').length, 1)
  assert.ok(photo.join(' ').includes('-map 0:v:0 -frames:v 1'))
  assert.equal(photo.join(' ').includes('0:a'), false)

  const videoOnly = tidyProbeArgs('/in.mp4', {
    duration: 5,
    outs: ['/a.raw', '/b.raw', '/c.raw']
  })
  assert.equal(videoOnly.join(' ').includes('0:a'), false)
})
