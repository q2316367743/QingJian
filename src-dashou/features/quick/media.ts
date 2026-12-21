import { copyFile, link, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { fsConclusion, shouldFallbackLink } from '../../lib/fsPolicy.ts'
import { canceledError } from '../../lib/util.ts'
import { pcmPeaks, quickWaveArgs } from './rules.ts'

function fsCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return ''
}

/**
 * 把源视频硬链到插件数据目录下的会话副本，经声明式路由供窗口预览播放（同卷零拷贝，不申请原路径权限）；
 * 跨卷或文件系统不支持硬链时回退为复制。
 */
export async function preparePreviewLink(sourcePath: string, targetPath: string): Promise<void> {
  try {
    await link(sourcePath, targetPath)
    return
  } catch (error) {
    const code = fsCode(error)
    if (!shouldFallbackLink(code)) throw new Error(fsConclusion(code === '' ? 'EIO' : code))
  }
  try {
    await copyFile(sourcePath, targetPath)
  } catch (error) {
    await rm(targetPath, { force: true }).catch(() => undefined)
    const code = fsCode(error)
    throw new Error(fsConclusion(code === '' ? 'EIO' : code))
  }
}

/** 解码音频到临时 PCM 文件后分桶算波形峰值；没有音轨或读取失败时返回空数组。 */
export async function extractWaveform(
  bridge: FfmpegBridge,
  input: string,
  dir: string,
  startOffset: number,
  duration: number,
  signal: AbortSignal,
  buckets: number
): Promise<number[]> {
  const pcmPath = join(dir, 'wave.pcm')
  try {
    const result = await bridge.run(
      quickWaveArgs(input, pcmPath, startOffset, duration),
      signal,
      { maxLogBytes: 16 * 1024 }
    )
    if (signal.aborted) throw canceledError()
    if (result.code !== 0) return []
    const info = await stat(pcmPath).catch(() => null)
    if (info === null || info.size < 2) return []
    const bytes = await readFile(pcmPath)
    return pcmPeaks(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), buckets)
  } finally {
    await rm(pcmPath, { force: true }).catch(() => undefined)
  }
}
