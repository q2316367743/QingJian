import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { ReviewCheck } from '../../contracts/review.ts'
import { CanceledError, canceledError } from '../../lib/util.ts'
import { probeReviewMedia, probeToMedia } from './probe.ts'
import {
  REVIEW_EDGE_SECONDS,
  emptyReviewSignals,
  findReviewWords,
  parseReviewPicture,
  parseReviewSound,
  reviewIssues,
  reviewPictureArgs,
  reviewSoundArgs,
  sortReviewIssues,
  type ReviewMedia,
  type ReviewSignals
} from './rules.ts'
import type { ReviewItem } from './state.ts'

export interface ReviewMeasure {
  sound: ReviewSignals
  head: ReviewSignals
  tail: ReviewSignals
  missed: Set<ReviewCheck>
}

/** 跑三次 FFmpeg：整条的声音、开头和结尾的画面；没跑成的记进 missed，不当成没问题。 */
export async function measureReviewMedia(
  bridge: Pick<FfmpegBridge, 'run'>,
  path: string,
  media: ReviewMedia,
  signal: AbortSignal
): Promise<ReviewMeasure> {
  const missed = new Set<ReviewCheck>()
  const soundJob = async (): Promise<ReviewSignals> => {
    if (!media.hasAudio) return emptyReviewSignals()
    const result = await bridge.run(reviewSoundArgs(path), signal)
    if (result.code === 0 && result.logs.includes('Summary:')) {
      return parseReviewSound(result.logs, { duration: media.duration })
    }
    missed.add('sound')
    return emptyReviewSignals()
  }
  const pictureJob = async (
    from: number,
    check: ReviewCheck
  ): Promise<ReviewSignals> => {
    const result = await bridge.run(reviewPictureArgs(path, { from }), signal)
    const seen = result.code === 0 && !result.logs.includes('nothing was encoded')
    if (!seen) {
      missed.add(check)
      return emptyReviewSignals()
    }
    return from > 0
      ? parseReviewPicture(result.logs, { offset: from, end: media.duration })
      : parseReviewPicture(result.logs, { end: Math.min(REVIEW_EDGE_SECONDS, media.duration) })
  }
  const from = Math.max(0, media.duration - REVIEW_EDGE_SECONDS)
  const [sound, head, tail] = await Promise.all([
    soundJob(),
    media.hasVideo ? pictureJob(0, 'head') : Promise.resolve(emptyReviewSignals()),
    media.hasVideo && from > 0 ? pictureJob(from, 'tail') : Promise.resolve(null)
  ])
  if (signal.aborted) throw canceledError()
  let tailSignals = tail
  if (media.hasVideo && from <= 0) {
    // 短片头尾是同一段，查一次。
    tailSignals = head
    if (missed.has('head')) missed.add('tail')
  }
  return { sound, head, tail: tailSignals ?? emptyReviewSignals(), missed }
}

/** 按当前测量和台词定出问题（点了“不算”或改口播开关后也走这里）。 */
export function refreshReviewItem(
  item: ReviewItem,
  ignored: ReadonlySet<string>,
  wordsOn: boolean
): void {
  const media = item.media
  if (media === null) return
  const hits = wordsOn ? findReviewWords(item.lines, { ignored }) : []
  item.issues = reviewIssues(media, {
    sound: item.sound,
    head: item.head,
    tail: item.tail,
    hits,
    soundChecked: !item.missed.has('sound')
  })
  if (item.after !== null) {
    const rest = item.after.filter((issue) => issue.kind !== 'words')
    const wordIssues = hits.length > 0 ? item.issues.filter((issue) => issue.kind === 'words') : []
    item.after = sortReviewIssues([...rest, ...wordIssues])
  }
}

export const UNREADABLE_MESSAGE = '读不了，可能不是视频或文件坏了'

/** 查一条：探测 → 量声音与画面 → 定问题、准备听口播。 */
export async function checkReviewItem(
  bridge: Pick<FfmpegBridge, 'run'>,
  item: ReviewItem,
  ignored: ReadonlySet<string>,
  wordsOn: boolean,
  signal: AbortSignal
): Promise<void> {
  item.stage = 'checking'
  item.progress = 0
  item.error = ''
  try {
    const probe = await probeReviewMedia(bridge, item.path, signal)
    if (probe === null || probe.duration <= 0 || (!probe.hasVideo && !probe.hasAudio)) {
      throw new Error(UNREADABLE_MESSAGE)
    }
    const media = probeToMedia(probe)
    const measured = await measureReviewMedia(bridge, item.path, media, signal)
    if (signal.aborted) throw canceledError()
    item.probe = probe
    item.media = media
    item.sound = measured.sound
    item.head = measured.head
    item.tail = measured.tail
    item.missed = measured.missed
    refreshReviewItem(item, ignored, wordsOn)
    const silent = measured.sound.loudness === null && !measured.missed.has('sound')
    item.silent = silent
    item.words = wordsOn && media.hasAudio && !silent ? 'pending' : 'none'
    item.stage = item.words === 'pending' ? 'listening' : 'done'
    item.progress = 0
  } catch (error) {
    if (signal.aborted || error instanceof CanceledError) throw canceledError()
    item.stage = 'failed'
    item.error = UNREADABLE_MESSAGE
    item.words = 'none'
  }
}

/** 修好的文件再审一遍（不复听口播：说的话没变，口播说法照原样带过来）。 */
export async function recheckReviewItem(
  bridge: Pick<FfmpegBridge, 'run'>,
  item: ReviewItem,
  out: string,
  signal: AbortSignal
): Promise<void> {
  try {
    const probe = await probeReviewMedia(bridge, out, signal)
    if (probe === null || probe.duration <= 0 || (!probe.hasVideo && !probe.hasAudio)) {
      throw new Error(UNREADABLE_MESSAGE)
    }
    const base = probeToMedia(probe)
    const media: ReviewMedia = { ...base, fps: item.media?.fps ?? base.fps }
    const measured = await measureReviewMedia(bridge, out, media, signal)
    if (signal.aborted) throw canceledError()
    const again = reviewIssues(media, {
      sound: measured.sound,
      head: measured.head,
      tail: measured.tail,
      soundChecked: !measured.missed.has('sound')
    })
    item.afterMissed = measured.missed
    // 画质偏低按原片说：没重编码画面时码率不变，重编码过的不算“平台压过”。
    const carry = item.issues.filter(
      (issue) => issue.kind === 'words' || issue.kind === 'lowQuality'
    )
    item.after = sortReviewIssues([
      ...again.filter((issue) => issue.kind !== 'lowQuality'),
      ...carry
    ])
  } catch (error) {
    if (signal.aborted || error instanceof CanceledError) throw canceledError()
    item.afterMissed = new Set()
    item.after = null
  }
}
