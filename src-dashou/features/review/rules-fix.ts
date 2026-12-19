import type { ReviewIssue, ReviewKind, ReviewSpan } from '../../contracts/review.ts'
import { hdrToSdrFilter, hdrTransferOf } from './hdr.ts'
import { reviewOutputExtension } from './rules-output.ts'
import {
  REVIEW_LOUDNESS,
  REVIEW_PEAK,
  joinReviewSpans,
  type ReviewMedia
} from './rules-signals.ts'

/**
 * 怎么修一个文件（移植自飞剪 ReviewFix）：把勾上的问题合成一次 FFmpeg。
 * 要剪或转 HDR 时画面重编码 H.264；调音量、压峰值时声音重编码 AAC；不用时原样拷贝。
 */
export class ReviewFix {
  readonly input: string
  readonly media: ReviewMedia
  readonly issues: ReviewIssue[]
  readonly sourceCodec: string | null
  readonly keep: ReviewSpan[] | null
  readonly duration: number

  constructor(
    input: string,
    media: ReviewMedia,
    chosen: readonly ReviewIssue[],
    options: { sourceCodec?: string | null } = {}
  ) {
    this.input = input
    this.media = media
    this.issues = chosen.filter((issue) => issue.level === 'fix')
    this.sourceCodec = options.sourceCodec ?? null
    this.keep = this.computeKeep()
    this.duration =
      this.keep === null
        ? media.duration
        : this.keep.reduce((sum, span) => sum + (span[1] - span[0]), 0)
  }

  private has(kind: ReviewKind): boolean {
    return this.issues.some((issue) => issue.kind === kind)
  }

  private computeKeep(): ReviewSpan[] | null {
    const cuts: ReviewSpan[] = []
    for (const issue of this.issues) {
      if (issue.cut !== null && issue.cut !== undefined) cuts.push([issue.cut[0], issue.cut[1]])
    }
    const joined = joinReviewSpans(cuts)
    if (joined.length === 0) return null
    const duration = this.media.duration
    const keep: ReviewSpan[] = []
    let at = 0
    for (const cut of joined) {
      if (cut[0] - at > 0.05) keep.push([at, Math.min(cut[0], duration)])
      at = Math.max(at, cut[1])
    }
    if (duration - at > 0.05) keep.push([at, duration])
    return keep.length === 0 ? null : keep
  }

  /** 声音要怎么处理；不动时为 null。 */
  get soundFilter(): string | null {
    if (!this.media.hasAudio) return null
    const limit = Math.pow(10, REVIEW_PEAK / 20).toFixed(3)
    const limiter = `alimiter=limit=${limit}:attack=5:release=60:level=false:latency=true`
    if (this.has('uneven')) {
      return `loudnorm=I=${REVIEW_LOUDNESS}:TP=${REVIEW_PEAK}:LRA=7,aresample=48000`
    }
    const gain = this.issues.find((issue) => issue.gain !== null && issue.gain !== undefined)?.gain
    if (gain !== null && gain !== undefined) {
      return `volume=${gain.toFixed(2)}dB,${limiter}`
    }
    if (this.has('peak')) return limiter
    return null
  }

  get encodeVideo(): boolean {
    return (
      this.media.hasVideo &&
      (this.keep !== null || this.has('hdr') || (this.changesContainer && !this.copyable))
    )
  }

  get encodeAudio(): boolean {
    return (
      this.media.hasAudio &&
      (this.keep !== null || this.soundFilter !== null || this.changesContainer)
    )
  }

  get stripInfo(): boolean {
    return this.has('platformMark') || this.has('location')
  }

  /** 换了容器（MKV、AVI 之类存成 MP4）。 */
  private get changesContainer(): boolean {
    return reviewOutputExtension(this.input) !== extensionOf(this.input)
  }

  private get copyable(): boolean {
    return (
      this.sourceCodec !== null && ['h264', 'hevc', 'mpeg4', 'av1'].includes(this.sourceCodec)
    )
  }

  /** 滤镜脚本（写进临时文件用 `-/filter_complex` 读）；画面、声音都原样拷时为 null。 */
  filterScript(): string | null {
    const video = this.encodeVideo
    const audio = this.encodeAudio
    if (!video && !audio) return null
    const parts: string[] = []
    const keep = this.keep
    const hdr = this.has('hdr') ? hdrTransferOf(this.media.colorTransfer) : null
    const vPost = [hdr !== null ? hdrToSdrFilter(hdr) : null, 'format=yuv420p']
      .filter((item): item is string => item !== null)
      .join(',')
    const aPost = this.soundFilter
    if (keep !== null && keep.length > 1) {
      // 剪成几段再接起来。
      let buffer = ''
      for (let i = 0; i < keep.length; i += 1) {
        const span = keep[i]
        const range = `start=${span[0].toFixed(3)}:end=${span[1].toFixed(3)}`
        if (video) buffer += `[0:v:0]trim=${range},setpts=PTS-STARTPTS[v${i}];`
        if (audio) buffer += `[0:a:0]atrim=${range},asetpts=PTS-STARTPTS[a${i}];`
      }
      for (let i = 0; i < keep.length; i += 1) {
        if (video) buffer += `[v${i}]`
        if (audio) buffer += `[a${i}]`
      }
      buffer += `concat=n=${keep.length}:v=${video ? 1 : 0}:a=${audio ? 1 : 0}`
      buffer += video && audio ? '[vc][ac];' : video ? '[vc];' : '[ac];'
      parts.push(buffer)
      if (video) parts.push(`[vc]${vPost}[vout]`)
      if (audio) parts.push(`[ac]${aPost ?? 'anull'}[aout]`)
    } else {
      const single = keep === null ? null : keep[0]
      const range =
        single === undefined || single === null
          ? null
          : `start=${single[0].toFixed(3)}:end=${single[1].toFixed(3)}`
      if (video) {
        parts.push(
          `[0:v:0]${range === null ? '' : `trim=${range},setpts=PTS-STARTPTS,`}${vPost}[vout]`
        )
      }
      if (audio) {
        const chain = [
          range === null ? null : `atrim=${range},asetpts=PTS-STARTPTS`,
          aPost
        ]
          .filter((item): item is string => item !== null)
          .join(',')
        parts.push(`[0:a:0]${chain === '' ? 'anull' : chain}[aout]`)
      }
    }
    return parts.join(';\n')
  }

  /** FFmpeg 参数。[script] 是 [filterScript] 写成的文件（为 null 时不用）。 */
  args(output: string, options: { script?: string | null } = {}): string[] {
    const script = options.script ?? null
    const video = this.encodeVideo
    const audio = this.encodeAudio
    const mp4 = ['.mp4', '.mov', '.m4v'].includes(extensionOf(output))
    return [
      '-y',
      '-loglevel',
      'error',
      '-i',
      this.input,
      ...(script !== null ? ['-/filter_complex', script] : []),
      ...(this.media.hasVideo ? ['-map', video && script !== null ? '[vout]' : '0:v:0'] : []),
      ...(this.media.hasAudio ? ['-map', audio && script !== null ? '[aout]' : '0:a:0'] : []),
      ...(this.media.hasVideo
        ? video
          ? ['-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p']
          : ['-c:v', 'copy']
        : []),
      ...(this.media.hasAudio
        ? audio
          ? ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000']
          : ['-c:a', 'copy']
        : []),
      ...(this.stripInfo ? ['-map_metadata', '-1'] : ['-map_metadata', '0']),
      '-map_chapters',
      '-1',
      '-avoid_negative_ts',
      'make_zero',
      '-max_muxing_queue_size',
      '1024',
      ...(mp4 ? ['-movflags', '+faststart'] : []),
      output
    ]
  }
}

function extensionOf(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path
  const dot = base.lastIndexOf('.')
  return dot <= 0 ? '' : base.slice(dot).toLowerCase()
}
