/**
 * 混剪模块的共享契约：窗口与 core 共用的类型、默认值、状态与表单校验。
 * 不依赖 Node 或浏览器专用模块，纯类型与纯函数。
 */

export type MixMode = 'smart' | 'classic'
export type MixPace = 'fast' | 'medium' | 'slow'
export type MixOrder = 'sequence' | 'random'
export type MixFill = 'blur' | 'black'

export const MIX_EVENT = 'qj:mix'
export const K_MONTAGE_MIN_TARGET = 1.0
export const K_MONTAGE_MIN_PIECE = 0.8
export const K_MONTAGE_SHOT_INSET = 0.1
export const MONTAGE_FPS = 30
export const MONTAGE_SAMPLE_RATE = 44100
export const MONTAGE_MAX_PIECES_PER_OUTPUT = 60
export const MIX_FOLDER_PREFIX = '合成结果'

export interface MixModeOption {
  id: MixMode
  label: string
  hint: string
}

/** 顺序与飞剪 `MontageMode.values` 一致：穿插在前、首尾相接在后。 */
export const MIX_MODES: MixModeOption[] = [
  { id: 'smart', label: '穿插', hint: '按镜头取段，各素材交替出现，画面不重复' },
  { id: 'classic', label: '首尾相接', hint: '素材一个接一个，按时长切开' }
]

export interface MixPaceOption {
  id: MixPace
  label: string
  minSeconds: number
  maxSeconds: number
  hint: string
}

/** 节奏与飞剪 `MontagePace.values` 一致：快 1–2 / 适中 2–4 / 舒缓 4–7 秒。 */
export const MIX_PACES: MixPaceOption[] = [
  { id: 'fast', label: '快', minSeconds: 1.0, maxSeconds: 2.0, hint: '每段 1～2 秒' },
  { id: 'medium', label: '适中', minSeconds: 2.0, maxSeconds: 4.0, hint: '每段 2～4 秒' },
  { id: 'slow', label: '舒缓', minSeconds: 4.0, maxSeconds: 7.0, hint: '每段 4～7 秒' }
]

export interface MixOrderOption {
  id: MixOrder
  label: string
  hint: string
}

export const MIX_ORDERS: MixOrderOption[] = [
  { id: 'sequence', label: '顺序', hint: '按素材名称的先后依次来' },
  { id: 'random', label: '乱序', hint: '乱序会先打乱素材的先后' }
]

export interface MixFillOption {
  id: MixFill
  label: string
  hint: string
}

export const MIX_FILLS: MixFillOption[] = [
  { id: 'blur', label: '模糊背景', hint: '用同一画面放大模糊后垫在空出来的地方' },
  { id: 'black', label: '黑边', hint: '空出来的地方留黑' }
]

export interface MixOptions {
  mode: MixMode
  pace: MixPace
  skipWaste: boolean
  order: MixOrder
  fill: MixFill
  mute: boolean
}

export interface MixOptionsInput {
  mode?: MixMode
  pace?: MixPace
  skipWaste?: boolean
  order?: MixOrder
  fill?: MixFill
  mute?: boolean
}

/** 飞剪默认值：穿插、适中、跳过废片段、乱序、模糊背景、不静音。 */
export const MIX_DEFAULT_OPTIONS: MixOptions = {
  mode: 'smart',
  pace: 'medium',
  skipWaste: true,
  order: 'random',
  fill: 'blur',
  mute: false
}

export function isMixMode(value: unknown): value is MixMode {
  return value === 'smart' || value === 'classic'
}

export function isMixPace(value: unknown): value is MixPace {
  return value === 'fast' || value === 'medium' || value === 'slow'
}

export function isMixOrder(value: unknown): value is MixOrder {
  return value === 'sequence' || value === 'random'
}

export function isMixFill(value: unknown): value is MixFill {
  return value === 'blur' || value === 'black'
}

export function mixModeOption(mode: MixMode): MixModeOption {
  return MIX_MODES.find((item) => item.id === mode) ?? MIX_MODES[0]!
}

export function mixPaceOption(pace: MixPace): MixPaceOption {
  return MIX_PACES.find((item) => item.id === pace) ?? MIX_PACES[1]!
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 合并用户传入的参数与当前值：缺省或不合法的字段保留当前值。 */
export function mergeMixOptions(current: MixOptions, input: unknown): MixOptions {
  if (!isRecord(input)) return { ...current }
  const value = input
  return {
    mode: isMixMode(value.mode) ? value.mode : current.mode,
    pace: isMixPace(value.pace) ? value.pace : current.pace,
    skipWaste: typeof value.skipWaste === 'boolean' ? value.skipWaste : current.skipWaste,
    order: isMixOrder(value.order) ? value.order : current.order,
    fill: isMixFill(value.fill) ? value.fill : current.fill,
    mute: typeof value.mute === 'boolean' ? value.mute : current.mute
  }
}

function mixTargetRangeError(seconds: number): string | null {
  if (seconds <= 0) return '合成时长必须大于0！'
  if (seconds < K_MONTAGE_MIN_TARGET) {
    return `单个合成时长至少 ${K_MONTAGE_MIN_TARGET.toFixed(0)} 秒！`
  }
  return null
}

/** 校验窗口输入框里的单个成片时长（秒），返回结论文案或 null。 */
export function mixTargetInputError(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return '请填写单个合成时长！'
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return '请输入有效的时长数值！'
  return mixTargetRangeError(value)
}

/** 校验 core 收到的数值参数，返回结论文案或 null。 */
export function mixTargetError(seconds: number): string | null {
  if (!Number.isFinite(seconds)) return '请输入有效的时长数值！'
  return mixTargetRangeError(seconds)
}

function us(seconds: number): number {
  return Math.round(seconds * 1e6)
}

/** 可合成数量：总时长 ÷ 单条时长向下取整，按微秒整数计算抹平浮点误差。 */
export function montageCount(totalSeconds: number, targetSeconds: number): number {
  if (!Number.isFinite(targetSeconds) || !Number.isFinite(totalSeconds)) return 0
  if (targetSeconds <= 0 || totalSeconds <= 0) return 0
  const targetUs = us(targetSeconds)
  if (targetUs <= 0) return 0
  return Math.floor(us(totalSeconds) / targetUs)
}

/** 输出文件夹名：`合成结果_20261129_180305`（对齐轻剪 parity-plan；飞剪源码为无下划线紧凑格式）。 */
export function montageFolderName(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  return `${MIX_FOLDER_PREFIX}_${date}_${time}`
}

/** 第 n 条成片的文件名：`montage_1.mp4`。 */
export function montageFileName(n: number): string {
  return `montage_${n}.mp4`
}

export interface MixStartInput {
  targetSeconds: number
  options?: MixOptionsInput
}

export interface MixClipView {
  relative: string
  name: string
  duration: number
  /** 分析过镜头后能用的时长（秒）；未分析为 null。 */
  usableSeconds: number | null
}

export interface MixJob {
  id: string
  kind: 'run'
  /** 运行阶段：分析镜头或生成成片；终态为空串。 */
  phase: 'analyze' | 'encode' | ''
  status: 'pending' | 'running' | 'done' | 'failed' | 'canceled'
  progress: number
  message: string
}

export interface MixOutput {
  name: string
  output: string
}

export interface MixFailedItem {
  name: string
  message: string
}

export interface MixResult {
  folder: string
  folderName: string
  outputs: MixOutput[]
  failed: number
  errors: MixFailedItem[]
  canceled: boolean
  mode: MixMode
  /** 实际成功成片用到的素材数量（去重） */
  sourceCount: number
  /** 跳过废片段开关开启时，去掉的黑场和定格画面总秒数 */
  skippedSeconds: number
  cpuFallbackClips: number
}

export interface MixState {
  source: string
  sourceName: string
  scanning: boolean
  scanDone: number
  scanTotal: number
  scanNotice: string
  clips: MixClipView[]
  totalSeconds: number
  usableSeconds: number
  analyzedAll: boolean
  exportDir: string
  exportName: string
  options: MixOptions
  running: boolean
  jobs: MixJob[]
  result: MixResult | null
}

export interface MixBootstrap {
  state: MixState
}

export interface MixPickSourceResult {
  canceled: boolean
  path: string
  name: string
}

export interface MixSetExportInput {
  path: string | null
}

export interface MixSetOptionsInput {
  options: MixOptionsInput
}
