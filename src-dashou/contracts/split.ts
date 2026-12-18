/**
 * 分割模块的共享契约：窗口与 core 共用的类型、状态、结论文案与表单校验。
 * 不依赖 Node 或浏览器专用模块，纯类型与只读常量。
 */

export type SplitMode = 'duration' | 'shot'
export type ShotSensitivity = 'low' | 'medium' | 'high'

export const SPLIT_EVENT = 'qj:split'
export const SPLIT_DEFAULT_SENSITIVITY: ShotSensitivity = 'medium'

export interface SplitModeOption {
  id: SplitMode
  label: string
  folderPrefix: string
  partWord: string
}

/** 顺序与飞剪 SplitMode.values 一致；导出目录前缀与片段文件名中的词也沿用飞剪。 */
export const SPLIT_MODES: SplitModeOption[] = [
  { id: 'duration', label: '按时长分割', folderPrefix: '非丨按时长分割', partWord: 'part' },
  { id: 'shot', label: '按镜头分割', folderPrefix: '非丨按镜头分割', partWord: 'shot' }
]

export function isSplitMode(value: unknown): value is SplitMode {
  return value === 'duration' || value === 'shot'
}

export function splitModeOption(mode: SplitMode): SplitModeOption {
  return SPLIT_MODES.find((item) => item.id === mode) ?? SPLIT_MODES[0]!
}

export interface SensitivityOption {
  id: ShotSensitivity
  label: string
}

export const SHOT_SENSITIVITIES: SensitivityOption[] = [
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' }
]

export function isShotSensitivity(value: unknown): value is ShotSensitivity {
  return value === 'low' || value === 'medium' || value === 'high'
}

export function shotSensitivityLabel(value: ShotSensitivity): string {
  return SHOT_SENSITIVITIES.find((item) => item.id === value)?.label ?? '中'
}

/** 表单与 core 共用的四类时长校验结论，顺序与飞剪对话框一致。 */
function splitDurationRangeError(min: number, max: number): string | null {
  if (min > max) return '最小时长不能大于最大时长！'
  if (min <= 0 || max <= 0) return '时长必须大于0！'
  return null
}

/** 校验用户填写的两个文本框（允许前后空格），返回结论文案或 null。 */
export function splitDurationInputError(minText: string, maxText: string): string | null {
  const minTrim = minText.trim()
  const maxTrim = maxText.trim()
  if (minTrim === '' || maxTrim === '') return '请输入最小和最大时长！'
  if (!/^-?\d+$/.test(minTrim) || !/^-?\d+$/.test(maxTrim)) return '时长必须为整数！'
  return splitDurationRangeError(Number(minTrim), Number(maxTrim))
}

/** 校验 core 收到的数值参数，返回结论文案或 null。 */
export function splitDurationError(min: number, max: number): string | null {
  if (!Number.isInteger(min) || !Number.isInteger(max)) return '时长必须为整数！'
  return splitDurationRangeError(min, max)
}

export interface SplitStartInput {
  mode: SplitMode
  minSeconds?: number
  maxSeconds?: number
  sensitivity?: ShotSensitivity
  randomSpeed?: boolean
}

export interface SplitInputView {
  path: string
  name: string
  isDir: boolean
}

export interface SplitJob {
  id: string
  kind: 'run'
  status: 'pending' | 'running' | 'done' | 'failed' | 'canceled'
  progress: number
  message: string
}

export interface SplitClipResult {
  name: string
  output: string
  source: string
  start: number
  end: number
  speed: number
}

export interface SplitFailedItem {
  name: string
  message: string
}

export interface SplitResult {
  folder: string
  folderName: string
  clips: SplitClipResult[]
  errors: SplitFailedItem[]
  notes: string[]
  cpuFallbackClips: number
  canceled: boolean
}

export interface SplitState {
  input: SplitInputView | null
  exportDir: string
  exportName: string
  running: boolean
  jobs: SplitJob[]
  result: SplitResult | null
}

export interface SplitBootstrap {
  state: SplitState
}

export interface SplitPickResult {
  canceled: boolean
  path: string
  name: string
  isDir: boolean
}

export interface SplitSetInput {
  path: string
}

export interface SplitSetOutputInput {
  path: string | null
}
