import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  tidyKindLabel,
  type OrganizePlanEdits
} from '../../contracts/organize.ts'
import {
  makeTidyFile,
  tidyBatchOf,
  tidyDefaultFolder,
  type TidyBatch,
  type TidyFile,
  type TidyFileInput
} from './rules.ts'
import { tidyPairKey, tidyPlan, type TidyPlan } from './rules-plan.ts'
import { applyPlanEdits, organizeBatchInfo, planViewOf } from './view.ts'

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

function makePlan(): {
  batch: TidyBatch
  plan: TidyPlan
  files: Record<'talk' | 'foot' | 'photo' | 'audio' | 'plain' | 'copy', TidyFile>
} {
  const talk = file({
    path: `${ROOT}/口播.mov`,
    shot: 5_000,
    added: 1_000,
    speech: 0.9,
    duration: 30,
    width: 1080,
    height: 1920
  })
  const foot = file({
    path: `${ROOT}/实拍.mp4`,
    shot: 1_000,
    added: 2_000,
    camera: 'iPhone 15',
    duration: 20
  })
  const photo = file({
    path: `${ROOT}/海边.JPG`,
    shot: 2_000,
    added: 3_000,
    camera: 'iPhone 15',
    width: 4000,
    height: 3000
  })
  const audio = file({
    path: `${ROOT}/采访.m4a`,
    shot: 3_000,
    added: 4_000,
    duration: 12
  })
  const plain = file({
    path: `${ROOT}/空镜.mp4`,
    shot: 4_000,
    added: 5_000,
    camera: 'iPhone 15',
    quick: 'q',
    full: 'f'
  })
  const copy = file({
    path: `${ROOT}/空镜 2.mp4`,
    added: 6_000,
    camera: 'iPhone 15',
    quick: 'q',
    full: 'f'
  })
  const files = [talk, foot, photo, audio, plain, copy]
  const batch = tidyBatchOf(files)
  const plan = tidyPlan(batch, files)
  plan.pairs = [
    {
      key: tidyPairKey(talk, foot),
      a: talk,
      b: foot,
      distance: 20,
      why: '旧理由',
      keepPath: null
    }
  ]
  return { batch, plan, files: { talk, foot, photo, audio, plain, copy } }
}

test('organizeBatchInfo：固定类型顺序、默认文件夹名', () => {
  const { batch } = makePlan()
  const info = organizeBatchInfo(batch)
  assert.equal(info.id, batch.id)
  assert.equal(info.start, batch.start)
  assert.equal(info.end, batch.end)
  assert.equal(info.total, 6)
  assert.deepEqual(info.counts, [
    { kind: 'talk', label: tidyKindLabel('talk'), count: 1 },
    { kind: 'footage', label: tidyKindLabel('footage'), count: 3 },
    { kind: 'photo', label: tidyKindLabel('photo'), count: 1 },
    { kind: 'audio', label: tidyKindLabel('audio'), count: 1 }
  ])
  assert.equal(info.defaultFolder, tidyDefaultFolder(batch))
})

test('planViewOf：展示数据、计数、重复与配对', () => {
  const { plan, files } = makePlan()
  const view = planViewOf('plan-1', plan)
  assert.equal(view.planId, 'plan-1')
  assert.equal(view.batchId, plan.batch.id)
  assert.equal(view.folder, tidyDefaultFolder(plan.batch))
  assert.equal(view.defaultFolder, tidyDefaultFolder(plan.batch))
  assert.equal(view.folderFromAi, false)
  assert.deepEqual(view.notes, [])
  assert.equal(view.review, 'none')
  assert.equal(view.reviewMessage, '')
  assert.deepEqual(
    view.kept.map((entry) => entry.name),
    ['实拍.mp4', '海边.JPG', '采访.m4a', '空镜.mp4', '口播.mov']
  )
  assert.deepEqual(
    view.kept.map((entry) => entry.outputName),
    ['实拍 01 实拍.mp4', '照片 01 海边.jpg', '录音 01 采访.m4a', '实拍 02 空镜.mp4', '口播 01 口播.mov']
  )
  assert.deepEqual(
    view.trashed.map((entry) => entry.name),
    ['空镜 2.mp4']
  )
  assert.equal(view.trashed[0]?.outputName, '')
  assert.deepEqual(view.duplicates, [
    {
      filePath: files.copy.path,
      fileName: '空镜 2.mp4',
      samePath: files.plain.path,
      sameName: '空镜.mp4'
    }
  ])
  assert.equal(view.pairs.length, 1)
  assert.deepEqual(view.pairs[0], {
    key: tidyPairKey(files.talk, files.foot),
    aPath: files.talk.path,
    aName: '口播.mov',
    bPath: files.foot.path,
    bName: '实拍.mp4',
    distance: 20,
    why: '旧理由',
    keepPath: null,
    dropPath: null
  })
  assert.deepEqual(
    view.counts.map((c) => `${c.kind}:${c.count}:${c.label}`),
    ['talk:1:口播', 'footage:3:实拍', 'photo:1:照片', 'audio:1:录音']
  )
  const talkEntry = view.kept.find((entry) => entry.name === '口播.mov')
  assert.deepEqual(talkEntry, {
    path: files.talk.path,
    name: '口播.mov',
    ext: '.mov',
    media: 'video',
    kind: 'talk',
    autoKind: 'talk',
    title: '口播',
    autoTitle: '口播',
    outputName: '口播 01 口播.mov',
    size: 100,
    width: 1080,
    height: 1920,
    duration: 30,
    speech: 0.9,
    camera: null,
    when: 5_000
  })
})

test('applyPlanEdits：文件夹、备注、分类、标题与配对留哪份', () => {
  const { plan, files } = makePlan()
  const { talk, foot, photo } = files
  const key = plan.pairs[0]?.key ?? ''
  plan.folderFromAi = true

  const edits: OrganizePlanEdits = {
    folder: ' 新:文件夹 ',
    notes: ['  ', ' 备注一 ', '备注二', '备注三'],
    kindFixes: {
      [foot.path]: 'finished',
      [talk.path]: 'talk',
      '/不存在.mp4': 'clip'
    },
    titleOverrides: {
      [foot.path]: ' 改/标题:一 ',
      [photo.path]: '   ',
      '/不存在.mp4': '标题'
    },
    pairKeeps: { [key]: talk.path, 不存在的键: foot.path }
  }
  applyPlanEdits(plan, edits)
  assert.equal(plan.folder, '新 文件夹')
  assert.equal(plan.folderFromAi, false)
  assert.deepEqual(plan.notes, ['备注一', '备注二'])
  assert.deepEqual(plan.kindFixes, { [foot.path]: 'finished' })
  assert.deepEqual(plan.titleOverrides, { [foot.path]: '改 标题 一' })

  const view = planViewOf('plan-2', plan)
  assert.equal(view.folder, '新 文件夹')
  assert.equal(view.folderFromAi, false)
  assert.deepEqual(view.notes, ['备注一', '备注二'])
  assert.deepEqual(
    view.kept.map((entry) => entry.name),
    ['海边.JPG', '采访.m4a', '空镜.mp4', '口播.mov']
  )
  assert.deepEqual(
    view.kept.map((entry) => entry.outputName),
    ['照片 01 海边.jpg', '录音 01 采访.m4a', '实拍 01 空镜.mp4', '口播 01 口播.mov']
  )
  assert.deepEqual(
    view.trashed.map((entry) => entry.name),
    ['空镜 2.mp4', '实拍.mp4']
  )
  assert.equal(view.trashed[1]?.kind, 'finished')
  assert.equal(view.trashed[1]?.autoKind, 'footage')
  assert.equal(view.trashed[1]?.title, '改 标题 一')
  assert.equal(view.trashed[1]?.autoTitle, '实拍')
  assert.equal(view.trashed[1]?.outputName, '')
  assert.equal(view.pairs[0]?.keepPath, talk.path)
  assert.equal(view.pairs[0]?.dropPath, foot.path)
  assert.deepEqual(
    view.counts.map((c) => `${c.kind}:${c.count}`),
    ['talk:1', 'finished:1', 'footage:2', 'photo:1', 'audio:1']
  )

  applyPlanEdits(plan, { pairKeeps: { [key]: '/不合法的路径' } })
  assert.equal(plan.pairs[0]?.keepPath, talk.path)
  applyPlanEdits(plan, { pairKeeps: { [key]: null } })
  assert.equal(plan.pairs[0]?.keepPath, null)
  applyPlanEdits(plan, { kindFixes: { [foot.path]: 'footage' } })
  assert.equal(plan.kindFixes[foot.path], undefined)
  applyPlanEdits(plan, { folder: ' ::: ', notes: ['唯一一条'] })
  assert.equal(plan.folder, tidyDefaultFolder(plan.batch))
  assert.equal(plan.folderFromAi, false)
  assert.deepEqual(plan.notes, ['唯一一条'])
  applyPlanEdits(plan, undefined)
  assert.equal(plan.folder, tidyDefaultFolder(plan.batch))
  applyPlanEdits(plan, { titleOverrides: { [foot.path]: '   ' } })
  assert.equal(plan.titleOverrides[foot.path], undefined)
})
