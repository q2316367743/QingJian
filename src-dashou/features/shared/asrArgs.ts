/** 本地语音识别用的音频参数：16kHz 单声道 16 位 PCM 原始数据（不带文件头）。 */
export function asrAudioArgs(input: string, output: string): string[] {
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
    '-vn',
    '-ar',
    '16000',
    '-ac',
    '1',
    '-f',
    's16le',
    '-c:a',
    'pcm_s16le',
    output
  ]
}
