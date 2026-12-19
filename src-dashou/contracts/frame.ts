export const FRAME_EVENT = 'qj:frame'

export type FrameMode = 'single' | 'collage'

export type FramePickKind = 'images' | 'videos' | 'folder'

export interface FrameModelInput {
  key: string
}

export interface FrameModeInput {
  mode: FrameMode
}

export interface FramePickInput {
  kind: FramePickKind
}

export interface FramePathsInput {
  paths: string[]
}

export interface FrameSaveFrameInput {
  /** 壳图 key：`机型_配色序号[_横]` */
  key: string
  /** PNG 文件的 base64（不带 data URL 前缀） */
  data: string
}

export interface FrameSetOutputInput {
  path?: string | null
}

export interface FrameRunInput {
  /** 图片拼贴时是否先压缩组合图片；缺省为不压缩 */
  compress?: boolean
}

export interface FrameCollectResult {
  canceled: boolean
  skipped: number
  images: number
  videos: number
  needsCompress: boolean
  modelKey: string
  mode: FrameMode
  /** 源路径（用于「按这个再出一张」；文件夹为所选文件夹本身，取消或无可用文件时为空） */
  paths: string[]
}

export interface FrameResultOutput {
  name: string
  path: string
  kind: 'image' | 'video'
}

export interface FrameResultError {
  name: string
  message: string
}

export interface FrameResult {
  folder: string
  folderName: string
  outputs: FrameResultOutput[]
  errors: FrameResultError[]
  notes: string[]
  single: boolean
}

export interface FramePendingView {
  images: number
  videos: number
  modelKey: string
  mode: FrameMode
}

export interface FrameState {
  modelKey: string
  mode: FrameMode
  outputName: string
  pending: FramePendingView | null
  running: boolean
  /** 0..1 */
  progress: number
  message: string
  result: FrameResult | null
}

export interface FrameBootstrap {
  state: FrameState
}

export const DEFAULT_FRAME_MODE: FrameMode = 'single'

export interface FrameRedoCache {
  paths: string[] | null
  dropKey: string
}

export const EMPTY_FRAME_REDO_CACHE: FrameRedoCache = { paths: null, dropKey: '' }

/** 选择 / 拖入成功后记住源路径；取消或无可用文件时保留上次缓存，空文件夹不清掉重做。 */
export function updateFrameRedoCache(
  previous: FrameRedoCache,
  result: FrameCollectResult
): FrameRedoCache {
  if (result.canceled || result.images + result.videos <= 0) return previous
  const paths = Array.isArray(result.paths)
    ? result.paths.filter((path): path is string => typeof path === 'string' && path.trim() !== '')
    : []
  if (paths.length === 0) return previous
  return { paths: paths.slice(), dropKey: `${result.modelKey}|${result.mode}` }
}

/** 有源路径且当前机型 / 模式与上次不同且空闲时，允许「按这个再出一张」。 */
export function frameCanRedo(
  cache: FrameRedoCache,
  busy: boolean,
  modelKey: string,
  mode: FrameMode
): boolean {
  if (cache.paths === null || busy) return false
  return `${modelKey}|${mode}` !== cache.dropKey
}

/** 结果卡标题：批量目录用目录名，否则优先单个成品文件名，多个直接结果用「已加壳」。 */
export function frameResultTitle(result: FrameResult): string {
  if (result.outputs.length === 0) return '没有生成成品'
  if (result.folderName !== '') return result.folderName
  if (result.outputs.length === 1) {
    const name = result.outputs[0]?.name ?? ''
    if (name !== '') return name
  }
  return '已加壳'
}
