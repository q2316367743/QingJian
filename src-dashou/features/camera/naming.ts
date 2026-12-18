import { K_SYNC_SAMPLE_RATE } from './math.ts'

/**
 * 机位命名规则（从飞剪 `tongbu.dart` 移植）：设备归组、分行、输出文件夹与文件名、
 * 声音解码参数、时长文案。不读写文件、不启动进程。
 */

export interface SyncDeviceInput {
  path: string
  video: boolean
  tags?: Readonly<Record<string, string>>
  width?: number | null
  height?: number | null
  folder?: string | null
}

export interface SyncDeviceResult {
  key: string
  name: string | null
}

/**
 * 一个文件属于哪台设备：key 一样的放进同一行，name 是给人看的名字。
 * 依据（按顺序）：文件夹、视频里记的机型、文件名开头前缀 + 画面大小。
 */
export function syncDevice(input: SyncDeviceInput): SyncDeviceResult {
  const { path, video, tags = {}, width = null, height = null, folder = null } = input
  if (folder !== null && folder !== '') return { key: `dir:${folder}`, name: folder }
  const tag = (keys: readonly string[]): string | null => {
    for (const wanted of keys) {
      for (const [key, value] of Object.entries(tags)) {
        if (key.toLowerCase() === wanted && value.trim() !== '') return value.trim()
      }
    }
    return null
  }
  const size = width !== null && height !== null ? `${width}x${height}` : ''
  const model = tag(['com.apple.quicktime.model', 'model', 'com.android.model'])
  if (model !== null) {
    const make = tag(['com.apple.quicktime.make', 'make', 'com.android.manufacturer'])
    const name =
      make === null || make === 'Apple' || model.toLowerCase().startsWith(make.toLowerCase())
        ? model
        : `${make} ${model}`
    return { key: `model:${name}:${size}:${video}`, name }
  }
  const base = path.split(/[\\/]/).pop() ?? path
  const stem = base.includes('.') ? base.slice(0, base.lastIndexOf('.')) : base
  const match = /^[^\d]*/.exec(stem)
  const prefix = (match === null ? '' : match[0])
    .replace(/[_\-\s]+$/, '')
    .toUpperCase()
  return { key: `name:${prefix}:${size}:${video}`, name: null }
}

export interface SyncLaneFile {
  index: number
  key: string
  name: string | null
  video: boolean
  start: number
  end: number
}

export interface SyncLane {
  name: string
  video: boolean
  files: number[]
}

/** 按设备分行：同一台设备一行；叠在一起的两台同型号手机拆成两行。 */
export function syncLanes(files: readonly SyncLaneFile[]): SyncLane[] {
  const byKey = new Map<string, SyncLaneFile[]>()
  // 同一台设备（同一个子文件夹）里录音和视频分开成行：一行要么全是视频、要么全是录音（审查 R05）。
  for (const f of files) {
    const composite = `${f.key}|${f.video}`
    const list = byKey.get(composite) ?? []
    list.push(f)
    byKey.set(composite, list)
  }
  const both = new Set<string>()
  for (const f of files) {
    if (f.name !== null && files.some((g) => g.name === f.name && g.video !== f.video)) both.add(f.name)
  }
  const rows: Array<{ name: string | null; video: boolean; files: SyncLaneFile[] }> = []
  for (const group of byKey.values()) {
    group.sort((x, y) => x.start - y.start)
    const subs: SyncLaneFile[][] = []
    for (const f of group) {
      const fit = subs.find((s) => s[s.length - 1]!.end <= f.start + 0.5)
      if (fit !== undefined) fit.push(f)
      else subs.push([f])
    }
    for (const s of subs) {
      const name = group[0]!.name
      // 同一个名字下既有视频又有录音：录音那行叫“相机 录音”。
      const audioOfBoth = name !== null && !group[0]!.video && both.has(name)
      rows.push({ name: audioOfBoth ? `${name} 录音` : name, video: group[0]!.video, files: s })
    }
  }
  rows.sort((x, y) => {
    if (x.video !== y.video) return x.video ? 1 : -1
    return x.files[0]!.start - y.files[0]!.start
  })
  const used = new Map<string, number>()
  let letter = 0
  let audios = 0
  return rows.map((row) => {
    let name: string
    if (row.name !== null) {
      name = row.name
    } else if (row.video) {
      name = `机位 ${String.fromCharCode(65 + (letter % 26))}`
      letter += 1
    } else {
      name = audios === 0 ? '录音' : `录音 ${audios + 1}`
      audios += 1
    }
    const count = (used.get(name) ?? 0) + 1
    used.set(name, count)
    if (count > 1) name = `${name} ${count}`
    return { name, video: row.video, files: row.files.map((f) => f.index) }
  })
}

/** 一批成品放进的文件夹名前缀。 */
export const SYNC_FOLDER_PREFIX = '非丨机位导出'
/** 拼屏检查视频的文件名。 */
export const SYNC_CHECK_NAME = '对齐检查.mp4'

/** 成品文件夹名：`非丨机位导出_20261219_180305`。 */
export function syncFolderName(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`
  const time = `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  return `${SYNC_FOLDER_PREFIX}_${date}_${time}`
}

/** 文件名里不能用的字符换掉。 */
export function syncFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim()
}

/** 每一行出的文件名（带扩展名）：换非法字符后去重（不分大小写），也避开拼屏检查名。 */
export function syncOutputNames(lanes: ReadonlyArray<{ name: string; video: boolean }>): string[] {
  const taken = new Set<string>([SYNC_CHECK_NAME.toLowerCase()])
  return lanes.map((lane) => {
    const ext = lane.video ? '.mp4' : '.wav'
    const clean = syncFileName(lane.name)
    const base = clean === '' ? (lane.video ? '机位' : '录音') : clean
    let name = `${base}${ext}`
    let k = 2
    while (taken.has(name.toLowerCase())) {
      name = `${base} ${k}${ext}`
      k += 1
    }
    taken.add(name.toLowerCase())
    return name
  })
}

/** 读声音给机位对齐用：8000 Hz 单声道 16 位，从文件起点算。 */
export function syncDecodeArgs(input: string, output: string): string[] {
  return [
    '-y',
    '-loglevel',
    'error',
    '-i',
    input,
    '-map',
    '0:a:0',
    '-af',
    'aresample=async=1:first_pts=0',
    '-ac',
    '1',
    '-ar',
    String(K_SYNC_SAMPLE_RATE),
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    output
  ]
}

/** 时间线秒数转文字：`1:02:03` 或 `02:03`。 */
export function syncTimeLabel(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  const two = (value: number): string => String(value).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`
}

/** 以前出过的成品目录名：拖入文件夹收集时跳过整个成品目录。 */
export function isCameraOutputPath(path: string): boolean {
  return path.split(/[\\/]/).some((part) => part.startsWith(`${SYNC_FOLDER_PREFIX}_`))
}
