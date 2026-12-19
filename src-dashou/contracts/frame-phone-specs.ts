/**
 * 加壳手机壳机型表（移植自飞剪 phone_spec.dart）：17 款机型的机身尺寸、屏幕分辨率、
 * 挖孔与按键参数。窗口画壳与 core 查表共用，禁止在此改写数值。
 */
import { phoneFinish, type PhoneButton, type PhoneFinish, type PhoneSpec } from './frame-phone-base.ts'

function appleButtons(height: number, cameraControl = true): PhoneButton[] {
  const k = height / 149.6
  const list: PhoneButton[] = [
    { right: false, top: 28.5 * k, length: 7, flush: false },
    { right: false, top: 41 * k, length: 10.5, flush: false },
    { right: false, top: 55 * k, length: 10.5, flush: false },
    { right: true, top: 45 * k, length: 17, flush: false }
  ]
  if (cameraControl) list.push({ right: true, top: 97 * k, length: 18, flush: true })
  return list
}

function androidButtons(height: number, slider = false): PhoneButton[] {
  const list: PhoneButton[] = [
    { right: true, top: height * 0.22, length: height * 0.11, flush: false },
    { right: true, top: height * 0.37, length: height * 0.065, flush: false }
  ]
  if (slider) list.push({ right: false, top: height * 0.2, length: height * 0.06, flush: false })
  return list
}

const BLACK = phoneFinish('黑色', 0xff2e2f33)
const WHITE = phoneFinish('白色', 0xffe4e4e2)

interface IPhoneInput {
  id: string
  label: string
  width: number
  height: number
  screenWidth: number
  screenHeight: number
  radius: number
  finishes: PhoneFinish[]
  cameraControl?: boolean
}

function iphone(input: IPhoneInput): PhoneSpec {
  return {
    id: input.id,
    brand: '苹果',
    label: input.label,
    bodyWidth: input.width,
    bodyHeight: input.height,
    screenPixelWidth: input.screenWidth,
    screenPixelHeight: input.screenHeight,
    ppi: 460,
    screenRadius: input.radius,
    cutout: 'pill',
    cutoutWidth: 378,
    cutoutHeight: 112,
    cutoutTop: 33,
    cutoutLeft: null,
    buttons: appleButtons(input.height, input.cameraControl !== false),
    finishes: input.finishes,
    metal: 0.9,
    buttonDepth: 0.55,
    curved: false,
    antennaLines: true
  }
}

const IPHONE_17_PRO = [
  phoneFinish('宇宙橙色', 0xffd7743c),
  phoneFinish('深蓝色', 0xff2f3c57),
  phoneFinish('银色', 0xffd9dadc)
]

const IPHONE_16_PRO = [
  phoneFinish('沙漠色钛金属', 0xffbfa48f),
  phoneFinish('原色钛金属', 0xffb9b6ae),
  phoneFinish('黑色钛金属', 0xff46474a),
  phoneFinish('白色钛金属', 0xffdcdad5)
]

/** 全部机型，按品牌排好；机身尺寸、分辨率、像素密度取官方规格。 */
export const phoneSpecs: PhoneSpec[] = [
  iphone({
    id: 'iphone17promax',
    label: 'iPhone 17 Pro Max',
    width: 78.0,
    height: 163.4,
    screenWidth: 1320,
    screenHeight: 2868,
    radius: 186,
    finishes: IPHONE_17_PRO
  }),
  iphone({
    id: 'iphone17pro',
    label: 'iPhone 17 Pro',
    width: 71.9,
    height: 150.0,
    screenWidth: 1206,
    screenHeight: 2622,
    radius: 186,
    finishes: IPHONE_17_PRO
  }),
  iphone({
    id: 'iphoneair',
    label: 'iPhone Air',
    width: 74.7,
    height: 156.2,
    screenWidth: 1260,
    screenHeight: 2736,
    radius: 186,
    cameraControl: true,
    finishes: [
      phoneFinish('天蓝色', 0xffc6d7e6),
      phoneFinish('浅金色', 0xffe3cfae),
      phoneFinish('云白色', 0xffe6e6e3),
      phoneFinish('深空黑色', 0xff2b2c2f)
    ]
  }),
  iphone({
    id: 'iphone17',
    label: 'iPhone 17',
    width: 71.5,
    height: 149.6,
    screenWidth: 1206,
    screenHeight: 2622,
    radius: 186,
    finishes: [
      phoneFinish('薰衣草紫色', 0xffc7b8da),
      phoneFinish('鼠尾草绿色', 0xffb7c3a5),
      phoneFinish('青雾蓝色', 0xffa8bdd0),
      phoneFinish('白色', 0xffe6e5e2),
      phoneFinish('黑色', 0xff333437)
    ]
  }),
  iphone({
    id: 'iphone16promax',
    label: 'iPhone 16 Pro Max',
    width: 77.6,
    height: 163.0,
    screenWidth: 1320,
    screenHeight: 2868,
    radius: 186,
    finishes: IPHONE_16_PRO
  }),
  iphone({
    id: 'iphone16pro',
    label: 'iPhone 16 Pro',
    width: 71.5,
    height: 149.6,
    screenWidth: 1206,
    screenHeight: 2622,
    radius: 186,
    finishes: IPHONE_16_PRO
  }),
  iphone({
    id: 'iphone16',
    label: 'iPhone 16',
    width: 71.6,
    height: 147.6,
    screenWidth: 1179,
    screenHeight: 2556,
    radius: 165,
    finishes: [
      phoneFinish('群青色', 0xff6577c6),
      phoneFinish('深青色', 0xff7da7a4),
      phoneFinish('粉色', 0xffe8b6ca),
      phoneFinish('白色', 0xffe6e5e2),
      phoneFinish('黑色', 0xff333437)
    ]
  }),
  iphone({
    id: 'iphone15pro',
    label: 'iPhone 15 Pro',
    width: 70.6,
    height: 146.6,
    screenWidth: 1179,
    screenHeight: 2556,
    radius: 165,
    cameraControl: false,
    finishes: [
      phoneFinish('原色钛金属', 0xffb9b6ae),
      phoneFinish('蓝色钛金属', 0xff4b5563),
      phoneFinish('白色钛金属', 0xffdcdad5),
      phoneFinish('黑色钛金属', 0xff46474a)
    ]
  }),
  iphone({
    id: 'iphone15',
    label: 'iPhone 15',
    width: 71.6,
    height: 147.6,
    screenWidth: 1179,
    screenHeight: 2556,
    radius: 165,
    cameraControl: false,
    finishes: [
      phoneFinish('粉色', 0xffefd2d6),
      phoneFinish('黄色', 0xffece5bf),
      phoneFinish('绿色', 0xffcedbca),
      phoneFinish('蓝色', 0xffcdd7e0),
      phoneFinish('黑色', 0xff3a3c3e)
    ]
  }),
  {
    id: 'xiaomi17',
    brand: '小米',
    label: '小米 17',
    bodyWidth: 71.8,
    bodyHeight: 151.1,
    screenPixelWidth: 1220,
    screenPixelHeight: 2656,
    ppi: 460,
    screenRadius: 160,
    metal: 1.0,
    cutout: 'punchHole',
    cutoutWidth: 48,
    cutoutHeight: 48,
    cutoutTop: 40,
    cutoutLeft: null,
    buttons: androidButtons(151.1),
    finishes: [BLACK, WHITE, phoneFinish('冰川蓝', 0xffb9cedf)],
    buttonDepth: 0.55,
    curved: false,
    antennaLines: false
  },
  {
    id: 'xiaomi15',
    brand: '小米',
    label: '小米 15',
    bodyWidth: 71.2,
    bodyHeight: 152.3,
    screenPixelWidth: 1200,
    screenPixelHeight: 2670,
    ppi: 460,
    screenRadius: 150,
    metal: 1.0,
    cutout: 'punchHole',
    cutoutWidth: 50,
    cutoutHeight: 50,
    cutoutTop: 40,
    cutoutLeft: null,
    buttons: androidButtons(152.3),
    finishes: [BLACK, WHITE, phoneFinish('浅绿色', 0xffb9cdbf)],
    buttonDepth: 0.55,
    curved: false,
    antennaLines: false
  },
  {
    id: 'mate70pro',
    brand: '华为',
    label: '华为 Mate 70 Pro',
    bodyWidth: 75.3,
    bodyHeight: 164.6,
    screenPixelWidth: 1316,
    screenPixelHeight: 2832,
    ppi: 453,
    screenRadius: 150,
    metal: 0.75,
    curved: true,
    cutout: 'pill',
    cutoutWidth: 250,
    cutoutHeight: 78,
    cutoutTop: 30,
    cutoutLeft: null,
    buttons: androidButtons(164.6),
    finishes: [
      phoneFinish('曜石黑', 0xff2a2b2e),
      phoneFinish('雪域白', 0xffe6e6e3),
      phoneFinish('云杉绿', 0xff425e50),
      phoneFinish('风信紫', 0xffb8a8cc)
    ],
    buttonDepth: 0.55,
    antennaLines: false
  },
  {
    id: 'pura80pro',
    brand: '华为',
    label: '华为 Pura 80 Pro',
    bodyWidth: 76.1,
    bodyHeight: 163.0,
    screenPixelWidth: 1276,
    screenPixelHeight: 2848,
    ppi: 460,
    screenRadius: 150,
    metal: 0.8,
    curved: true,
    cutout: 'punchHole',
    cutoutWidth: 46,
    cutoutHeight: 46,
    cutoutTop: 40,
    cutoutLeft: null,
    buttons: androidButtons(163.0),
    finishes: [phoneFinish('曜石黑', 0xff2a2b2e), phoneFinish('雪域白', 0xffe6e6e3), phoneFinish('金砂', 0xffd9c59f)],
    buttonDepth: 0.55,
    antennaLines: false
  },
  {
    id: 'vivox300pro',
    brand: 'vivo',
    label: 'vivo X300 Pro',
    bodyWidth: 75.5,
    bodyHeight: 161.2,
    screenPixelWidth: 1260,
    screenPixelHeight: 2800,
    ppi: 452,
    screenRadius: 150,
    metal: 1.0,
    cutout: 'punchHole',
    cutoutWidth: 46,
    cutoutHeight: 46,
    cutoutTop: 38,
    cutoutLeft: null,
    buttons: androidButtons(161.2),
    finishes: [BLACK, WHITE, phoneFinish('沙丘', 0xffcdbfa6)],
    buttonDepth: 0.55,
    curved: false,
    antennaLines: false
  },
  {
    id: 'findx9pro',
    brand: 'OPPO',
    label: 'OPPO Find X9 Pro',
    bodyWidth: 76.46,
    bodyHeight: 161.26,
    screenPixelWidth: 1272,
    screenPixelHeight: 2772,
    ppi: 450,
    screenRadius: 150,
    metal: 1.0,
    cutout: 'punchHole',
    cutoutWidth: 46,
    cutoutHeight: 46,
    cutoutTop: 40,
    cutoutLeft: null,
    buttons: androidButtons(161.26),
    finishes: [BLACK, WHITE, phoneFinish('霜雾灰', 0xffa9abae)],
    buttonDepth: 0.55,
    curved: false,
    antennaLines: false
  },
  {
    id: 'magic7pro',
    brand: '荣耀',
    label: '荣耀 Magic7 Pro',
    bodyWidth: 77.1,
    bodyHeight: 162.7,
    screenPixelWidth: 1280,
    screenPixelHeight: 2800,
    ppi: 453,
    screenRadius: 150,
    metal: 0.75,
    curved: true,
    cutout: 'pill',
    cutoutWidth: 250,
    cutoutHeight: 76,
    cutoutTop: 30,
    cutoutLeft: null,
    buttons: androidButtons(162.7),
    finishes: [BLACK, WHITE, phoneFinish('月影灰', 0xff8e9094)],
    buttonDepth: 0.55,
    antennaLines: false
  },
  {
    id: 'oneplus13',
    brand: '一加',
    label: '一加 13',
    bodyWidth: 76.5,
    bodyHeight: 162.9,
    screenPixelWidth: 1440,
    screenPixelHeight: 3168,
    ppi: 510,
    screenRadius: 180,
    metal: 1.0,
    cutout: 'punchHole',
    cutoutWidth: 52,
    cutoutHeight: 52,
    cutoutTop: 44,
    cutoutLeft: 110,
    buttons: androidButtons(162.9, true),
    finishes: [BLACK, WHITE, phoneFinish('蓝调时刻', 0xff2a3d5e)],
    buttonDepth: 0.55,
    curved: false,
    antennaLines: false
  }
]

/** 按 id 找机型，找不到（旧设置、删掉的机型）返回 null。 */
export function phoneSpecById(id: string | null | undefined): PhoneSpec | null {
  if (typeof id !== 'string') return null
  return phoneSpecs.find((spec) => spec.id === id) ?? null
}

/** 品牌按清单里第一次出现的顺序。 */
export const phoneBrands: string[] = phoneSpecs
  .map((spec) => spec.brand)
  .filter((brand, index, list) => list.indexOf(brand) === index)
