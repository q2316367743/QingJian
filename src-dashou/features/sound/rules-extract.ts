/**
 * 密音提取音频规则（移植自飞剪 `miyin.dart`）：格式定义、参数与批量目录命名。
 * 纯函数、无 I/O；其余密音规则由 `rules.ts` 统一再导出，测试与 service 共用。
 */

export type AudioFormat = 'mp3' | 'aac' | 'm4a' | 'flac' | 'wav' | 'alac' | 'ogg' | 'opus'

const AUDIO_FORMAT_EXTENSION: Record<AudioFormat, string> = {
  mp3: '.mp3',
  aac: '.aac',
  m4a: '.m4a',
  flac: '.flac',
  wav: '.wav',
  alac: '.m4a',
  ogg: '.ogg',
  opus: '.opus'
}

// ---------------------------------------------------------------------------
// 提取音频（miyin.dart）：默认导出 44.1kHz 双声道 16-bit WAV，超 4GB 自动 RF64
// ---------------------------------------------------------------------------

export const ALIGN_FILTER = 'aresample=async=1:first_pts=0'

export function audioFormatExtension(format: AudioFormat | null | undefined): string {
  return format ? AUDIO_FORMAT_EXTENSION[format] : '.wav'
}

function genericAudioCodecArgs(codec: string): string[] {
  return ['-acodec', codec, '-ar', '44100', '-ab', '320k', '-ac', '2']
}

/** 飞剪 `_codecArgs`：格式转换与提取音频共用（首版只用到 wav 分支）。 */
export function audioFormatCodecArgs(format: AudioFormat, sourceBits?: number): string[] {
  const hiRes = (sourceBits ?? 16) > 16
  switch (format) {
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart']
    case 'alac':
      return ['-c:a', 'alac', '-sample_fmt', hiRes ? 's32p' : 's16p', '-f', 'ipod']
    case 'flac':
      return ['-c:a', 'flac', '-sample_fmt', hiRes ? 's32' : 's16']
    case 'wav':
      return ['-c:a', hiRes ? 'pcm_s24le' : 'pcm_s16le', '-rf64', 'auto']
    case 'opus':
      return [
        '-af',
        'aformat=channel_layouts=mono|stereo|3.0|quad|5.0|5.1|6.1|7.1',
        '-c:a',
        'libopus',
        '-b:a',
        '128k',
        '-vbr',
        'on',
        '-compression_level',
        '10'
      ]
    case 'mp3':
      return genericAudioCodecArgs('libmp3lame')
    case 'aac':
      return genericAudioCodecArgs('aac')
    case 'ogg':
      return genericAudioCodecArgs('libvorbis')
  }
}

export function extractAudioArgs(options: {
  input: string
  output: string
  format?: AudioFormat | null
  sourceBits?: number
}): string[] {
  const { input, output, format, sourceBits } = options
  if (format === null || format === undefined || format === 'wav') {
    return [
      '-y',
      '-i',
      input,
      '-vn',
      '-sn',
      '-dn',
      '-af',
      ALIGN_FILTER,
      '-acodec',
      'pcm_s16le',
      '-ar',
      '44100',
      '-ac',
      '2',
      '-rf64',
      'auto',
      output
    ]
  }
  const codec = audioFormatCodecArgs(format, sourceBits)
  // 编码参数自带滤镜（OPUS 换声道布局）时接在对齐后面，两个 -af 只会生效后一个。
  const af = codec.indexOf('-af')
  const filters = af < 0 ? ALIGN_FILTER : `${ALIGN_FILTER},${codec[af + 1]}`
  const rest = af < 0 ? codec : [...codec.slice(0, af), ...codec.slice(af + 2)]
  return ['-y', '-i', input, '-vn', '-sn', '-dn', '-af', filters, ...rest, output]
}

export const MIYIN_BATCH_FOLDER_PREFIX = '非丨觅音导出'

export function timestampedFolderName(prefix: string, now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `${prefix}_${date}_${time}`
}

