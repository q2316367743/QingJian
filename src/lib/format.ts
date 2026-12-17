import type { JobItem, JobStatus, SeparateMode } from '../../src-dashou/types'

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  const digits = index === 0 || value >= 100 ? 0 : 1
  return `${value.toFixed(digits)} ${units[index]}`
}

export function percentOf(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(Math.min(1, Math.max(0, value)) * 100)
}

export function modeLabel(mode: SeparateMode): string {
  if (mode === 'vocals') return '只保留人声'
  if (mode === 'accompaniment') return '只保留环境音'
  return '两份都导出'
}

export function statusLabel(status: JobStatus): string {
  switch (status) {
    case 'pending':
      return '等待处理'
    case 'decoding':
      return '正在读取视频'
    case 'separating':
      return '正在分离人声与环境音'
    case 'encoding':
      return '正在生成音频文件'
    case 'done':
      return '已完成'
    case 'failed':
      return '处理失败'
    case 'canceled':
      return '已取消'
  }
}

export function outputLabel(path: string): string {
  if (path.includes('_人声')) return '人声'
  if (path.includes('_环境音')) return '环境音'
  return '结果'
}

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  return '操作失败，请重试。'
}

export function jobProgressOf(job: JobItem): number {
  return job.status === 'done' ? 100 : percentOf(job.progress)
}
