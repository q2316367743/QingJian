/**
 * 过滤模块的共享契约：窗口与 core 共用的类型、状态与结论文案。
 * 不依赖 Node 或浏览器专用模块，纯类型与只读常量。
 */

export type FilterMode = 'steady' | 'refined' | 'compact'

/** 首次没有保存过模式时默认用稳健。 */
export const FILTER_DEFAULT_MODE: FilterMode = 'steady'

export interface FilterModeOption {
  id: FilterMode
  shortName: string
  label: string
  usage: string
  tooltip: string
}

/** 顺序与飞剪 FilterMode.values 一致；文件名后缀用 shortName。 */
export const FILTER_MODES: FilterModeOption[] = [
  {
    id: 'steady',
    shortName: '稳健',
    label: '稳健模式',
    usage: '网课、教学',
    tooltip: '适合网课剪辑、教学演示\n只剪超过 0.8 秒的长停顿'
  },
  {
    id: 'refined',
    shortName: '精炼',
    label: '精炼模式',
    usage: '访谈、vlog',
    tooltip: '适合访谈、vlog、中长视频\n剪掉超过 0.25 秒的停顿'
  },
  {
    id: 'compact',
    shortName: '紧凑',
    label: '紧凑模式',
    usage: '短视频口播',
    tooltip: '适合短视频口播，节奏快\n剪掉超过 0.15 秒的停顿'
  }
]

export function isFilterMode(value: unknown): value is FilterMode {
  return value === 'steady' || value === 'refined' || value === 'compact'
}

export function filterModeOption(mode: FilterMode): FilterModeOption {
  return FILTER_MODES.find((item) => item.id === mode) ?? FILTER_MODES[0]!
}

export interface FilterModeEstimate {
  /** 剪后时长（秒） */
  seconds: number
  /** 少了多少秒 */
  removed: number
  /** 剪掉的空档数（含开头与结尾） */
  removedSegments: number
  /** 值得剪；几乎没停顿时为 false */
  worth: boolean
}

export interface FilterRetakeView {
  start: number
  end: number
  seconds: number
  before: number
  lastDropped: number
  dropped: string
  kept: string
}

export type FilterPatchKind = 'replace' | 'insert'

export interface FilterPatchView {
  id: string
  path: string
  name: string
  kind: FilterPatchKind
  /** 替换区间起点；插入时等于 at */
  start: number
  /** 替换区间终点；插入时等于 at */
  end: number
  /** 补录音频时长 */
  seconds: number
}

export interface FilterPatchInput {
  itemPath: string
  patchPath: string
  kind: FilterPatchKind
  start: number
  end: number
  seconds: number
}

export interface FilterItemView {
  path: string
  name: string
  /** 多文件时相对共同目录的路径 */
  relative: string
  kind: 'video' | 'audio'
  size: number
  duration: number
  usable: boolean
  /** 无法处理的原因（结论式） */
  problem: string
  noPauses: boolean
  silent: boolean
  estimates: Record<FilterMode, FilterModeEstimate>
  retakes: FilterRetakeView[]
  listened: boolean
  patches: FilterPatchView[]
}

export type FilterJobKind = 'scan' | 'listen' | 'run'
export type FilterJobStatus = 'pending' | 'running' | 'done' | 'failed' | 'canceled'

export interface FilterJob {
  id: string
  kind: FilterJobKind
  status: FilterJobStatus
  progress: number
  message: string
}

export interface FilterFileResult {
  input: string
  output: string
  name: string
  relative: string
  originalSeconds: number
  processedSeconds: number
  removedSegments: number
  untouched: boolean
}

export interface FilterFailedItem {
  name: string
  message: string
}

export interface FilterResult {
  folder: string
  folderName: string
  results: FilterFileResult[]
  errors: FilterFailedItem[]
  untouched: number
  canceled: boolean
}

export interface FilterState {
  items: FilterItemView[]
  scanBase: string
  scanning: boolean
  listening: boolean
  listenProgress: number
  running: boolean
  jobs: FilterJob[]
  result: FilterResult | null
}

export interface FilterBootstrap {
  state: FilterState
}

export interface FilterScanInput {
  files: string[]
}

export interface FilterRunInput {
  mode: FilterMode | null
  /** 是否应用已找出的口误重说；省略按关闭处理 */
  dropRetakes?: boolean
}

export interface FilterPatchRemoveInput {
  itemPath: string
  id: string
}

export interface FilterPickPatchResult {
  canceled: boolean
  path: string
  name: string
  seconds: number
}

export interface FilterPreviewInput {
  path: string
  start?: number
  duration?: number
}

export interface FilterPreviewResult {
  mime: string
  dataBase64: string
}

export const FILTER_EVENT = 'qj:filter'
