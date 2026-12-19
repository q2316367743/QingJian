import { basename, extname, join, resolve } from 'node:path'

/** 成品叫 `名字_审过.mp4`。 */
export const REVIEW_OUTPUT_SUFFIX = '审过'

/** 修好的文件存成什么格式：MP4、MOV、M4V 照旧，别的（MKV、AVI、WebM…）换成 MP4。 */
export function reviewOutputExtension(input: string): string {
  const ext = extname(input).toLowerCase()
  return ext === '.mp4' || ext === '.mov' || ext === '.m4v' ? ext : '.mp4'
}

export type ReviewTaken = (candidate: string) => boolean

/** 成品路径：`名字_审过.mp4`，重名时 `名字_审过_1.mp4`。 */
export function reviewOutputPath(input: string, folder: string, taken: ReviewTaken): string {
  const ext = reviewOutputExtension(input)
  const base = `${basename(input, extname(input))}_${REVIEW_OUTPUT_SUFFIX}`
  let candidate = join(folder, `${base}${ext}`)
  let index = 1
  const inputResolved = resolve(input)
  while (taken(candidate) || resolve(candidate) === inputResolved) {
    candidate = join(folder, `${base}_${index}${ext}`)
    index += 1
    if (index > 10_000) {
      throw new Error('同一目录下同名文件太多，无法保存结果。')
    }
  }
  return candidate
}

const OUTPUT_STEM = /_审过(_\d+)?$/

/** 是不是审片修好的成品（再拖进来时跳过，避免把上次的成品再审一遍）。 */
export function isReviewOutput(path: string): boolean {
  return OUTPUT_STEM.test(basename(path, extname(path)))
}
