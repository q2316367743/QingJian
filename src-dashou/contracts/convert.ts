/**
 * 转换模块的共享契约：窗口与 core 共用的类型、选项文案和能力约束。
 * 这里不引入任何 Node 或浏览器专用依赖，纯类型与只读常量，供界面隐藏不可用项。
 */

export type ConvertKind = 'video' | 'audio' | 'image' | 'pdf'

export type ConvertAction =
  | 'video-resize'
  | 'video-format'
  | 'video-gif'
  | 'audio-convert'
  | 'image-format'
  | 'image-compress'
  | 'image-ico'
  | 'image-pdf'
  | 'pdf-to-jpg'
  | 'pdf-to-png'
  | 'pdf-split'
  | 'pdf-merge'

export type ConvertStatus = 'pending' | 'running' | 'done' | 'failed' | 'canceled'

export type ConvertAudioFormat = 'mp3' | 'aac' | 'm4a' | 'flac' | 'wav' | 'alac' | 'ogg' | 'opus'

export type ConvertVideoCodec = 'h264' | 'h265'

export type ConvertImageFormat = 'jpg' | 'png' | 'webp' | 'avif' | 'ico'

export interface ConvertJob {
  id: string
  path: string
  name: string
  action: ConvertAction
  status: ConvertStatus
  progress: number
  message: string
  outputs: string[]
}

export interface ConvertJobState {
  jobs: ConvertJob[]
  running: boolean
  currentId: string | null
}

/** 宿主 ffmpeg 能力探测结果；`known` 为 false 表示还没探测到（mock 下不阻塞界面）。 */
export interface ConvertCapabilities {
  known: boolean
  encoders: string[]
  filters: string[]
  version: string
}

export interface ConvertBootstrap {
  jobs: ConvertJobState
  capabilities: ConvertCapabilities
}

export interface ConvertStartInput {
  action: ConvertAction
  files: string[]
  /** 用户选的输出文件夹；不传时存回原文件所在文件夹 */
  outputDir?: string
  /** 视频目标扩展名（含点）或图片/音频格式名 */
  format?: string
  /** 视频转格式的目标编码（仅 MP4/MKV/MOV/FLV 支持） */
  codec?: ConvertVideoCodec
  /** 视频目标比例，例如 `9:16` */
  ratio?: string
  /** PDF 每个输入文件的总页数，用于决定是否建批量文件夹 */
  pageTotals?: number[]
}

export interface ConvertStartResult {
  jobIds: string[]
  folder: string
}

export interface ConvertBinary {
  name: string
  size: number
  data: string
}

export interface ConvertChunk {
  data: string
  offset: number
  nextOffset: number
  done: boolean
  size: number
}

export interface ConvertReadChunkInput {
  path: string
  offset: number
  length: number
}

export interface ConvertWritePageInput {
  jobId: string
  page: number
  totalPages: number
  /** 渲染好的页面图片（base64） */
  data: string
}

export interface ConvertWritePdfInput {
  jobId: string
  /** 生成的 PDF 内容（base64） */
  data: string
  input?: string
  page?: number
  totalPages?: number
  suffix?: string
  extension?: string
}

export interface ConvertPrepareImageInput {
  jobId: string
  path: string
}

export interface ConvertPreparedImage {
  data: string
  width: number
  height: number
}

export interface ConvertWriteResult {
  path: string
}

export interface ConvertFinishInput {
  jobId: string
  error?: string
  message?: string
}

export interface ConvertOptionNeeds {
  encoders?: string[]
  filters?: string[]
}

export const CONVERT_KIND_LABELS: Record<ConvertKind, { label: string; unit: string }> = {
  video: { label: '视频', unit: '个' },
  audio: { label: '音频', unit: '个' },
  image: { label: '图片', unit: '张' },
  pdf: { label: 'PDF', unit: '个' }
}

export interface VideoSizeOption {
  ratio: string
  width: number
  height: number
  desc: string
  usage: string
  label: string
}

export const VIDEO_SIZES: VideoSizeOption[] = [
  { ratio: '16:9', width: 1920, height: 1080, desc: '横版高清视频', usage: 'B站、YouTube', label: '1920x1080' },
  { ratio: '9:16', width: 1080, height: 1920, desc: '竖版短视频', usage: '抖音、快手', label: '1080x1920' },
  { ratio: '1:1', width: 1080, height: 1080, desc: '方形视频', usage: '朋友圈、Ins', label: '1080x1080' },
  { ratio: '4:3', width: 1440, height: 1080, desc: '经典电视比例', usage: '怀旧、老电影风格', label: '1440x1080' },
  { ratio: '3:4', width: 1080, height: 1440, desc: '竖版海报比例', usage: '适合竖版封面设计', label: '1080x1440' },
  { ratio: '21:9', width: 2560, height: 1080, desc: '超宽影院比例', usage: '电影级观感体验', label: '2560x1080' }
]

export interface VideoFormatOption {
  ext: string
  name: string
  desc: string
  usage: string
  needs: ConvertOptionNeeds
}

export const VIDEO_FORMAT_OPTIONS: VideoFormatOption[] = [
  {
    ext: '.mp4',
    name: 'MP4 格式',
    desc: '最常用的视频格式',
    usage: '各种设备都能播',
    needs: { encoders: ['libx264', 'aac'] }
  },
  {
    ext: '.mkv',
    name: 'MKV 格式',
    desc: '高清视频格式',
    usage: '支持多音轨和字幕',
    needs: { encoders: ['libx264', 'aac'] }
  },
  {
    ext: '.mov',
    name: 'MOV 格式',
    desc: '苹果生态格式',
    usage: '苹果设备优选',
    needs: { encoders: ['libx264', 'aac'] }
  },
  {
    ext: '.gif',
    name: 'GIF 动图',
    desc: '视频转循环动图',
    usage: '自动压到 10MB 内',
    needs: { encoders: ['gif'], filters: ['palettegen', 'paletteuse'] }
  },
  {
    ext: '.avi',
    name: 'AVI 格式',
    desc: '传统视频格式',
    usage: '适合存档',
    needs: { encoders: ['mpeg4', 'libmp3lame'] }
  },
  {
    ext: '.flv',
    name: 'FLV 格式',
    desc: '流媒体格式',
    usage: '直播、点播',
    needs: { encoders: ['libx264', 'aac'] }
  },
  {
    ext: '.wmv',
    name: 'WMV 格式',
    desc: 'Windows 格式',
    usage: '老电脑兼容好',
    needs: { encoders: ['wmav2'] }
  }
]

export interface VideoCodecOption {
  codec: ConvertVideoCodec
  label: string
  desc: string
  usage: string
  needs: ConvertOptionNeeds
}

export const VIDEO_CODEC_OPTIONS: VideoCodecOption[] = [
  {
    codec: 'h264',
    label: 'H.264',
    desc: '兼容性最好',
    usage: '所有设备都能播',
    needs: { encoders: ['libx264'] }
  },
  {
    codec: 'h265',
    label: 'H.265',
    desc: '体积更小，画质相近',
    usage: '新设备、省空间',
    needs: { encoders: ['libx265'] }
  }
]

export const VIDEO_CODEC_FORMATS: readonly string[] = ['.mp4', '.mkv', '.mov', '.flv']

export function videoFormatSupportsCodec(ext: string): boolean {
  return VIDEO_CODEC_FORMATS.includes(ext)
}

export interface AudioFormatOption {
  format: ConvertAudioFormat
  label: string
  extension: string
  group: string
  description: string
  needs: ConvertOptionNeeds
}

export const AUDIO_FORMAT_OPTIONS: AudioFormatOption[] = [
  { format: 'mp3', label: 'MP3', extension: '.mp3', group: '常用', description: '最常用的音频格式 · 320kbps', needs: { encoders: ['libmp3lame'] } },
  { format: 'aac', label: 'AAC', extension: '.aac', group: '常用', description: '高质量有损压缩 · 320kbps', needs: { encoders: ['aac'] } },
  { format: 'm4a', label: 'M4A', extension: '.m4a', group: '常用', description: 'Apple 设备优选 · 256kbps', needs: { encoders: ['aac'] } },
  { format: 'flac', label: 'FLAC', extension: '.flac', group: '无损', description: '开源无损压缩', needs: { encoders: ['flac'] } },
  { format: 'wav', label: 'WAV', extension: '.wav', group: '无损', description: '原始无损音频', needs: { encoders: ['pcm_s16le'] } },
  { format: 'alac', label: 'ALAC', extension: '.m4a', group: '无损', description: 'Apple 无损格式', needs: { encoders: ['alac'] } },
  { format: 'ogg', label: 'OGG', extension: '.ogg', group: '专业', description: 'Ogg Vorbis · 320kbps', needs: { encoders: ['libvorbis'] } },
  { format: 'opus', label: 'OPUS', extension: '.opus', group: '专业', description: '新一代开源编码 · 128kbps', needs: { encoders: ['libopus'] } }
]

export interface ImageFormatOption {
  format: ConvertImageFormat
  label: string
  extension: string
  caption: string
  needs: ConvertOptionNeeds
}

export const IMAGE_FORMAT_OPTIONS: ImageFormatOption[] = [
  { format: 'jpg', label: 'JPG', extension: '.jpg', caption: '哪里都能打开', needs: { encoders: ['mjpeg'] } },
  { format: 'png', label: 'PNG', extension: '.png', caption: '保留透明', needs: { encoders: ['png'] } },
  { format: 'webp', label: 'WebP', extension: '.webp', caption: '网页常用', needs: { encoders: ['libwebp'] } },
  { format: 'avif', label: 'AVIF', extension: '.avif', caption: '更小，新格式', needs: { encoders: ['libaom-av1'] } },
  { format: 'ico', label: 'ICO', extension: '.ico', caption: '图标', needs: { encoders: ['png'] } }
]

export interface PdfActionOption {
  action: 'pdf-to-jpg' | 'pdf-to-png' | 'pdf-split' | 'pdf-merge'
  label: string
  description: string
  usage: string
}

export const PDF_ACTION_OPTIONS: PdfActionOption[] = [
  { action: 'pdf-to-jpg', label: '转成 JPG', description: '每页一张图片', usage: '体积小，发平台' },
  { action: 'pdf-to-png', label: '转成 PNG', description: '每页一张图片', usage: '无损，文字更清楚' },
  { action: 'pdf-split', label: '拆成单页', description: '每页一个 PDF', usage: '只要其中几页时用' },
  { action: 'pdf-merge', label: '合并成一个', description: '按文件名顺序接起来', usage: '几份材料合成一份' }
]

/** 按宿主 ffmpeg 能力判断选项是否可用；还没探测到时一律视为可用（mock 下不阻塞渲染）。 */
export function capabilitiesAllow(
  capabilities: ConvertCapabilities,
  needs?: ConvertOptionNeeds
): boolean {
  if (!capabilities.known || needs === undefined) return true
  // 能力列表为空视为探测不完整，按未知处理，避免把全部选项隐藏
  if (capabilities.encoders.length === 0 || capabilities.filters.length === 0) return true
  const encoders = needs.encoders ?? []
  const filters = needs.filters ?? []
  if (encoders.some((name) => !capabilities.encoders.includes(name))) return false
  if (filters.some((name) => !capabilities.filters.includes(name))) return false
  return true
}

export const CONVERT_EVENT = 'qj:convert'
export const CONVERT_CAPABILITIES_EVENT = 'qj:convert-capabilities'

/** 能处理的视频扩展名（与飞剪 `gaihua/gaihua.dart` 一致）。 */
export const CONVERT_VIDEO_EXTENSIONS: readonly string[] = [
  '.mp4', '.mov', '.avi', '.mkv', '.wmv', '.flv', '.webm', '.m4v', '.3gp', '.mpeg', '.mpg', '.ts'
]

/** 能处理的图片扩展名；GIF 不按图片处理。 */
export const CONVERT_IMAGE_EXTENSIONS: readonly string[] = [
  '.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.avif', '.bmp', '.tif', '.tiff'
]

/** 能处理的音频扩展名（与密音一致）。 */
export const CONVERT_AUDIO_EXTENSIONS: readonly string[] = [
  '.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.wma', '.aiff', '.alac', '.ac3', '.amr',
  '.ape', '.au', '.mka', '.opus', '.ra', '.wv', '.aif', '.caf', '.m4b', '.oga'
]

export function extensionOfName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot <= 0 ? '' : base.slice(dot).toLowerCase()
}

/** 文件属于转换的哪一类；窗口与 core 共用，不依赖 Node 或浏览器专用模块。 */
export function convertKindForName(name: string): ConvertKind | null {
  const ext = extensionOfName(name)
  if (CONVERT_VIDEO_EXTENSIONS.includes(ext)) return 'video'
  if (CONVERT_AUDIO_EXTENSIONS.includes(ext)) return 'audio'
  if (CONVERT_IMAGE_EXTENSIONS.includes(ext)) return 'image'
  if (ext === '.pdf') return 'pdf'
  return null
}

export const PDF_RENDER_DPI = 200
export const PDF_RENDER_MAX_EDGE = 6000
export const PDF_IMAGE_MAX_EDGE = 2560

/** 页面转图片的像素尺寸（点按 72/in 换算，特别大的页面长边封顶）。 */
export function pdfRenderSize(
  widthPt: number,
  heightPt: number,
  options: { dpi?: number; maxEdge?: number } = {}
): [number, number] {
  const dpi = options.dpi ?? PDF_RENDER_DPI
  const maxEdge = options.maxEdge ?? PDF_RENDER_MAX_EDGE
  let scale = dpi / 72
  const long = widthPt > heightPt ? widthPt : heightPt
  if (long * scale > maxEdge) scale = maxEdge / long
  const px = (value: number): number => {
    const rounded = Math.round(value * scale)
    return Math.max(1, Math.min(maxEdge, rounded))
  }
  return [px(widthPt), px(heightPt)]
}

/** 图片放进 PDF 时页面的大小（点）：与图片同比例，长边 842 点，铺满整页。 */
export function pdfPageSizeForImage(width: number, height: number): [number, number] {
  const long = 842.0
  if (width <= 0 || height <= 0) return [595.0, long]
  return width >= height ? [long, (long * height) / width] : [(long * width) / height, long]
}
