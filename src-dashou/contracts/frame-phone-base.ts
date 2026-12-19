/**
 * 加壳手机壳数据与布局（窗口画壳、core 算屏幕坐标共用；数值移植自飞剪 phone_spec.dart）。
 * 机型尺寸按真机：机身毫米、屏幕分辨率和像素密度；画出来的壳按屏幕原始像素大小，1 毫米 = ppi / 25.4 像素。
 */

export type PhoneCutout = 'pill' | 'punchHole'

export interface PhoneButton {
  right: boolean
  /** 上沿离机身顶部多少毫米 */
  top: number
  /** 按键长度（毫米） */
  length: number
  /** 和边框齐平的按键（相机控制）：只画一道深色嵌入面，不凸出来 */
  flush: boolean
}

export interface PhoneFinish {
  name: string
  /** 0xAARRGGBB */
  metal: number
  highlight: number
  shadow: number
}

export interface PhoneSpec {
  id: string
  brand: string
  label: string
  bodyWidth: number
  bodyHeight: number
  screenPixelWidth: number
  screenPixelHeight: number
  ppi: number
  screenRadius: number
  cutout: PhoneCutout
  cutoutWidth: number
  cutoutHeight: number
  cutoutTop: number
  cutoutLeft: number | null
  buttons: PhoneButton[]
  finishes: PhoneFinish[]
  /** 正面看得到的金属边框宽度（毫米） */
  metal: number
  /** 按键凸出机身多少毫米 */
  buttonDepth: number
  curved: boolean
  antennaLines: boolean
}

export interface PhoneLayout {
  frameWidth: number
  frameHeight: number
  bodyX: number
  bodyY: number
  bodyWidth: number
  bodyHeight: number
  screenX: number
  screenY: number
  screenWidth: number
  screenHeight: number
  screenRadius: number
  metal: number
  pxPerMm: number
  /** 屏幕左右两边（金属 + 黑边）的宽度 */
  border: number
  /** 机身外圈圆角（和屏幕圆角同心） */
  bodyRadius: number
}

export function lumaOf(color: number): number {
  return (
    (0.299 * ((color >> 16) & 0xff) +
      0.587 * ((color >> 8) & 0xff) +
      0.114 * (color & 0xff)) /
    255
  )
}

function mixArgb(a: number, b: number, t: number): number {
  const ch = (shift: number): number =>
    Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t)
  return (0xff000000 | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0
}

export function phoneFinish(name: string, metal: number): PhoneFinish {
  const luma = lumaOf(metal)
  return {
    name,
    metal: metal >>> 0,
    highlight: mixArgb(metal, 0xffffffff, luma < 0.3 ? 0.42 : 0.62),
    shadow: mixArgb(metal, 0xff000000, luma < 0.3 ? 0.55 : 0.45)
  }
}

/** 屏幕开口位置（不带出血）；画面区域另按 PhoneModel 取整并外扩 kScreenBleed 像素。 */
export function phoneLayoutOf(spec: PhoneSpec): PhoneLayout {
  const pxPerMm = spec.ppi / 25.4
  const even = (v: number): number => Math.round(v / 2) * 2
  const bodyW = even(spec.bodyWidth * pxPerMm)
  const bodyH = even(spec.bodyHeight * pxPerMm)
  const minBorder = (spec.metal + 0.35) * pxPerMm
  const screenW = Math.min(Math.max(bodyW - 2 * minBorder, 0), spec.screenPixelWidth)
  const screenH = Math.min(Math.max(bodyH - 2 * minBorder, 0), spec.screenPixelHeight)
  const margin = Math.ceil(spec.buttonDepth * pxPerMm) + 6
  const border = (bodyW - screenW) / 2
  return {
    frameWidth: bodyW + 2 * margin,
    frameHeight: bodyH + 2 * margin,
    bodyX: margin,
    bodyY: margin,
    bodyWidth: bodyW,
    bodyHeight: bodyH,
    screenX: margin + (bodyW - screenW) / 2,
    screenY: margin + (bodyH - screenH) / 2,
    screenWidth: screenW,
    screenHeight: screenH,
    screenRadius: spec.screenRadius,
    metal: spec.metal * pxPerMm,
    pxPerMm,
    border,
    bodyRadius: spec.screenRadius + border
  }
}

export const K_SCREEN_BLEED = 2
