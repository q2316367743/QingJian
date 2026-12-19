import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import {
  EMPTY_FRAME_REDO_CACHE,
  frameCanRedo,
  frameResultTitle,
  updateFrameRedoCache,
  type FrameCollectResult,
  type FrameResult
} from '../../contracts/frame.ts'
import { collectFramePaths, framePickSourcePaths } from './collect.ts'
import { batchResultFolder } from './run-util.ts'

function collectResult(fields: Partial<FrameCollectResult>): FrameCollectResult {
  return {
    canceled: false,
    skipped: 0,
    images: 0,
    videos: 0,
    needsCompress: false,
    modelKey: 'iphone16pro/沙漠色钛金属',
    mode: 'single',
    paths: [],
    ...fields
  }
}

test('collectFramePaths：顶层不支持或不存在计入 skipped，文件夹内不支持与隐藏项忽略', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-frame-collect-'))
  try {
    const folder = join(root, '素材')
    await mkdir(join(folder, '子目录'), { recursive: true })
    await writeFile(join(folder, '10.png'), 'x')
    await writeFile(join(folder, '2.png'), 'x')
    await writeFile(join(folder, 'clip.mp4'), 'x')
    await writeFile(join(folder, 'note.txt'), 'x')
    await writeFile(join(folder, '.hidden.png'), 'x')
    await writeFile(join(folder, '子目录', 'inner.jpg'), 'x')
    const loose = join(root, 'loose.txt')
    await writeFile(loose, 'x')
    const missing = join(root, 'missing.png')

    const collected = await collectFramePaths([folder, loose, missing])
    assert.equal(collected.skipped, 2)
    assert.equal(collected.images.length, 3)
    assert.equal(collected.videos.length, 1)
    assert.deepEqual(
      collected.images.map((path) => basename(path)),
      ['2.png', '10.png', 'inner.jpg']
    )
    assert.equal(basename(collected.videos[0] ?? ''), 'clip.mp4')

    assert.deepEqual(framePickSourcePaths([folder]), [resolve(folder)])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('选择重做缓存：成功写入源路径，取消或空文件夹 / 无可用文件保留上次缓存', () => {
  const folder = '/tmp/素材'
  const first = updateFrameRedoCache(
    EMPTY_FRAME_REDO_CACHE,
    collectResult({
      images: 2,
      needsCompress: true,
      mode: 'collage',
      paths: [folder]
    })
  )
  assert.deepEqual(first.paths, [folder])
  assert.equal(first.dropKey, 'iphone16pro/沙漠色钛金属|collage')
  assert.equal(
    frameCanRedo(first, false, 'iphone16pro/沙漠色钛金属', 'collage'),
    false
  )
  assert.equal(
    frameCanRedo(first, false, 'iphone16pro/沙漠色钛金属', 'single'),
    true
  )
  assert.equal(
    frameCanRedo(first, true, 'iphone16pro/沙漠色钛金属', 'single'),
    false
  )

  const canceled = updateFrameRedoCache(
    first,
    collectResult({ canceled: true, paths: ['/tmp/other.png'] })
  )
  assert.equal(canceled, first)
  const emptyFolder = updateFrameRedoCache(
    first,
    collectResult({ paths: ['/tmp/空文件夹'] })
  )
  assert.equal(emptyFolder, first)
  const skippedOnly = updateFrameRedoCache(
    first,
    collectResult({ skipped: 2, paths: ['/tmp/坏文件.txt'] })
  )
  assert.equal(skippedOnly, first)

  const second = updateFrameRedoCache(
    first,
    collectResult({
      images: 1,
      mode: 'single',
      modelKey: 'iphone16pro/原色钛金属',
      paths: ['/tmp/another.png']
    })
  )
  assert.deepEqual(second.paths, ['/tmp/another.png'])
  assert.equal(second.dropKey, 'iphone16pro/原色钛金属|single')
})

test('结果文件夹与标题：仅新建批量目录回填 folder，直接输出用成品文件名或“已加壳”', () => {
  const batchDir = '/Users/a/Desktop/非丨已处理完毕_20261219010101'
  const batchOutputs = [
    {
      name: '已加壳_1.png',
      path: join(batchDir, '已加壳_1.png'),
      kind: 'image' as const
    }
  ]
  assert.equal(batchResultFolder(batchOutputs, [batchDir]), batchDir)
  assert.equal(batchResultFolder(batchOutputs, []), '')
  assert.equal(
    batchResultFolder([batchOutputs[0], { ...batchOutputs[0], path: join('/tmp', 'x.png') }], [
      batchDir
    ]),
    ''
  )

  const directRoot = '/Users/a/Desktop'
  const directOutput = {
    name: '已加壳_原名_20261219010101.png',
    path: join(directRoot, '已加壳_原名_20261219010101.png'),
    kind: 'image' as const
  }
  const folder = batchResultFolder([directOutput], [batchDir])
  assert.equal(folder, '')
  const singleResult: FrameResult = {
    folder,
    folderName: '',
    outputs: [directOutput],
    errors: [],
    notes: [],
    single: true
  }
  assert.equal(frameResultTitle(singleResult), directOutput.name)

  const multiResult: FrameResult = {
    ...singleResult,
    outputs: [
      directOutput,
      { name: '已加壳_组合_20261219010101.png', path: join(directRoot, '组合.png'), kind: 'image' }
    ],
    single: false
  }
  assert.equal(frameResultTitle(multiResult), '已加壳')

  const batchResult: FrameResult = {
    folder: batchDir,
    folderName: basename(batchDir),
    outputs: batchOutputs,
    errors: [],
    notes: [],
    single: true
  }
  assert.equal(frameResultTitle(batchResult), basename(batchDir))
  assert.equal(frameResultTitle({ ...batchResult, folderName: '', outputs: [] }), '没有生成成品')
})
