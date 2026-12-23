import type { CameraState } from './contracts/camera.ts'
import type { WatermarkState } from './contracts/watermark.ts'
import type { SubtitleState } from './contracts/subtitle.ts'
import type { FrameState } from './contracts/frame.ts'
import type { MotionState } from './contracts/motion.ts'
import type { ReviewState } from './contracts/review.ts'
import { EVENTS } from './types.ts'
import {
  batchTitle,
  clampPercent,
  messageTask,
  percentOf,
  type TaskSnapshot,
  type TaskStatus
} from './islandTaskShared.ts'

function cameraTasks(state: CameraState): TaskSnapshot[] {
  const names = state.items.map((item) => item.name)
  const title = batchTitle(names, '机位对齐')
  if (state.analyzing) {
    const detail =
      state.analyzeText.trim() ||
      (state.analyzeTotal > 0
        ? `正在读声音 ${Math.min(state.analyzeDone, state.analyzeTotal)}/${state.analyzeTotal}`
        : '正在分析声音…')
    return [
      {
        key: 'current',
        title,
        detail,
        percent: clampPercent(state.analyzeProgress),
        status: 'running'
      }
    ]
  }
  if (state.running) {
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || '正在按声音对齐…',
        percent: percentOf(state.progress),
        status: 'running'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: TaskStatus = outputs > 0 ? 'done' : 'failed'
    const fallback =
      status === 'done'
        ? errors > 0
          ? `已生成 ${outputs} 个成片，${errors} 个没成功`
          : `已生成 ${outputs} 个成片`
        : '机位对齐没有成功。'
    return [
      {
        key: 'current',
        title: batchTitle(names, result.folderName.trim() || '机位对齐'),
        detail: state.message.trim() || fallback,
        percent: status === 'done' ? 100 : null,
        status
      }
    ]
  }
  return messageTask(title, state.message)
}

function watermarkTasks(state: WatermarkState): TaskSnapshot[] {
  const names = state.files.map((file) => file.name)
  const title = batchTitle(names, '水印处理')
  if (state.scanning) {
    return [
      {
        key: 'current',
        title: '扫描素材',
        detail: state.scanText.trim() || '正在扫描文件…',
        percent: state.scanTotal > 0 ? clampPercent((state.scanDone / state.scanTotal) * 100) : null,
        status: 'running'
      }
    ]
  }
  if (state.running) {
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || '正在加水印…',
        percent: percentOf(state.progress),
        status: 'running'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: TaskStatus = outputs > 0 ? 'done' : 'failed'
    const firstOutput = result.outputs[0]
    const resultTitle = result.single && firstOutput ? firstOutput.name : title
    const fallback =
      status === 'done'
        ? errors > 0
          ? `已处理 ${outputs} 个，${errors} 个没成功`
          : `已处理 ${outputs} 个`
        : '水印处理没有成功。'
    return [
      {
        key: 'current',
        title: resultTitle,
        detail: state.message.trim() || fallback,
        percent: status === 'done' ? 100 : null,
        status
      }
    ]
  }
  return messageTask(title, state.message)
}

function subtitleTasks(state: SubtitleState): TaskSnapshot[] {
  const title = state.file?.name.trim() || state.result?.srtName.trim() || '识别字幕'
  if (state.running) {
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || '正在识别字幕…',
        percent: clampPercent(state.progress),
        status: 'running'
      }
    ]
  }
  if (state.result) {
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || '处理完成',
        percent: 100,
        status: 'done'
      }
    ]
  }
  return messageTask(title, state.message)
}

function frameTitle(state: FrameState): string {
  if (state.result) {
    const single = state.result.single ? state.result.outputs[0] : undefined
    if (single && single.name.trim() !== '') return single.name
    const folder = state.result.folderName.trim()
    if (folder !== '') return folder
    if (state.result.outputs.length > 0) return `已出 ${state.result.outputs.length} 个成品`
  }
  if (state.pending) {
    const images = state.pending.images
    const videos = state.pending.videos
    const total = images + videos
    if (state.pending.mode === 'collage') return total > 0 ? `${total} 个素材拼贴` : '拼贴加壳'
    if (total === 1) return images === 1 ? '图片加壳' : '视频加壳'
    if (total > 1) return `${total} 个素材加壳`
  }
  return '加壳出片'
}

function frameTasks(state: FrameState): TaskSnapshot[] {
  const title = frameTitle(state)
  if (state.running) {
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || '正在加壳…',
        percent: percentOf(state.progress),
        status: 'running'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: TaskStatus = outputs > 0 ? 'done' : 'failed'
    const fallback =
      status === 'done'
        ? errors > 0
          ? `已出 ${outputs} 个，${errors} 个没成功`
          : `已出 ${outputs} 个成品`
        : result.errors[0]?.message.trim() || '加壳没有成功。'
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || fallback,
        percent: status === 'done' ? 100 : null,
        status
      }
    ]
  }
  return messageTask(title, state.message)
}

function motionTasks(state: MotionState): TaskSnapshot[] {
  const names = state.files.map((file) => file.name)
  const title = batchTitle(names, state.result?.folderName.trim() || '运镜出片')
  if (state.running) {
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || '正在出片…',
        percent: percentOf(state.progress),
        status: 'running'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: TaskStatus = result.canceled
      ? 'canceled'
      : outputs > 0
        ? 'done'
        : 'failed'
    const fallback = result.canceled
      ? '已停止'
      : status === 'done'
        ? errors > 0
          ? `已出 ${outputs} 条，${errors} 条没成功`
          : `已出 ${outputs} 条`
        : result.errors[0]?.message.trim() || '运镜没有出片成功。'
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || fallback,
        percent: status === 'done' ? 100 : null,
        status
      }
    ]
  }
  return messageTask(title, state.message)
}

function reviewTasks(state: ReviewState): TaskSnapshot[] {
  const names = state.items.map((item) => item.name)
  const title = batchTitle(names, '审片')
  if (state.running) {
    const fixing = state.phase === 'fixing'
    return [
      {
        key: 'current',
        title,
        detail:
          state.message.trim() ||
          (fixing ? '正在修好选中的问题…' : '正在检查声音与画面…'),
        percent: percentOf(state.progress),
        status: 'running'
      }
    ]
  }
  if (names.length > 0 && (state.phase === 'reviewed' || state.phase === 'fixed')) {
    const failed = state.items.filter((item) => item.stage === 'failed').length
    const status: TaskStatus = failed === state.items.length ? 'failed' : 'done'
    const fallback =
      failed > 0
        ? status === 'failed'
          ? '没有文件检查成功。'
          : `检查完成，${failed} 个文件没成功。`
        : state.phase === 'fixed'
          ? '修正完成。'
          : '检查完成。'
    return [
      {
        key: 'current',
        title,
        detail: state.message.trim() || fallback,
        percent: status === 'done' ? 100 : null,
        status
      }
    ]
  }
  return []
}

/** 单任务类模块（机位 / 水印 / 字幕 / 加壳 / 运镜 / 审片）的事件映射 */
export function singleTasksForEvent(event: string, payload: unknown): TaskSnapshot[] | null {
  // 载荷由本插件 core 自己发出，按事件名收窄类型
  switch (event) {
    case EVENTS.CAMERA:
      return cameraTasks(payload as CameraState)
    case EVENTS.WATERMARK:
      return watermarkTasks(payload as WatermarkState)
    case EVENTS.SUBTITLE:
      return subtitleTasks(payload as SubtitleState)
    case EVENTS.FRAME:
      return frameTasks(payload as FrameState)
    case EVENTS.MOTION:
      return motionTasks(payload as MotionState)
    case EVENTS.REVIEW:
      return reviewTasks(payload as ReviewState)
    default:
      return null
  }
}
