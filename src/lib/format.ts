import type { JobItem, JobStatus, SeparateMode, SoundAction } from '../../src-dashou/types'
import {
  CONVERT_KIND_LABELS,
  type ConvertAction,
  type ConvertJob,
  type ConvertKind,
  type ConvertStatus
} from '../../src-dashou/contracts/convert'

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

export function actionLabel(action: SoundAction): string {
  if (action === 'extract') return '提取音频'
  if (action === 'loudness') return '音量统一'
  if (action === 'denoise') return '降噪'
  return '人声分离'
}

export function modeLabel(mode: SeparateMode): string {
  if (mode === 'vocals') return '只要人声'
  if (mode === 'music') return '只要配乐'
  return '两份都要'
}

export function jobTag(job: JobItem): string {
  return job.action === 'separate' ? modeLabel(job.mode) : actionLabel(job.action)
}

export function statusLabel(status: JobStatus): string {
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

export function outputLabel(path: string): string {
  const isVideo = /\.(mp4|mov|m4v|mkv|avi|flv|wmv|webm)$/i.test(path)
  if (path.includes('_人声')) return isVideo ? '人声视频' : '人声'
  if (path.includes('_伴奏')) return isVideo ? '配乐视频' : '伴奏'
  if (path.includes('_音量统一')) return '音量统一'
  if (path.includes('_降噪')) return '降噪'
  if (/\.(wav|mp3|flac|m4a|aac|ogg|opus)$/i.test(path)) return '音频'
  return '结果'
}

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== '') return error.message
  return '操作失败，请重试。'
}

export function jobProgressOf(job: JobItem): number {
  return job.status === 'done' ? 100 : percentOf(job.progress)
}

export function convertKindLabel(kind: ConvertKind): string {
  return CONVERT_KIND_LABELS[kind].label
}

export function convertKindUnit(kind: ConvertKind): string {
  return CONVERT_KIND_LABELS[kind].unit
}

export function convertActionLabel(action: ConvertAction): string {
  switch (action) {
    case 'video-resize':
      return '改尺寸'
    case 'video-format':
      return '转格式'
    case 'video-gif':
      return '做 GIF'
    case 'audio-convert':
      return '转格式'
    case 'image-format':
      return '转格式'
    case 'image-compress':
      return '压小一点'
    case 'image-ico':
      return '做成图标'
    case 'image-pdf':
      return '合成 PDF'
    case 'pdf-to-jpg':
      return '转成 JPG'
    case 'pdf-to-png':
      return '转成 PNG'
    case 'pdf-split':
      return '拆成单页'
    case 'pdf-merge':
      return '合并成一个'
  }
}

export function convertStatusLabel(status: ConvertStatus): string {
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

export function convertJobProgressOf(job: ConvertJob): number {
  return job.status === 'done' ? 100 : percentOf(job.progress)
}

export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}
