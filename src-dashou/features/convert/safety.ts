import { basename, dirname, resolve } from 'node:path'
import { pathKey } from '../../lib/fsUtil.ts'

/**
 * 转换模块的路径与写入净化规则（纯函数、不读写文件）：
 * 路径白名单归一、输出名 / 后缀校验、输出目录边界与手动任务取消判定。
 */

/** 把传入路径规范成白名单比较用的键；空值或含 NUL 返回 null。 */
export function allowedPathKey(path: unknown): string | null {
  if (typeof path !== 'string' || path.trim() === '' || path.includes('\0')) return null
  return pathKey(path)
}

export function isAllowedPath(path: unknown, allowed: ReadonlySet<string>): boolean {
  const key = allowedPathKey(path)
  return key !== null && allowed.has(key)
}

/** 判断路径是否命中候选列表中的任意一项（按规范化路径键比较）。 */
export function matchesAnyPath(path: unknown, candidates: readonly unknown[]): boolean {
  const key = allowedPathKey(path)
  if (key === null) return false
  return candidates.some((item) => allowedPathKey(item) === key)
}

/** 记录 convertPick 得到的来源文件与输出目录，提供规范化白名单校验。 */
export class PathAllowlist {
  private readonly sources = new Set<string>()
  private readonly outputDirs = new Set<string>()

  rememberSources(paths: readonly unknown[]): void {
    for (const path of paths) {
      const key = allowedPathKey(path)
      if (key !== null) this.sources.add(key)
    }
  }

  rememberOutputDir(dir: unknown): void {
    const key = allowedPathKey(dir)
    if (key !== null) this.outputDirs.add(key)
  }

  isSource(path: unknown): boolean {
    return isAllowedPath(path, this.sources)
  }

  isOutputDir(path: unknown): boolean {
    return isAllowedPath(path, this.outputDirs)
  }
}

/** 单个文件名 / 后缀片段：拒绝空名、`.`、`..`、路径分隔符与 NUL。 */
export function isSafeNamePart(value: unknown): boolean {
  if (typeof value !== 'string') return false
  if (value.trim() === '' || value === '.' || value === '..') return false
  if (value.includes('/') || value.includes('\\') || value.includes('\0')) return false
  if (value.includes('..')) return false
  return true
}

/** 输出后缀允许为空；非空时按文件名片段校验。 */
export function isSafeSuffix(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return value === '' || isSafeNamePart(value)
}

/**
 * 取输入路径最终的基名用于输出命名：出现 `..` 路径段、空名、目录本身或不可用字符时返回 null。
 * 只做命名校验；是否属于当前任务 / 白名单由调用方另行判断。
 */
export function safeBaseName(input: unknown): string | null {
  if (typeof input !== 'string' || input.trim() === '' || input.includes('\0')) return null
  if (input.endsWith('/') || input.endsWith('\\')) return null
  const parts = input.split(/[\\/]/)
  if (parts.some((part) => part === '..')) return null
  const base = basename(input.replace(/\\/g, '/'))
  if (base === '' || base === '.' || base === '..') return null
  if (!isSafeNamePart(base)) return null
  return base
}

/** 输出成品必须直接落在目标任务输出目录内（不接受子目录、上级目录或目录外路径）。 */
export function isDirectChild(folder: string, candidate: string): boolean {
  if (typeof folder !== 'string' || typeof candidate !== 'string') return false
  const dir = resolve(folder)
  const target = resolve(candidate)
  return target !== dir && dirname(target) === dir
}

/** 手动任务写入 / 改名提交后若已取消、任务结束或不再是运行中，就丢弃成品，不写入任务状态。 */
export function shouldDiscardManualOutput(state: {
  aborted: boolean
  jobStatus: string
  taskActive: boolean
}): boolean {
  return state.aborted || !state.taskActive || state.jobStatus !== 'running'
}
