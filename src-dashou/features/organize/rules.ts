import { basename, dirname, extname, resolve } from 'node:path'
import { TIDY_KINDS, type TidyKind, type TidyMedia } from '../../contracts/organize.ts'
import { WRITING_PREFIX } from '../../lib/fsUtil.ts'

/**
 * 整理模块的纯规则：全量移植飞剪 `packages/core/lib/src/tidy/tidy.dart`。
 * 这里不读写文件、不启动进程；扫描与挪文件在 scanner.ts / service.ts。
 */

const TIDY_VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.avi', '.webm', '.mts', '.insv', '.3gp'])
const TIDY_PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.heic', '.heif', '.png', '.dng', '.webp', '.gif', '.avif', '.tif', '.tiff'])
const TIDY_AUDIO_EXTS = new Set(['.m4a', '.mp3', '.wav', '.aac', '.flac', '.caf', '.amr', '.ogg', '.opus'])

/** 手机屏幕的尺寸（截图、录屏正好是这么大），与飞剪 `_phoneScreens` 一致。 */
const PHONE_SCREENS = new Set([
  '1290x2796', '1179x2556', '1170x2532', '1284x2778', '1206x2622', '1320x2868',
  '1125x2436', '1242x2688', '828x1792', '750x1334', '1242x2208', '1080x2400',
  '1080x2340', '1440x3200', '1440x3120', '1260x2800'
])

export interface TidyFile {
  path: string
  root: string
  size: number
  added: number
  shot: number | null
  width: number | null
  height: number | null
  duration: number
  camera: string | null
  speech: number | null
  quick: string | null
  full: string | null
  prints: Uint8Array[]
  media: TidyMedia
}

export type TidyFileInput = Omit<TidyFile, 'media'> & { media?: TidyMedia }

export function tidyBaseName(path: string): string {
  return basename(path)
}

export function tidyExtOf(path: string): string {
  return extname(path).toLowerCase()
}

export function tidyStem(name: string): string {
  const base = basename(name)
  const dot = base.lastIndexOf('.')
  return dot <= 0 ? base : base.slice(0, dot)
}

export function tidyMediaOf(path: string): TidyMedia | null {
  const ext = tidyExtOf(path)
  if (TIDY_VIDEO_EXTS.has(ext)) return 'video'
  if (TIDY_PHOTO_EXTS.has(ext)) return 'photo'
  if (TIDY_AUDIO_EXTS.has(ext)) return 'audio'
  return null
}

/** 传到一半的临时文件、非剪正在写的和系统文件：不算。 */
export function tidyIgnored(name: string): boolean {
  const n = name.toLowerCase()
  return (
    n.startsWith('.') ||
    n.startsWith('~') ||
    n.startsWith(WRITING_PREFIX) ||
    n.endsWith('.download') ||
    n.endsWith('.crdownload') ||
    n.endsWith('.part') ||
    n.endsWith('.partial') ||
    n.endsWith('.tmp')
  )
}

export function makeTidyFile(input: TidyFileInput): TidyFile {
  return { ...input, media: input.media ?? tidyMediaOf(input.path) ?? 'photo' }
}

export function tidyFileLoose(f: TidyFile): boolean {
  return resolve(dirname(f.path)) === resolve(f.root)
}

export function tidyFileName(f: TidyFile): string {
  return basename(f.path)
}

export function tidyFileExt(f: TidyFile): string {
  return tidyExtOf(f.path)
}

export function tidyWhen(f: TidyFile): number {
  return f.shot ?? f.added
}

export function tidyKindByLabel(value: string): TidyKind | null {
  const text = value.trim()
  for (const k of TIDY_KINDS) if (k.label === text) return k.id
  return null
}

/** 认类型：全是本地规则（文件名、尺寸、有没有相机信息、有没有人说话）。 */
export function tidyKindOf(f: TidyFile): TidyKind {
  const n = basename(f.path)
  const w = f.width ?? 0
  const h = f.height ?? 0
  const screen = PHONE_SCREENS.has(`${w}x${h}`) || PHONE_SCREENS.has(`${h}x${w}`)
  const ext = tidyExtOf(f.path)
  if (f.media === 'audio') return 'audio'
  if (f.media === 'photo') {
    if (n.startsWith('截屏') || n.startsWith('截图') || n.startsWith('Screenshot') || n.startsWith('屏幕截图')) {
      return 'screenshot'
    }
    if (f.camera !== null) return 'photo'
    if (screen && (ext === '.png' || ext === '.jpg' || ext === '.jpeg')) return 'screenshot'
    return 'image'
  }
  if (
    n.startsWith('ScreenRecording') ||
    n.startsWith('录屏') ||
    n.startsWith('屏幕录制') ||
    n.startsWith('Screen Recording')
  ) {
    return 'screenRec'
  }
  if (screen && f.camera === null) return 'screenRec'
  const talking = (f.speech ?? 0) >= 0.5
  // 导出的成片：没有相机信息的 MP4、一分钟以上、一直有人说话（原始口播多是手机录的 MOV）。
  if (talking && f.camera === null && ext === '.mp4' && f.duration >= 60) return 'finished'
  if (talking) return 'talk'
  if (f.camera !== null) return 'footage'
  return 'clip'
}

export interface TidyBatch {
  files: TidyFile[]
  root: string
  start: number
  end: number
  id: string
  counts: Map<TidyKind, number>
}

export function tidyBatchOf(files: TidyFile[]): TidyBatch {
  const root = files[0]?.root ?? ''
  const start = files[0]?.added ?? 0
  const end = files[files.length - 1]?.added ?? 0
  const counts = new Map<TidyKind, number>()
  for (const k of TIDY_KINDS) {
    const count = files.filter((f) => tidyKindOf(f) === k.id).length
    if (count > 0) counts.set(k.id, count)
  }
  const first = files[0]
  const id = `${first?.path ?? ''}|${start}`
  return { files, root, start, end, id, counts }
}

/** 隔这么久以上算新的一批：1 小时。 */
export const TIDY_BATCH_GAP_MS = 60 * 60 * 1000

/** 只分散放的文件：按所在文件夹分开，按到达时间排，隔 gap 以上切开。最近的一批在最前面。 */
export function tidyBatches(files: Iterable<TidyFile>, gap = TIDY_BATCH_GAP_MS): TidyBatch[] {
  const byRoot = new Map<string, TidyFile[]>()
  for (const f of files) {
    if (!tidyFileLoose(f)) continue
    const key = resolve(f.root)
    const list = byRoot.get(key)
    if (list === undefined) byRoot.set(key, [f])
    else list.push(f)
  }
  const out: TidyBatch[] = []
  for (const list of byRoot.values()) {
    list.sort((a, b) => a.added - b.added)
    let cur: TidyFile[] = []
    for (const f of list) {
      const last = cur[cur.length - 1]
      if (last !== undefined && f.added - last.added > gap) {
        out.push(tidyBatchOf(cur))
        cur = []
      }
      cur.push(f)
    }
    if (cur.length > 0) out.push(tidyBatchOf(cur))
  }
  out.sort((a, b) => b.end - a.end)
  return out
}

/** 抽画面指纹用的 FFmpeg 参数：视频三帧、照片一帧（17×16 灰度 rawvideo）；有声音时加 90 秒 16k 单声道 PCM。 */
export function tidyProbeArgs(
  input: string,
  options: { duration: number; outs: string[]; pcm?: string | null }
): string[] {
  const video = options.outs.length > 1
  const duration = options.duration
  const times = video
    ? [Math.min(0.3, duration / 3), duration / 2, Math.max(0, duration - 0.5)]
    : [0]
  const args: string[] = ['-hide_banner', '-nostats', '-v', 'error']
  for (const t of times) {
    if (t > 0) args.push('-ss', t.toFixed(3))
    args.push('-i', input)
  }
  for (let i = 0; i < options.outs.length; i += 1) {
    args.push(
      '-map',
      `${i}:v:0`,
      '-frames:v',
      '1',
      '-vf',
      'scale=17:16:flags=area,format=gray',
      '-f',
      'rawvideo',
      '-y',
      options.outs[i] ?? ''
    )
  }
  if (options.pcm != null) {
    args.push('-map', '0:a:0?', '-t', '90', '-ac', '1', '-ar', '16000', '-f', 's16le', '-y', options.pcm)
  }
  return args
}

/** 17×16 灰度像素 → 256 位指纹（32 字节）：每行相邻两点比明暗。 */
export function tidyPrint(gray: Uint8Array): Uint8Array {
  const out = new Uint8Array(32)
  if (gray.length < 17 * 16) return out
  let bit = 0
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      if (gray[y * 17 + x + 1] > gray[y * 17 + x]) {
        out[bit >> 3] |= 1 << (bit & 7)
      }
      bit += 1
    }
  }
  return out
}

/** 两个指纹差几位（0～256）。 */
export function tidyDistance(a: Uint8Array, b: Uint8Array): number {
  let d = 0
  const len = Math.min(a.length, b.length)
  for (let i = 0; i < len; i += 1) {
    let x = a[i] ^ b[i]
    while (x !== 0) {
      d += x & 1
      x >>= 1
    }
  }
  return d
}

/** 画面差到这么多以内算“很像”。 */
export const TIDY_ALIKE_DISTANCE = 34

function printDistance(a: TidyFile, b: TidyFile): { mid: number; worst: number } | null {
  if (a.prints.length === 0 || b.prints.length === 0 || a.prints.length !== b.prints.length) return null
  const ds: number[] = []
  for (let i = 0; i < a.prints.length; i += 1) {
    const pa = a.prints[i]
    const pb = b.prints[i]
    if (pa === undefined || pb === undefined) return null
    ds.push(tidyDistance(pa, pb))
  }
  const mid = ds[Math.floor(ds.length / 2)] ?? 0
  return { mid, worst: Math.max(...ds) }
}

function closeDuration(a: TidyFile, b: TidyFile): boolean {
  if (a.media !== 'video') return true
  return (
    Math.abs(a.duration - b.duration) <=
    Math.max(1.5, 0.12 * Math.max(a.duration, b.duration))
  )
}

/** 整个文件内容一模一样才算（quick 与 full 都撞上）。 */
export function tidySame(a: TidyFile, b: TidyFile): boolean {
  if (a.media !== b.media || a.path === b.path) return false
  return a.quick !== null && a.quick === b.quick && a.full !== null && a.full === b.full
}

/** 很像但不一定是同一个：返回画面差（中间那帧），不像返回 null。 */
export function tidyAlike(a: TidyFile, b: TidyFile): number | null {
  if (a.media !== b.media || a.media === 'audio' || a.path === b.path || tidySame(a, b)) return null
  if (!closeDuration(a, b)) return null
  const d = printDistance(a, b)
  if (d === null || d.mid > TIDY_ALIKE_DISTANCE) return null
  return d.mid
}

const JUNK_NAME = new RegExp(
  String.raw`^(IMG|DSC|DJI|VID|PXL|MVIMG|GOPR|GH\d|DSCF|P\d{6,}|WechatIMG|mmexport|Screenshot|ScreenRecording|Screen Recording)[\s_\-\d]|` +
    String.raw`^(截屏|截图|屏幕截图|录屏|屏幕录制)[\s_\-\d]|` +
    String.raw`^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-|` +
    String.raw`^[0-9a-f]{24,}$|^[A-Za-z0-9_\-]{18,26}$|^(视频|video|magic_video|exec|fei-clipboard|watermark)[\-_]|^[A-Z]\d{2,3}$|` +
    String.raw`^\d+$`,
  'i'
)

/** 原名里值得留下的字（最多 max 个字）；没意思的返回空字符串。 */
export function tidyTitle(name: string, max = 24): string {
  let stem = tidyStem(name).trim()
  stem = stem.replace(/\s*\(\d+\)$|\s+\d{1,2}$|[_\-]\d{1,2}$/, '')
  stem = stem.replace(/[\\/:*?"<>|\r\n]/g, ' ').trim()
  stem = stem.replace(/[。．.…，,、\s]+$/, '')
  if (stem === '' || JUNK_NAME.test(stem)) return ''
  const chars = Array.from(stem)
  if (chars.length <= max) return stem
  const cut = chars.slice(0, max).join('')
  let at = -1
  for (let i = cut.length - 1; i >= 0; i -= 1) {
    if (/[，,。！!？?；;：:\s]/.test(cut[i] ?? '')) {
      at = i
      break
    }
  }
  return (at >= Math.floor(max / 2) ? cut.slice(0, at) : cut).trim()
}

/** 用户手动改的标题：去非法字符、去尾部标点、最多 24 个字。 */
export function tidyCustomTitle(value: string, max = 24): string {
  let stem = value.replace(/[\\/:*?"<>|\r\n]/g, ' ').replace(/\s+/g, ' ').trim()
  stem = stem.replace(/[。．.…，,、\s]+$/, '')
  const chars = Array.from(stem)
  return chars.length <= max ? stem : chars.slice(0, max).join('').trim()
}

/** 一天里的哪段：凌晨、上午、中午、下午、晚上。 */
export function tidyDayPart(t: number): string {
  const hour = new Date(t).getHours()
  if (hour < 6) return '凌晨'
  if (hour < 11) return '上午'
  if (hour < 13) return '中午'
  if (hour < 18) return '下午'
  return '晚上'
}

export function tidyTwo(value: number): string {
  return String(value).padStart(2, '0')
}

/** 没有 AI 时一批的文件夹名：“12-07 晚上”。 */
export function tidyDefaultFolder(batch: TidyBatch): string {
  const start = new Date(batch.start)
  return `${tidyTwo(start.getMonth() + 1)}-${tidyTwo(start.getDate())} ${tidyDayPart(batch.start)}`
}

export const TIDY_TRASH_FOLDER = '待删'

/** 文件夹名去掉不能有的字符，最长 30 字；和待删撞名时叫“待删 2”。 */
export function tidyCleanFolder(s: string): string {
  const t = s.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()
  const name = Array.from(t).slice(0, 30).join('').replace(/^[.\s]+|[.\s]+$/g, '')
  return name === TIDY_TRASH_FOLDER ? `${TIDY_TRASH_FOLDER} 2` : name
}
