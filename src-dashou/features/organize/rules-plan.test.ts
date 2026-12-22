import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { TIDY_KINDS, tidyKindLabel } from '../../contracts/organize.ts'
import {
  TIDY_TRASH_FOLDER,
  makeTidyFile,
  tidyBatchOf,
  tidyDefaultFolder,
  tidyTitle,
  type TidyBatch,
  type TidyFile,
  type TidyFileInput
} from './rules.ts'
import {
  parseTidyAdvice,
  tidyApplyAdvice,
  tidyClock,
  tidyFreePath,
  tidyKept,
  tidyKindInPlan,
  tidyMoves,
  tidyPairDrop,
  tidyPairKey,
  tidyPlan,
  tidyPlanCounts,
  tidyPlanNames,
  tidyReviewPrompt,
  tidyTrashed,
  type TidyAdvice,
  type TidyPair
} from './rules-plan.ts'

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

function pathsOf(files: TidyFile[]): string[] {
  return files.map((f) => f.path)
}

function at(list: TidyFile[], index: number): TidyFile {
  const item = list[index]
  assert.ok(item)
  return item
}

test('tidyPlan：其他处同内容进重复，批内重复优先留不像副本的', () => {
  const outside = file({ path: `${ROOT}/子目录/A.mp4`, quick: 'oq', full: 'of' })
  const inside = file({ path: `${ROOT}/A.mp4`, quick: 'oq', full: 'of' })
  const batch = tidyBatchOf([inside])
  const plan = tidyPlan(batch, [inside, outside])
  assert.equal(plan.dups.length, 1)
  assert.equal(plan.dups[0]?.file.path, inside.path)
  assert.equal(plan.dups[0]?.same.path, outside.path)
  assert.deepEqual(pathsOf(tidyTrashed(plan)), [inside.path])
  assert.deepEqual(pathsOf(tidyKept(plan)), [])

  const copy = file({ path: `${ROOT}/旅行 2.mp4`, added: 1_000, quick: 'q', full: 'f', camera: 'iPhone' })
  const plain = file({ path: `${ROOT}/旅行.mp4`, added: 2_000, quick: 'q', full: 'f', camera: 'iPhone' })
  const batch2 = tidyBatchOf([copy, plain])
  const plan2 = tidyPlan(batch2, batch2.files)
  assert.equal(plan2.dups.length, 1)
  assert.equal(plan2.dups[0]?.file.path, copy.path)
  assert.equal(plan2.dups[0]?.same.path, plain.path)
  assert.deepEqual(pathsOf(tidyTrashed(plan2)), [copy.path])
  assert.deepEqual(pathsOf(tidyKept(plan2)), [plain.path])
  assert.equal(plan2.folder, tidyDefaultFolder(batch2))
  assert.equal(plan2.review, 'none')
})

test('tidyPlan：相似配对取最近的一对，每个文件最多配一次', () => {
  const a = file({ path: `${ROOT}/a.jpg`, added: 1_000, prints: [bits(0)] })
  const b = file({ path: `${ROOT}/b.jpg`, added: 2_000, prints: [bits(10)] })
  const c = file({ path: `${ROOT}/c.jpg`, added: 3_000, prints: [bits(10)] })
  const batch = tidyBatchOf([a, b, c])
  const plan = tidyPlan(batch, batch.files)
  assert.equal(plan.pairs.length, 1)
  const pair = plan.pairs[0]
  assert.ok(pair)
  assert.equal(pair.a.path, b.path)
  assert.equal(pair.b.path, c.path)
  assert.equal(pair.distance, 0)
  assert.equal(pair.key, tidyPairKey(b, c))
  assert.equal(pair.keepPath, null)
  assert.equal(pair.why, null)

  pair.keepPath = b.path
  assert.equal(tidyPairDrop(pair)?.path, c.path)
  pair.keepPath = c.path
  assert.equal(tidyPairDrop(pair)?.path, b.path)
  pair.keepPath = null
  assert.equal(tidyPairDrop(pair), null)
  assert.deepEqual(pathsOf(tidyTrashed(plan)), [])
  assert.equal(tidyKept(plan).length, 3)
})

test('tidyPlanNames / tidyKept / tidyPlanCounts：按类型编号、标题清洗、修改分类', () => {
  const files = [
    file({ path: `${ROOT}/IMG_2000.mp4`, shot: 1_000, camera: 'iPhone', added: 9_000 }),
    file({ path: `${ROOT}/采访.m4a`, shot: 1_500, added: 9_000, duration: 5 }),
    file({ path: `${ROOT}/海边.JPG`, shot: 2_000, camera: 'iPhone', added: 9_000 }),
    file({ path: `${ROOT}/口播A.mov`, shot: 2_500, speech: 0.9, added: 9_000 }),
    file({ path: `${ROOT}/空镜.MP4`, shot: 500, added: 9_000, duration: 50 }),
    file({ path: `${ROOT}/口播B.mov`, shot: 3_500, speech: 0.9, added: 9_000 }),
    file({ path: `${ROOT}/旅行.mp4`, shot: 3_000, camera: 'iPhone', added: 9_000 })
  ]
  const batch = tidyBatchOf(files)
  const plan = tidyPlan(batch, [])
  const talkA = at(files, 3)
  const talkB = at(files, 5)
  plan.titleOverrides[talkB.path] = '  改过的标题:一  '

  assert.deepEqual(pathsOf(tidyKept(plan)), [
    `${ROOT}/空镜.MP4`,
    `${ROOT}/IMG_2000.mp4`,
    `${ROOT}/采访.m4a`,
    `${ROOT}/海边.JPG`,
    `${ROOT}/口播A.mov`,
    `${ROOT}/旅行.mp4`,
    `${ROOT}/口播B.mov`
  ])
  assert.deepEqual(tidyPlanNames(plan), {
    [`${ROOT}/空镜.MP4`]: '素材 01 空镜.mp4',
    [`${ROOT}/IMG_2000.mp4`]: '实拍 01.mp4',
    [`${ROOT}/采访.m4a`]: '录音 01 采访.m4a',
    [`${ROOT}/海边.JPG`]: '照片 01 海边.jpg',
    [`${ROOT}/口播A.mov`]: '口播 01 口播A.mov',
    [`${ROOT}/旅行.mp4`]: '实拍 02 旅行.mp4',
    [`${ROOT}/口播B.mov`]: '口播 02 改过的标题 一.mov'
  })
  assert.deepEqual(
    [...tidyPlanCounts(plan).entries()],
    [
      ['talk', 2],
      ['footage', 2],
      ['photo', 1],
      ['clip', 1],
      ['audio', 1]
    ]
  )
  assert.equal(tidyKindInPlan(plan, talkA), 'talk')
  plan.kindFixes[talkA.path] = 'finished'
  assert.equal(tidyKindInPlan(plan, talkA), 'finished')
  const renamed = tidyPlanNames(plan)
  assert.equal(renamed[talkA.path], '成片 01 口播A.mov')
  assert.equal(renamed[talkB.path], '口播 01 改过的标题 一.mov')
  assert.deepEqual(
    [...tidyPlanCounts(plan).entries()].map(([kind, count]) => `${kind}:${count}`),
    ['talk:1', 'finished:1', 'footage:2', 'photo:1', 'clip:1', 'audio:1']
  )
  assert.equal(tidyKindLabel('finished'), '成片')
  assert.equal(TIDY_KINDS.length, 9)
})

test('tidyMoves：整理目录、待删目录、已有文件与大小写重名冲突', () => {
  const plain = file({ path: `${ROOT}/旅行.mp4`, added: 1_000, camera: 'iPhone', quick: 'q', full: 'f' })
  const copy = file({ path: `${ROOT}/旅行 2.mp4`, added: 2_000, camera: 'iPhone', quick: 'q', full: 'f' })
  const photo = file({ path: `${ROOT}/海边.jpg`, added: 3_000, camera: 'iPhone' })
  const batch = tidyBatchOf([plain, copy, photo])
  const plan = tidyPlan(batch, batch.files)
  plan.folder = '旅行 计划'
  const exists = (path: string): boolean =>
    path === join('/素材/整理', '旅行 计划', '实拍 01 旅行.mp4')
  const moves = tidyMoves(plan, '/素材/整理', { exists })
  assert.deepEqual(moves, [
    { from: plain.path, to: join('/素材/整理', '旅行 计划', '实拍 01 旅行 2.mp4') },
    { from: photo.path, to: join('/素材/整理', '旅行 计划', '照片 01 海边.jpg') },
    { from: copy.path, to: join('/素材/整理', TIDY_TRASH_FOLDER, '旅行 2.mp4') }
  ])

  plan.folder = ':::'
  const fallback = tidyMoves(plan, '/素材/整理', { exists: () => false })
  const folder = join('/素材/整理', tidyDefaultFolder(batch))
  assert.equal(fallback[0]?.to, join(folder, '实拍 01 旅行.mp4'))
  const custom = tidyMoves(plan, '/素材/整理', {
    exists: () => false,
    folder: join('/素材/整理', '自定')
  })
  assert.equal(custom[0]?.to, join('/素材/整理', '自定', '实拍 01 旅行.mp4'))

  assert.equal(
    tidyFreePath('/d', 'a.MP4', (c) => c === join('/d', 'a.MP4')),
    join('/d', 'a 2.MP4')
  )
  assert.equal(tidyClock(0), '')
  assert.equal(tidyClock(-1), '')
  assert.equal(tidyClock(65.4), '1:05')

  const a1 = file({ path: `${ROOT}/x/A.mp4`, added: 1_000, camera: 'iPhone' })
  const z1 = file({ path: `${ROOT}/x/z1.mp4`, added: 1_000, camera: 'iPhone' })
  const a2 = file({ path: `${ROOT}/y/A.mp4`, added: 1_000, camera: 'iPhone' })
  const z2 = file({ path: `${ROOT}/y/z2.mp4`, added: 1_000, camera: 'iPhone' })
  const clashBatch = tidyBatchOf([a1, z1, a2, z2])
  const clash = tidyPlan(clashBatch, [])
  clash.pairs = [
    { key: tidyPairKey(a1, z1), a: a1, b: z1, distance: 10, why: null, keepPath: z1.path },
    { key: tidyPairKey(a2, z2), a: a2, b: z2, distance: 10, why: null, keepPath: z2.path }
  ]
  const clashFolder = join('/素材/整理', '旅行')
  const inTrash = (path: string): boolean => path.split(/[\\/]/).includes(TIDY_TRASH_FOLDER)
  const clashMoves = tidyMoves(clash, '/素材/整理', {
    exists: () => false,
    folder: clashFolder
  })
  const trashMoves = clashMoves.filter((m) => inTrash(m.to))
  assert.deepEqual(
    trashMoves.map((m) => m.to),
    [
      join('/素材/整理', TIDY_TRASH_FOLDER, 'A.mp4'),
      join('/素材/整理', TIDY_TRASH_FOLDER, 'A 2.mp4')
    ]
  )

  const lowerExists = (path: string): boolean =>
    path.toLowerCase() === join('/素材/整理', TIDY_TRASH_FOLDER, 'a.mp4').toLowerCase()
  const caseMoves = tidyMoves(clash, '/素材/整理', {
    exists: lowerExists,
    folder: clashFolder
  }).filter((m) => inTrash(m.to))
  assert.deepEqual(
    caseMoves.map((m) => m.to),
    [
      join('/素材/整理', TIDY_TRASH_FOLDER, 'A 2.mp4'),
      join('/素材/整理', TIDY_TRASH_FOLDER, 'A 3.mp4')
    ]
  )
})

test('parseTidyAdvice：容忍说明文字、代码围栏与坏条目', () => {
  const text = [
    '这是复核结果：',
    '```json',
    '{',
    '  "folder": " 旅行:计划 ",',
    '  "notes": ["  第一条  ", "第二条", "第三条"],',
    '  "pairs": [',
    '    {"a": "A.mov", "b": "B.mov", "keep": "A.mov", "why": "理由"},',
    '    {"a": "A.mov", "b": "A.mov"},',
    '    {"a": "A.mov"},',
    '    {"a": "", "b": "B.mov"},',
    '    "坏"',
    '  ],',
    '  "kinds": [',
    '    {"file": "A.mov", "kind": "口播"},',
    '    {"file": "A.mov", "kind": "不存在"},',
    '    {"file": "", "kind": "口播"},',
    '    "坏"',
    '  ]',
    '}',
    '```',
    '以上就是建议。'
  ].join('\n')
  const parsed = parseTidyAdvice(text)
  assert.deepEqual(parsed, {
    folder: '旅行 计划',
    notes: ['第一条', '第二条'],
    pairs: [['A.mov', 'B.mov', 'A.mov', '理由']],
    kinds: { 'A.mov': 'talk' }
  })
  assert.deepEqual(parseTidyAdvice('```json\n{}\n```'), {
    folder: null,
    notes: [],
    pairs: [],
    kinds: {}
  })
  assert.deepEqual(parseTidyAdvice('{"folder":"待删"}')?.folder, '待删 2')
  assert.equal(parseTidyAdvice('没有 JSON'), null)
  assert.equal(parseTidyAdvice('{这又不是 JSON}'), null)
  assert.equal(parseTidyAdvice('{"a": 1,}'), null)
  const wrongTypes = parseTidyAdvice(
    '{"folder": 123, "notes": "x", "pairs": {"a": "A.mov"}, "kinds": "x"}'
  )
  assert.deepEqual(wrongTypes, { folder: null, notes: [], pairs: [], kinds: {} })
  const emptyPair = parseTidyAdvice('{"pairs":[{"a":"A.mov","b":"B.mov"}]}')
  assert.deepEqual(emptyPair?.pairs, [['A.mov', 'B.mov', null, '']])
})

test('tidyApplyAdvice：只补配对、备注、分类与文件夹名，不改用户留哪份', () => {
  const files = [
    file({ path: `${ROOT}/口播一.mov`, speech: 0.9, duration: 10, added: 1_000 }),
    file({ path: `${ROOT}/口播二.mov`, speech: 0.9, duration: 20, added: 2_000 }),
    file({ path: `${ROOT}/空镜.mp4`, added: 3_000, duration: 5 }),
    file({ path: `${ROOT}/实拍.mp4`, camera: 'iPhone', added: 4_000 }),
    file({ path: `${ROOT}/重复.mp4`, camera: 'iPhone', quick: 'q', full: 'f', added: 5_000 }),
    file({ path: `${ROOT}/重复 2.mp4`, camera: 'iPhone', quick: 'q', full: 'f', added: 6_000 }),
    file({ path: `${ROOT}/照片1.jpg`, camera: 'iPhone', added: 7_000 }),
    file({ path: `${ROOT}/照片2.jpg`, camera: 'iPhone', added: 8_000 }),
    file({ path: `${ROOT}/AI错认.mov`, camera: 'iPhone', added: 9_000 })
  ]
  const batch = tidyBatchOf(files)
  const plan = tidyPlan(batch, [])
  const talk1 = at(files, 0)
  const talk2 = at(files, 1)
  const clip = at(files, 2)
  const copy = at(files, 5)
  const photo2 = at(files, 7)
  const mis = at(files, 8)
  assert.equal(plan.dups.length, 1)
  assert.equal(plan.dups[0]?.file.path, copy.path)

  const existing: TidyPair = {
    key: tidyPairKey(talk1, clip),
    a: talk1,
    b: clip,
    distance: 12,
    why: null,
    keepPath: talk1.path
  }
  plan.pairs = [existing]
  plan.review = 'done'

  const advice: TidyAdvice = {
    folder: '旅行 计划',
    notes: ['第一条', '第二条'],
    pairs: [
      ['口播一.mov', '空镜.mp4', '空镜.mp4', '新理由'],
      ['口播二.mov', 'AI错认.mov', 'AI错认.mov', '补配对'],
      ['照片1.jpg', '实拍.mp4', '照片1.jpg', '跨类型不该配'],
      ['重复 2.mp4', '实拍.mp4', '实拍.mp4', '待删的不该配'],
      ['不存在.mov', '口播二.mov', '口播二.mov', '找不到文件']
    ],
    kinds: { 'AI错认.mov': 'talk', '照片2.jpg': 'finished' }
  }
  tidyApplyAdvice(plan, advice)
  assert.equal(plan.folder, '旅行 计划')
  assert.equal(plan.folderFromAi, true)
  assert.deepEqual(plan.notes, ['第一条', '第二条'])
  assert.equal(plan.pairs.length, 2)
  assert.equal(existing.keepPath, talk1.path)
  assert.equal(existing.why, '新理由')
  const added = plan.pairs[1]
  assert.ok(added)
  assert.equal(added.a.path, talk2.path)
  assert.equal(added.b.path, mis.path)
  assert.equal(added.keepPath, null)
  assert.equal(added.why, '补配对（AI 建议留 AI错认.mov）')
  assert.deepEqual(plan.kindFixes, {
    [mis.path]: 'talk',
    [photo2.path]: 'finished'
  })

  assert.equal(plan.review, 'done')
  tidyApplyAdvice(plan, { folder: null, notes: [], pairs: [], kinds: {} })
  assert.equal(plan.folder, '旅行 计划')
  assert.equal(plan.folderFromAi, true)
  assert.deepEqual(plan.notes, [])
  assert.equal(plan.pairs.length, 2)
  assert.deepEqual(plan.kindFixes, {})
})

test('tidyReviewPrompt：只带摘要和文件名，不带路径或图片', () => {
  const a = file({ path: `${ROOT}/口播一.mov`, speech: 0.9, duration: 65, added: 1_000 })
  const b = file({ path: `${ROOT}/实拍.mp4`, camera: 'iPhone 15', width: 1920, height: 1080, added: 2_000 })
  const batch = tidyBatchOf([a, b])
  const plan = tidyPlan(batch, [])
  plan.pairs = [
    { key: tidyPairKey(a, b), a, b, distance: 20, why: null, keepPath: null }
  ]
  const prompt = tidyReviewPrompt(plan)
  assert.ok(prompt.system.includes('JSON'))
  assert.ok(prompt.user.includes('口播一.mov'))
  assert.ok(prompt.user.includes('实拍.mp4'))
  assert.ok(prompt.user.includes('拍摄'))
  assert.ok(prompt.user.includes('1920x1080'))
  assert.ok(prompt.user.includes('口播'))
  assert.ok(prompt.user.includes(tidyKindLabel('footage')))
  assert.equal(prompt.user.includes(ROOT), false)
  assert.equal(prompt.user.includes('data:image'), false)
  assert.equal(prompt.user.toLowerCase().includes('base64'), false)
})

test('tidyPlan 的类型判定与排序辅助', () => {
  const only = file({ path: `${ROOT}/只有.mp4`, added: 42 })
  const batch: TidyBatch = tidyBatchOf([only])
  const plan = tidyPlan(batch, [])
  assert.equal(tidyTitle('只有.mp4'), '只有')
  assert.equal(batch.id, `${ROOT}/只有.mp4|42`)
  assert.equal(plan.review, 'none')
  assert.equal(plan.folder, tidyDefaultFolder(batch))
  assert.deepEqual(plan.dups, [])
  assert.deepEqual(plan.pairs, [])
  assert.deepEqual(pathsOf(tidyKept(plan)), [only.path])
  assert.deepEqual(pathsOf(tidyTrashed(plan)), [])
  assert.deepEqual([...tidyPlanCounts(plan).entries()], [['clip', 1]])
  assert.equal(tidyKindInPlan(plan, only), 'clip')
  assert.equal(tidyPlanNames(plan)[only.path], '素材 01 只有.mp4')
})
