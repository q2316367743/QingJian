import {
  argbToCss,
  phoneLayoutOf,
  type PhoneFinish,
  type PhoneLayout,
  type PhoneModel,
  type PhoneSpec
} from './phoneSpec'

/** 截图/成片里的黑边、玻璃与镜片颜色属于图像内容，不随界面深浅色变化。 */
const GLASS_BLACK = argbToCss(0xff050506)
const GLASS_SEAM = argbToCss(0xe6000000)
const GLASS_EDGE = argbToCss(0x1affffff)
const CUTOUT_BLACK = argbToCss(0xff000000)
const CUTOUT_RIM = argbToCss(0xff1a1a1c)
const LENS_INNER = argbToCss(0xff1e2638)
const LENS_OUTER = argbToCss(0xff07090e)
const LENS_RIM = argbToCss(0xff121317)
const LENS_GLINT = argbToCss(0x40ffffff)

function mixArgb(a: number, b: number, t: number): number {
  const ch = (shift: number): number =>
    Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t)
  return (0xff000000 | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0
}

function roundedRectSubpath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

function strokeRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  lineWidth: number,
  style: string | CanvasGradient
): void {
  ctx.beginPath()
  roundedRectSubpath(ctx, x, y, w, h, r)
  ctx.lineWidth = lineWidth
  ctx.strokeStyle = style
  ctx.stroke()
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  style: string | CanvasGradient
): void {
  ctx.beginPath()
  roundedRectSubpath(ctx, x, y, w, h, r)
  ctx.fillStyle = style
  ctx.fill()
}

function diagonalGradient(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colors: Array<{ color: number; alpha?: number }>,
  positions: number[]
): CanvasGradient {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1)
  for (let i = 0; i < colors.length; i += 1) {
    const item = colors[i]!
    gradient.addColorStop(positions[i] ?? i / Math.max(1, colors.length - 1), argbToCss(item.color, item.alpha ?? 1))
  }
  return gradient
}

/** 摄像头镜片：深蓝黑色，左上一点反光。 */
function paintLens(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
  gradient.addColorStop(0, LENS_INNER)
  gradient.addColorStop(1, LENS_OUTER)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = gradient
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.lineWidth = r * 0.18
  ctx.strokeStyle = LENS_RIM
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx - r * 0.32, cy - r * 0.32, r * 0.22, 0, Math.PI * 2)
  ctx.fillStyle = LENS_GLINT
  ctx.fill()
}

/** 画法（从下往上）：按键 → 金属边框（底色 + 外沿暗线 + 两道反光）→ 黑边 → 开孔。光从左上角来。 */
export function paintPhoneFrame(
  ctx: CanvasRenderingContext2D,
  spec: PhoneSpec,
  finish: PhoneFinish
): void {
  const l = phoneLayoutOf(spec)
  const metal = finish.metal
  const hi = finish.highlight
  const sh = finish.shadow
  const bodyX = l.bodyX
  const bodyY = l.bodyY
  const bodyW = l.bodyWidth
  const bodyH = l.bodyHeight
  const bodyRight = bodyX + bodyW
  const bodyBottom = bodyY + bodyH

  // 1. 按键：凸出机身的部分（伸进机身那段被边框盖住）
  const depth = spec.buttonDepth * l.pxPerMm
  for (const button of spec.buttons) {
    if (button.flush) continue
    const top = bodyY + button.top * l.pxPerMm
    const len = button.length * l.pxPerMm
    const x = button.right ? bodyRight - depth : bodyX - depth
    const w = depth * 2
    const gradient = ctx.createLinearGradient(
      button.right ? x + w : x,
      top + len / 2,
      button.right ? x : x + w,
      top + len / 2
    )
    gradient.addColorStop(0, argbToCss(sh))
    gradient.addColorStop(0.3, argbToCss(metal))
    gradient.addColorStop(0.55, argbToCss(hi))
    gradient.addColorStop(1, argbToCss(metal))
    fillRoundedRect(ctx, x, top, w, len, depth * 0.9, gradient)
    strokeRoundedRect(ctx, x, top, w, len, depth * 0.9, 1.2, argbToCss(sh, 0.7))
  }

  // 2. 金属边框：外圈减内圈的环形渐变
  const innerX = bodyX + l.metal
  const innerY = bodyY + l.metal
  const innerW = bodyW - l.metal * 2
  const innerH = bodyH - l.metal * 2
  const innerRadius = Math.max(0, l.bodyRadius - l.metal)
  ctx.beginPath()
  roundedRectSubpath(ctx, bodyX, bodyY, bodyW, bodyH, l.bodyRadius)
  roundedRectSubpath(ctx, innerX, innerY, innerW, innerH, innerRadius)
  ctx.fillStyle = diagonalGradient(
    ctx,
    bodyX,
    bodyY,
    bodyRight,
    bodyBottom,
    [
      { color: mixArgb(metal, hi, 0.35) },
      { color: metal },
      { color: mixArgb(metal, sh, 0.25) },
      { color: metal },
      { color: mixArgb(metal, hi, 0.2) }
    ],
    [0, 0.3, 0.55, 0.8, 1]
  )
  ctx.fill('evenodd')

  // 一道反光：直边中框窄而亮，曲面中框宽而柔
  const shineWidth = l.metal * (spec.curved ? 0.4 : 0.22)
  const shineInset = l.metal * (spec.curved ? 0.4 : 0.32)
  const shineBlur = shineWidth * (spec.curved ? 0.6 : 0.25)
  ctx.save()
  ctx.filter = `blur(${Math.max(0.1, shineBlur)}px)`
  strokeRoundedRect(
    ctx,
    bodyX + shineInset,
    bodyY + shineInset,
    bodyW - shineInset * 2,
    bodyH - shineInset * 2,
    Math.max(0, l.bodyRadius - shineInset),
    shineWidth,
    diagonalGradient(
      ctx,
      bodyX,
      bodyY,
      bodyRight,
      bodyBottom,
      [
        { color: hi, alpha: 0.95 },
        { color: hi, alpha: 0.35 },
        { color: hi, alpha: 0.75 },
        { color: hi, alpha: 0.3 },
        { color: hi, alpha: 0.85 }
      ],
      [0, 0.25, 0.5, 0.75, 1]
    )
  )
  ctx.restore()

  // 第二道反光：靠近玻璃内沿，细而淡
  const innerShineInset = l.metal * 0.78
  strokeRoundedRect(
    ctx,
    bodyX + innerShineInset,
    bodyY + innerShineInset,
    bodyW - innerShineInset * 2,
    bodyH - innerShineInset * 2,
    Math.max(0, l.bodyRadius - innerShineInset),
    l.metal * 0.1,
    diagonalGradient(
      ctx,
      bodyX,
      bodyY,
      bodyRight,
      bodyBottom,
      [
        { color: hi, alpha: 0.7 },
        { color: hi, alpha: 0.15 },
        { color: hi, alpha: 0.5 },
        { color: hi, alpha: 0.12 }
      ],
      [0, 0.35, 0.65, 1]
    )
  )

  // 外沿暗线：轮廓清楚
  strokeRoundedRect(
    ctx,
    bodyX + 0.75,
    bodyY + 0.75,
    bodyW - 1.5,
    bodyH - 1.5,
    Math.max(0, l.bodyRadius - 0.75),
    1.5,
    argbToCss(sh, 0.9)
  )

  // 天线隔断：上下边各一道，左右两边靠近圆角各一道
  if (spec.antennaLines) {
    const w = 0.55 * l.pxPerMm
    ctx.fillStyle = argbToCss(mixArgb(metal, sh, 0.55), 0.85)
    for (const x of [bodyX + bodyW * 0.74, bodyX + bodyW * 0.26]) {
      ctx.fillRect(x, bodyY, w, l.metal)
      ctx.fillRect(x, bodyBottom - l.metal, w, l.metal)
    }
    for (const y of [bodyY + l.bodyRadius * 1.05, bodyBottom - l.bodyRadius * 1.05]) {
      ctx.fillRect(bodyX, y, l.metal, w)
      ctx.fillRect(bodyRight - l.metal, y, l.metal, w)
    }
  }

  // 和边框齐平的按键（相机控制）：一道嵌在边框里的深色玻璃面
  for (const button of spec.buttons) {
    if (!button.flush) continue
    const top = bodyY + button.top * l.pxPerMm
    const len = button.length * l.pxPerMm
    const w = l.metal * 0.55
    const x = button.right ? bodyRight - l.metal * 0.78 : bodyX + l.metal * 0.23
    fillRoundedRect(ctx, x, top, w, len, w / 2, argbToCss(mixArgb(metal, sh, 0.6)))
    strokeRoundedRect(ctx, x, top, w, len, w / 2, 1, argbToCss(hi, 0.5))
  }

  // 3. 黑边：边框内沿到屏幕之间
  const screenX = l.screenX
  const screenY = l.screenY
  const screenW = l.screenWidth
  const screenH = l.screenHeight
  ctx.beginPath()
  roundedRectSubpath(ctx, innerX, innerY, innerW, innerH, innerRadius)
  roundedRectSubpath(ctx, screenX, screenY, screenW, screenH, l.screenRadius)
  ctx.fillStyle = GLASS_BLACK
  ctx.fill('evenodd')
  strokeRoundedRect(
    ctx,
    innerX,
    innerY,
    innerW,
    innerH,
    innerRadius,
    1.6,
    GLASS_SEAM
  )
  const edgeInset = 2.5
  strokeRoundedRect(
    ctx,
    innerX + edgeInset,
    innerY + edgeInset,
    innerW - edgeInset * 2,
    innerH - edgeInset * 2,
    Math.max(0, innerRadius - edgeInset),
    1.2,
    GLASS_EDGE
  )

  // 4. 开孔：画在屏幕上方（加壳时壳叠在画面上）
  const cx =
    spec.cutoutLeft === null
      ? screenX + screenW / 2
      : screenX + spec.cutoutLeft + spec.cutoutWidth / 2
  if (spec.cutout === 'pill') {
    const centerY = screenY + spec.cutoutTop + spec.cutoutHeight / 2
    fillRoundedRect(
      ctx,
      cx - spec.cutoutWidth / 2,
      centerY - spec.cutoutHeight / 2,
      spec.cutoutWidth,
      spec.cutoutHeight,
      spec.cutoutHeight / 2,
      CUTOUT_BLACK
    )
    paintLens(
      ctx,
      cx + spec.cutoutWidth / 2 - spec.cutoutHeight / 2,
      centerY,
      spec.cutoutHeight * 0.26
    )
  } else {
    const r = spec.cutoutWidth / 2
    const centerY = screenY + spec.cutoutTop + r
    ctx.beginPath()
    ctx.arc(cx, centerY, r, 0, Math.PI * 2)
    ctx.fillStyle = CUTOUT_BLACK
    ctx.fill()
    ctx.beginPath()
    ctx.arc(cx, centerY, r - 1, 0, Math.PI * 2)
    ctx.lineWidth = 2
    ctx.strokeStyle = CUTOUT_RIM
    ctx.stroke()
    paintLens(ctx, cx, centerY, r * 0.55)
  }
}

/** 预览用的示例壁纸：画在屏幕区域内、壳的下方；导出壳图时保持屏幕透明。 */
function paintScreenPreview(ctx: CanvasRenderingContext2D, layout: PhoneLayout): void {
  const x = layout.screenX
  const y = layout.screenY
  const w = layout.screenWidth
  const h = layout.screenHeight
  ctx.save()
  ctx.beginPath()
  roundedRectSubpath(ctx, x, y, w, h, layout.screenRadius)
  ctx.clip()

  const base = ctx.createLinearGradient(x, y, x + w * 0.4, y + h)
  base.addColorStop(0, '#2f3c99')
  base.addColorStop(0.3, '#6b47bf')
  base.addColorStop(0.55, '#c45c9f')
  base.addColorStop(0.78, '#f0955d')
  base.addColorStop(1, '#f8cb93')
  ctx.fillStyle = base
  ctx.fillRect(x, y, w, h)

  const rose = ctx.createRadialGradient(
    x + w * 0.8,
    y + h * 0.24,
    0,
    x + w * 0.8,
    y + h * 0.24,
    w * 0.75
  )
  rose.addColorStop(0, 'rgba(255, 168, 200, 0.35)')
  rose.addColorStop(1, 'rgba(255, 168, 200, 0)')
  ctx.fillStyle = rose
  ctx.fillRect(x, y, w, h)

  const amber = ctx.createRadialGradient(
    x + w * 0.18,
    y + h * 0.86,
    0,
    x + w * 0.18,
    y + h * 0.86,
    w * 0.75
  )
  amber.addColorStop(0, 'rgba(255, 210, 140, 0.5)')
  amber.addColorStop(1, 'rgba(255, 210, 140, 0)')
  ctx.fillStyle = amber
  ctx.fillRect(x, y, w, h)

  ctx.font = `600 ${Math.round(w * 0.09)}px "PingFang SC", -apple-system, "Helvetica Neue", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)'
  ctx.fillText('9:41', x + w / 2, y + h * 0.085)

  const barW = w * 0.34
  const barH = Math.max(4, h * 0.0052)
  fillRoundedRect(
    ctx,
    x + (w - barW) / 2,
    y + h - h * 0.042,
    barW,
    barH,
    barH / 2,
    'rgba(255, 255, 255, 0.55)'
  )
  ctx.restore()
}

/** 把壳画到指定 canvas：竖放按竖屏尺寸，横放整体逆时针转 90°，屏幕位置保持透明。 */
export function renderPhoneFrame(
  canvas: HTMLCanvasElement,
  model: PhoneModel,
  options?: { preview?: boolean }
): void {
  const layout = phoneLayoutOf(model.spec)
  canvas.width = model.frameWidth
  canvas.height = model.frameHeight
  const ctx = canvas.getContext('2d')
  if (ctx === null) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  if (model.landscape) {
    ctx.translate(0, layout.frameWidth)
    ctx.rotate(-Math.PI / 2)
  }
  if (options?.preview === true) paintScreenPreview(ctx, layout)
  paintPhoneFrame(ctx, model.spec, model.finish)
  ctx.restore()
}

/** 生成一张独立壳图（PNG 透明底）。 */
export function renderPhoneFrameCanvas(model: PhoneModel): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  renderPhoneFrame(canvas, model)
  return canvas
}

/** 导出 PNG 的 base64 数据（不带 data URL 前缀），交给 core 缓存给 FFmpeg 使用。 */
export function canvasToPngBase64(canvas: HTMLCanvasElement): string {
  const url = canvas.toDataURL('image/png')
  const comma = url.indexOf(',')
  return comma >= 0 ? url.slice(comma + 1) : ''
}
