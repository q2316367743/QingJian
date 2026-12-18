/**
 * 水印样式、字号与预设的共享规则：窗口与 core 都会用到，不依赖 Node 或浏览器专用模块。
 */

export const WATERMARK_EVENT = 'qj:watermark'

export const WATERMARK_VIDEO_EXTENSIONS = [
  '.mp4',
  '.avi',
  '.mov',
  '.mkv',
  '.wmv',
  '.flv',
  '.webm',
  '.m4v',
  '.mpeg',
  '.mpg',
  '.3gp',
  '.rmvb',
  '.ts',
  '.mts',
  '.m2ts'
] as const

export const WATERMARK_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const

export type WatermarkMode = 'text' | 'image'
export type WatermarkPlacement = 'roam' | 'fixed' | 'tile'
export type WatermarkEdge = 'none' | 'outline' | 'shadow'
export type WatermarkAnchor =
  | 'topLeft'
  | 'top'
  | 'topRight'
  | 'left'
  | 'center'
  | 'right'
  | 'bottomLeft'
  | 'bottom'
  | 'bottomRight'
export type WatermarkDensity = 'loose' | 'normal' | 'dense'

export interface WatermarkStyle {
  /** 文字颜色 0xRRGGBB */
  color: number
  opacity: number
  /** 大小倍数 */
  scale: number
  /** 逆时针倾斜角度（度） */
  angle: number
  bold: boolean
  edge: WatermarkEdge
  placement: WatermarkPlacement
  anchor: WatermarkAnchor
  density: WatermarkDensity
  always: boolean
  /** 每次显示秒数 */
  show: number
  /** 每次隐藏秒数 */
  hide: number
}

export interface WatermarkOption<T extends string> {
  value: T
  label: string
}

export interface WatermarkAnchorOption extends WatermarkOption<WatermarkAnchor> {
  column: 0 | 1 | 2
  row: 0 | 1 | 2
}

export const WATERMARK_COLORS: readonly { value: number; hex: string }[] = [
  { value: 0xffffff, hex: '#FFFFFF' },
  { value: 0x000000, hex: '#000000' },
  { value: 0xff3b30, hex: '#FF3B30' },
  { value: 0xff9500, hex: '#FF9500' },
  { value: 0xffd60a, hex: '#FFD60A' },
  { value: 0x34c759, hex: '#34C759' },
  { value: 0x0a84ff, hex: '#0A84FF' },
  { value: 0xaf52de, hex: '#AF52DE' }
]

export const WATERMARK_EDGES: readonly WatermarkOption<WatermarkEdge>[] = [
  { value: 'none', label: '无' },
  { value: 'outline', label: '描边' },
  { value: 'shadow', label: '阴影' }
]

export const WATERMARK_PLACEMENTS: readonly WatermarkOption<WatermarkPlacement>[] = [
  { value: 'roam', label: '随机' },
  { value: 'fixed', label: '固定' },
  { value: 'tile', label: '平铺' }
]

export const WATERMARK_ANCHORS: readonly WatermarkAnchorOption[] = [
  { value: 'topLeft', label: '左上角', column: 0, row: 0 },
  { value: 'top', label: '上边', column: 1, row: 0 },
  { value: 'topRight', label: '右上角', column: 2, row: 0 },
  { value: 'left', label: '左边', column: 0, row: 1 },
  { value: 'center', label: '正中', column: 1, row: 1 },
  { value: 'right', label: '右边', column: 2, row: 1 },
  { value: 'bottomLeft', label: '左下角', column: 0, row: 2 },
  { value: 'bottom', label: '下边', column: 1, row: 2 },
  { value: 'bottomRight', label: '右下角', column: 2, row: 2 }
]

export const WATERMARK_DENSITIES: readonly (WatermarkOption<WatermarkDensity> & {
  gap: number
})[] = [
  { value: 'loose', label: '疏', gap: 5.0 },
  { value: 'normal', label: '适中', gap: 3.0 },
  { value: 'dense', label: '密', gap: 1.6 }
]

export const K_WATERMARK_SHOW_SECONDS = 2
export const K_WATERMARK_CYCLE_SECONDS = 5
export const K_WATERMARK_ANGLE_DEGREES = 21
export const K_WATERMARK_OPACITY = 0.5
export const K_WATERMARK_TILE_SCALE = 0.6
export const K_WATERMARK_MARGIN = 0.04
export const K_WATERMARK_MAX_SHOW_SECONDS = 60
export const K_WATERMARK_MAX_HIDE_SECONDS = 120
export const K_WATERMARK_MIN_OPACITY = 0.1
export const K_WATERMARK_MAX_OPACITY = 1
export const K_WATERMARK_MIN_SCALE = 0.5
export const K_WATERMARK_MAX_SCALE = 2.5
export const K_WATERMARK_MIN_ANGLE = -45
export const K_WATERMARK_MAX_ANGLE = 45
export const K_WATERMARK_PRESET_LIMIT = 12
export const K_WATERMARK_PRESET_NAME_LIMIT = 12

export interface WatermarkPreset {
  name: string
  style: WatermarkStyle
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function defaultWatermarkStyle(): WatermarkStyle {
  return {
    color: 0xffffff,
    opacity: K_WATERMARK_OPACITY,
    scale: 1,
    angle: K_WATERMARK_ANGLE_DEGREES,
    bold: false,
    edge: 'shadow',
    placement: 'roam',
    anchor: 'bottomRight',
    density: 'normal',
    always: false,
    show: K_WATERMARK_SHOW_SECONDS,
    hide: K_WATERMARK_CYCLE_SECONDS - K_WATERMARK_SHOW_SECONDS
  }
}

export function legacyWatermarkStyle(): WatermarkStyle {
  return { ...defaultWatermarkStyle(), color: 0x000000, edge: 'none' }
}

/** 合并局部修改并按范围收拢；非法数字保留原值，保证样式始终可用。 */
export function watermarkStyleWith(
  base: WatermarkStyle,
  patch: Partial<WatermarkStyle> = {}
): WatermarkStyle {
  const color = patch.color ?? base.color
  const show = Math.round(finiteNumber(patch.show, base.show))
  const hide = Math.round(finiteNumber(patch.hide, base.hide))
  return {
    color: Number.isFinite(color) ? Math.trunc(color) & 0xffffff : base.color,
    opacity: clamp(
      finiteNumber(patch.opacity, base.opacity),
      K_WATERMARK_MIN_OPACITY,
      K_WATERMARK_MAX_OPACITY
    ),
    scale: clamp(
      finiteNumber(patch.scale, base.scale),
      K_WATERMARK_MIN_SCALE,
      K_WATERMARK_MAX_SCALE
    ),
    angle: clamp(
      finiteNumber(patch.angle, base.angle),
      K_WATERMARK_MIN_ANGLE,
      K_WATERMARK_MAX_ANGLE
    ),
    bold: patch.bold ?? base.bold,
    edge: patch.edge ?? base.edge,
    placement: patch.placement ?? base.placement,
    anchor: patch.anchor ?? base.anchor,
    density: patch.density ?? base.density,
    always: patch.always ?? base.always,
    show: clamp(show, 1, K_WATERMARK_MAX_SHOW_SECONDS),
    hide: clamp(hide, 1, K_WATERMARK_MAX_HIDE_SECONDS)
  }
}

export function watermarkStyleToJson(style: WatermarkStyle): Record<string, unknown> {
  return {
    color: style.color,
    opacity: style.opacity,
    scale: style.scale,
    angle: style.angle,
    bold: style.bold,
    edge: style.edge,
    placement: style.placement,
    anchor: style.anchor,
    density: style.density,
    always: style.always,
    show: style.show,
    hide: style.hide
  }
}

function pickEnum<T extends string>(
  values: readonly WatermarkOption<T>[],
  raw: unknown,
  fallback: T
): T {
  for (const option of values) {
    if (option.value === raw) return option.value
  }
  return fallback
}

/** 读取存下来的样式：类型不对或超范围的字段回退默认值或收进范围。 */
export function watermarkStyleFromJson(value: unknown): WatermarkStyle {
  const base = defaultWatermarkStyle()
  if (!isRecord(value)) return base
  const rawColor = value.color
  const color =
    typeof rawColor === 'number' &&
    Number.isFinite(rawColor) &&
    rawColor >= 0 &&
    rawColor <= 0xffffff
      ? Math.trunc(rawColor)
      : base.color
  return watermarkStyleWith(base, {
    color,
    opacity: finiteNumber(value.opacity, base.opacity),
    scale: finiteNumber(value.scale, base.scale),
    angle: finiteNumber(value.angle, base.angle),
    bold: typeof value.bold === 'boolean' ? value.bold : base.bold,
    edge: pickEnum(WATERMARK_EDGES, value.edge, base.edge),
    placement: pickEnum(WATERMARK_PLACEMENTS, value.placement, base.placement),
    anchor: pickEnum(WATERMARK_ANCHORS, value.anchor, base.anchor),
    density: pickEnum(WATERMARK_DENSITIES, value.density, base.density),
    always: typeof value.always === 'boolean' ? value.always : base.always,
    show: finiteNumber(value.show, base.show),
    hide: finiteNumber(value.hide, base.hide)
  })
}

export function watermarkCycleSeconds(style: WatermarkStyle): number {
  return style.always ? K_WATERMARK_CYCLE_SECONDS : style.show + style.hide
}

export function watermarkTiled(style: WatermarkStyle): boolean {
  return style.placement === 'tile'
}

/** 决定水印图长什么样的那部分（位置、节奏不影响图本身）。 */
export function watermarkImageKey(style: WatermarkStyle): string {
  return (
    `${style.color.toString(16)}_${Math.round(style.opacity * 100)}_` +
    `${Math.round(style.scale * 100)}_${Math.round(style.angle * 10)}_` +
    `${style.bold ? 1 : 0}_${style.edge}_` +
    `${watermarkTiled(style) ? `tile_${style.density}` : 'one'}`
  )
}

/** 会不会改变预览图：节奏不会；九宫格的点只在“固定”时有影响。 */
export function watermarkLooksSameAs(a: WatermarkStyle, b: WatermarkStyle): boolean {
  return (
    watermarkImageKey(a) === watermarkImageKey(b) &&
    a.placement === b.placement &&
    (a.placement !== 'fixed' || a.anchor === b.anchor)
  )
}

const WIDE_RANGES: readonly [number, number][] = [
  [0x2e80, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xff00, 0xffef]
]

function isWideRune(rune: number): boolean {
  return WIDE_RANGES.some(([start, end]) => rune >= start && rune <= end)
}

/**
 * 水印字号：文字外框面积约等于画面面积的 1/150。
 * 中日韩字符按 1 个字宽计，其余按 0.55 个字宽，行高按 1.25 倍字号估算。
 */
export function watermarkFontSize(width: number, height: number, text: string): number {
  let units = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    units += isWideRune(code) ? 1 : 0.55
  }
  if (units <= 0 || width <= 0 || height <= 0) return 12
  const size = Math.sqrt((width * height) / 150 / (units * 1.25))
  return clamp(size, 12, 400)
}

/** 按样式算出的字号：基础字号 × 大小倍数，平铺再乘 0.6。 */
export function watermarkStyledFontSize(
  style: WatermarkStyle,
  width: number,
  height: number,
  text: string
): number {
  return (
    watermarkFontSize(width, height, text) *
    style.scale *
    (watermarkTiled(style) ? K_WATERMARK_TILE_SCALE : 1)
  )
}

export interface WatermarkSize {
  width: number
  height: number
}

/**
 * 图片水印画多大：大小倍数为 1 时面积约占画面的 1/60，再乘大小倍数；
 * 平铺再乘 0.6。长边不超过画面短边的九成（平铺四成半），保持宽高比。
 */
export function watermarkImageSize(
  style: WatermarkStyle,
  width: number,
  height: number,
  imageWidth: number,
  imageHeight: number
): WatermarkSize {
  if (width <= 0 || height <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return { width: 1, height: 1 }
  }
  const k =
    Math.sqrt((width * height) / 60 / (imageWidth * imageHeight)) *
    style.scale *
    (watermarkTiled(style) ? K_WATERMARK_TILE_SCALE : 1)
  let w = imageWidth * k
  let h = imageHeight * k
  const limit = Math.min(width, height) * (watermarkTiled(style) ? 0.45 : 0.9)
  const over = Math.max(w, h) / limit
  if (over > 1) {
    w /= over
    h /= over
  }
  return { width: Math.max(1, w), height: Math.max(1, h) }
}

/** 按可见字符切分（不依赖 Intl.Segmenter 的类型声明），表情与组合字符不会被截断。 */
function splitGraphemes(text: string): string[] {
  const codePoints = Array.from(text)
  const out: string[] = []
  let regionalCount = 0
  let joinNext = false
  const isRegional = (char: string): boolean => {
    const code = char.codePointAt(0) ?? 0
    return code >= 0x1f1e6 && code <= 0x1f1ff
  }
  const isCombining = (char: string): boolean => {
    const code = char.codePointAt(0) ?? 0
    return (
      (code >= 0x0300 && code <= 0x036f) ||
      (code >= 0x1ab0 && code <= 0x1aff) ||
      (code >= 0x1dc0 && code <= 0x1dff) ||
      (code >= 0x20d0 && code <= 0x20ff) ||
      (code >= 0xfe20 && code <= 0xfe2f) ||
      code === 0xfe0f ||
      (code >= 0x1f3fb && code <= 0x1f3ff)
    )
  }
  for (const char of codePoints) {
    if (out.length === 0) {
      out.push(char)
      regionalCount = isRegional(char) ? 1 : 0
      joinNext = char === '\u200d'
      continue
    }
    const last = out.length - 1
    if (joinNext || isCombining(char) || char === '\u200d') {
      out[last] += char
      joinNext = char === '\u200d'
      regionalCount = 0
      continue
    }
    if (isRegional(char) && regionalCount === 1) {
      out[last] += char
      regionalCount = 0
      continue
    }
    out.push(char)
    regionalCount = isRegional(char) ? 1 : 0
    joinNext = false
  }
  return out
}

export function watermarkPresetName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim()
  const graphemes = splitGraphemes(name)
  if (graphemes.length <= K_WATERMARK_PRESET_NAME_LIMIT) return name
  return graphemes.slice(0, K_WATERMARK_PRESET_NAME_LIMIT).join('').trim()
}

/** 读存下来的预设：坏的、没名字的、重名的（留第一个）跳过，最多 12 套。 */
export function watermarkPresetsFromJson(value: unknown): WatermarkPreset[] {
  if (!Array.isArray(value)) return []
  const out: WatermarkPreset[] = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== 'string' || !isRecord(item.style)) continue
    const name = watermarkPresetName(item.name)
    if (name === '' || out.some((preset) => preset.name === name)) continue
    out.push({ name, style: watermarkStyleFromJson(item.style) })
    if (out.length === K_WATERMARK_PRESET_LIMIT) break
  }
  return out
}

/** 保存预设：同名原地替换，否则加在最后；满 12 套且不同名时返回 null。 */
export function watermarkPresetsWith(
  presets: readonly WatermarkPreset[],
  preset: WatermarkPreset
): WatermarkPreset[] | null {
  const at = presets.findIndex((item) => item.name === preset.name)
  if (at >= 0) {
    const next = presets.map((item) => ({ ...item, style: { ...item.style } }))
    next[at] = { name: preset.name, style: { ...preset.style } }
    return next
  }
  if (presets.length >= K_WATERMARK_PRESET_LIMIT) return null
  return [...presets.map((item) => ({ ...item, style: { ...item.style } })), {
    name: preset.name,
    style: { ...preset.style }
  }]
}

/** 列表里按名字找「水印」用的锚点标签，找不到时回退右下角。 */
export function watermarkAnchorOption(anchor: WatermarkAnchor): WatermarkAnchorOption {
  return WATERMARK_ANCHORS.find((item) => item.value === anchor) ?? WATERMARK_ANCHORS[8]!
}
