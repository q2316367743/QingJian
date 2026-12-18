import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathKey } from '../../lib/fsUtil.ts'
import { planConvertStart } from './plan.ts'
import { pdfOutputPath } from './rules-pdf.ts'
import {
  allowedPathKey,
  isAllowedPath,
  isDirectChild,
  isSafeNamePart,
  isSafeSuffix,
  matchesAnyPath,
  PathAllowlist,
  safeBaseName,
  shouldDiscardManualOutput
} from './safety.ts'

test('路径白名单与安全名称：规范化键、拒绝空值/NUL、目录穿越与非法名称', () => {
  assert.equal(allowedPathKey('/tmp/A.pdf'), pathKey('/tmp/a.PDF'))
  assert.equal(allowedPathKey(''), null)
  assert.equal(allowedPathKey('   '), null)
  assert.equal(allowedPathKey('/tmp/a\0.pdf'), null)
  assert.equal(allowedPathKey(123), null)
  const allowed = new Set<string>([pathKey('/Users/test/报告.pdf')])
  assert.equal(isAllowedPath('/users/test/报告.PDF', allowed), true)
  assert.equal(isAllowedPath('/users/other/报告.pdf', allowed), false)
  assert.equal(isAllowedPath('', allowed), false)
  assert.equal(matchesAnyPath('/users/test/报告.PDF', ['/users/test/报告.pdf']), true)
  assert.equal(matchesAnyPath('/users/test/其他.pdf', ['/users/test/报告.pdf']), false)
  assert.equal(matchesAnyPath('', ['/users/test/报告.pdf']), false)

  const allowlist = new PathAllowlist()
  allowlist.rememberSources(['/tmp/A.pdf', '', '/tmp/b.pdf'])
  allowlist.rememberOutputDir('/tmp/out')
  assert.equal(allowlist.isSource('/tmp/a.PDF'), true)
  assert.equal(allowlist.isSource('/tmp/b.pdf'), true)
  assert.equal(allowlist.isSource('/tmp/c.pdf'), false)
  assert.equal(allowlist.isOutputDir('/tmp/OUT'), true)
  assert.equal(allowlist.isOutputDir('/tmp/other'), false)

  assert.equal(isSafeNamePart('报告.pdf'), true)
  assert.equal(isSafeNamePart('_等3张'), true)
  assert.equal(isSafeNamePart('.'), false)
  assert.equal(isSafeNamePart('..'), false)
  assert.equal(isSafeNamePart(''), false)
  assert.equal(isSafeNamePart('   '), false)
  assert.equal(isSafeNamePart('a/b.pdf'), false)
  assert.equal(isSafeNamePart('a\\b.pdf'), false)
  assert.equal(isSafeNamePart('a..b.pdf'), false)
  assert.equal(isSafeNamePart('a\0.pdf'), false)
  assert.equal(isSafeNamePart(null), false)

  assert.equal(isSafeSuffix(''), true)
  assert.equal(isSafeSuffix('_第03页'), true)
  assert.equal(isSafeSuffix('../x'), false)
  assert.equal(isSafeSuffix('a/b'), false)
  assert.equal(isSafeSuffix(1), false)

  assert.equal(safeBaseName('/in/报告.pdf'), '报告.pdf')
  assert.equal(safeBaseName('C:\\in\\报告.pdf'), '报告.pdf')
  assert.equal(safeBaseName('/in/../evil.pdf'), null)
  assert.equal(safeBaseName('/in/..'), null)
  assert.equal(safeBaseName('/in/'), null)
  assert.equal(safeBaseName('/in/a\0b.pdf'), null)
  assert.equal(safeBaseName(''), null)
  assert.equal(safeBaseName(12), null)
})

test('输出边界、取消/结束丢弃判定与 pdfOutputPath 净化', () => {
  assert.equal(isDirectChild('/out', '/out/报告.pdf'), true)
  assert.equal(isDirectChild('/out', '/out/sub/报告.pdf'), false)
  assert.equal(isDirectChild('/out', '/out'), false)
  assert.equal(isDirectChild('/out', '/out/../报告.pdf'), false)
  assert.equal(isDirectChild('/out', '/other/报告.pdf'), false)

  assert.equal(
    shouldDiscardManualOutput({ aborted: false, jobStatus: 'running', taskActive: true }),
    false
  )
  assert.equal(
    shouldDiscardManualOutput({ aborted: true, jobStatus: 'running', taskActive: true }),
    true
  )
  assert.equal(
    shouldDiscardManualOutput({ aborted: false, jobStatus: 'running', taskActive: false }),
    true
  )
  assert.equal(
    shouldDiscardManualOutput({ aborted: false, jobStatus: 'canceled', taskActive: true }),
    true
  )
  assert.equal(
    shouldDiscardManualOutput({ aborted: false, jobStatus: 'done', taskActive: true }),
    true
  )

  const free = (): boolean => false
  assert.throws(
    () => pdfOutputPath('/in/../evil.pdf', '/out', { suffix: '', extension: '.pdf', taken: free }),
    /文件名不合适/
  )
  assert.throws(
    () => pdfOutputPath('/in/报告.pdf', '/out', { suffix: '/../evil', extension: '.pdf', taken: free }),
    /文件名不合适/
  )
  assert.throws(
    () => pdfOutputPath('/in/报告.pdf', '/out', { suffix: 'a\\b', extension: '.pdf', taken: free }),
    /文件名不合适/
  )
  assert.throws(
    () => pdfOutputPath('/in/报告.pdf', '/out', { suffix: '', extension: '../pdf', taken: free }),
    /文件名不合适/
  )
  assert.throws(
    () => pdfOutputPath('/in/报告.pdf', '/out', { suffix: '', extension: '', taken: free }),
    /文件名不合适/
  )
  assert.equal(
    pdfOutputPath('/in/报告.pdf', '/out', { suffix: '_等3张', extension: '.pdf', taken: free }),
    join('/out', '报告_等3张.pdf')
  )
})

test('planConvertStart：PDF 按输出页数合计 >1 建时间戳文件夹', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qj-plan-'))
  try {
    const one = join(dir, '一份.pdf')
    const two = join(dir, '两份.pdf')
    await writeFile(one, 'pdf')
    await writeFile(two, 'pdf')
    const nowFor = (): boolean => true
    assert.equal(nowFor(), true)

    const singleMulti = planConvertStart({
      action: 'pdf-to-jpg',
      files: [one],
      pageTotals: [3]
    })
    assert.equal(singleMulti.entries.length, 1)
    assert.equal(singleMulti.prefix?.startsWith('非丨PDF_'), true)

    const splitMulti = planConvertStart({
      action: 'pdf-split',
      files: [one],
      pageTotals: [3]
    })
    assert.equal(splitMulti.prefix?.startsWith('非丨PDF_'), true)

    const multiSingle = planConvertStart({
      action: 'pdf-to-png',
      files: [one, two],
      pageTotals: [1, 1]
    })
    assert.equal(multiSingle.entries.length, 2)
    assert.equal(multiSingle.prefix?.startsWith('非丨PDF_'), true)

    const singleSingle = planConvertStart({
      action: 'pdf-to-jpg',
      files: [one],
      pageTotals: [1]
    })
    assert.equal(singleSingle.prefix, null)

    const splitSingle = planConvertStart({
      action: 'pdf-split',
      files: [one],
      pageTotals: [1]
    })
    assert.equal(splitSingle.prefix, null)

    const splitSingleNoTotals = planConvertStart({ action: 'pdf-split', files: [one] })
    assert.equal(splitSingleNoTotals.prefix, null)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('planConvertStart：白名单外文件被忽略，全部越权时拒绝', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qj-allow-'))
  try {
    const allowedFile = join(dir, '允许.pdf')
    const deniedFile = join(dir, '拒绝.pdf')
    await writeFile(allowedFile, 'pdf')
    await writeFile(deniedFile, 'pdf')
    const isAllowed = (path: string): boolean => pathKey(path) === pathKey(allowedFile)

    const plan = planConvertStart(
      { action: 'pdf-to-jpg', files: [allowedFile, deniedFile], pageTotals: [1, 1] },
      isAllowed
    )
    assert.deepEqual(
      plan.entries.map((entry) => entry.path),
      [allowedFile]
    )
    assert.equal(plan.prefix, null)

    assert.throws(
      () =>
        planConvertStart(
          { action: 'pdf-to-jpg', files: [deniedFile], pageTotals: [1] },
          isAllowed
        ),
      /没有可以处理的 PDF/
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
