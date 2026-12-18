import { constants as fsConstants } from 'node:fs'
import { copyFile, mkdir, rename, rm, stat, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { ORGANIZE_OUTPUT_FOLDER } from '../../contracts/organize.ts'
import type { OrganizeFailedMove, OrganizeMoveResult, OrganizeResult } from '../../contracts/organize.ts'
import { fsConclusion } from '../../lib/fsPolicy.ts'
import { fileExistsSync, pathKey } from '../../lib/fsUtil.ts'
import { CanceledError, conclusionText } from '../../lib/util.ts'
import { isSameFile, organizeSameContent } from './scanner.ts'
import { tidyCleanFolder, tidyDefaultFolder } from './rules.ts'
import { tidyFreePath, tidyMoves, tidyPairDrop, tidyTrashed, type TidyPlan } from './rules-plan.ts'

export interface OrganizeMoveRuntime {
  root: string
  plan: TidyPlan
  sizes: Map<string, number>
  signal: AbortSignal
  onProgress: (done: number, total: number) => void
  log: (message: string) => void
}

function fsCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') return error.code
  return ''
}

async function directoryExists(path: string): Promise<boolean> {
  try {
    const info = await stat(path)
    return info.isDirectory()
  } catch {
    return false
  }
}

/** 改名优先；跨卷（EXDEV）改成独占复制再删源文件；目标被占用时换一个不重名的名字。 */
async function moveOne(from: string, to: string): Promise<string> {
  let target = to
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (fileExistsSync(target)) {
      target = tidyFreePath(dirname(target), basename(target), fileExistsSync)
    }
    await mkdir(dirname(target), { recursive: true })
    try {
      await rename(from, target)
      return target
    } catch (error) {
      const code = fsCode(error)
      if (code === 'EXDEV') {
        try {
          await copyFile(from, target, fsConstants.COPYFILE_EXCL)
        } catch (copyError) {
          const copyCode = fsCode(copyError)
          if (copyCode === 'EEXIST' || copyCode === 'ENOTEMPTY') continue
          throw new Error(fsConclusion(copyCode))
        }
        try {
          await unlink(from)
        } catch (unlinkError) {
          await rm(target, { force: true }).catch(() => undefined)
          throw new Error(fsConclusion(fsCode(unlinkError)))
        }
        return target
      }
      if (code === 'EEXIST' || code === 'ENOTEMPTY') continue
      throw new Error(fsConclusion(code))
    }
  }
  throw new Error('同名文件太多，没能放进文件夹。')
}

async function keepStillThere(from: string, kept: string): Promise<boolean> {
  const [source, target] = await Promise.all([stat(from), stat(kept)])
  if (!source.isFile() || !target.isFile() || isSameFile(source, target)) return false
  return true
}

/** 按方案挪文件：先理进文件夹，再进待删；待删前核对要留的那份还在且没变。失败逐项记录，不中断其他项。 */
export async function executeOrganizeMoves(runtime: OrganizeMoveRuntime): Promise<OrganizeResult> {
  const { plan, root, signal } = runtime
  const dest = join(root, ORGANIZE_OUTPUT_FOLDER)
  const clean = tidyCleanFolder(plan.folder)
  const folderDir = join(dest, clean === '' ? tidyDefaultFolder(plan.batch) : clean)
  const trashDir = join(dest, '待删')
  const moved: OrganizeMoveResult[] = []
  const failed: OrganizeFailedMove[] = []
  let trashBytes = 0
  let canceled = false
  if (signal.aborted) {
    return {
      folderPath: '',
      folderName: '',
      trashPath: '',
      moved,
      trashBytes,
      failed,
      canceled: true
    }
  }
  const moves = tidyMoves(plan, dest, { exists: fileExistsSync })
  const trashed = new Set(tidyTrashed(plan).map((f) => f.path))
  const dupKeep = new Map<string, string>()
  for (const dup of plan.dups) dupKeep.set(dup.file.path, dup.same.path)
  const pairKeep = new Map<string, string>()
  for (const pair of plan.pairs) {
    const drop = tidyPairDrop(pair)
    if (drop !== null && pair.keepPath !== null) pairKeep.set(drop.path, pair.keepPath)
  }
  const movedTo = new Map<string, string>()
  const total = moves.length
  runtime.onProgress(0, total)
  for (let index = 0; index < moves.length; index += 1) {
    const move = moves[index]
    if (move === undefined) continue
    if (signal.aborted) {
      canceled = true
      break
    }
    const trash = trashed.has(move.from) || pathKey(dirname(move.to)) === pathKey(trashDir)
    if (trash) {
      const keptOriginal = dupKeep.get(move.from) ?? pairKeep.get(move.from)
      if (keptOriginal !== undefined) {
        const actualKept = movedTo.get(keptOriginal) ?? keptOriginal
        let keepOk = false
        try {
          keepOk = dupKeep.has(move.from)
            ? await organizeSameContent(move.from, actualKept, signal)
            : await keepStillThere(move.from, actualKept)
        } catch (error) {
          if (error instanceof CanceledError || signal.aborted) {
            canceled = true
            break
          }
          keepOk = false
        }
        if (!keepOk) {
          failed.push({ name: basename(move.from), message: '要留的那份不见了或改过了，这份没动' })
          runtime.onProgress(index + 1, total)
          continue
        }
      }
    }
    try {
      const target = await moveOne(move.from, move.to)
      movedTo.set(move.from, target)
      moved.push({ from: move.from, to: target, name: basename(target), trash })
      if (trash) trashBytes += runtime.sizes.get(move.from) ?? 0
    } catch (error) {
      if (error instanceof CanceledError || signal.aborted) {
        canceled = true
        break
      }
      runtime.log(`整理移动失败 ${basename(move.from)}：${error instanceof Error ? error.message : String(error)}`)
      failed.push({
        name: basename(move.from),
        message: conclusionText(error, '这个文件没能移动，请稍后再试。')
      })
    }
    runtime.onProgress(index + 1, total)
  }
  const folderMoved = moved.some((item) => !item.trash)
  const folderOk = folderMoved && (await directoryExists(folderDir))
  const trashOk = moved.some((item) => item.trash) && (await directoryExists(trashDir))
  return {
    folderPath: folderOk ? folderDir : '',
    folderName: folderOk ? basename(folderDir) : '',
    trashPath: trashOk ? trashDir : '',
    moved,
    trashBytes,
    failed,
    canceled
  }
}
