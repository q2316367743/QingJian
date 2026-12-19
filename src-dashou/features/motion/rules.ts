import { basename, join } from 'node:path'
import {
  MOTION_AMPS,
  MOTION_CURVES,
  MOTION_DEFAULT_AMP,
  MOTION_DEFAULT_CURVE,
  MOTION_DEFAULT_LOOK,
  MOTION_DEFAULT_STYLE,
  MOTION_IMAGE_EXTS,
  MOTION_LOOKS,
  MOTION_STYLES,
  MOTION_VIDEO_EXTS,
  parseMotionProgressLine,
  type MotionAmp,
  type MotionCurve,
  type MotionFocusInput,
  type MotionLook,
  type MotionPlan,
  type MotionPlanFocus,
  type MotionPreview,
  type MotionStyle
} from '../../contracts/motion.ts'

export const MOTION_PROGRAM = 'binaries/yunjing'
export const MOTION_TEMP_DIR = 'qingjian-yunjing'
export const MOTION_FRAME_FPS = 6
export const MOTION_FRAME_WIDTH = 960
export const MOTION_MAX_FOCUS = 6
export const MOTION_SIDECAR_UNAVAILABLE = '运镜组件不可用，请重新安装轻剪。'
export const MOTION_GPU_UNSUPPORTED = '这台电脑的显卡不支持 3D 运镜。'
export const MOTION_BAD_IMAGE = '读不了这张图，可能坏了；别的软件打得开的话，转成 PNG 再拖进来'
export const MOTION_BAD_SIZE = '这个尺寸出不了片，请换小一点再试。'
export const MOTION_STILL_LONGEST = 1600

export interface MotionOptionSet {
  style: MotionStyle
  amp: MotionAmp
  curve: MotionCurve
  look: MotionLook
}

export const MOTION_DEFAULT_OPTIONS: MotionOptionSet = {
  style: MOTION_DEFAULT_STYLE,
  amp: MOTION_DEFAULT_AMP,
  curve: MOTION_DEFAULT_CURVE,
  look: MOTION_DEFAULT_LOOK
}

/** 每种样式在「自动」节奏下用的曲线（与 Swift styleCurves 一致）。 */
export const MOTION_STYLE_CURVES: Record<MotionStyle, Exclude<MotionCurve, '自动'>> = {
  平推: '柔和',
  侧滑: '柔和',
  立起: '利落',
  悬浮: '柔和',
  拉远揭示: '柔和',
  聚光: '利落',
  放大镜: '柔和',
  分层浮起: '弹性',
  甩镜: '甩',
  跳切: '柔和'
}

export const MOTION_IMAGE_EXTS_LIST = MOTION_IMAGE_EXTS.map((ext) => ext.slice(1))
export const MOTION_VIDEO_EXTS_LIST = MOTION_VIDEO_EXTS.map((ext) => ext.slice(1))

const MOTION_IMAGE_EXT_SET: ReadonlySet<string> = new Set(MOTION_IMAGE_EXTS)
const MOTION_VIDEO_EXT_SET: ReadonlySet<string> = new Set(MOTION_VIDEO_EXTS)

export function motionInputKind(path: string): 'image' | 'video' | null {
  if (typeof path !== 'string') return null
  const lower = path.toLowerCase()
  const dot = lower.lastIndexOf('.')
  if (dot < 0) return null
  const ext = lower.slice(dot)
  if (MOTION_IMAGE_EXT_SET.has(ext)) return 'image'
  if (MOTION_VIDEO_EXT_SET.has(ext)) return 'video'
  return null
}

export function motionIsVideo(path: string): boolean {
  return motionInputKind(path) === 'video'
}

/** `--help` 探测判定：只有未取消、退出码 2 且输出中文用法（含「运镜」「用法」）才算可用。 */
export function motionProbeOk(outcome: { code: number | null; stderr: string; aborted: boolean }): boolean {
  if (outcome.aborted) return false
  if (outcome.code !== 2) return false
  const stderr = typeof outcome.stderr === 'string' ? outcome.stderr : ''
  return stderr.includes('运镜') && stderr.includes('用法')
}

/** 截图预览取景尺寸：最长边不超过 1600，小图不放大。 */
export function motionStillSize(
  width: number,
  height: number,
  longest = MOTION_STILL_LONGEST
): { width: number; height: number } {
  const w = Number.isFinite(width) && width > 0 ? width : 1
  const h = Number.isFinite(height) && height > 0 ? height : 1
  const limit = Number.isFinite(longest) && longest > 0 ? longest : MOTION_STILL_LONGEST
  const side = Math.max(w, h)
  const k = side > limit ? limit / side : 1
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

/** 所有截图（含 png/jpg/webp 等）统一经此滤镜缩到最长边 1600。 */
export function motionStillScaleFilter(longest = MOTION_STILL_LONGEST): string {
  const limit = Number.isFinite(longest) && longest > 0 ? Math.floor(longest) : MOTION_STILL_LONGEST
  return `scale='min(${limit},iw)':'min(${limit},ih)':force_original_aspect_ratio=decrease`
}

export function motionPickOption<T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T
): T {
  if (typeof value !== 'string') return fallback
  const matched = options.find((option) => option === value)
  return matched ?? fallback
}

export function motionOptionsFromInput(
  input: Partial<Record<'style' | 'amp' | 'curve' | 'look', unknown>> | undefined,
  previous: MotionOptionSet
): MotionOptionSet {
  return {
    style: motionPickOption(input?.style, MOTION_STYLES, previous.style),
    amp: motionPickOption(input?.amp, MOTION_AMPS, previous.amp),
    curve: motionPickOption(input?.curve, MOTION_CURVES, previous.curve),
    look: motionPickOption(input?.look, MOTION_LOOKS, previous.look)
  }
}

export function motionResolvedCurve(style: MotionStyle, curve: MotionCurve): Exclude<MotionCurve, '自动'> {
  return curve === '自动' ? MOTION_STYLE_CURVES[style] : curve
}

/** 截图按找到的重点块数定时长：6～10 秒，与 CLI 默认一致。 */
export function motionImageDuration(blocks: number): number {
  const count = Number.isFinite(blocks) && blocks > 0 ? blocks : 0
  return Math.min(10, Math.max(6, 3.2 + 2.2 * count))
}

export function roundMotion3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function focusContainsBox(box: number[] | undefined, u: number, v: number): boolean {
  if (!Array.isArray(box) || box.length !== 4) return false
  return u >= box[0] && u <= box[0] + box[2] && v >= box[1] && v <= box[1] + box[3]
}

/** 截图上点一下：点在已有重点里就删掉，否则加一处（最多 6 处），返回新方案与是否改动。 */
export function toggleMotionFocus(
  plan: MotionPlan,
  input: MotionFocusInput
): { plan: MotionPlan; changed: boolean } {
  const u = Number(input?.u)
  const v = Number(input?.v)
  if (!Number.isFinite(u) || !Number.isFinite(v)) return { plan, changed: false }
  const list: MotionPlanFocus[] = Array.isArray(plan.focus)
    ? plan.focus.map((item) => ({ ...item, box: item.box?.slice() }))
    : []
  let hit = -1
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (focusContainsBox(list[i].box, u, v)) {
      hit = i
      break
    }
  }
  if (hit >= 0) {
    list.splice(hit, 1)
    return { plan: { ...plan, focus: list }, changed: true }
  }
  if (list.length >= MOTION_MAX_FOCUS) return { plan, changed: false }
  const aspect = plan.width > 0 && plan.height > 0 ? plan.width / plan.height : 1
  const w = 0.28
  const h = clampNumber((w * aspect * 9) / 16, 0.12, 0.5)
  const x0 = clampNumber(u - w / 2, 0, 1 - w)
  const y0 = clampNumber(v - h / 2, 0, 1 - h)
  const zoom = clampNumber(1 / (w * 1.35), 1.15, 2.4)
  const next: MotionPlanFocus = {
    t: 0,
    u: roundMotion3(x0 + w / 2),
    v: roundMotion3(y0 + h / 2),
    zoom: roundMotion3(zoom),
    box: [roundMotion3(x0), roundMotion3(y0), roundMotion3(w), roundMotion3(h)]
  }
  list.push(next)
  return { plan: { ...plan, focus: list }, changed: true }
}

export function motionOutputStem(inputPath: string, style: string): string {
  const name = basename(inputPath)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  return `${stem}_运镜_${style}`
}

export function motionOutputExt(look: MotionLook): '.mov' | '.mp4' {
  return look === '透明' ? '.mov' : '.mp4'
}

/** 成片路径：原名_运镜_风格.mp4（透明 .mov）；重名或同批已占用时加 _1、_2…（大小写不敏感）。 */
export function nextMotionOutputPath(
  folder: string,
  inputPath: string,
  style: string,
  look: MotionLook,
  reserved: Set<string>,
  exists: (path: string) => boolean
): string {
  const ext = motionOutputExt(look)
  const base = join(folder, motionOutputStem(inputPath, style))
  let candidate = `${base}${ext}`
  for (let index = 1; reserved.has(candidate.toLowerCase()) || exists(candidate); index += 1) {
    candidate = `${base}_${index}${ext}`
  }
  reserved.add(candidate.toLowerCase())
  return candidate
}

/** 把 sidecar 的一行错误转成界面结论：去掉完整路径与英文细节，不出现技术词。 */
export function motionErrorReason(stderr: string, inputPath = ''): string {
  const lines = (typeof stderr === 'string' ? stderr : '')
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('分析 ') && !line.startsWith('进度 '))
  const raw = lines.length > 0 ? lines[lines.length - 1] : ''
  let text = raw
  if (inputPath !== '' && text.endsWith(`：${inputPath}`)) {
    text = text.slice(0, text.length - `：${inputPath}`.length).trim()
  }
  if (text === '') return '运镜没有成功，请再试一次。'
  if (/Metal|显卡/i.test(text)) return MOTION_GPU_UNSUPPORTED
  if (text.includes('读不了这张图')) return MOTION_BAD_IMAGE
  if (text.includes('尺寸') && /出不了片|不支持/.test(text)) return MOTION_BAD_SIZE
  if (text.startsWith('编码失败')) return '成片没有存下来，请检查磁盘空间后重试。'
  if (/读不了|打不开|没有画面|不支持|损坏/.test(text) && !/[A-Za-z]{4,}/.test(text)) return text
  if (/[A-Za-z]{4,}/.test(text) || /[\\/]/.test(text)) return '这个文件读不了，请换一个试试。'
  return /[\u3400-\u9fff]/.test(text) ? text : '运镜没有成功，请再试一次。'
}

/** 进度行按总进度折算：录屏先分析占 30%，渲染占 70%；截图只渲染。 */
export function motionOverallProgress(
  kind: '分析' | '进度',
  value: number,
  video: boolean
): number {
  const v = Number.isFinite(value) ? clampNumber(value, 0, 1) : 0
  if (kind === '分析') return 0.3 * v
  return (video ? 0.3 : 0) + (video ? 0.7 : 1) * v
}

export function motionParseProgress(line: string): ReturnType<typeof parseMotionProgressLine> {
  return parseMotionProgressLine(line)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numberArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null
  const out: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isFinite(item)) return null
    out.push(item)
  }
  return out
}

function parsePlanFocus(value: unknown): MotionPlanFocus[] | null {
  if (!Array.isArray(value)) return null
  const out: MotionPlanFocus[] = []
  for (const item of value) {
    if (!isRecord(item)) return null
    const t = item.t, u = item.u, v = item.v, zoom = item.zoom
    if (typeof t !== 'number' || typeof u !== 'number' || typeof v !== 'number' || typeof zoom !== 'number') {
      return null
    }
    const focus: MotionPlanFocus = { t, u, v, zoom }
    if (item.box !== undefined) {
      const box = numberArray(item.box)
      if (box === null) return null
      focus.box = box
    }
    out.push(focus)
  }
  return out
}

function parsePlanClicks(value: unknown): { t: number; u: number; v: number }[] | null {
  if (value === undefined) return null
  if (!Array.isArray(value)) return null
  const out: { t: number; u: number; v: number }[] = []
  for (const item of value) {
    if (!isRecord(item)) return null
    const { t, u, v } = item
    if (typeof t !== 'number' || typeof u !== 'number' || typeof v !== 'number') return null
    out.push({ t, u, v })
  }
  return out
}

function parsePlan(value: unknown): MotionPlan | null {
  if (!isRecord(value)) return null
  const { source, kind, width, height, duration, fps, style, amp, curve, look } = value
  if (typeof source !== 'string' || (kind !== 'image' && kind !== 'video')) return null
  if (typeof width !== 'number' || typeof height !== 'number' || width <= 0 || height <= 0) return null
  if (typeof duration !== 'number' || typeof fps !== 'number' || duration <= 0 || fps <= 0) return null
  if (typeof style !== 'string' || typeof amp !== 'string' || typeof curve !== 'string' || typeof look !== 'string') {
    return null
  }
  const focus = parsePlanFocus(value.focus)
  if (focus === null) return null
  const plan: MotionPlan = { source, kind, width, height, duration, fps, focus, style, amp, curve, look }
  if (value.timeMap !== undefined) {
    const timeMap = numberArray(value.timeMap)
    if (timeMap === null) return null
    plan.timeMap = timeMap
  }
  if (value.clicks !== undefined) {
    const clicks = parsePlanClicks(value.clicks)
    if (clicks === null) return null
    plan.clicks = clicks
  }
  return plan
}

/** 解析 sidecar `preview` 输出的 JSON；结构不对按中文结论报错。 */
export function motionPreviewFromJson(text: string): MotionPreview {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('预览数据没读出来，请再试一次。')
  }
  if (!isRecord(raw)) throw new Error('预览数据不对，请再试一次。')
  const plan = parsePlan(raw.plan)
  const fps = raw.fps
  const layers = raw.layers
  if (plan === null || typeof fps !== 'number' || fps <= 0 || typeof layers !== 'boolean') {
    throw new Error('预览数据不对，请再试一次。')
  }
  if (!Array.isArray(raw.frames)) throw new Error('预览数据不对，请再试一次。')
  const frames: number[][] = []
  for (const row of raw.frames) {
    const numbers = numberArray(row)
    if (numbers === null) throw new Error('预览数据不对，请再试一次。')
    frames.push(numbers)
  }
  return { plan, fps, layers, frames }
}

export function motionVideoFramePaths(framesDir: string): string {
  return join(framesDir, '%05d.jpg')
}

export function motionFrameFile(framesDir: string, index: number): string {
  return join(framesDir, `${String(index + 1).padStart(5, '0')}.jpg`)
}
