import { loosePinyinOf } from './pinyin-data.ts'

/** 识别结果里的一个词（短词多为单字），带起止时间、后置标点、词后停顿等级。 */
export class AsrWord {
  text: string
  start: number
  end: number
  punct: string
  breakAfter: number

  constructor(
    text: string,
    start: number,
    end: number,
    options: { punct?: string; breakAfter?: number } = {}
  ) {
    this.text = text
    this.start = start
    this.end = end
    this.punct = options.punct ?? ''
    this.breakAfter = options.breakAfter ?? 0
  }

  get isLatin(): boolean {
    return isLatinText(this.text)
  }

  get cjkCount(): number {
    return cjkCountOf(this.text)
  }

  get cjk(): boolean {
    return isCjk(this.text)
  }
}

export function isLatinText(text: string): boolean {
  return /^[A-Za-z0-9.%+\-_]+$/.test(text)
}

export function isCjk(text: string): boolean {
  return /^[\u3400-\u9fff]$/.test(text)
}

export function cjkCountOf(text: string): number {
  let count = 0
  for (const char of text) if (isCjk(char)) count += 1
  return count
}

export function loosePinyin(char: string): string {
  return loosePinyinOf(char)
}

/** 两个汉字读音相同（模糊拼音：平翘舌、前后鼻音、n/l 归并）。 */
export function samePinyin(a: string, b: string): boolean {
  return a !== b && isCjk(a) && isCjk(b) && loosePinyin(a) === loosePinyin(b)
}

/** 英文字母/数字串读音相近程度，用于口播稿对齐时接受写法相近的英文词。 */
export function spellingSimilarity(a: string, b: string): number {
  const left = Array.from(a.toLowerCase())
  const right = Array.from(b.toLowerCase())
  if (left.length === 0 && right.length === 0) return 1
  if (left.length === 0 || right.length === 0) return 0
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i++) {
    const current = new Array<number>(right.length + 1)
    current[0] = i
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost)
    }
    previous = current
  }
  const longest = Math.max(left.length, right.length)
  return 1 - previous[right.length]! / longest
}

/** 整句显示宽度：汉字算 1，数字/英文/空白算 0.5，相邻拉丁词间再留 0.5。 */
export function displayWidth(text: string): number {
  let width = 0
  for (const char of text) {
    if (char.trim() === '') width += 0.5
    else if ((char.codePointAt(0) ?? 0) < 0x2e80) width += 0.5
    else width += 1
  }
  return width
}
