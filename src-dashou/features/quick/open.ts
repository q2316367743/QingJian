import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { probeSplitMedia } from '../split/media.ts'
import { SPLIT_VIDEO_EXTENSIONS, isSplitVideo } from '../split/rules.ts'
import { preparePreviewLink } from './media.ts'
import type { QuickSource } from './rules.ts'

/** 返回可交给声明式路由的预览文件路径（相对插件数据目录）；无效时返回 null。 */
export function previewRouteFile(dataRoot: string, previewPath: string | null): string | null {
  if (previewPath === null) return null
  const file = relative(dataRoot, previewPath)
  if (file === '' || file === '.' || file.startsWith('..') || isAbsolute(file)) return null
  return file
}

export interface QuickPreparedSource {
  source: QuickSource
  notice: string
}

export interface OpenQuickSourceOptions {
  bridge: FfmpegBridge
  sessionRoot: string
  paths: readonly unknown[]
  signal: AbortSignal
  setText: (text: string) => void
}

function secondsOfProbe(probe: {
  durationSeconds: number
  videoDurationSeconds: number
}): number {
  if (probe.videoDurationSeconds > 0) return probe.videoDurationSeconds
  return probe.durationSeconds
}

async function removeDir(dir: string): Promise<void> {
  if (dir !== '') await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}

/** 校验来源、准备数据目录下的预览副本并探测视频信息；取消时返回 null 并清理会话目录。 */
export async function openQuickSource(
  options: OpenQuickSourceOptions
): Promise<QuickPreparedSource | null> {
  let dir = ''
  try {
    const valid: string[] = []
    for (const raw of options.paths) {
      if (typeof raw !== 'string' || raw.trim() === '') continue
      const path = resolve(raw)
      const info = await stat(path).catch(() => null)
      if (info !== null && info.isFile() && isSplitVideo(path)) valid.push(path)
    }
    const sourcePath = valid[0]
    if (sourcePath === undefined) throw new Error('请选择一个视频文件。')
    if (options.signal.aborted) return null
    dir = join(options.sessionRoot, randomUUID())
    await mkdir(dir, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    if (options.signal.aborted) {
      await removeDir(dir)
      return null
    }
    const ext = extname(sourcePath).toLowerCase() || '.mp4'
    const previewPath = join(dir, `source${ext}`)
    await preparePreviewLink(sourcePath, previewPath)
    if (options.signal.aborted) {
      await removeDir(dir)
      return null
    }
    options.setText('正在读取视频信息…')
    const probe = await probeSplitMedia(options.bridge, sourcePath, options.signal)
    if (options.signal.aborted) {
      await removeDir(dir)
      return null
    }
    const seconds = probe === null ? 0 : secondsOfProbe(probe)
    if (probe === null || !probe.hasVideo || seconds <= 0) {
      throw new Error('读不出这个视频，请换一个再试。')
    }
    const width =
      probe.displayWidth > 0 ? probe.displayWidth : probe.width > 0 ? probe.width : undefined
    const height =
      probe.displayHeight > 0 ? probe.displayHeight : probe.height > 0 ? probe.height : undefined
    const source: QuickSource = {
      path: sourcePath,
      name: basename(sourcePath),
      duration: seconds,
      hasAudio: probe.hasAudio,
      startOffset: probe.startOffset,
      width,
      height,
      previewPath,
      sessionDir: dir
    }
    const notice = valid.length > 1 ? `一次只剪一个视频，已使用「${source.name}」。` : ''
    return { source, notice }
  } catch (error) {
    await removeDir(dir)
    if (options.signal.aborted) return null
    throw error
  }
}

export async function pickQuickVideo(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择要剪的视频',
    directory: false,
    multiple: false,
    filters: [
      {
        name: '视频',
        extensions: SPLIT_VIDEO_EXTENSIONS.map((ext) => ext.replace(/^\./, ''))
      }
    ]
  })
  return picked[0] ?? null
}

export async function pickQuickExportDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择保存位置',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

export async function defaultQuickExportRoot(): Promise<string> {
  const desktop = join(homedir(), 'Desktop')
  const info = await stat(desktop).catch(() => null)
  if (info !== null && info.isDirectory()) return desktop
  return homedir()
}
