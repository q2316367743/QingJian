import {
  K_WATERMARK_MARGIN,
  WATERMARK_ANCHORS,
  WATERMARK_DENSITIES,
  watermarkAnchorOption,
  watermarkImageSize,
  watermarkStyledFontSize,
  type WatermarkMode,
  type WatermarkStyle
} from '../../../../src-dashou/contracts/watermark'

/** 预览/出图共用的水印内容：文字或图片二选一。 */
export interface WatermarkContent {
  mode: WatermarkMode
  /** 已去掉首尾空白的文字 */
  text: string
  image: CanvasImageSource | null
  imageWidth: number
  imageHeight: number
}

export interface PreviewMap {
  ox: number
  oy: number
  sx: number
  sy: number
}

const FONT_FAMILY = '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
const MAX_TILES = 2500
const MAX_PIXELS = 7680 * 4320 + 1

interface TextStamp {
  canvas: HTMLCanvasElement
  width: number
  height: number
  pad: number
  em: number
}

interface ImageStamp {
  image: CanvasImageSource
  width: number
  height: number
  pad: number
  em: number
}

type Stamp = TextStamp | ImageStamp

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width))
  canvas.height = Math.max(1, Math.ceil(height))
  return canvas
}

function contrastColor(color: number): string {
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  return (0.299 * r + 0.587 * g + 0.114 * b) >= 140 ? '#000000' : '#ffffff'
}

function colorHex(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`
}

function rgba(color: number, alpha: number): string {
  const r = (color >> 16) & 0xff
  const g = (color >> 8) & 0xff
  const b = color & 0xff
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function recallEdge(style: WatermarkStyle, size: number): {
  blur: number
  drop: number
  strokeWidth: number
  pad: number
} {
  const blur = size * 0.14
  const drop = size * 0.05
  const strokeWidth = size * 0.12
  if (style.edge === 'outline') {
    return { blur, drop, strokeWidth, pad: 2 + strokeWidth / 2 }
  }
  if (style.edge === 'shadow') {
    return { blur, drop, strokeWidth, pad: 2 + blur * 2 + drop }
  }
  return { blur, drop, strokeWidth, pad: 2 }
}

function textLines(text: string): string[] {
  const lines = text.split(/\r?\n/)
  return lines.length > 0 ? lines : ['']
}

function fontOf(size: number, bold: boolean): string {
  return `${bold ? 700 : 400} ${size}px ${FONT_FAMILY}`
}

/** 按未旋转的文字外框做一张透明底样式图（描边/阴影/颜色都在里面）。 */
function buildTextStamp(text: string, size: number, style: WatermarkStyle): TextStamp {
  const em = Math.max(1, size)
  const edge = recallEdge(style, em)
  const lines = textLines(text)
  const lineHeight = em * 1.25
  const font = fontOf(em, style.bold)
  const probe = canvasOf(1, 1).getContext('2d')
  let fillWidth = 0
  if (probe !== null) {
    probe.font = font
    for (const line of lines) {
      fillWidth = Math.max(fillWidth, probe.measureText(line).width)
    }
  }
  const fillHeight = lineHeight * lines.length
  const canvas = canvasOf(fillWidth + edge.pad * 2, fillHeight + edge.pad * 2)
  const ctx = canvas.getContext('2d')
  if (ctx !== null) {
    ctx.font = font
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.lineJoin = 'round'
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? ''
      const lineWidth = ctx.measureText(line).width
      const x = edge.pad + (fillWidth - lineWidth) / 2
      const y = edge.pad + lineHeight * (index + 0.5)
      if (style.edge === 'outline') {
        ctx.strokeStyle = contrastColor(style.color)
        ctx.lineWidth = edge.strokeWidth
        ctx.strokeText(line, x, y)
      }
    }
    if (style.edge === 'shadow') {
      ctx.shadowColor = rgba(contrastColor(style.color) === '#000000' ? 0x000000 : 0xffffff, 0.75)
      ctx.shadowBlur = edge.blur
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = edge.drop
    }
    ctx.fillStyle = colorHex(style.color)
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index] ?? ''
      const lineWidth = ctx.measureText(line).width
      const x = edge.pad + (fillWidth - lineWidth) / 2
      const y = edge.pad + lineHeight * (index + 0.5)
      ctx.fillText(line, x, y)
    }
  }
  return { canvas, width: fillWidth, height: fillHeight, pad: edge.pad, em }
}

function buildImageStamp(content: WatermarkContent, width: number, height: number): ImageStamp {
  const image = content.image
  if (image === null) throw new Error('水印图片找不到了，请重新选一张。')
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  return {
    image,
    width: w,
    height: h,
    pad: 1,
    em: Math.max(Math.min(w, h) / 2, Math.max(w, h) / 8)
  }
}

function stampBoxWidth(stamp: Stamp): number {
  return 'canvas' in stamp ? stamp.canvas.width : Math.ceil(stamp.width)
}

function stampBoxHeight(stamp: Stamp): number {
  return 'canvas' in stamp ? stamp.canvas.height : Math.ceil(stamp.height)
}

function rotatedBox(width: number, height: number, angle: number): { width: number; height: number } {
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  return {
    width: width * cos + height * sin,
    height: width * sin + height * cos
  }
}

function clampTo(value: number, max: number): number {
  if (max <= 0) return 0
  return Math.max(0, Math.min(value, max))
}

/** 单枚文字水印：保持未旋转、不透明，按旋转后包围盒不超过画面九成来缩字号。 */
function fittedTextStamp(
  style: WatermarkStyle,
  text: string,
  frameWidth: number,
  frameHeight: number
): { stamp: TextStamp; boxWidth: number; boxHeight: number } {
  const maxWidth = Math.max(1, frameWidth * 0.9)
  const maxHeight = Math.max(1, frameHeight * 0.9)
  const angle = (-style.angle * Math.PI) / 180
  let size = Math.max(1, watermarkStyledFontSize(style, frameWidth, frameHeight, text))
  let stamp = buildTextStamp(text, size, style)
  for (let pass = 0; pass < 3; pass += 1) {
    const box = rotatedBox(stampBoxWidth(stamp), stampBoxHeight(stamp), angle)
    const fit = Math.min(maxWidth / box.width, maxHeight / box.height)
    if (fit >= 0.999) break
    size = Math.max(1, size * fit)
    stamp = buildTextStamp(text, size, style)
  }
  const box = rotatedBox(stampBoxWidth(stamp), stampBoxHeight(stamp), angle)
  return { stamp, boxWidth: box.width, boxHeight: box.height }
}

interface TileLayout {
  stamp: Stamp
  width: number
  height: number
  pad: number
  stepX: number
  stepY: number
  cols: number
  rows: number
  margin: number
  angle: number
  cosA: number
  sinA: number
}

function buildTileLayout(
  style: WatermarkStyle,
  content: WatermarkContent,
  frameWidth: number,
  frameHeight: number
): TileLayout {
  let stamp: Stamp
  if (content.mode === 'text') {
    const size = Math.max(1, watermarkStyledFontSize(style, frameWidth, frameHeight, content.text))
    stamp = buildTextStamp(content.text, size, style)
  } else {
    const sized = watermarkImageSize(
      style,
      frameWidth,
      frameHeight,
      content.imageWidth,
      content.imageHeight
    )
    stamp = buildImageStamp(content, sized.width, sized.height)
  }
  const density = WATERMARK_DENSITIES.find((item) => item.value === style.density)
  const gap = density?.gap ?? 3.0
  const width = stamp.width
  const height = stamp.height
  let stepX = Math.max(4, width + stamp.em * gap)
  let stepY = Math.max(4, height + stamp.em * gap * 0.8)
  const visible = (frameWidth * frameHeight) / (stepX * stepY)
  if (visible > MAX_TILES) {
    const factor = Math.sqrt(visible / MAX_TILES)
    stepX *= factor
    stepY *= factor
  }
  const angle = (-style.angle * Math.PI) / 180
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  const half = Math.hypot(frameWidth, frameHeight) / 2
  const cols = Math.ceil((half + width / 2 + stepX / 2) / stepX)
  const rows = Math.ceil((half + height / 2 + stepY) / stepY)
  const margin = Math.hypot(width, height) / 2 + stamp.pad
  return { stamp, width, height, pad: stamp.pad, stepX, stepY, cols, rows, margin, angle, cosA, sinA }
}

function drawStampAt(
  ctx: CanvasRenderingContext2D,
  layout: TileLayout,
  cx: number,
  cy: number
): void {
  if ('canvas' in layout.stamp) {
    ctx.drawImage(
      layout.stamp.canvas,
      cx - layout.width / 2 - layout.pad,
      cy - layout.height / 2 - layout.pad
    )
  } else {
    ctx.drawImage(
      layout.stamp.image,
      cx - layout.width / 2,
      cy - layout.height / 2,
      layout.width,
      layout.height
    )
  }
}

function forEachTile(
  layout: TileLayout,
  frameWidth: number,
  frameHeight: number,
  paint: (cx: number, cy: number) => void
): void {
  const shiftHalf = layout.stepX / 2
  for (let row = -layout.rows; row <= layout.rows; row += 1) {
    const shift = Math.abs(row) % 2 === 1 ? shiftHalf : 0
    for (let col = -layout.cols; col <= layout.cols; col += 1) {
      const cx = col * layout.stepX + shift
      const cy = row * layout.stepY
      const sx = cx * layout.cosA - cy * layout.sinA
      const sy = cx * layout.sinA + cy * layout.cosA
      if (Math.abs(sx) > frameWidth / 2 + layout.margin) continue
      if (Math.abs(sy) > frameHeight / 2 + layout.margin) continue
      paint(cx, cy)
    }
  }
}

function anchorMargins(
  style: WatermarkStyle,
  frameWidth: number,
  frameHeight: number,
  boxWidth: number,
  boxHeight: number
): { left: number; right: number; top: number; bottom: number } {
  const limitX = Math.max(0, frameWidth - boxWidth)
  const limitY = Math.max(0, frameHeight - boxHeight)
  if (style.placement === 'fixed') {
    const option = watermarkAnchorOption(style.anchor)
    const margin = Math.min(frameWidth, frameHeight) * K_WATERMARK_MARGIN
    const xs = [margin, (frameWidth - boxWidth) / 2, frameWidth - boxWidth - margin]
    const ys = [margin, (frameHeight - boxHeight) / 2, frameHeight - boxHeight - margin]
    return {
      left: clampTo(xs[option.column] ?? 0, limitX),
      top: clampTo(ys[option.row] ?? 0, limitY),
      right: 0,
      bottom: 0
    }
  }
  return { left: 0, top: 0, right: limitX, bottom: limitY }
}

/** 在预览画布上画水印（与成片同一套尺寸/位置/旋转规则，透明度直接按样式叠加）。 */
export function paintPreviewWatermark(
  ctx: CanvasRenderingContext2D,
  frameWidth: number,
  frameHeight: number,
  map: PreviewMap,
  style: WatermarkStyle,
  content: WatermarkContent | null,
  seedX: number,
  seedY: number
): void {
  if (content === null || frameWidth <= 0 || frameHeight <= 0) return
  if (content.mode === 'text' && content.text.trim() === '') return
  if (content.mode === 'image' && content.image === null) return
  const angle = (-style.angle * Math.PI) / 180
  ctx.save()
  ctx.globalAlpha = Math.max(0, Math.min(1, style.opacity))
  ctx.translate(map.ox, map.oy)
  ctx.scale(map.sx, map.sy)
  if (style.placement === 'tile') {
    const layout = buildTileLayout(style, content, frameWidth, frameHeight)
    ctx.translate(frameWidth / 2, frameHeight / 2)
    ctx.rotate(angle)
    forEachTile(layout, frameWidth, frameHeight, (cx, cy) => drawStampAt(ctx, layout, cx, cy))
    ctx.restore()
    return
  }
  let draw: (cx: number, cy: number) => void
  let boxWidth: number
  let boxHeight: number
  if (content.mode === 'text') {
    const fitted = fittedTextStamp(style, content.text, frameWidth, frameHeight)
    boxWidth = fitted.boxWidth
    boxHeight = fitted.boxHeight
    draw = (cx, cy) => {
      ctx.drawImage(fitted.stamp.canvas, cx - fitted.stamp.canvas.width / 2, cy - fitted.stamp.canvas.height / 2)
    }
  } else {
    const sized = watermarkImageSize(
      style,
      frameWidth,
      frameHeight,
      content.imageWidth,
      content.imageHeight
    )
    boxWidth = rotatedBox(sized.width, sized.height, angle).width
    boxHeight = rotatedBox(sized.width, sized.height, angle).height
    draw = (cx, cy) => {
      if (content.image === null) return
      ctx.drawImage(content.image, cx - sized.width / 2, cy - sized.height / 2, sized.width, sized.height)
    }
  }
  const edges = anchorMargins(style, frameWidth, frameHeight, boxWidth, boxHeight)
  const rx = Math.max(0, Math.min(1, seedX))
  const ry = Math.max(0, Math.min(1, seedY))
  const left =
    style.placement === 'fixed'
      ? edges.left
      : clampTo(frameWidth / 4 + rx * (frameWidth / 2) - boxWidth / 2, edges.right)
  const top =
    style.placement === 'fixed'
      ? edges.top
      : clampTo(frameHeight / 4 + ry * (frameHeight / 2) - boxHeight / 2, edges.bottom)
  ctx.translate(left + boxWidth / 2, top + boxHeight / 2)
  ctx.rotate(angle)
  draw(0, 0)
  ctx.restore()
}

function base64OfCanvas(canvas: HTMLCanvasElement): string {
  if (canvas.width * canvas.height > MAX_PIXELS) {
    throw new Error('画面太大，水印图生成失败。')
  }
  const url = canvas.toDataURL('image/png')
  const comma = url.indexOf(',')
  const data = comma >= 0 ? url.slice(comma + 1) : ''
  if (data === '') throw new Error('水印图还没准备好，请稍后再试。')
  return data
}

/** 给 core 的文字水印图：平铺出整帧，否则出单枚未旋转 PNG（旋转/透明度由成片处理）。 */
export function renderTextWatermarkPng(
  style: WatermarkStyle,
  text: string,
  frameWidth: number,
  frameHeight: number
): string {
  const clean = text.trim()
  if (clean === '') throw new Error('先输入水印文字，或选一张水印图片。')
  if (frameWidth <= 0 || frameHeight <= 0) throw new Error('画面太大，水印图生成失败。')
  if (style.placement === 'tile') {
    const content: WatermarkContent = {
      mode: 'text',
      text: clean,
      image: null,
      imageWidth: 0,
      imageHeight: 0
    }
    const canvas = canvasOf(frameWidth, frameHeight)
    if (canvas.width * canvas.height > MAX_PIXELS) throw new Error('画面太大，水印图生成失败。')
    const ctx = canvas.getContext('2d')
    if (ctx === null) throw new Error('水印图还没准备好，请稍后再试。')
    const layout = buildTileLayout(style, content, frameWidth, frameHeight)
    ctx.save()
    ctx.translate(frameWidth / 2, frameHeight / 2)
    ctx.rotate(layout.angle)
    forEachTile(layout, frameWidth, frameHeight, (cx, cy) => drawStampAt(ctx, layout, cx, cy))
    ctx.restore()
    return base64OfCanvas(canvas)
  }
  const fitted = fittedTextStamp(style, clean, frameWidth, frameHeight)
  return base64OfCanvas(fitted.stamp.canvas)
}

/** 图片水印平铺整帧 PNG（非平铺直接用用户图片本身，不需要这里出图）。 */
export function renderImageTilePng(
  style: WatermarkStyle,
  content: WatermarkContent,
  frameWidth: number,
  frameHeight: number
): string {
  if (content.image === null) throw new Error('水印图片找不到了，请重新选一张。')
  if (frameWidth <= 0 || frameHeight <= 0) throw new Error('画面太大，水印图生成失败。')
  const canvas = canvasOf(frameWidth, frameHeight)
  if (canvas.width * canvas.height > MAX_PIXELS) throw new Error('画面太大，水印图生成失败。')
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('水印图还没准备好，请稍后再试。')
  const layout = buildTileLayout(style, content, frameWidth, frameHeight)
  if (layout.width <= 0 || layout.height <= 0) throw new Error('水印图还没准备好，请稍后再试。')
  ctx.save()
  ctx.translate(frameWidth / 2, frameHeight / 2)
  ctx.rotate(layout.angle)
  forEachTile(layout, frameWidth, frameHeight, (cx, cy) => drawStampAt(ctx, layout, cx, cy))
  ctx.restore()
  return base64OfCanvas(canvas)
}

/** 找出水印锚点（供面板展示用，保证九宫格顺序一致）。 */
export function watermarkAnchorLabel(anchor: WatermarkStyle['anchor']): string {
  return watermarkAnchorOption(anchor).label
}

export const WATERMARK_ANCHOR_GRID = WATERMARK_ANCHORS
