import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import type { OrganizeResult } from '../../contracts/organize.ts'
import { executeOrganizeMoves, type OrganizeMoveRuntime } from './move.ts'
import { revealOrganizePath, type OrganizeRevealRuntime } from './reveal.ts'
import { makeTidyFile, TIDY_TRASH_FOLDER, tidyBatchOf, type TidyFile, type TidyFileInput } from './rules.ts'
import { tidyPlan } from './rules-plan.ts'

function file(root: string, input: Partial<TidyFileInput> & { path: string }): TidyFile {
  return makeTidyFile({
    root,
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

function moveRuntime(
  root: string,
  plan: ReturnType<typeof tidyPlan>,
  sizes: Map<string, number>,
  signal = new AbortController().signal
): OrganizeMoveRuntime {
  return {
    root,
    plan,
    sizes,
    signal,
    onProgress: () => undefined,
    log: () => undefined
  }
}

test('executeOrganizeMoves：只进待删时返回存在的待删目录，不伪造整理文件夹', async () => {
  const base = await mkdtemp(join(tmpdir(), 'qj-organize-trash-'))
  try {
    const root = join(base, '素材')
    const inside = join(root, 'A.mp4')
    const outside = join(root, '子目录', 'A.mp4')
    await mkdir(dirname(outside), { recursive: true })
    const content = Buffer.from('same content')
    await writeFile(inside, content)
    await writeFile(outside, content)

    const dup = file(root, { path: inside, quick: 'q', full: 'f', added: 1_000 })
    const same = file(root, { path: outside, quick: 'q', full: 'f', added: 2_000 })
    const batch = tidyBatchOf([dup])
    const plan = tidyPlan(batch, [dup, same])
    assert.equal(plan.dups.length, 1)
    assert.equal(plan.dups[0]?.file.path, inside)

    const sizes = new Map([
      [inside, content.length],
      [outside, content.length]
    ])
    const result = await executeOrganizeMoves(moveRuntime(root, plan, sizes))
    assert.equal(result.moved.length, 1)
    assert.equal(result.moved[0]?.trash, true)
    assert.equal(result.folderPath, '')
    assert.equal(result.folderName, '')
    assert.equal(result.trashPath, join(root, '整理', TIDY_TRASH_FOLDER))
    assert.equal(result.moved[0]?.to, join(result.trashPath, 'A.mp4'))
    assert.ok((await stat(result.trashPath)).isDirectory())
    await assert.rejects(stat(join(root, '整理', plan.folder)))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('executeOrganizeMoves：整理文件夹确实存在才返回，取消时不伪造路径', async () => {
  const base = await mkdtemp(join(tmpdir(), 'qj-organize-folder-'))
  try {
    const root = join(base, '素材')
    await mkdir(root)
    const video = join(root, '旅行.mp4')
    await writeFile(video, Buffer.from('video'))
    const item = file(root, { path: video, camera: 'iPhone', added: 1_000 })
    const batch = tidyBatchOf([item])
    const plan = tidyPlan(batch, [])
    plan.folder = '旅行计划'

    const result = await executeOrganizeMoves(
      moveRuntime(root, plan, new Map([[video, 5]]))
    )
    assert.equal(result.folderPath, join(root, '整理', '旅行计划'))
    assert.equal(result.folderName, '旅行计划')
    assert.equal(result.trashPath, '')
    assert.equal(result.moved.length, 1)
    assert.equal(result.moved[0]?.trash, false)
    assert.ok((await stat(result.folderPath)).isDirectory())

    const emptyRoot = join(base, '空目录')
    await mkdir(emptyRoot)
    const other = file(emptyRoot, { path: join(emptyRoot, 'A.mp4') })
    const otherPlan = tidyPlan(tidyBatchOf([other]), [])
    const controller = new AbortController()
    controller.abort()
    const canceled = await executeOrganizeMoves(
      moveRuntime(emptyRoot, otherPlan, new Map(), controller.signal)
    )
    assert.equal(canceled.canceled, true)
    assert.equal(canceled.folderPath, '')
    assert.equal(canceled.folderName, '')
    assert.equal(canceled.trashPath, '')
    assert.deepEqual(canceled.moved, [])
    await assert.rejects(stat(join(emptyRoot, '整理')))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('revealOrganizePath：只显示存在的结果目录与移动后文件，不接受空路径或错类型', async () => {
  const base = await mkdtemp(join(tmpdir(), 'qj-organize-reveal-'))
  try {
    const root = join(base, '素材')
    const folder = join(root, '整理', '旅行计划')
    const filePath = join(root, '整理', '旅行计划', 'A.mp4')
    await mkdir(folder, { recursive: true })
    await writeFile(filePath, Buffer.from('moved'))
    const opened: string[] = []
    const ctx: OrganizeRevealRuntime = {
      opener: {
        revealItemInDir: async (path: string) => {
          opened.push(path)
        }
      }
    }
    const result: OrganizeResult = {
      folderPath: folder,
      folderName: '旅行计划',
      trashPath: '',
      moved: [{ from: join(root, 'A.mp4'), to: filePath, name: 'A.mp4', trash: false }],
      trashBytes: 0,
      failed: [],
      canceled: false
    }

    await revealOrganizePath(ctx, result, folder)
    await revealOrganizePath(ctx, result, filePath)
    assert.deepEqual(opened, [folder, filePath])

    await assert.rejects(revealOrganizePath(ctx, result, result.trashPath))
    await assert.rejects(revealOrganizePath(ctx, result, join(root, '没有这里')))
    await assert.rejects(
      revealOrganizePath(ctx, { ...result, folderPath: filePath, trashPath: '' }, filePath)
    )
    await assert.rejects(
      revealOrganizePath(
        ctx,
        { ...result, folderPath: '', trashPath: '', moved: [] },
        root
      )
    )
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
