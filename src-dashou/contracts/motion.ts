export const MOTION_EVENT = 'qj:motion'

/** 十种运镜样式，中文名就是命令行 `--style` 的参数。 */
export const MOTION_STYLES = [
  '平推',
  '侧滑',
  '立起',
  '悬浮',
  '拉远揭示',
  '聚光',
  '放大镜',
  '分层浮起',
  '甩镜',
  '跳切'
] as const

export const MOTION_AMPS = ['轻', '中', '强'] as const

/** 节奏曲线；自动表示每种样式配最顺的曲线。 */
export const MOTION_CURVES = ['自动', '柔和', '利落', '弹性', '匀速', '甩'] as const

export const MOTION_LOOKS = ['深色', '浅色', '透明'] as const

export type MotionStyle = (typeof MOTION_STYLES)[number]
export type MotionAmp = (typeof MOTION_AMPS)[number]
export type MotionCurve = (typeof MOTION_CURVES)[number]
export type MotionLook = (typeof MOTION_LOOKS)[number]

export const MOTION_DEFAULT_STYLE: MotionStyle = '侧滑'
export const MOTION_DEFAULT_AMP: MotionAmp = '轻'
export const MOTION_DEFAULT_CURVE: MotionCurve = '自动'
export const MOTION_DEFAULT_LOOK: MotionLook = '深色'

/** 支持的截图扩展名（小写、带点）。 */
export const MOTION_IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.heic', '.bmp', '.tif', '.tiff'] as const
/** 支持的录屏扩展名。 */
export const MOTION_VIDEO_EXTS = ['.mp4', '.mov', '.m4v'] as const

export interface MotionPlanFocus {
  t: number
  u: number
  v: number
  zoom: number
  box?: number[]
}

export interface MotionPlanClick {
  t: number
  u: number
  v: number
}

/** 运镜方案（与 sidecar `plan` 输出的 JSON 同形）。 */
export interface MotionPlan {
  source: string
  kind: 'image' | 'video'
  width: number
  height: number
  duration: number
  fps: number
  timeMap?: number[]
  focus: MotionPlanFocus[]
  clicks?: MotionPlanClick[]
  style: string
  amp: string
  curve: string
  look: string
}

/** `preview` 输出：方案加每帧镜头动作。 */
export interface MotionPreview {
  plan: MotionPlan
  fps: number
  layers: boolean
  /** 每帧：[u,v,Z,yaw,pitch,roll,bob]，layers 时后面跟每块重点的 [lift,scale,pull,dim] */
  frames: number[][]
}

export interface MotionFileView {
  name: string
  video: boolean
}

/** 给窗口取景器的一整份预览：方案动作、小图数量、截图画面（base64）。 */
export interface MotionPreviewView {
  preview: MotionPreview
  frameFps: number
  frameCount: number
  still: { data: string; mime: string } | null
  video: boolean
  generation: number
}

export interface MotionResultOutput {
  name: string
  path: string
}

export interface MotionResultError {
  name: string
  message: string
}

export interface MotionResult {
  outputs: MotionResultOutput[]
  errors: MotionResultError[]
  folder: string
  folderName: string
  single: boolean
  canceled: boolean
}

export interface MotionState {
  available: boolean
  unavailable: string
  style: MotionStyle
  amp: MotionAmp
  curve: MotionCurve
  look: MotionLook
  outputName: string
  files: MotionFileView[]
  previewIndex: number
  hasPreview: boolean
  /** 分析录屏 0..1；不在分析为 null */
  analyzing: number | null
  running: boolean
  /** 0..1 */
  progress: number
  message: string
  result: MotionResult | null
}

export interface MotionBootstrap {
  state: MotionState
  view: MotionPreviewView | null
  viewError: string
}

export interface MotionPathsInput {
  paths: string[]
}

export interface MotionOptionsInput {
  style?: string
  amp?: string
  curve?: string
  look?: string
}

export interface MotionFocusInput {
  u: number
  v: number
}

export interface MotionSetOutputInput {
  path?: string | null
}

export interface MotionFrameInput {
  index: number
  generation?: number
}

export interface MotionFrameData {
  data: string
  mime: string
}

export interface MotionCollectResult {
  canceled: boolean
  skipped: number
  /** 排在前面读不了的文件数 */
  failed: number
  files: MotionFileView[]
  previewIndex: number
  view: MotionPreviewView | null
  error: string
}

export interface MotionViewResult {
  view: MotionPreviewView | null
  error: string
  changed: boolean
}

export type { MotionPreviewView as MotionView }

/** 一行进度（`分析 0.123` / `进度 0.456`）解析；不是进度行返回 null。 */
export function parseMotionProgressLine(line: string): { kind: '分析' | '进度'; value: number } | null {
  const text = typeof line === 'string' ? line.trim() : ''
  if (text === '') return null
  const parts = text.split(/\s+/)
  if (parts.length !== 2) return null
  const kind = parts[0]
  if (kind !== '分析' && kind !== '进度') return null
  const value = Number(parts[1])
  if (!Number.isFinite(value)) return null
  return { kind, value: Math.min(1, Math.max(0, value)) }
}

/**
 * 录屏取景器要显示的小图序号：preview 第 frame 帧（preview.fps 帧率）先换算成成片帧号，
 * 再经 timeMap（按成片 fps 排列的原片时间）换成原片时间，最后换成小图序号。
 * 没有 timeMap 时就是 1:1（预览本身按 preview.fps 取帧）。
 */
export function motionFrameIndex(
  preview: MotionPreview,
  frame: number,
  frameFps: number,
  frameCount: number
): number {
  if (!Number.isFinite(frameCount) || frameCount <= 0) return -1
  if (!Number.isFinite(frame) || frame < 0) frame = 0
  const map = Array.isArray(preview.plan.timeMap) && preview.plan.timeMap.length > 0 ? preview.plan.timeMap : null
  const previewFps = Number.isFinite(preview.fps) && preview.fps > 0 ? preview.fps : 1
  const idx = Math.floor(frame)
  let sourceTime: number
  if (map !== null) {
    const planFps = Number.isFinite(preview.plan.fps) && preview.plan.fps > 0 ? preview.plan.fps : 1
    const outIdx = Math.floor((idx / previewFps) * planFps)
    sourceTime = map[Math.min(outIdx, map.length - 1)] ?? 0
  } else {
    sourceTime = idx / previewFps
  }
  const at = Math.round(sourceTime * frameFps)
  return Math.min(frameCount - 1, Math.max(0, at))
}

export interface MotionViewerLayerState {
  lift: number
  scale: number
  pull: number
  dim: number
}

export interface MotionViewerLayerPair {
  index: number
  box: number[]
  layer: MotionViewerLayerState
}

/**
 * 按原 focus 索引配对浮起层：Swift 的 layers 按 focus 原顺序排列，
 * 即使某块没有 box（全屏镜头）也占一个槽位，不能先 filter 再配对。
 */
export function matchMotionViewerLayers(
  focus: readonly MotionPlanFocus[],
  row: number[] | undefined,
  layerCount: number
): MotionViewerLayerPair[] {
  if (!Array.isArray(row) || row.length < 7) return []
  const count = Number.isFinite(layerCount) ? Math.max(0, Math.floor(layerCount)) : 0
  const rowLayers = Math.floor((row.length - 7) / 4)
  const total = Math.min(count, focus.length, rowLayers)
  const pairs: MotionViewerLayerPair[] = []
  for (let i = 0; i < total; i += 1) {
    const item = focus[i]
    if (item === undefined || !Array.isArray(item.box) || item.box.length !== 4) continue
    const base = 7 + i * 4
    pairs.push({
      index: i,
      box: item.box,
      layer: {
        lift: row[base] ?? 0,
        scale: row[base + 1] ?? 1,
        pull: row[base + 2] ?? 0,
        dim: row[base + 3] ?? 0
      }
    })
  }
  return pairs
}
