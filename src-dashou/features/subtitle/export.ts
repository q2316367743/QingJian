import { rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { canceledError } from '../../lib/util.ts'
import { createUniqueFolder, removeIfEmpty, writeOutput } from '../../lib/fsUtil.ts'
import {
  buildSrt,
  buildTxt,
  subtitleExportFolderName,
  subtitleTitleFileName,
  type SubtitleLine
} from '../asr/subtitle.ts'

export interface SubtitleExportInput {
  exportRoot: string
  sourceName: string
  lines: SubtitleLine[]
  record: string | null
  signal: AbortSignal
}

export interface SubtitleExportFiles {
  folder: string
  folderName: string
  srtPath: string
  srtName: string
  txtPath: string
  txtName: string
  fixesPath: string
  fixesName: string
  text: string
  title: string
}

/** 在独占目录里原子写出 SRT、TXT 和可选的校对记录；失败或取消时清掉本次已写的文件与空目录。 */
export async function writeSubtitleExport(input: SubtitleExportInput): Promise<SubtitleExportFiles> {
  const { exportRoot, sourceName, lines, record, signal } = input
  const title = subtitleTitleFileName(sourceName)
  const folder = await createUniqueFolder(exportRoot, subtitleExportFolderName(new Date()))
  const srtPath = join(folder, `${title}.srt`)
  const txtPath = join(folder, `${title}.txt`)
  const fixesPath = record === null ? '' : join(folder, `${title}-校对记录.txt`)
  const text = buildTxt(lines)
  const targets = fixesPath === '' ? [srtPath, txtPath] : [srtPath, txtPath, fixesPath]
  try {
    await writeOutput(srtPath, (temp) => writeFile(temp, buildSrt(lines), 'utf8'), signal)
    await writeOutput(txtPath, (temp) => writeFile(temp, text, 'utf8'), signal)
    if (fixesPath !== '') {
      await writeOutput(fixesPath, (temp) => writeFile(temp, record ?? '', 'utf8'), signal)
    }
    if (signal.aborted) throw canceledError()
    return {
      folder,
      folderName: basename(folder),
      srtPath,
      srtName: basename(srtPath),
      txtPath,
      txtName: basename(txtPath),
      fixesPath,
      fixesName: fixesPath === '' ? '' : basename(fixesPath),
      text,
      title
    }
  } catch (error) {
    await Promise.all(targets.map((target) => rm(target, { force: true }))).catch(() => undefined)
    await removeIfEmpty(folder)
    throw error
  }
}
