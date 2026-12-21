import {
  MERGE_FILE_PREFIX,
  MERGE_MAX_CLIPS,
  MERGE_MIN_CLIPS
} from '../../contracts/merge.ts'
import { montageResolution, type MontageClip, type MontagePiece } from '../mix/rules.ts'

/**
 * 合并纯规则：列表数量校验、输出命名与冲突编号、按用户顺序生成拼接片段与画布。
 * 不读写文件、不启动进程，便于单测。
 */

export interface MergeClip {
  path: string
  name: string
  duration: number
  hasAudio: boolean
  startOffset: number
  width?: number
  height?: number
}

/** 数量校验：至少两个、最多六十个；合法返回 null。 */
export function mergeStartError(count: number): string | null {
  if (!Number.isFinite(count) || count < MERGE_MIN_CLIPS) return '至少选择两个视频才能合并。'
  if (count > MERGE_MAX_CLIPS) return `一次最多合并 ${MERGE_MAX_CLIPS} 个视频。`
  return null
}

/** 默认输出文件名：`合并视频_20261221_153045.mp4`。 */
export function mergeFileName(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  return `${MERGE_FILE_PREFIX}_${date}_${time}.mp4`
}

/** 同名避让：第一个保持原名，之后在扩展名之前追加 `_2`、`_3`… */
export function mergeNameCandidate(base: string, index: number): string {
  if (index <= 0) return base
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return `${base}_${index + 1}`
  return `${base.slice(0, dot)}_${index + 1}${base.slice(dot)}`
}

/** 按用户排好的顺序生成每段拼接片段（整条视频从头到尾）。 */
export function mergeClipsToPieces(clips: readonly MergeClip[]): MontagePiece[] {
  return clips.map((clip) => ({
    input: clip.path,
    start: 0,
    duration: clip.duration,
    hasAudio: clip.hasAudio,
    startOffset: clip.startOffset,
    width: clip.width,
    height: clip.height
  }))
}

/**
 * 成片画布取总时长最长的显示尺寸（偶数化）；并列取用户顺序靠前者，全未知回退 1080×1920。
 * 复用混剪的 montageResolution，用补零序号当相对路径以保持用户顺序。
 */
export function mergeResolution(clips: readonly MergeClip[]): [number, number] {
  const mapped: MontageClip[] = clips.map((clip, index) => ({
    path: clip.path,
    relativePath: `clip_${String(index).padStart(4, '0')}`,
    duration: clip.duration,
    width: clip.width,
    height: clip.height,
    hasAudio: clip.hasAudio,
    startOffset: clip.startOffset
  }))
  return montageResolution(mapped)
}
