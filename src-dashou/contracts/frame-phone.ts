/**
 * 加壳手机壳契约汇总：机型/配色/布局/绘制模型与缓存 key 解析（数值移植自飞剪 phone_spec.dart）。
 * 窗口画壳、core 算屏幕坐标与校验壳图共用；对外仍从本文件导入。
 */
import {
  K_SCREEN_BLEED,
  phoneLayoutOf,
  type PhoneFinish,
  type PhoneLayout,
  type PhoneSpec
} from './frame-phone-base.ts'
import { phoneSpecById, phoneSpecs } from './frame-phone-specs.ts'

export * from './frame-phone-base.ts'
export * from './frame-phone-specs.ts'

export class PhoneModel {
  readonly spec: PhoneSpec
  readonly finish: PhoneFinish
  /** 横放：竖着的壳逆时针转 90°，摄像头在左边 */
  readonly landscape: boolean

  constructor(spec: PhoneSpec, finish?: PhoneFinish | null, landscape = false) {
    this.spec = spec
    this.finish =
      finish != null
        ? spec.finishes.find((item) => item.name === finish.name && item.metal === finish.metal) ??
          spec.finishes[0]!
        : spec.finishes[0]!
    this.landscape = landscape
  }

  /** 默认的壳：清单里第一个机型的第一种配色。 */
  static standard(): PhoneModel {
    return new PhoneModel(phoneSpecs[0]!)
  }

  /** 从设置里读回来（机型id/配色名），找不到就用默认。 */
  static parse(saved: unknown): PhoneModel {
    const text = typeof saved === 'string' ? saved : ''
    const parts = text.split('/')
    const spec = phoneSpecById(parts[0] ?? '')
    if (spec === null) return PhoneModel.standard()
    const name = parts.length > 1 ? parts[1] : undefined
    return new PhoneModel(
      spec,
      spec.finishes.find((item) => item.name === name) ?? null
    )
  }

  /** 按素材显示尺寸选方向：横的用横放手机，竖的、正方形、读不出尺寸用竖放。 */
  orientedFor(width?: number | null, height?: number | null): PhoneModel {
    const wide = width != null && height != null && width > height
    return wide === this.landscape ? this : new PhoneModel(this.spec, this.finish, wide)
  }

  /** 存设置用（只记机型和配色，方向每个素材自己定） */
  get key(): string {
    return `${this.spec.id}/${this.finish.name}`
  }

  get label(): string {
    return this.spec.label
  }

  /** 壳图缓存 key：`机型_配色序号[_横]` */
  get frameKey(): string {
    const index = Math.max(0, this.spec.finishes.indexOf(this.finish))
    return `${this.spec.id}_${index}${this.landscape ? '_横' : ''}`
  }

  private get layout(): PhoneLayout {
    return phoneLayoutOf(this.spec)
  }

  private get portraitFrameWidth(): number {
    return this.layout.frameWidth
  }

  private get portraitFrameHeight(): number {
    return this.layout.frameHeight
  }

  private get portraitScreenX(): number {
    return Math.floor(this.layout.screenX) - K_SCREEN_BLEED
  }

  private get portraitScreenY(): number {
    return Math.floor(this.layout.screenY) - K_SCREEN_BLEED
  }

  private get portraitScreenWidth(): number {
    return Math.ceil(this.layout.screenX + this.layout.screenWidth) + K_SCREEN_BLEED - this.portraitScreenX
  }

  private get portraitScreenHeight(): number {
    return Math.ceil(this.layout.screenY + this.layout.screenHeight) + K_SCREEN_BLEED - this.portraitScreenY
  }

  /** 横放：竖放图上的点 (x, y) 转到 (y, 竖放宽 - x)。 */
  get frameWidth(): number {
    return this.landscape ? this.portraitFrameHeight : this.portraitFrameWidth
  }

  get frameHeight(): number {
    return this.landscape ? this.portraitFrameWidth : this.portraitFrameHeight
  }

  get screenX(): number {
    return this.landscape ? this.portraitScreenY : this.portraitScreenX
  }

  get screenY(): number {
    return this.landscape ? this.portraitFrameWidth - this.portraitScreenX - this.portraitScreenWidth : this.portraitScreenY
  }

  get screenWidth(): number {
    return this.landscape ? this.portraitScreenHeight : this.portraitScreenWidth
  }

  get screenHeight(): number {
    return this.landscape ? this.portraitScreenWidth : this.portraitScreenHeight
  }

  get cornerRadius(): number {
    return Math.round(this.layout.screenRadius) + K_SCREEN_BLEED
  }

  sameAs(other: PhoneModel | null): boolean {
    return other !== null && other.key === this.key && other.landscape === this.landscape
  }
}

/** 校验壳图缓存 key 是不是清单里的机型 + 有效配色序号；返回对应模型（含方向）。 */
export function phoneModelByFrameKey(key: unknown): PhoneModel | null {
  if (typeof key !== 'string') return null
  const matched = /^([a-z0-9]+)_(\d+)(_横)?$/.exec(key)
  if (matched === null) return null
  const spec = phoneSpecById(matched[1] ?? '')
  if (spec === null) return null
  const index = Number(matched[2])
  if (!Number.isInteger(index) || index < 0 || index >= spec.finishes.length) return null
  return new PhoneModel(spec, spec.finishes[index], matched[3] === '_横')
}

/** ARGB 整数转成 CSS 颜色；alpha 是额外透明度（0..1）。 */
export function argbToCss(color: number, alpha = 1): string {
  const a = (((color >>> 24) & 0xff) / 255) * alpha
  const r = (color >>> 16) & 0xff
  const g = (color >>> 8) & 0xff
  const b = color & 0xff
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a)).toFixed(4)})`
}
