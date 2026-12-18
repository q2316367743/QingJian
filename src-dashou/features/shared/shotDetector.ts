import type { ShotSensitivity } from '../../contracts/split.ts'

/**
 * 镜头检测（从飞剪 shot_detect.dart 忠实移植）：
 * 在 FFmpeg 解出的小图（长边 64）上逐帧计算 HSV 内容变化、颜色直方图与 16×9 缩略图，
 * 再判断硬切（自适应阈值 / 直方图）、过滤闪光、识别叠化并去掉过近的切点。
 * 放在共享层供分割与后续混剪复用，分割的 shot.ts 仅做重导出。
 */

export interface ShotSensitivityConfig {
  adaptiveThreshold: number
  minContent: number
  histogramCut: number
  gradualHistogram: number
}

export const SHOT_SENSITIVITY_CONFIG: Record<ShotSensitivity, ShotSensitivityConfig> = {
  low: { adaptiveThreshold: 4.0, minContent: 20, histogramCut: 0.55, gradualHistogram: 0.40 },
  medium: { adaptiveThreshold: 3.0, minContent: 15, histogramCut: 0.45, gradualHistogram: 0.32 },
  high: { adaptiveThreshold: 2.2, minContent: 10, histogramCut: 0.35, gradualHistogram: 0.25 }
}

/** 检测用小图尺寸：长边 64，短边按比例取偶数（至少 16）。 */
export function shotFrameSize(width: number, height: number): [number, number] {
  if (width <= 0 || height <= 0) return [64, 36]
  const even = (value: number): number => Math.max(16, Math.round(value / 2) * 2)
  return width >= height ? [64, even((64 * height) / width)] : [even((64 * width) / height), 64]
}

function parseRatePart(text: string | undefined): number | null {
  if (text === undefined) return null
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

/** 检测用帧率：源帧率不超过 30 时照用，否则按整数倍抽帧到 30 以下；读不到时用 30。 */
export function shotDetectFps(rFrameRate: string | null | undefined): number {
  const parts = (rFrameRate ?? '').split('/')
  const numerator = parseRatePart(parts[0]) ?? 0
  const denominator = parts.length > 1 ? parseRatePart(parts[1]) ?? 1 : 1
  const rate = denominator === 0 ? 0 : numerator / denominator
  if (rate <= 0 || rate > 120) return 30
  if (rate <= 30.5) return rate
  return rate / Math.ceil(rate / 30)
}

const HUE_BINS = 12
const SAT_BINS = 8
const VAL_BINS = 16
const HIST_LENGTH = HUE_BINS + 1 + SAT_BINS + VAL_BINS
const THUMB_W = 16
const THUMB_H = 9

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export interface ShotDetectorOptions {
  width: number
  height: number
  fps: number
  sensitivity?: ShotSensitivity
}

export class ShotDetector {
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly sensitivity: ShotSensitivityConfig

  private readonly pixels: number
  private h: Uint8Array
  private s: Uint8Array
  private v: Uint8Array
  private ph: Uint8Array
  private ps: Uint8Array
  private pv: Uint8Array
  private readonly content: number[] = []
  private readonly hists: Float32Array[] = []
  private readonly thumbs: Uint8Array[] = []

  constructor(options: ShotDetectorOptions) {
    this.width = options.width
    this.height = options.height
    this.fps = options.fps
    this.sensitivity = SHOT_SENSITIVITY_CONFIG[options.sensitivity ?? 'medium']
    this.pixels = options.width * options.height
    const size = this.pixels
    this.h = new Uint8Array(size)
    this.s = new Uint8Array(size)
    this.v = new Uint8Array(size)
    this.ph = new Uint8Array(size)
    this.ps = new Uint8Array(size)
    this.pv = new Uint8Array(size)
  }

  get frameCount(): number {
    return this.content.length
  }

  /** 每一帧的内容变化值（第一帧为 0），调试与测试用。 */
  get contentValues(): number[] {
    return [...this.content]
  }

  /** 加入一帧 RGB24（长度 width×height×3）。 */
  addFrame(rgb: Uint8Array): void {
    if (rgb.length < this.pixels * 3) throw new Error('画面帧大小不正确。')
    const hist = new Float32Array(HIST_LENGTH)
    const thumbSum = new Int32Array(THUMB_W * THUMB_H * 3)
    const thumbCount = new Int32Array(THUMB_W * THUMB_H)
    for (let i = 0, j = 0; i < this.pixels; i += 1, j += 3) {
      const r = rgb[j]!
      const g = rgb[j + 1]!
      const b = rgb[j + 2]!
      const mx = Math.max(r, g, b)
      const mn = Math.min(r, g, b)
      const d = mx - mn
      // OpenCV 的 HSV：H 0~179，S、V 0~255。
      let hue = 0
      if (d > 0) {
        if (mx === r) hue = (60 * (g - b)) / d
        else if (mx === g) hue = 120 + (60 * (b - r)) / d
        else hue = 240 + (60 * (r - g)) / d
        if (hue < 0) hue += 360
      }
      const h = clampInt(Math.round(hue / 2), 0, 179)
      const s = mx === 0 ? 0 : Math.round((255 * d) / mx)
      this.h[i] = h
      this.s[i] = s
      this.v[i] = mx
      if (s > 40 && mx > 30) {
        hist[clampInt(Math.floor((h * HUE_BINS) / 180), 0, HUE_BINS - 1)]! += 1
      } else {
        hist[HUE_BINS]! += 1
      }
      hist[HUE_BINS + 1 + ((s * SAT_BINS) >> 8)]! += 1
      hist[HUE_BINS + 1 + SAT_BINS + ((mx * VAL_BINS) >> 8)]! += 1
      const row = Math.floor(i / this.width)
      const col = i % this.width
      const cell =
        Math.floor((row * THUMB_H) / this.height) * THUMB_W +
        Math.floor((col * THUMB_W) / this.width)
      thumbSum[cell * 3]! += r
      thumbSum[cell * 3 + 1]! += g
      thumbSum[cell * 3 + 2]! += b
      thumbCount[cell]! += 1
    }
    for (let k = 0; k < HIST_LENGTH; k += 1) hist[k]! /= this.pixels
    const thumb = new Uint8Array(THUMB_W * THUMB_H * 3)
    for (let k = 0; k < thumb.length; k += 1) {
      const count = thumbCount[Math.floor(k / 3)]!
      thumb[k] = count === 0 ? 0 : Math.floor(thumbSum[k]! / count)
    }

    if (this.content.length === 0) {
      this.content.push(0)
    } else {
      let dh = 0
      let ds = 0
      let dv = 0
      for (let i = 0; i < this.pixels; i += 1) {
        dh += Math.abs(this.h[i]! - this.ph[i]!)
        ds += Math.abs(this.s[i]! - this.ps[i]!)
        dv += Math.abs(this.v[i]! - this.pv[i]!)
      }
      this.content.push((dh + ds + dv) / (3 * this.pixels))
    }
    this.hists.push(hist)
    this.thumbs.push(thumb)
    const th = this.h
    const ts = this.s
    const tv = this.v
    this.h = this.ph
    this.s = this.ps
    this.v = this.pv
    this.ph = th
    this.ps = ts
    this.pv = tv
  }

  /** 两帧颜色分布的距离（0~1）：色相、饱和度、亮度三组直方图各自的 L1/2 再平均。 */
  histogramDistance(a: number, b: number): number {
    const x = this.hists[a]
    const y = this.hists[b]
    if (x === undefined || y === undefined) return 0
    const part = (from: number, to: number): number => {
      let sum = 0
      for (let k = from; k < to; k += 1) sum += Math.abs(x[k]! - y[k]!)
      return sum / 2
    }
    return (
      (part(0, HUE_BINS + 1) +
        part(HUE_BINS + 1, HUE_BINS + 1 + SAT_BINS) +
        part(HUE_BINS + 1 + SAT_BINS, HIST_LENGTH)) /
      3
    )
  }

  /** 两帧 16×9 彩色缩略图的平均绝对差（RGB 各通道，0~255）。 */
  thumbDistance(a: number, b: number): number {
    const x = this.thumbs[a]
    const y = this.thumbs[b]
    if (x === undefined || y === undefined) return 0
    let sum = 0
    for (let k = 0; k < x.length; k += 1) sum += Math.abs(x[k]! - y[k]!)
    return sum / x.length
  }

  private similar(a: number, b: number): boolean {
    return this.thumbDistance(a, b) < 12 && this.histogramDistance(a, b) < 0.2
  }

  /** 输入结束，返回切点时间（秒，升序）。 */
  finish(): number[] {
    const n = this.content.length
    if (n < 3) return []
    const cfg = this.sensitivity
    const windowSize = 2

    // 1. 硬切：内容变化明显高于前后各 2 帧均值，或相邻直方图距离达到阈值。
    const hard: number[] = []
    for (let i = 1; i < n; i += 1) {
      const c = this.content[i]!
      if (c < cfg.minContent) continue
      let sum = 0
      let count = 0
      for (let k = Math.max(1, i - windowSize); k <= Math.min(n - 1, i + windowSize); k += 1) {
        if (k === i) continue
        sum += this.content[k]!
        count += 1
      }
      const avg = count === 0 ? 0 : sum / count
      const ratio = avg < 0.5 ? Infinity : c / avg
      if (ratio >= cfg.adaptiveThreshold || this.histogramDistance(i - 1, i) >= cfg.histogramCut) {
        hard.push(i)
      }
    }

    // 2. 闪光过滤：切点前后 8 帧内画面又回到原样，说明只是一闪而过。
    const flashSpan = 8
    const isFlash = (i: number): boolean => {
      for (let a = i - 1; a >= Math.max(0, i - flashSpan); a -= 1) {
        for (let b = i + 1; b <= Math.min(n - 1, a + flashSpan + 2); b += 1) {
          if (b - a >= 3 && this.similar(a, b)) return true
        }
      }
      return false
    }
    const cuts = hard.filter((i) => !isFlash(i))

    // 3. 叠化：隔 0.5 秒前后差别大、两边各自稳定，取差别最大处（并列最大时取中间）。
    const k = Math.max(5, Math.round(this.fps * 0.5))
    const across = new Float64Array(n)
    for (let i = k; i < n - k; i += 1) across[i] = this.thumbDistance(i - k, i + k)
    const qualified: number[] = []
    for (let i = 2 * k; i < n - 2 * k; i += 1) {
      if (cuts.some((cut) => Math.abs(cut - i) <= 2 * k)) continue
      const d = across[i]!
      if (d < 20 || this.histogramDistance(i - k, i + k) < cfg.gradualHistogram) continue
      if (
        this.thumbDistance(i - 2 * k, i - k) > d * 0.35 ||
        this.thumbDistance(i + k, i + 2 * k) > d * 0.35
      ) {
        continue
      }
      let peak = true
      for (let j = Math.max(k, i - k); j <= Math.min(n - k - 1, i + k) && peak; j += 1) {
        if (across[j]! > d + 1e-9) peak = false
      }
      if (peak) qualified.push(i)
    }
    const gradual: number[] = []
    for (let g = 0; g < qualified.length; ) {
      let end = g
      while (end + 1 < qualified.length && qualified[end + 1]! - qualified[end]! <= 1) end += 1
      const mid = qualified[Math.floor((g + end + 1) / 2)]!
      if (gradual.length === 0 || mid - gradual[gradual.length - 1]! > 2 * k) gradual.push(mid)
      g = end + 1
    }

    // 4. 合并，去掉距上一刀不足 0.5 秒的切点。
    const all = [...cuts, ...gradual].sort((a, b) => a - b)
    const minGap = Math.max(1, Math.round(this.fps * 0.5))
    const kept: number[] = []
    for (const i of all) {
      if (kept.length === 0 ? i >= minGap : i - kept[kept.length - 1]! >= minGap) kept.push(i)
    }
    return kept.map((i) => i / this.fps)
  }
}
