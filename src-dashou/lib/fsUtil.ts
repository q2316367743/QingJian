import { randomUUID } from 'node:crypto'
import { constants as fsConstants, existsSync } from 'node:fs'
import { copyFile, link, mkdir, readdir, rm, rmdir } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { fsConclusion, shouldFallbackLink } from './fsPolicy.ts'
import { canceledError } from './util.ts'

/** 飞剪写入中的临时文件前缀：成品先写临时文件，成功后原子改名，失败或取消不留半成品。 */
export const WRITING_PREFIX = '非剪写入中_'

export function pathKey(path: string): string {
  return resolve(path).toLowerCase()
}

export function fileExistsSync(path: string): boolean {
  return existsSync(path)
}

function fsCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return ''
}

function writeError(error: unknown): unknown {
  if (error instanceof Error && error.name === 'CanceledError') return error
  const code = fsCode(error)
  if (code === '') return error
  return new Error(fsConclusion(code))
}

/** 先把临时文件落到成品位置：优先硬链接（不覆盖已有文件）；文件系统不支持硬链接时改用独占复制。 */
async function commitOutput(tempPath: string, finalPath: string): Promise<void> {
  try {
    await link(tempPath, finalPath)
    return
  } catch (error) {
    if (!shouldFallbackLink(fsCode(error))) throw error
  }
  try {
    await copyFile(tempPath, finalPath, fsConstants.COPYFILE_EXCL)
  } catch (error) {
    if (fsCode(error) !== 'EEXIST') await rm(finalPath, { force: true }).catch(() => undefined)
    throw error
  }
}

/**
 * 原子写成品：调用方拿到与成品同目录同扩展名的临时文件路径去写，
 * 写成功后优先硬链接到目标（目标已存在会失败，不会覆盖），不支持硬链接时独占复制；失败或取消只清理本次临时文件。
 */
export async function writeOutput(
  finalPath: string,
  writeTemp: (tempPath: string) => Promise<void>,
  signal?: AbortSignal
): Promise<string> {
  const dir = dirname(finalPath)
  const tempPath = join(dir, `${WRITING_PREFIX}${randomUUID()}${extname(finalPath)}`)
  try {
    await mkdir(dir, { recursive: true })
    await writeTemp(tempPath)
    if (signal?.aborted) throw canceledError()
    await commitOutput(tempPath, finalPath)
    if (signal?.aborted) {
      await rm(finalPath, { force: true }).catch(() => undefined)
      throw canceledError()
    }
    return finalPath
  } catch (error) {
    throw writeError(error)
  } finally {
    await rm(tempPath, { force: true }).catch(() => undefined)
  }
}

/** 原样复制一份成品（音量已达标时批处理保留原文件）。 */
export function copyOutput(source: string, finalPath: string, signal?: AbortSignal): Promise<string> {
  return writeOutput(finalPath, (tempPath) => copyFile(source, tempPath), signal)
}

/** 在同一父目录下新建不重名的文件夹：`名字`、`名字_2`、`名字_3`… */
export async function createUniqueFolder(base: string, name: string): Promise<string> {
  for (let index = 0; index <= 1000; index += 1) {
    const candidate = join(base, index === 0 ? name : `${name}_${index + 1}`)
    if (existsSync(candidate)) continue
    try {
      await mkdir(candidate, { recursive: true })
      return candidate
    } catch (error) {
      throw writeError(error)
    }
  }
  throw new Error('同一目录下同名文件夹太多，无法保存结果。')
}

export async function removeIfEmpty(dir: string): Promise<void> {
  const entries = await readdir(dir).catch(() => null)
  if (entries !== null && entries.length === 0) {
    await rmdir(dir).catch(() => undefined)
  }
}
