import type {
  ReviewIssue,
  ReviewKind,
  ReviewLevel,
  ReviewMediaView,
  ReviewSpan,
  ReviewWordHit
} from '../../contracts/review.ts'
import { hdrTransferOf } from './hdr.ts'
import {
  REVIEW_EARLY_PAUSE,
  REVIEW_EARLY_WINDOW,
  REVIEW_LOUD,
  REVIEW_LOUDNESS,
  REVIEW_PAD,
  REVIEW_PEAK_RISK,
  REVIEW_QUIET,
  REVIEW_UNEVEN,
  emptyReviewSignals,
  type ReviewMedia,
  type ReviewSignals
} from './rules-signals.ts'
export { ReviewFix } from './rules-fix.ts'

const LEVEL_ORDER: Record<ReviewLevel, number> = { fix: 0, look: 1, info: 2 }

export function sortReviewIssues(issues: readonly ReviewIssue[]): ReviewIssue[] {
  return [...issues].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
}

function secs(value: number): string {
  return value < 10 ? value.toFixed(1) : Math.round(value).toString()
}

interface IssueExtra {
  detail?: string
  action?: string | null
  cut?: ReviewSpan | null
  hits?: ReviewWordHit[]
  gain?: number | null
}

function makeIssue(
  kind: ReviewKind,
  level: ReviewLevel,
  title: string,
  extra: IssueExtra = {}
): ReviewIssue {
  return {
    kind,
    level,
    title,
    detail: extra.detail ?? '',
    action: extra.action ?? null,
    cut: extra.cut ?? null,
    hits: extra.hits ?? [],
    gain: extra.gain ?? null
  }
}

export interface ReviewIssueOptions {
  sound?: ReviewSignals
  head?: ReviewSignals
  tail?: ReviewSignals
  hits?: readonly ReviewWordHit[]
  soundChecked?: boolean
}

/** 定出问题；返回顺序：能修的、要你看的、知道就行的。 */
export function reviewIssues(m: ReviewMedia, options: ReviewIssueOptions = {}): ReviewIssue[] {
  const sound = options.sound ?? emptyReviewSignals()
  const head = options.head ?? emptyReviewSignals()
  const tail = options.tail ?? emptyReviewSignals()
  const hits = options.hits ?? []
  const soundChecked = options.soundChecked ?? true
  const out: ReviewIssue[] = []
  const d = m.duration

  // 声音。
  const lufs = sound.loudness
  if (m.hasAudio && !soundChecked) {
    // 不知道有没有问题，由调用的地方说“声音没查成”。
  } else if (!m.hasAudio || lufs === null) {
    out.push(
      makeIssue('noSound', 'look', '没有声音', {
        detail: m.hasAudio ? '整条都没声音，看看是不是忘了开麦' : '文件里没有声音，看看是不是导出时漏了'
      })
    )
  } else {
    const peakRisk = (sound.truePeak ?? -99) > REVIEW_PEAK_RISK
    if ((sound.range ?? 0) > REVIEW_UNEVEN) {
      out.push(
        makeIssue('uneven', 'fix', '声音忽大忽小', {
          detail: '有的地方听不清、有的地方震耳朵',
          action: '拉平到正常音量'
        })
      )
    } else if (lufs > REVIEW_LOUD) {
      out.push(
        makeIssue('loud', 'fix', '声音太响', {
          detail: '发出去会被平台整体压小，听着发挤',
          action: '调到正常音量',
          gain: REVIEW_LOUDNESS - lufs
        })
      )
    } else if (lufs < REVIEW_QUIET) {
      out.push(
        makeIssue('quiet', 'fix', '声音偏小', {
          detail: '比大多数视频小一截，刷到时听不清',
          action: '调到正常音量',
          gain: REVIEW_LOUDNESS - lufs
        })
      )
    } else if (peakRisk) {
      out.push(
        makeIssue('peak', 'fix', '有爆音风险', {
          detail: '声音最响的地方顶到头了，发到平台后可能破音',
          action: '压住最响的地方，别的不动'
        })
      )
    }
  }

  // 开头：没声音、黑屏、定住，从 0 秒连着的才算；剪到三者里最晚结束的那个。
  const fromZero = (spans: readonly ReviewSpan[], min: number): ReviewSpan | null => {
    for (const span of spans) {
      if (span[0] <= 0.1 && span[1] - span[0] >= min && span[1] < d - 1) return span
    }
    return null
  }
  const headSilence = m.hasAudio && lufs !== null ? fromZero(sound.silences, 0.8) : null
  const headBlack = m.hasVideo ? fromZero(head.blacks, 0.2) : null
  const headFreeze = m.hasVideo ? fromZero(head.freezes, 1.0) : null
  if (headBlack !== null) {
    out.push(
      makeIssue('headBlack', 'fix', `开头 ${secs(headBlack[1])} 秒黑屏`, {
        detail: '刷到时先看见一片黑，容易被划走',
        action: '剪掉',
        cut: [0, headBlack[1]]
      })
    )
  } else if (headFreeze !== null) {
    out.push(
      makeIssue('headFreeze', 'fix', `开头 ${secs(headFreeze[1])} 秒画面不动`, {
        detail: '像是卡住了，容易被划走',
        action: '剪掉',
        cut: [0, Math.max(0, headFreeze[1] - 0.05)]
      })
    )
  }
  if (headSilence !== null) {
    const picture = headBlack?.[1] ?? headFreeze?.[1] ?? 0
    // 黑屏、定格已经把这段剪了的不再单独报。
    if (headSilence[1] - REVIEW_PAD > picture + 0.3) {
      out.push(
        makeIssue('headSilence', 'fix', `开头 ${secs(headSilence[1])} 秒没声音`, {
          detail: '前几秒最容易被划走，开口越早越好',
          action: '剪掉，留一点点气口',
          cut: [0, headSilence[1] - REVIEW_PAD]
        })
      )
    }
  }

  // 开头几秒里的长停顿（不贴着 0 秒的）：剪掉中间，两边各留一点。
  if (m.hasAudio && lufs !== null) {
    for (const pause of sound.silences) {
      if (pause[0] > 0.1 && pause[0] < REVIEW_EARLY_WINDOW && pause[1] - pause[0] >= REVIEW_EARLY_PAUSE && pause[1] < d - 1) {
        out.push(
          makeIssue('earlyPause', 'fix', '开头停顿太长', {
            detail: `第 ${secs(pause[0])}～${secs(pause[1])} 秒有 ${secs(pause[1] - pause[0])} 秒没声音，前几秒最容易被划走`,
            action: '剪掉停顿',
            cut: [pause[0] + REVIEW_PAD, pause[1] - REVIEW_PAD]
          })
        )
        break
      }
    }
  }

  // 结尾：黑屏、定住到最后的才算（只是没声音不算）。
  const toEnd = (spans: readonly ReviewSpan[], min: number): ReviewSpan | null => {
    let found: ReviewSpan | null = null
    for (const span of spans) {
      if (span[1] >= d - 0.15 && span[1] - span[0] >= min && span[0] > 1) found = span
    }
    return found
  }
  const tailBlack = m.hasVideo ? toEnd(tail.blacks, 0.2) : null
  const tailFreeze = m.hasVideo ? toEnd(tail.freezes, 1.5) : null
  if (tailBlack !== null) {
    out.push(
      makeIssue('tailBlack', 'fix', `结尾 ${secs(d - tailBlack[0])} 秒黑屏`, {
        detail: '看完最后一眼是黑的，也会拉低完播',
        action: '剪掉',
        cut: [tailBlack[0], d]
      })
    )
  } else if (tailFreeze !== null) {
    // 定住的那段里还在说话就不剪（例如最后一张图上说结束语）。
    const quiet = sound.silences.some((span) => span[0] <= tailFreeze[0] + 0.3 && span[1] >= d - 0.15)
    if (quiet || !m.hasAudio) {
      out.push(
        makeIssue('tailFreeze', 'fix', `结尾 ${secs(d - tailFreeze[0])} 秒画面不动、没声音`, {
          detail: '像是卡住了，看的人会直接划走',
          action: '剪掉',
          cut: [tailFreeze[0] + 0.05, d]
        })
      )
    }
  }

  // 文件里的信息。
  const tags = m.tags ?? {}
  const platform = reviewPlatformMark(tags)
  if (platform !== null) {
    out.push(
      makeIssue('platformMark', 'fix', `带着${platform}的视频编号`, {
        detail: `从${platform}下载的文件都有，重发可能被认成搬运`,
        action: '清掉'
      })
    )
  }
  if (reviewHasLocation(tags)) {
    out.push(
      makeIssue('location', 'fix', '带着拍摄地点', {
        detail: '文件里记着在哪儿拍的，别人下载就能看到',
        action: '清掉'
      })
    )
  }

  // 画面。
  if (m.hasVideo) {
    if (hdrTransferOf(m.colorTransfer) !== null) {
      out.push(
        makeIssue('hdr', 'fix', 'HDR 视频', {
          detail: '手机默认拍的 HDR，发到平台常常发灰、发白',
          action: '转成普通画面'
        })
      )
    }
    const quality = reviewLowQuality(m)
    if (quality !== null) {
      out.push(makeIssue('lowQuality', 'look', '画质偏低', { detail: quality }))
    }
    const fps = m.fps
    if (fps !== null && fps !== undefined && fps > 1 && fps < 23) {
      out.push(
        makeIssue('lowFps', 'look', '画面太卡', {
          detail: '画面动起来一顿一顿的，看着不连贯'
        })
      )
    }
    if ((m.width ?? 0) >= (m.height ?? 0) && (m.width ?? 0) > 0) {
      out.push(
        makeIssue('landscape', 'info', '横屏', {
          detail: `${m.width}×${m.height}，发抖音、视频号会上下留黑边`
        })
      )
    }
  }

  if (hits.length > 0) {
    out.push(
      makeIssue('words', 'look', `口播里 ${hits.length} 处敏感说法`, {
        detail: '可能被限流，改口播或字幕',
        hits: [...hits]
      })
    )
  }

  return sortReviewIssues(out)
}

/** 文件里带着哪个平台的视频编号（抖音下载的文件 comment 里是 `vid:v0200fg…`）。 */
export function reviewPlatformMark(tags: Record<string, string>): string | null {
  const mark = /^vid:v\w{10,}/
  for (const [key, value] of Object.entries(tags)) {
    const k = key.toLowerCase()
    const v = String(value).toLowerCase()
    if ((k === 'comment' || k === 'description') && mark.test(v.trim())) return '抖音'
  }
  return null
}

/** 文件里记着拍摄地点（iPhone 的 location 标签、安卓的 location）。 */
export function reviewHasLocation(tags: Record<string, string>): boolean {
  return Object.keys(tags).some((key) => {
    const k = key.toLowerCase()
    return k.includes('location') && !k.includes('accuracy')
  })
}

/** 画质偏低的说法；不低时为 null。按短边和码率估：720p 低于 1.5 Mbps、1080p 低于 2.5 Mbps（H.265 按六成算）。 */
export function reviewLowQuality(m: ReviewMedia): string | null {
  const w = m.width ?? null
  const h = m.height ?? null
  if (w === null || h === null || w <= 0 || h <= 0) return null
  const short = Math.min(w, h)
  const size = `${w}×${h}`
  if (short < 720) return `${size}，尺寸太小，发出去会糊；有原片就用原片`
  const rate = m.videoBitRate ?? null
  if (rate === null) return null
  const hevc = new Set(['hevc', 'h265', 'av1', 'vp9']).has(m.videoCodec ?? '')
  const floor = (short >= 1080 ? 2.5e6 : 1.5e6) * (hevc ? 0.6 : 1)
  if (rate >= floor) return null
  return `${size}，画面像是被平台压过，有原片就用原片`
}

export interface ReviewCounts {
  fixCount: number
  lookCount: number
  clean: boolean
}

/** 一个文件的结论：能修几处、要你看几处。 */
export function reviewCounts(issues: readonly ReviewIssue[]): ReviewCounts {
  let fixCount = 0
  let lookCount = 0
  for (const issue of issues) {
    if (issue.level === 'fix') fixCount += 1
    else if (issue.level === 'look') lookCount += 1
  }
  return { fixCount, lookCount, clean: fixCount === 0 && lookCount === 0 }
}

/** 把规则结果压成窗口只读媒体视图。 */
export function reviewMediaView(media: ReviewMedia): ReviewMediaView {
  return {
    duration: media.duration,
    hasVideo: media.hasVideo,
    hasAudio: media.hasAudio,
    width: media.width ?? null,
    height: media.height ?? null,
    fps: media.fps ?? null
  }
}

export {
  REVIEW_WORD_KINDS,
  REVIEW_WORD_LABELS,
  REVIEW_WORDS,
  REVIEW_WORD_EXCEPTIONS,
  findReviewWords,
  plainReviewText,
  type FindReviewWordsOptions
} from './rules-words.ts'
export {
  REVIEW_OUTPUT_SUFFIX,
  reviewOutputExtension,
  reviewOutputPath,
  isReviewOutput,
  type ReviewTaken
} from './rules-output.ts'
export { HDR_HLG, HDR_PQ, hdrTransferOf, hdrTagFilter, hdrToSdrFilter, type HdrTransfer } from './hdr.ts'
export {
  REVIEW_EDGE_SECONDS,
  REVIEW_LOUDNESS,
  REVIEW_PEAK,
  REVIEW_QUIET,
  REVIEW_LOUD,
  REVIEW_PEAK_RISK,
  REVIEW_UNEVEN,
  REVIEW_EARLY_WINDOW,
  REVIEW_EARLY_PAUSE,
  REVIEW_PAD,
  emptyReviewSignals,
  mergeReviewSignals,
  reviewSoundArgs,
  reviewPictureArgs,
  parseReviewSound,
  parseReviewPicture,
  joinReviewSpans,
  type ReviewMedia,
  type ReviewSignals
} from './rules-signals.ts'
