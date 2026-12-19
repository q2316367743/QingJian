import { isAudioFile, isVideoFile, lowerExtension } from '../sound/rules.ts'

/** 一句字幕，单位秒。 */
export interface SubtitleLine {
  start: number
  end: number
  text: string
}

/** 本地拖入支持的格式：轻剪能处理的常见音视频。 */
export function isSubtitleSource(path: string): boolean {
  return isVideoFile(path) || isAudioFile(path)
}

/** 字幕支持导入的口播稿扩展名。 */
export const SUBTITLE_SCRIPT_EXTENSIONS = new Set(['.txt', '.md', '.srt'])

export function isSubtitleScriptFile(path: string): boolean {
  return SUBTITLE_SCRIPT_EXTENSIONS.has(lowerExtension(path))
}

/** SRT 时间戳 `HH:MM:SS,mmm`。 */
export function srtTimestamp(seconds: number): string {
  const raw = Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0
  const ms = Math.min(2 ** 52, Math.max(0, raw))
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  const milli = ms % 1000
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${two(h)}:${two(m)}:${two(s)},${String(milli).padStart(3, '0')}`
}

/** SRT 内容：序号、时间、文字、空行。 */
export function buildSrt(lines: SubtitleLine[]): string {
  return lines
    .map((line, index) => `${index + 1}\n${srtTimestamp(line.start)} --> ${srtTimestamp(line.end)}\n${line.text}\n\n`)
    .join('')
}

/** TXT 内容：每句一行。 */
export function buildTxt(lines: SubtitleLine[]): string {
  return lines.map((line) => line.text).join('\n')
}

/** 每次导出一个新目录：`非丨已提取_20261129_183005`。 */
export function subtitleExportFolderName(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0')
  return `非丨已提取_${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}_${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

/** 导出文件名用的标题：非法字符替换、控制字符去掉、最多 100 字，末尾的点和空格去掉，避开保留名。 */
export function subtitleTitleFileName(title: string | null | undefined): string {
  let cleaned = (title ?? '').trim().replace(/[\x00-\x1f]/g, '')
  cleaned = cleaned.replace(/[\\/:*?"<>|#]/g, '_')
  if (cleaned.length > 100) cleaned = cleaned.slice(0, 100)
  cleaned = cleaned.replace(/[. ]+$/, '')
  if (cleaned === '') return 'video'
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned)) cleaned = `${cleaned}_`
  return cleaned
}
