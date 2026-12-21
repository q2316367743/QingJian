import type { CameraState } from '../../../../src-dashou/contracts/camera'
import type { WatermarkState } from '../../../../src-dashou/contracts/watermark'
import type { SubtitleState } from '../../../../src-dashou/contracts/subtitle'
import type { FrameState } from '../../../../src-dashou/contracts/frame'
import type { MotionState } from '../../../../src-dashou/contracts/motion'
import type { ReviewState } from '../../../../src-dashou/contracts/review'
import { percentOf } from '../../../lib/format'
import {
  batchTitle,
  clampPercent,
  messageTask,
  type HomeTask,
  type HomeTaskStatus
} from './tasks'

export function cameraTasks(state: CameraState): HomeTask[] {
  const names = state.items.map((item) => item.name)
  const title = batchTitle(names, '机位对齐')
  if (state.analyzing) {
    const message =
      state.analyzeText.trim() ||
      (state.analyzeTotal > 0
        ? `正在读声音 ${Math.min(state.analyzeDone, state.analyzeTotal)}/${state.analyzeTotal}`
        : '正在分析声音…')
    return [
      {
        key: 'camera:active',
        moduleId: 'camera',
        title,
        stage: '分析声音',
        status: 'running',
        progress: clampPercent(state.analyzeProgress),
        message
      }
    ]
  }
  if (state.running) {
    return [
      {
        key: 'camera:active',
        moduleId: 'camera',
        title,
        stage: '',
        status: 'running',
        progress: percentOf(state.progress),
        message: state.message.trim() || '正在按声音对齐…'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: HomeTaskStatus = outputs > 0 ? 'done' : 'failed'
    const fallback =
      status === 'done'
        ? errors > 0
          ? `已生成 ${outputs} 个成片，${errors} 个没成功`
          : `已生成 ${outputs} 个成片`
        : '机位对齐没有成功。'
    return [
      {
        key: 'camera:result',
        moduleId: 'camera',
        title: batchTitle(names, result.folderName.trim() || '机位对齐'),
        stage: '',
        status,
        progress: null,
        message: state.message.trim() || fallback
      }
    ]
  }
  return messageTask('camera', title, state.message)
}

export function watermarkTasks(state: WatermarkState): HomeTask[] {
  const names = state.files.map((file) => file.name)
  const title = batchTitle(names, '水印处理')
  if (state.scanning) {
    return [
      {
        key: 'watermark:active',
        moduleId: 'watermark',
        title: '扫描素材',
        stage: '',
        status: 'running',
        progress:
          state.scanTotal > 0 ? clampPercent((state.scanDone / state.scanTotal) * 100) : null,
        message: state.scanText.trim() || '正在扫描文件…'
      }
    ]
  }
  if (state.running) {
    return [
      {
        key: 'watermark:active',
        moduleId: 'watermark',
        title,
        stage: '',
        status: 'running',
        progress: percentOf(state.progress),
        message: state.message.trim() || '正在加水印…'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: HomeTaskStatus = outputs > 0 ? 'done' : 'failed'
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
        key: 'watermark:result',
        moduleId: 'watermark',
        title: resultTitle,
        stage: '',
        status,
        progress: null,
        message: state.message.trim() || fallback
      }
    ]
  }
  return messageTask('watermark', title, state.message)
}

export function subtitleTasks(state: SubtitleState): HomeTask[] {
  const fileName = state.file?.name.trim() ?? ''
  const title = fileName || state.result?.srtName.trim() || '识别字幕'
  if (state.running) {
    return [
      {
        key: 'subtitle:active',
        moduleId: 'subtitle',
        title,
        stage: '',
        status: 'running',
        progress: clampPercent(state.progress),
        message: state.message.trim() || '正在识别字幕…'
      }
    ]
  }
  if (state.result) {
    return [
      {
        key: 'subtitle:result',
        moduleId: 'subtitle',
        title,
        stage: '',
        status: 'done',
        progress: null,
        message: state.message.trim() || '处理完成'
      }
    ]
  }
  return messageTask('subtitle', title, state.message)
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

export function frameTasks(state: FrameState): HomeTask[] {
  const title = frameTitle(state)
  if (state.running) {
    return [
      {
        key: 'frame:active',
        moduleId: 'frame',
        title,
        stage: '',
        status: 'running',
        progress: percentOf(state.progress),
        message: state.message.trim() || '正在加壳…'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: HomeTaskStatus = outputs > 0 ? 'done' : 'failed'
    const fallback =
      status === 'done'
        ? errors > 0
          ? `已出 ${outputs} 个，${errors} 个没成功`
          : `已出 ${outputs} 个成品`
        : result.errors[0]?.message.trim() || '加壳没有成功。'
    return [
      {
        key: 'frame:result',
        moduleId: 'frame',
        title,
        stage: '',
        status,
        progress: null,
        message: state.message.trim() || fallback
      }
    ]
  }
  return messageTask('frame', title, state.message)
}

export function motionTasks(state: MotionState): HomeTask[] {
  const names = state.files.map((file) => file.name)
  const title = batchTitle(names, state.result?.folderName.trim() || '运镜出片')
  if (state.running) {
    return [
      {
        key: 'motion:active',
        moduleId: 'motion',
        title,
        stage: '',
        status: 'running',
        progress: percentOf(state.progress),
        message: state.message.trim() || '正在出片…'
      }
    ]
  }
  if (state.result) {
    const result = state.result
    const outputs = result.outputs.length
    const errors = result.errors.length
    const status: HomeTaskStatus = result.canceled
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
        key: 'motion:result',
        moduleId: 'motion',
        title,
        stage: '',
        status,
        progress: null,
        message: state.message.trim() || fallback
      }
    ]
  }
  return messageTask('motion', title, state.message)
}

export function reviewTasks(state: ReviewState): HomeTask[] {
  const names = state.items.map((item) => item.name)
  const title = batchTitle(names, '审片')
  if (state.running) {
    const fixing = state.phase === 'fixing'
    return [
      {
        key: 'review:active',
        moduleId: 'review',
        title,
        stage: '',
        status: 'running',
        progress: percentOf(state.progress),
        message:
          state.message.trim() ||
          (fixing ? '正在修好选中的问题…' : '正在检查声音与画面…')
      }
    ]
  }
  if (names.length > 0 && (state.phase === 'reviewed' || state.phase === 'fixed')) {
    const failed = state.items.filter((item) => item.stage === 'failed').length
    const status: HomeTaskStatus = failed === state.items.length ? 'failed' : 'done'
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
        key: 'review:result',
        moduleId: 'review',
        title,
        stage: '',
        status,
        progress: null,
        message: state.message.trim() || fallback
      }
    ]
  }
  return []
}
