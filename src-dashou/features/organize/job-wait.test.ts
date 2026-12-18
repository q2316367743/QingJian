import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OrganizeJob } from '../../contracts/organize.ts'
import { jobKeysOf, terminalJobOf } from '../../contracts/organize-jobs.ts'

test('job-wait：只认本次新启动作业的终态并带出失败结论', () => {
  const old: OrganizeJob = {
    id: 'old',
    kind: 'move',
    status: 'done',
    progress: 1,
    message: '旧作业'
  }
  const running: OrganizeJob = {
    id: 'new-running',
    kind: 'move',
    status: 'running',
    progress: 0.3,
    message: '正在整理文件…'
  }
  const pending: OrganizeJob = {
    id: 'new-pending',
    kind: 'review',
    status: 'pending',
    progress: 0,
    message: ''
  }
  const failed: OrganizeJob = {
    id: 'new-failed',
    kind: 'move',
    status: 'failed',
    progress: 0,
    message: '没有文件移动成功，请看失败原因。'
  }
  const canceled: OrganizeJob = {
    id: 'new-canceled',
    kind: 'review',
    status: 'canceled',
    progress: 0,
    message: '已取消'
  }
  const before = jobKeysOf([old], 'move')
  assert.deepEqual([...before], ['old'])
  assert.equal(terminalJobOf([old], 'move', before), null)
  assert.equal(terminalJobOf([old, running], 'move', before), null)
  assert.equal(terminalJobOf([old, running, pending], 'review', before), null)
  const failedJob = terminalJobOf([old, running, failed], 'move', before)
  assert.equal(failedJob?.id, 'new-failed')
  assert.equal(failedJob?.message, '没有文件移动成功，请看失败原因。')
  assert.equal(terminalJobOf([old, running, failed], 'review', before), null)
  const canceledJob = terminalJobOf([old, running, pending, canceled], 'review', before)
  assert.equal(canceledJob?.id, 'new-canceled')
  assert.equal(canceledJob?.status, 'canceled')
})
