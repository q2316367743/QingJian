import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeSubtitleExport } from './export.ts'

test('字幕导出：在独占目录里写 SRT、TXT 与校对记录', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-subtitle-'))
  try {
    const controller = new AbortController()
    const lines = [
      { start: 0, end: 1.2, text: '第一句' },
      { start: 1.5, end: 3, text: '第二句' }
    ]
    const exported = await writeSubtitleExport({
      exportRoot: root,
      sourceName: 'demo',
      lines,
      record: '按常用词纠正表改了 1 处：\n',
      signal: controller.signal
    })
    assert.equal(exported.title, 'demo')
    assert.match(exported.folderName, /^非丨已提取_\d{8}_\d{6}$/)
    assert.equal(exported.srtName, 'demo.srt')
    assert.equal(exported.txtName, 'demo.txt')
    assert.equal(exported.fixesName, 'demo-校对记录.txt')
    assert.equal(exported.text, '第一句\n第二句')
    assert.equal(
      await readFile(exported.srtPath, 'utf8'),
      '1\n00:00:00,000 --> 00:00:01,200\n第一句\n\n2\n00:00:01,500 --> 00:00:03,000\n第二句\n\n'
    )
    assert.equal(await readFile(exported.txtPath, 'utf8'), '第一句\n第二句')
    assert.equal(await readFile(exported.fixesPath, 'utf8'), '按常用词纠正表改了 1 处：\n')

    const noRecord = await writeSubtitleExport({
      exportRoot: root,
      sourceName: 'demo',
      lines,
      record: null,
      signal: controller.signal
    })
    assert.equal(noRecord.fixesName, '')
    assert.equal(noRecord.fixesPath, '')
    assert.notEqual(noRecord.folder, exported.folder)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('字幕导出：取消时清掉本次文件与空目录', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qj-subtitle-'))
  try {
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      writeSubtitleExport({
        exportRoot: root,
        sourceName: 'demo',
        lines: [{ start: 0, end: 1, text: '一句' }],
        record: null,
        signal: controller.signal
      })
    )
    const { readdir } = await import('node:fs/promises')
    assert.deepEqual(await readdir(root), [])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
