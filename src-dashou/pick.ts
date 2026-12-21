import { basename, join, resolve } from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import type { PluginContext } from '@dashou/core'
import type { PickedResult, PickedVideo } from './types'
import { WATERMARK_IMAGE_EXTENSIONS, WATERMARK_VIDEO_EXTENSIONS } from './contracts/watermark.ts'
import type { OrganizePickSourceResult } from './contracts/organize.ts'
import type { CameraPickResult } from './contracts/camera.ts'
import { AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, isSoundFile } from './features/sound/rules.ts'
import { IMAGE_EXTENSIONS, convertKindOf } from './features/convert/rules-media.ts'
import { gaihuaVideoExtensions } from './features/convert/rules-video.ts'
import { FILTER_AUDIO_EXTENSIONS, FILTER_VIDEO_EXTENSIONS, isFilterMedia, isFilterOutput } from './features/filter/rules.ts'
import { SPLIT_VIDEO_EXTENSIONS } from './features/split/rules.ts'
import { collectCamera } from './features/camera/collect.ts'
import { isWatermarkVideo } from './features/watermark/rules.ts'
import {
  SUBTITLE_SCRIPT_EXTENSIONS,
  isSubtitleScriptFile,
  isSubtitleSource
} from './features/asr/subtitle.ts'

const MAX_FILES = 500
const MAX_DEPTH = 3

async function fileOf(path: string): Promise<PickedVideo | null> {
  try {
    const info = await stat(path)
    if (!info.isFile()) return null
    return { path, name: basename(path), size: info.size }
  } catch {
    return null
  }
}

/** 密音选择入口：视频和音频都能选（函数名沿用 v1 `pickVideos` 以保持窗口 API 不变）。 */
export async function pickVideos(
  ctx: PluginContext,
  kind: 'files' | 'folder'
): Promise<PickedResult> {
  if (kind === 'folder') {
    const picked = await ctx.dialog.open({
      title: '选择包含视频或音频的文件夹',
      directory: true,
      multiple: false
    })
    const folder = picked[0]
    if (!folder) return { files: [], skipped: 0, canceled: true }
    const paths = await collectSoundFiles(folder)
    const files: PickedVideo[] = []
    for (const path of paths) {
      const file = await fileOf(path)
      if (file) files.push(file)
    }
    return { files, skipped: 0, canceled: false }
  }

  const picked = await ctx.dialog.open({
    title: '选择视频或音频',
    directory: false,
    multiple: true,
    filters: [
      {
        name: '视频和音频',
        extensions: [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS].map((ext) => ext.slice(1))
      }
    ]
  })
  if (picked.length === 0) return { files: [], skipped: 0, canceled: true }
  const files: PickedVideo[] = []
  let skipped = 0
  for (const path of picked) {
    const file = isSoundFile(path) ? await fileOf(path) : null
    if (file) files.push(file)
    else skipped += 1
  }
  return { files, skipped, canceled: false }
}

async function collectSoundFiles(root: string): Promise<string[]> {
  const result: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || result.length >= MAX_FILES) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.') || result.length >= MAX_FILES) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (entry.isFile() && isSoundFile(entry.name)) result.push(full)
    }
  }
  await walk(root, 0)
  return result
}

/** 转换选择入口：视频、音频、图片、PDF 都能选。 */
export async function pickConvertFiles(
  ctx: PluginContext,
  kind: 'files' | 'folder'
): Promise<PickedResult> {
  if (kind === 'folder') {
    const picked = await ctx.dialog.open({
      title: '选择包含要转换文件的文件夹',
      directory: true,
      multiple: false
    })
    const folder = picked[0]
    if (!folder) return { files: [], skipped: 0, canceled: true }
    const result: string[] = []
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > MAX_DEPTH || result.length >= MAX_FILES) return
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        if (entry.name.startsWith('.') || result.length >= MAX_FILES) continue
        const full = join(dir, entry.name)
        if (entry.isDirectory()) await walk(full, depth + 1)
        else if (entry.isFile() && convertKindOf(entry.name) !== null) result.push(full)
      }
    }
    await walk(folder, 0)
    const files: PickedVideo[] = []
    let skipped = 0
    for (const path of result) {
      const file = await fileOf(path)
      if (file) files.push(file)
      else skipped += 1
    }
    return { files, skipped, canceled: false }
  }
  const extensions = new Set<string>([
    ...gaihuaVideoExtensions,
    ...AUDIO_EXTENSIONS,
    ...IMAGE_EXTENSIONS,
    '.pdf'
  ])
  const picked = await ctx.dialog.open({
    title: '选择要转换的文件',
    directory: false,
    multiple: true,
    filters: [{ name: '可转换的文件', extensions: [...extensions].map((ext) => ext.replace(/^\./, '')) }]
  })
  if (picked.length === 0) return { files: [], skipped: 0, canceled: true }
  const files: PickedVideo[] = []
  let skipped = 0
  for (const path of picked) {
    const file = convertKindOf(path) !== null ? await fileOf(path) : null
    if (file) files.push(file)
    else skipped += 1
  }
  return { files, skipped, canceled: false }
}

/** 过滤选择入口：只选视频或音频，目录递归时跳过本模块的成品与导出目录。 */
export async function pickFilterFiles(
  ctx: PluginContext,
  kind: 'files' | 'folder'
): Promise<PickedResult> {
  if (kind === 'folder') {
    const picked = await ctx.dialog.open({
      title: '选择包含视频或音频的文件夹',
      directory: true,
      multiple: false
    })
    const folder = picked[0]
    if (!folder) return { files: [], skipped: 0, canceled: true }
    const root = resolve(folder)
    const result: string[] = []
    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > MAX_DEPTH || result.length >= MAX_FILES) return
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        if (entry.name.startsWith('.') || result.length >= MAX_FILES) continue
        const full = join(dir, entry.name)
        if (isFilterOutput(full, { root })) continue
        if (entry.isDirectory()) await walk(full, depth + 1)
        else if (entry.isFile() && isFilterMedia(entry.name)) result.push(full)
      }
    }
    await walk(root, 0)
    const files: PickedVideo[] = []
    for (const path of result) {
      const file = await fileOf(path)
      if (file) files.push(file)
    }
    return { files, skipped: 0, canceled: false }
  }
  const extensions = [...FILTER_VIDEO_EXTENSIONS, ...FILTER_AUDIO_EXTENSIONS].map((ext) => ext.replace(/^\./, ''))
  const picked = await ctx.dialog.open({
    title: '选择要过滤的视频或音频',
    directory: false,
    multiple: true,
    filters: [{ name: '视频和音频', extensions }]
  })
  if (picked.length === 0) return { files: [], skipped: 0, canceled: true }
  const files: PickedVideo[] = []
  let skipped = 0
  for (const path of picked) {
    const file = isFilterMedia(path) ? await fileOf(path) : null
    if (file) files.push(file)
    else skipped += 1
  }
  return { files, skipped, canceled: false }
}

/** 分割选择入口：单个视频（只选一个，限视频扩展名）或包含视频的文件夹。 */
export async function pickSplitVideo(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择要分割的视频',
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

export async function pickSplitFolder(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择包含视频的文件夹',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

export async function pickSplitOutputDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择输出文件夹',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

export async function pickConvertOutputDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择输出文件夹',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

/** 整理选择入口：只选一个要整理的文件夹。 */
export async function pickOrganizeSource(ctx: PluginContext): Promise<OrganizePickSourceResult> {
  const picked = await ctx.dialog.open({
    title: '选择要整理的文件夹',
    directory: true,
    multiple: false
  })
  const folder = picked[0]
  if (!folder) return { canceled: true, root: '', name: '' }
  const target = resolve(folder)
  return { canceled: false, root: target, name: basename(target) }
}

/** 混剪选择入口：素材目录与导出目录都只选一个文件夹。 */
export async function pickMixSourceDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择素材目录',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

export async function pickMixExportDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择导出文件夹',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

/** 合并选择入口：多选要合并的视频，或选保存位置。 */
export async function pickMergeVideos(ctx: PluginContext): Promise<string[]> {
  return ctx.dialog.open({
    title: '选择要合并的视频',
    directory: false,
    multiple: true,
    filters: [
      {
        name: '视频',
        extensions: SPLIT_VIDEO_EXTENSIONS.map((ext) => ext.replace(/^\./, ''))
      }
    ]
  })
}

export async function pickMergeExportDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择保存位置',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

/** 机位选择入口：同一场的多个视频/录音，或装着它们的文件夹（按文件夹归组设备）。 */
export async function pickCamera(
  ctx: PluginContext,
  kind: 'files' | 'folder'
): Promise<CameraPickResult> {
  const picked =
    kind === 'folder'
      ? await ctx.dialog.open({
          title: '选择包含视频或录音的文件夹',
          directory: true,
          multiple: false
        })
      : await ctx.dialog.open({
          title: '选择同一场录的视频或录音',
          directory: false,
          multiple: true,
          filters: [
            {
              name: '视频和音频',
              extensions: [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS].map((ext) => ext.slice(1))
            }
          ]
        })
  if (picked.length === 0) return { canceled: true, files: [], skipped: 0 }
  const collected = await collectCamera(picked)
  return { canceled: false, files: collected.files, skipped: collected.skipped }
}

export async function pickCameraExportDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择保存位置',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}


export interface WatermarkCollectedPaths {
  paths: string[]
  skipped: number
}

/** 水印选择入口：选多个视频（只留支持的视频扩展名）。 */
export async function pickWatermarkVideos(
  ctx: PluginContext,
  kind: 'files' | 'folder'
): Promise<{ canceled: boolean; paths: string[]; skipped: number }> {
  const picked =
    kind === 'folder'
      ? await ctx.dialog.open({
          title: '选择包含视频的文件夹',
          directory: true,
          multiple: false
        })
      : await ctx.dialog.open({
          title: '选择要加水印的视频',
          directory: false,
          multiple: true,
          filters: [
            {
              name: '视频',
              extensions: WATERMARK_VIDEO_EXTENSIONS.map((ext) => ext.replace(/^\./, ''))
            }
          ]
        })
  if (picked.length === 0) return { canceled: true, paths: [], skipped: 0 }
  const collected = await collectWatermarkPaths(picked)
  return { canceled: false, paths: collected.paths, skipped: collected.skipped }
}

/** 收集拖入或选中的文件与文件夹里的视频；文件夹最多 3 层、500 个文件，跳过隐藏项。 */
export async function collectWatermarkPaths(
  inputs: readonly string[]
): Promise<WatermarkCollectedPaths> {
  const paths: string[] = []
  let skipped = 0
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || paths.length >= MAX_FILES) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.') || paths.length >= MAX_FILES) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (entry.isFile() && isWatermarkVideo(entry.name)) paths.push(full)
    }
  }
  for (const raw of inputs) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const path = resolve(raw)
    const info = await stat(path).catch(() => null)
    if (info === null) {
      skipped += 1
      continue
    }
    if (info.isDirectory()) {
      await walk(path, 0)
    } else if (info.isFile() && isWatermarkVideo(path)) {
      paths.push(path)
    } else {
      skipped += 1
    }
  }
  return { paths, skipped }
}

/** 选一张水印图片（一次一张）。 */
export async function pickWatermarkImage(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择水印图片',
    directory: false,
    multiple: false,
    filters: [
      {
        name: '图片',
        extensions: WATERMARK_IMAGE_EXTENSIONS.map((ext) => ext.replace(/^\./, ''))
      }
    ]
  })
  return picked[0] ?? null
}

/** 选保存成片的位置。 */
export async function pickWatermarkExportDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择保存位置',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

/** 字幕选择入口：选一个视频或音频。 */
export async function pickSubtitleSource(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择要识别的视频或音频',
    directory: false,
    multiple: false,
    filters: [
      {
        name: '视频和音频',
        extensions: [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS].map((ext) => ext.replace(/^\./, ''))
      }
    ]
  })
  return picked[0] ?? null
}

/** 选择一份口播稿文件。 */
export async function pickSubtitleScript(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '导入口播稿',
    directory: false,
    multiple: false,
    filters: [
      {
        name: '口播稿',
        extensions: [...SUBTITLE_SCRIPT_EXTENSIONS].map((ext) => ext.replace(/^\./, ''))
      }
    ]
  })
  return picked[0] ?? null
}

/** 选字幕保存位置。 */
export async function pickSubtitleExportDir(ctx: PluginContext): Promise<string | null> {
  const picked = await ctx.dialog.open({
    title: '选择字幕保存位置',
    directory: true,
    multiple: false
  })
  return picked[0] ?? null
}

export interface SubtitleCollectedPaths {
  sources: string[]
  scripts: string[]
  skipped: number
}

/** 收集拖入的文件：支持的音视频作为识别源，txt/md/srt 作为口播稿，其余（含文件夹）跳过。 */
export async function collectSubtitlePaths(
  inputs: readonly string[]
): Promise<SubtitleCollectedPaths> {
  const sources: string[] = []
  const scripts: string[] = []
  let skipped = 0
  for (const raw of inputs) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    const path = resolve(raw)
    const info = await stat(path).catch(() => null)
    if (info === null) {
      skipped += 1
      continue
    }
    if (info.isFile() && isSubtitleSource(path)) sources.push(path)
    else if (info.isFile() && isSubtitleScriptFile(path)) scripts.push(path)
    else skipped += 1
  }
  return { sources, scripts, skipped }
}
