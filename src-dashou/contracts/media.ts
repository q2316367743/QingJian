/** 音频扩展名（窗口与 core 共用：密音、转换后台与字幕页音频图标保持同一集合）。 */
export const AUDIO_FILE_EXTENSIONS: readonly string[] = [
  '.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.wma', '.aiff',
  '.alac', '.ac3', '.amr', '.ape', '.au', '.mka', '.opus', '.ra', '.wv',
  '.aif', '.caf', '.m4b', '.oga'
]

const AUDIO_FILE_EXTENSION_SET = new Set(AUDIO_FILE_EXTENSIONS)

/** 从文件名取小写扩展名（含点）；没有扩展名返回空串。 */
export function fileExtensionOfName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot <= 0 ? '' : base.slice(dot).toLowerCase()
}

/** 按文件名判断是不是音频；窗口侧与 core 共用同一集合，不依赖 Node。 */
export function isAudioFileName(name: string): boolean {
  return AUDIO_FILE_EXTENSION_SET.has(fileExtensionOfName(name))
}
