import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import type { FilterPickPatchResult } from '../../contracts/filter.ts'
import { parseProbe } from '../sound/probeParse.ts'
import {
  isPatchCopy,
  isRecordedWav,
  patchTranscodeArgs,
  readWavFormat,
  resolvePickerPath
} from './patch-files.ts'

interface PickedPatch {
  name: string
  seconds: number
}

export interface ResolvedPatch {
  path: string
  name: string
  seconds: number
}

interface PatchDialogOptions {
  title: string
  directory: boolean
  multiple: boolean
  filters: Array<{ name: string; extensions: string[] }>
}

export interface PatchStoreRuntime {
  dialog: { open(options?: PatchDialogOptions): Promise<string[]> }
  paths: { temp: string }
}

export interface PatchBridgeRuntime {
  run(
    args: string[],
    signal: AbortSignal,
    options?: { timeoutMs?: number; maxLogBytes?: number }
  ): Promise<{ code: number; logs: string }>
}

/** 管理补录临时拷贝：picker 校验、转码、白名单、互斥与清理；原录音路径不对外暴露。 */
export class FilterPatchStore {
  private readonly picked = new Map<string, PickedPatch>()
  private readonly owned = new Set<string>()
  private readonly ctx: PatchStoreRuntime
  private readonly bridge: PatchBridgeRuntime
  private busy = false

  constructor(ctx: PatchStoreRuntime, bridge: PatchBridgeRuntime) {
    this.ctx = ctx
    this.bridge = bridge
  }

  get isBusy(): boolean {
    return this.busy
  }

  /** 补录选择、设置与移除共用的同步锁：同一时间只走一项，忙时给中文结论。 */
  async exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error('正在处理补录，请稍等。')
    this.busy = true
    try {
      return await action()
    } finally {
      this.busy = false
    }
  }

  async pick(): Promise<FilterPickPatchResult> {
    const picked = await this.ctx.dialog.open({
      title: '选择已有录音',
      directory: false,
      multiple: false,
      filters: [{ name: 'WAV 录音', extensions: ['wav'] }]
    })
    const path = picked[0]
    if (!path) return { canceled: true, path: '', name: '', seconds: 0 }
    await this.clearPicked()
    const source = resolve(path)
    if (extname(source).toLowerCase() !== '.wav' || !isRecordedWav(await readWavFormat(source))) {
      throw new Error('请选择 WAV 录音文件。')
    }
    await mkdir(this.ctx.paths.temp, { recursive: true }).catch(() => {
      throw new Error('写不了临时文件，请检查磁盘空间。')
    })
    const copy = join(this.ctx.paths.temp, `qingjian-filter-patch-${randomUUID()}.wav`)
    this.owned.add(copy)
    try {
      const result = await this.bridge.run(patchTranscodeArgs(source, copy), new AbortController().signal, {
        timeoutMs: 120_000,
        maxLogBytes: 32 * 1024
      })
      if (result.code !== 0 || !isPatchCopy(await readWavFormat(copy))) {
        throw new Error('这段录音读不了，请换一个 WAV 文件。')
      }
      const probed = await this.bridge.run(['-hide_banner', '-i', copy], new AbortController().signal, {
        timeoutMs: 20_000,
        maxLogBytes: 32 * 1024
      })
      const seconds = parseProbe(probed.logs)?.durationSeconds ?? 0
      if (!Number.isFinite(seconds) || seconds <= 0) {
        throw new Error('这段录音读不了，请换一个 WAV 文件。')
      }
      const name = basename(source)
      this.picked.set(copy, { name, seconds })
      return { canceled: false, path: copy, name, seconds }
    } catch (error) {
      await this.release(copy)
      throw error
    }
  }

  /**
   * 原子领取 picker 临时拷贝并换成独立新拷贝：同一临时路径只能提交一次，
   * 每个补录各有一份自己的文件，移除其中一个不会影响其他补录。
   */
  async commit(raw: unknown): Promise<ResolvedPatch> {
    const path = resolvePickerPath(this.picked, raw)
    const info = this.picked.get(path)
    if (info === undefined) throw new Error('请重新选择这段录音。')
    this.picked.delete(path)
    let copy = ''
    try {
      if (!isPatchCopy(await readWavFormat(path))) {
        throw new Error('这段录音读不了，请换一个 WAV 文件。')
      }
      await mkdir(this.ctx.paths.temp, { recursive: true }).catch(() => {
        throw new Error('写不了临时文件，请检查磁盘空间。')
      })
      copy = join(this.ctx.paths.temp, `qingjian-filter-patch-${randomUUID()}.wav`)
      this.owned.add(copy)
      await copyFile(path, copy)
      if (!isPatchCopy(await readWavFormat(copy))) {
        throw new Error('这段录音读不了，请换一个 WAV 文件。')
      }
      await this.release(path)
      return { path: copy, name: info.name, seconds: info.seconds }
    } catch (error) {
      if (copy !== '') await this.release(copy)
      await this.release(path)
      throw error
    }
  }

  isPicked(path: string): boolean {
    return this.picked.has(path)
  }

  async release(path: string): Promise<void> {
    this.picked.delete(path)
    if (this.owned.delete(path)) await rm(path, { force: true }).catch(() => undefined)
  }

  private async clearPicked(): Promise<void> {
    for (const path of [...this.picked.keys()]) await this.release(path)
  }

  async clear(): Promise<void> {
    this.picked.clear()
    for (const path of [...this.owned]) {
      this.owned.delete(path)
      await rm(path, { force: true }).catch(() => undefined)
    }
  }
}
