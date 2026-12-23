export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'canceled'

/** 灵动岛只关心标题、说明、百分比与任务状态，窗口侧的任务映射仍由各页面自己负责 */
export interface TaskSnapshot {
  key: string
  title: string
  detail: string
  percent: number | null
  status: TaskStatus
}

const STOPPED_RE = /^已(?:停止|取消)/

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(Math.min(100, Math.max(0, value)))
}

export function percentOf(progress: number): number {
  return clampPercent(progress * 100)
}

export function isActiveStatus(status: TaskStatus): boolean {
  return status === 'pending' || status === 'running'
}

export function normalizeStatus(status: string): TaskStatus {
  if (status === 'pending') return 'pending'
  if (status === 'done' || status === 'failed' || status === 'canceled') return status
  return 'running'
}

export function jobPercent(status: TaskStatus, progress: number): number | null {
  if (status === 'done') return 100
  return isActiveStatus(status) ? percentOf(progress) : null
}

export function batchTitle(names: string[], fallback: string): string {
  const clean = names.filter((name) => name.trim() !== '')
  if (clean.length === 0) return fallback
  if (clean.length === 1) return clean[0] ?? fallback
  return `${clean[0] ?? fallback} 等 ${clean.length} 个`
}

export function messageTask(title: string, message: string): TaskSnapshot[] {
  const text = message.trim()
  if (text === '') return []
  return [
    {
      key: 'current',
      title: title.trim() || '轻剪处理',
      detail: text,
      percent: null,
      status: STOPPED_RE.test(text) ? 'canceled' : 'failed'
    }
  ]
}
