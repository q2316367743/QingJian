import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { CameraAnalyzeStage, CameraInputFile } from '../../contracts/camera.ts'
import { CanceledError, canceledError, errorText } from '../../lib/util.ts'
import { SyncSpectra, syncMatch } from './math.ts'
import { syncDecodeArgs, syncDevice } from './naming.ts'
import { FilePcmAudio, readEnvelopeFile } from './pcm.ts'
import { probeCameraMedia } from './probe.ts'
import { syncPlace, type SyncEdge, type SyncLayout } from './rules.ts'
import type { CameraItemRecord, CameraScanRecord } from './scan.ts'

/** 机位分析：逐文件探测并解码声音、算起伏曲线、两两比对、挂时间线。 */
export interface AnalyzeCameraOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  files: readonly CameraInputFile[]
  tempRoot: string
  signal: AbortSignal
  onProgress: (stage: CameraAnalyzeStage, progress: number, text: string) => void
  onItems: (records: CameraItemRecord[]) => void
}

function yieldToLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve))
}

function isCanceled(error: unknown, signal: AbortSignal): boolean {
  return signal.aborted || error instanceof CanceledError || (error instanceof Error && error.name === 'CanceledError')
}

function emptyLayout(count: number): SyncLayout {
  return { places: new Array<null>(count).fill(null), reference: -1 }
}

function badRecord(
  path: string,
  index: number,
  problem: string,
  probe: Awaited<ReturnType<typeof probeCameraMedia>>
): CameraItemRecord {
  return {
    path,
    name: basename(path),
    video: probe?.hasVideo === true,
    duration: 0,
    pcm: '',
    hasAudio: probe?.hasAudio === true,
    width: probe?.width ?? 0,
    height: probe?.height ?? 0,
    fps: probe?.fps ?? 30,
    frameRate: probe?.frameRate ?? '30',
    deviceKey: `problem:${index}`,
    deviceName: null,
    problem
  }
}

/** 读取所有文件、对齐并返回扫描记录；取消时抛出取消错误并清理临时目录。 */
export async function analyzeCameraFiles(options: AnalyzeCameraOptions): Promise<CameraScanRecord> {
  const { bridge, files, tempRoot, signal, onProgress, onItems, ctx } = options
  await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined)
  await mkdir(tempRoot, { recursive: true })
  const total = files.length
  const items: CameraItemRecord[] = []
  const envs: Float32Array[] = []
  try {
    for (let i = 0; i < files.length; i += 1) {
      if (signal.aborted) throw canceledError()
      const file = files[i]!
      onProgress('reading', Math.floor((i / total) * 90), `正在读声音 ${i + 1}/${total}`)
      const path = file.path
      let probe: Awaited<ReturnType<typeof probeCameraMedia>> = null
      try {
        probe = await probeCameraMedia(bridge, path, signal)
      } catch (error) {
        if (isCanceled(error, signal)) throw canceledError()
        ctx.log(`机位探测失败：${errorText(error)}`, 'warn')
      }
      if (signal.aborted) throw canceledError()
      if (probe === null) {
        items.push(badRecord(path, i, '读不了', null))
        onItems([...items])
        continue
      }
      if (!probe.hasAudio) {
        items.push(badRecord(path, i, '没有声音', probe))
        onItems([...items])
        continue
      }
      const pcm = join(tempRoot, `a${i}.pcm`)
      let decoded = false
      try {
        const result = await bridge.run(syncDecodeArgs(path, pcm), signal, {
          durationSeconds: probe.durationSeconds,
          maxLogBytes: 16 * 1024
        })
        if (signal.aborted) throw canceledError()
        decoded = result.code === 0
        if (!decoded) ctx.log(`机位读声音失败（${basename(path)}）：${result.logs.trim().slice(-400)}`, 'warn')
      } catch (error) {
        if (isCanceled(error, signal)) throw canceledError()
        ctx.log(`机位读声音失败：${errorText(error)}`, 'warn')
      }
      const info = await stat(pcm).catch(() => null)
      if (!decoded || info === null || !info.isFile()) {
        items.push(badRecord(path, i, '读不了', probe))
        onItems([...items])
        continue
      }
      const duration = Math.floor(info.size / 2) / 8000
      if (duration < 3.5) {
        items.push(badRecord(path, i, '太短（不到 4 秒）', probe))
        onItems([...items])
        continue
      }
      let envelope: Float32Array
      try {
        envelope = await readEnvelopeFile(pcm)
      } catch (error) {
        if (isCanceled(error, signal)) throw canceledError()
        ctx.log(`机位声音起伏计算失败：${errorText(error)}`, 'warn')
        items.push(badRecord(path, i, '读不了', probe))
        onItems([...items])
        continue
      }
      if (signal.aborted) throw canceledError()
      envs.push(envelope)
      const width = probe.hasVideo && probe.width > 0 ? probe.width : null
      const height = probe.hasVideo && probe.height > 0 ? probe.height : null
      const device = syncDevice({
        path,
        video: probe.hasVideo,
        tags: probe.tags,
        width,
        height,
        folder: file.folder
      })
      items.push({
        path,
        name: basename(path),
        video: probe.hasVideo,
        duration,
        pcm,
        hasAudio: probe.hasAudio,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        frameRate: probe.frameRate,
        deviceKey: device.key,
        deviceName: device.name,
        problem: ''
      })
      onItems([...items])
    }
    if (signal.aborted) throw canceledError()

    const usable = items.flatMap((item, index) => (item.problem === '' ? [index] : []))
    if (usable.length < 2) {
      return {
        items,
        edges: [],
        layout: emptyLayout(envs.length),
        choices: new Map<number, number>(),
        dropped: new Set<number>()
      }
    }

    onProgress('matching', 92, '正在比对声音…')
    await yieldToLoop()
    const spectra = new SyncSpectra()
    const edges: SyncEdge[] = []
    const pairs = (envs.length * (envs.length - 1)) / 2
    let done = 0
    for (let a = 0; a < envs.length; a += 1) {
      for (let b = a + 1; b < envs.length; b += 1) {
        if (signal.aborted) throw canceledError()
        const match = syncMatch(envs[a]!, envs[b]!, { spectra, ida: a, idb: b })
        if (match !== null) edges.push({ a, b, match })
        done += 1
        onProgress('matching', 92 + Math.floor((done / pairs) * 4), '正在比对声音…')
        await yieldToLoop()
      }
    }

    if (signal.aborted) throw canceledError()
    onProgress('placing', 97, '正在排时间线…')
    await yieldToLoop()
    const pcmAudio = usable.map((item) => {
      const record = items[item]!
      return new FilePcmAudio(record.pcm)
    })
    let layout: SyncLayout
    try {
      layout = syncPlace(
        pcmAudio,
        usable.map((item) => items[item]!.video),
        edges
      )
    } finally {
      for (const audio of pcmAudio) audio.close()
    }
    if (signal.aborted) throw canceledError()
    return {
      items,
      edges,
      layout,
      choices: new Map<number, number>(),
      dropped: new Set<number>()
    }
  } catch (error) {
    if (signal.aborted || error instanceof CanceledError) throw canceledError()
    throw error
  }
}

export function cameraTempRoot(ctx: PluginContext): string {
  return join(ctx.paths.temp, `qingjian-camera-${randomUUID()}`)
}
