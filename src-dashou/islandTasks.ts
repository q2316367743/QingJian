import type { ConvertAction, ConvertJobState, ConvertStatus } from './contracts/convert.ts'
import type { FilterJobKind, FilterState } from './contracts/filter.ts'
import type { OrganizeJobKind, OrganizeState } from './contracts/organize.ts'
import type { SplitState } from './contracts/split.ts'
import type { MixState } from './contracts/mix.ts'
import type { MergeState } from './contracts/merge.ts'
import type { QuickState } from './contracts/quick.ts'
import {
  EVENTS,
  type JobItem,
  type JobState,
  type JobStatus,
  type SeparateMode,
  type SoundAction
} from './types.ts'
import { CONVERT_EVENT } from './contracts/convert.ts'
import {
  clampPercent,
  jobPercent,
  normalizeStatus,
  type TaskSnapshot
} from './islandTaskShared.ts'
import { singleTasksForEvent } from './islandSingleTasks.ts'

const SOUND_ACTION_LABELS: Record<SoundAction, string> = {
  extract: '提取音频',
  loudness: '音量统一',
  denoise: '降噪',
  separate: '人声分离'
}

const SEPARATE_MODE_LABELS: Record<SeparateMode, string> = {
  vocals: '只要人声',
  music: '只要配乐',
  both: '两份都要'
}

function soundStage(job: JobItem): string {
  if (job.action === 'separate') {
    return `${SOUND_ACTION_LABELS.separate} · ${SEPARATE_MODE_LABELS[job.mode]}`
  }
  return SOUND_ACTION_LABELS[job.action]
}

function soundStatusLabel(status: JobStatus): string {
  switch (status) {
    case 'pending':
      return '等待处理'
    case 'measuring':
      return '正在量音量'
    case 'decoding':
      return '正在读取文件'
    case 'adjusting':
      return '正在调整音量'
    case 'denoising':
      return '正在降噪'
    case 'separating':
      return '正在分离人声与配乐'
    case 'extracting':
      return '正在提取音频'
    case 'encoding':
      return '正在保存结果'
    case 'done':
      return '已完成'
    case 'failed':
      return '处理失败'
    case 'canceled':
      return '已取消'
  }
}

function soundTasks(state: JobState): TaskSnapshot[] {
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const message = job.message.trim() || soundStatusLabel(job.status)
    return {
      key: job.id,
      title: job.name.trim() || '密音处理',
      detail: `${soundStage(job)} · ${message}`,
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

const CONVERT_ACTION_LABELS: Record<ConvertAction, string> = {
  'video-resize': '改尺寸',
  'video-format': '转格式',
  'video-gif': '做 GIF',
  'audio-convert': '转格式',
  'image-format': '转格式',
  'image-compress': '压小一点',
  'image-ico': '做成图标',
  'image-pdf': '合成 PDF',
  'pdf-to-jpg': '转成 JPG',
  'pdf-to-png': '转成 PNG',
  'pdf-split': '拆成单页',
  'pdf-merge': '合并成一个'
}

function convertStatusLabel(status: ConvertStatus): string {
  switch (status) {
    case 'pending':
      return '等待处理'
    case 'running':
      return '正在处理'
    case 'done':
      return '已完成'
    case 'failed':
      return '处理失败'
    case 'canceled':
      return '已取消'
  }
}

function convertTasks(state: ConvertJobState): TaskSnapshot[] {
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const message = job.message.trim() || convertStatusLabel(job.status)
    return {
      key: job.id,
      title: job.name.trim() || '转换处理',
      detail: `${CONVERT_ACTION_LABELS[job.action]} · ${message}`,
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

const ORGANIZE_TITLES: Record<OrganizeJobKind, string> = {
  scan: '扫描文件夹',
  review: '智能复核',
  move: '整理归档'
}

function organizeTasks(state: OrganizeState): TaskSnapshot[] {
  const root = state.rootName.trim()
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const base = ORGANIZE_TITLES[job.kind]
    const message = job.message.trim()
    const title = job.kind === 'scan' ? root || base : base
    const detail =
      job.kind !== 'scan' && root !== ''
        ? `${root}${message !== '' ? ` · ${message}` : ''}`
        : message || base
    return {
      key: job.id,
      title,
      detail,
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

const FILTER_TITLES: Record<FilterJobKind, { title: string; running: string }> = {
  scan: { title: '扫描素材', running: '正在扫描素材…' },
  listen: { title: '听口播', running: '正在听口播…' },
  run: { title: '过滤处理', running: '正在过滤…' }
}

function filterTasks(state: FilterState): TaskSnapshot[] {
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    const text = FILTER_TITLES[job.kind]
    return {
      key: job.id,
      title: text.title,
      detail: job.message.trim() || text.running,
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

function splitTasks(state: SplitState): TaskSnapshot[] {
  const title = state.input?.name.trim() || '视频分割'
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    return {
      key: job.id,
      title,
      detail: job.message.trim() || '正在分割…',
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

function mergeTasks(state: MergeState): TaskSnapshot[] {
  const count = state.clips.length
  const title = count > 0 ? `合并 ${count} 个视频` : '视频合并'
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    return {
      key: job.id,
      title,
      detail: job.message.trim() || '正在合并视频…',
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

function quickTasks(state: QuickState): TaskSnapshot[] {
  const title = state.source?.name.trim() || '快剪'
  return state.jobs.map((job) => {
    const status = normalizeStatus(job.status)
    return {
      key: job.id,
      title,
      detail: job.message.trim() || '正在导出视频…',
      percent: jobPercent(status, job.progress),
      status
    }
  })
}

function mixTasks(state: MixState): TaskSnapshot[] {
  const title = state.sourceName.trim() || '混剪'
  const list: TaskSnapshot[] = []
  if (state.scanning) {
    list.push({
      key: 'scan',
      title,
      detail:
        state.scanNotice.trim() ||
        (state.scanTotal > 0 ? `已看 ${state.scanDone}/${state.scanTotal}` : '正在读取素材时长…'),
      percent: state.scanTotal > 0 ? clampPercent((state.scanDone / state.scanTotal) * 100) : null,
      status: 'running'
    })
  }
  for (const job of state.jobs) {
    const status = normalizeStatus(job.status)
    const stage = job.phase === 'analyze' ? '分析镜头' : job.phase === 'encode' ? '生成成片' : ''
    const runningText =
      job.phase === 'analyze' ? '正在分析镜头…' : job.phase === 'encode' ? '正在生成成片…' : '正在混剪…'
    const message = job.message.trim() || runningText
    list.push({
      key: job.id,
      title,
      detail: stage !== '' ? `${stage} · ${message}` : message,
      percent: jobPercent(status, job.progress),
      status
    })
  }
  return list
}

/** 按 core 事件名把各模块状态转成任务快照；非任务事件返回 null */
export function tasksForEvent(event: string, payload: unknown): TaskSnapshot[] | null {
  // 载荷由本插件 core 自己发出，按事件名收窄类型
  switch (event) {
    case EVENTS.JOB:
      return soundTasks(payload as JobState)
    case CONVERT_EVENT:
      return convertTasks(payload as ConvertJobState)
    case EVENTS.ORGANIZE:
      return organizeTasks(payload as OrganizeState)
    case EVENTS.FILTER:
      return filterTasks(payload as FilterState)
    case EVENTS.SPLIT:
      return splitTasks(payload as SplitState)
    case EVENTS.MIX:
      return mixTasks(payload as MixState)
    case EVENTS.MERGE:
      return mergeTasks(payload as MergeState)
    case EVENTS.QUICK:
      return quickTasks(payload as QuickState)
    default:
      return singleTasksForEvent(event, payload)
  }
}
