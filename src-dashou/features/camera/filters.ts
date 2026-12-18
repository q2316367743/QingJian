/**
 * 机位出片的滤镜图与试听参数（从飞剪 `tongbu.dart` 移植）。
 * 纯字符串拼接，不读写文件、不启动进程。
 */

/** 一行里的一段：clip 为 null 是空着（黑屏、静音），否则是第几段。[frames] 画面帧数（录音行是采样点数）。 */
export interface SyncSegment {
  clip: number | null
  frames: number
  samples: number
}

export interface SyncClipTiming {
  start: number
  duration: number
}

/** 把一行的片段排成“空、片段、空、片段……”，每段长度取整到帧（录音行给 48000）。 */
export function syncSegments(
  clips: readonly SyncClipTiming[],
  options: { fps: number; total: number }
): SyncSegment[] {
  const { fps, total } = options
  const samplesAt = (frame: number): number => Math.round((frame * 48000) / fps)
  const order = clips.map((_, index) => index)
  order.sort((x, y) => clips[x]!.start - clips[y]!.start)
  const totalF = Math.round(total * fps)
  const out: SyncSegment[] = []
  let at = 0
  const push = (clip: number | null, to: number): void => {
    if (to <= at) return
    out.push({ clip, frames: to - at, samples: samplesAt(to) - samplesAt(at) })
    at = to
  }
  order.forEach((i, k) => {
    const c = clips[i]!
    const s = Math.max(at, Math.round(c.start * fps))
    let e = Math.min(totalF, Math.round(c.start * fps) + Math.floor(c.duration * fps))
    if (k + 1 < order.length) {
      e = Math.min(e, Math.max(s, Math.round(clips[order[k + 1]!]!.start * fps)))
    }
    push(null, s)
    push(i, e)
  })
  push(null, totalF)
  return out
}

export interface SyncClipInput {
  hasAudio: boolean
  /** 画面先做的处理（HDR 转普通画面）；没有时 null */
  pre: string | null
  /** 声音要快多少（录音设备时钟慢了要加快） */
  tempo: number
}

const AUDIO_FORMAT = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo'

function tempoArg(tempo: number): string {
  return Math.abs(tempo - 1) < 1e-6
    ? ''
    : `,asetrate=${(48000 * tempo).toFixed(4)},aresample=48000`
}

/** 一行视频的滤镜：第 i 段是第 i 个输入。输出 `[v]`、`[a]`。 */
export function syncVideoLaneFilter(
  segments: readonly SyncSegment[],
  clips: readonly SyncClipInput[],
  options: { width: number; height: number; fps: number }
): string {
  const { width, height, fps } = options
  const parts: string[] = []
  let labels = ''
  segments.forEach((s, k) => {
    const c = s.clip
    if (c === null) {
      parts.push(
        `color=c=black:s=${width}x${height}:r=${fps},trim=end_frame=${s.frames},setsar=1,format=yuv420p[v${k}]`
      )
      parts.push(`anullsrc=r=48000:cl=stereo,atrim=end_sample=${s.samples}[a${k}]`)
    } else {
      const clip = clips[c]!
      const pre = clip.pre === null ? '' : `${clip.pre},`
      parts.push(
        `[${c}:v]${pre}setpts=PTS-STARTPTS,fps=${fps},` +
          `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
          `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,` +
          `setsar=1,format=yuv420p,tpad=stop=-1:stop_mode=clone,trim=end_frame=${s.frames},setpts=PTS-STARTPTS[v${k}]`
      )
      parts.push(
        clip.hasAudio
          ? `[${c}:a]aresample=48000:async=1:first_pts=0${tempoArg(clip.tempo)},${AUDIO_FORMAT},apad,` +
              `atrim=end_sample=${s.samples},asetpts=PTS-STARTPTS[a${k}]`
          : `anullsrc=r=48000:cl=stereo,atrim=end_sample=${s.samples}[a${k}]`
      )
    }
    labels += `[v${k}][a${k}]`
  })
  parts.push(`${labels}concat=n=${segments.length}:v=1:a=1[v][a]`)
  return parts.join(';\n')
}

/** 一行录音的滤镜（[fps] 当 48000 排的 [segments]）：输出 `[a]`。 */
export function syncAudioLaneFilter(
  segments: readonly SyncSegment[],
  clips: readonly SyncClipInput[]
): string {
  const parts: string[] = []
  let labels = ''
  segments.forEach((s, k) => {
    const c = s.clip
    const clip = c === null ? null : clips[c]!
    if (clip === null || !clip.hasAudio) {
      parts.push(`anullsrc=r=48000:cl=stereo,atrim=end_sample=${s.samples}[a${k}]`)
    } else {
      parts.push(
        `[${c}:a]aresample=48000:async=1:first_pts=0${tempoArg(clip.tempo)},${AUDIO_FORMAT},apad,` +
          `atrim=end_sample=${s.samples},asetpts=PTS-STARTPTS[a${k}]`
      )
    }
    labels += `[a${k}]`
  })
  parts.push(`${labels}concat=n=${segments.length}:v=0:a=1[a]`)
  return parts.join(';\n')
}

/** 写进画面的字：去掉会把滤镜搞乱的符号。 */
function drawText(value: string): string {
  return value.replace(/[\\'%:;,\[\]]/g, ' ')
}

export interface SyncCheckGrid {
  cols: number
  rows: number
  tileW: number
  tileH: number
}

/** 拼屏检查视频的排法：几台设备几列几行、每格多大。 */
export function syncCheckGrid(count: number, portrait: boolean): SyncCheckGrid {
  const cols =
    count <= 3
      ? count
      : count === 4
        ? portrait
          ? 4
          : 2
        : Math.min(count, Math.max(1, Math.ceil(Math.sqrt(count)) + (portrait ? 1 : 0)))
  const rows = Math.ceil(count / cols)
  return portrait ? { cols, rows, tileW: 360, tileH: 640 } : { cols, rows, tileW: 640, tileH: 360 }
}

export interface SyncCheckFilterOptions {
  names: readonly string[]
  /** 每路在录的时间段（秒），空数组表示一直没在录 */
  recording: ReadonlyArray<ReadonlyArray<readonly [number, number]>>
  portrait: boolean
  /** 中文字体路径；没有时 null（不画字） */
  font: string | null
}

/** 拼屏检查视频的滤镜：每格写设备名与“没在录”，顶上写时间。输出 `[v]`。 */
export function syncCheckFilter(options: SyncCheckFilterOptions): string {
  const { names, recording, portrait, font } = options
  const n = names.length
  const g = syncCheckGrid(n, portrait)
  const parts: string[] = []
  const fontArg =
    font === null ? '' : `fontfile='${font.replaceAll("'", '').replaceAll(':', '\\:')}':`
  for (let i = 0; i < n; i += 1) {
    const ranges = recording[i] ?? []
    const on =
      ranges.length === 0
        ? '0'
        : ranges.map((r) => `between(t,${r[0].toFixed(2)},${r[1].toFixed(2)})`).join('+')
    const text =
      font === null
        ? ''
        : `,drawtext=${fontArg}text='${drawText(names[i] ?? '')}':x=14:y=14:fontsize=24:fontcolor=white:` +
          `box=1:boxcolor=black@0.55:boxborderw=7,` +
          `drawtext=${fontArg}text='没在录':x=(w-tw)/2:y=(h-th)/2:fontsize=30:fontcolor=white@0.6:enable='not(${on})'`
    parts.push(
      `[${i}:v]fps=30,scale=${g.tileW}:${g.tileH}:force_original_aspect_ratio=decrease,` +
        `pad=${g.tileW}:${g.tileH}:(ow-iw)/2:(oh-ih)/2:color=0x101014,setsar=1${text}[t${i}]`
    )
  }
  const layout = names
    .map((_, i) => `${(i % g.cols) * g.tileW}_${Math.floor(i / g.cols) * g.tileH}`)
    .join('|')
  const stack =
    n === 1
      ? '[t0]null'
      : `${names.map((_, i) => `[t${i}]`).join('')}xstack=inputs=${n}:layout=${layout}:fill=0x101014`
  const clock =
    font === null
      ? ''
      : `,drawtext=${fontArg}text='%{pts\\:hms}':x=(w-tw)/2:y=14:fontsize=26:fontcolor=white`
  parts.push(
    `${stack},pad=iw:ih+56:0:56:color=0x18181b${clock},format=yuv420p[v]`
  )
  return parts.join(';\n')
}

export interface SyncPreviewArgsOptions {
  video: string
  videoFrom: number
  audio: string
  audioFrom: number
  seconds: number
  output: string
  encode: readonly string[]
}

/** 试听：画面从 videoFrom 秒起，配另一台的声音从 audioFrom 秒起，放 seconds 秒。 */
export function syncPreviewArgs(options: SyncPreviewArgsOptions): string[] {
  const { video, videoFrom, audio, audioFrom, seconds, output, encode } = options
  return [
    '-y',
    '-loglevel',
    'error',
    '-ss',
    videoFrom.toFixed(3),
    '-t',
    seconds.toFixed(3),
    '-i',
    video,
    '-ss',
    Math.max(0, audioFrom).toFixed(3),
    '-t',
    seconds.toFixed(3),
    '-i',
    audio,
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-vf',
    "scale='min(1280,iw)':-2,format=yuv420p",
    ...encode,
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-shortest',
    '-movflags',
    '+faststart',
    output
  ]
}
