import type { JobItem } from '../../../../src-dashou/types'
import type { ConvertJob } from '../../../../src-dashou/contracts/convert'
import type { OrganizeJobKind, OrganizeState } from '../../../../src-dashou/contracts/organize'
import type { FilterJobKind, FilterState } from '../../../../src-dashou/contracts/filter'
import type { SplitState } from '../../../../src-dashou/contracts/split'
import type { MixState } from '../../../../src-dashou/contracts/mix'
import type { MergeState } from '../../../../src-dashou/contracts/merge'
import type { QuickState } from '../../../../src-dashou/contracts/quick'
import {
  actionLabel,
  convertActionLabel,
  convertStatusLabel,
  modeLabel,
  percentOf,
  statusLabel
} from '../../../lib/format'
import type { HomeModuleId } from './modules'

export type HomeTaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'canceled'

export interface HomeTask {
  key: string
  moduleId: HomeModuleId
  title: string
  /** 当前动作（如动作类型或运行阶段）；为空则不显示 */
  stage: string
  status: HomeTaskStatus
  /** 进行中为 0..100；等待或已结束为 null */
  progress: number | null
  message: string
}

const STOPPED_RE = /^已(?:停止|取消)/

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(Math.min(100, Math.max(0, value)))
}

function normalizeStatus(status: string): HomeTaskStatus {
  if (status === 'pending') return 'pending'
  if (status === 'done' || status === 'failed' || status === 'canceled') return status
  return 'running'
}

export function isActive(status: HomeTaskStatus): boolean {
  return status === 'pending' || status === 'running'
}

function statusMessage(status: HomeTaskStatus): string {
  if (status === 'pending') return '等待处理'
  if (status === 'running') return '正在处理'
  if (status === 'done') return '已完成'
  if (status === 'failed') return '处理失败'
  return '已取消'
}

function jobMessage(status: HomeTaskStatus, message: string, fallback: string): string {
  const text = message.trim()
  if (text !== '') return text
  if (status === 'running') return fallback
  return statusMessage(status)
}

export function batchTitle(names: string[], fallback: string): string {
  const clean = names.filter((name) => name.trim() !== '')
  if (clean.length === 0) return fallback
  if (clean.length === 1) return clean[0] ?? fallback
  return `${clean[0]} 等 ${clean.length} 个`
}

/** 没有结果条目、只留下结论文案的单任务模块（失败或取消）。 */
export function messageTask(moduleId: HomeModuleId, title: string, message: string): HomeTask[] {
  const text = message.trim()
  if (text === '') return []
  const status: HomeTaskStatus = STOPPED_RE.test(text) ? 'canceled' : 'failed'
  return [{ key: `${moduleId}:last`, moduleId, title, stage: '', status, progress: null, message: text }]
}

export function soundTasks(jobs: JobItem[]): HomeTask[] {
  return jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const active = isActive(status)
    const stage =
      job.action === 'separate'
        ? `${actionLabel(job.action)} · ${modeLabel(job.mode)}`
        : actionLabel(job.action)
    return {
      key: `sound:${job.id}`,
      moduleId: 'sound',
      title: job.name,
      stage,
      status,
      progress: active ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, statusLabel(job.status))
    }
  })
}

export function convertTasks(jobs: ConvertJob[]): HomeTask[] {
  return jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const active = isActive(status)
    return {
      key: `convert:${job.id}`,
      moduleId: 'convert',
      title: job.name,
      stage: convertActionLabel(job.action),
      status,
      progress: active ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, convertStatusLabel(job.status))
    }
  })
}

export function splitTasks(state: SplitState): HomeTask[] {
  const title = state.input?.name.trim() || '视频分割'
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    return {
      key: `split:${job.id}`,
      moduleId: 'split',
      title,
      stage: '',
      status,
      progress: isActive(status) ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, '正在分割…')
    }
  })
}

export function mergeTasks(state: MergeState): HomeTask[] {
  const count = state.clips.length
  const title = count > 0 ? `合并 ${count} 个视频` : '视频合并'
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    return {
      key: `merge:${job.id}`,
      moduleId: 'merge',
      title,
      stage: '',
      status,
      progress: isActive(status) ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, '正在合并视频…')
    }
  })
}

export function quickTasks(state: QuickState): HomeTask[] {
  const title = state.source?.name.trim() || '快剪'
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    return {
      key: `quick:${job.id}`,
      moduleId: 'quick',
      title,
      stage: '',
      status,
      progress: isActive(status) ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, '正在导出视频…')
    }
  })
}

export function mixTasks(state: MixState): HomeTask[] {
  const source = state.sourceName.trim()
  const title = source || '混剪'
  const list: HomeTask[] = []
  if (state.scanning) {
    const message =
      state.scanNotice.trim() ||
      (state.scanTotal > 0 ? `已看 ${state.scanDone}/${state.scanTotal}` : '正在读取素材时长…')
    list.push({
      key: 'mix:scan',
      moduleId: 'mix',
      title,
      stage: '读取素材',
      status: 'running',
      progress:
        state.scanTotal > 0 ? clampPercent((state.scanDone / state.scanTotal) * 100) : null,
      message
    })
  }
  for (const job of state.jobs) {
    const status = normalizeStatus(job.status)
    const stage = job.phase === 'analyze' ? '分析镜头' : job.phase === 'encode' ? '生成成片' : ''
    const runningText =
      job.phase === 'analyze' ? '正在分析镜头…' : job.phase === 'encode' ? '正在生成成片…' : '正在混剪…'
    list.push({
      key: `mix:${job.id}`,
      moduleId: 'mix',
      title,
      stage,
      status,
      progress: isActive(status) ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, runningText)
    })
  }
  return list
}

const FILTER_JOB_TEXT: Record<FilterJobKind, { title: string; running: string }> = {
  scan: { title: '扫描素材', running: '正在扫描素材…' },
  listen: { title: '听口播', running: '正在听口播…' },
  run: { title: '过滤处理', running: '正在过滤…' }
}

export function filterTasks(state: FilterState): HomeTask[] {
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const text = FILTER_JOB_TEXT[job.kind]
    return {
      key: `filter:${job.id}`,
      moduleId: 'filter',
      title: text.title,
      stage: '',
      status,
      progress: isActive(status) ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, text.running)
    }
  })
}

const ORGANIZE_JOB_TEXT: Record<OrganizeJobKind, { title: string; running: string }> = {
  scan: { title: '扫描文件夹', running: '正在扫描文件…' },
  review: { title: '智能复核', running: '正在复核素材…' },
  move: { title: '整理归档', running: '正在整理文件…' }
}

export function organizeTasks(state: OrganizeState): HomeTask[] {
  const root = state.rootName.trim()
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const text = ORGANIZE_JOB_TEXT[job.kind]
    return {
      key: `organize:${job.id}`,
      moduleId: 'organize',
      title: job.kind === 'scan' && root !== '' ? root : text.title,
      stage: job.kind !== 'scan' && root !== '' ? root : '',
      status,
      progress: isActive(status) ? percentOf(job.progress) : null,
      message: jobMessage(status, job.message, text.running)
    }
  })
}
