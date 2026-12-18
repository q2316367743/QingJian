import type {
  CameraLaneView,
  CameraPieceView,
  CameraScanView
} from '../../contracts/camera.ts'
import type { SyncLayout, SyncPlace } from './rules.ts'
import { syncLayoutTotal, syncPlaceUnsure } from './rules.ts'
import type { SyncLane } from './naming.ts'
import { syncLanes } from './naming.ts'

/** 一次对齐扫描的内部记录：文件、连线、布局、用户改过的选择与弃用。 */
export interface CameraItemRecord {
  path: string
  name: string
  video: boolean
  duration: number
  /** 读出来的 8000 Hz 单声道 16 位声音临时文件；不可用时为空串 */
  pcm: string
  hasAudio: boolean
  width: number
  height: number
  fps: number
  frameRate: string
  deviceKey: string
  deviceName: string | null
  /** 读不了、没有声音、太短等结论；能对齐为空串 */
  problem: string
}

export interface CameraScanRecord {
  items: CameraItemRecord[]
  edges: import('./rules.ts').SyncEdge[]
  layout: SyncLayout
  choices: Map<number, number>
  dropped: Set<number>
}

export function usableIndices(scan: CameraScanRecord): number[] {
  const result: number[] = []
  scan.items.forEach((item, index) => {
    if (item.problem === '') result.push(index)
  })
  return result
}

/** 第 item 个文件在时间线上的位置；没对上或不要的是 null。 */
export function placeOf(scan: CameraScanRecord, item: number): SyncPlace | null {
  const k = usableIndices(scan).indexOf(item)
  if (k < 0) return null
  return scan.layout.places[k] ?? null
}

export function endOf(scan: CameraScanRecord, item: number): number {
  const place = placeOf(scan, item)
  if (place === null) return 0
  return place.start + place.scale * (scan.items[item]?.duration ?? 0)
}

export function totalSecondsOf(scan: CameraScanRecord): number {
  const usable = usableIndices(scan)
  const durations = usable.map((index) => scan.items[index]?.duration ?? 0)
  return syncLayoutTotal(scan.layout, durations)
}

/** 时间线上的行：按设备分组，每行只放已经对上的文件。 */
export function lanesOf(scan: CameraScanRecord): SyncLane[] {
  const files = usableIndices(scan).flatMap((item) => {
    const place = placeOf(scan, item)
    if (place === null) return []
    const record = scan.items[item]!
    return [
      {
        index: item,
        key: record.deviceKey,
        name: record.deviceName,
        video: record.video,
        start: place.start,
        end: place.start + place.scale * record.duration
      }
    ]
  })
  return syncLanes(files)
}

export function isUnsurePlace(place: SyncPlace | null): boolean {
  return place !== null && syncPlaceUnsure(place)
}

/** 给窗口看的对齐结果（不含路径等内部信息）。 */
export function cameraScanView(scan: CameraScanRecord): CameraScanView {
  const usable = usableIndices(scan)
  const lanes: CameraLaneView[] = lanesOf(scan).map((lane) => ({
    name: lane.name,
    video: lane.video,
    pieces: lane.files.map((item) => {
      const record = scan.items[item]!
      const place = placeOf(scan, item)!
      const piece: CameraPieceView = {
        item,
        name: record.name,
        video: record.video,
        start: place.start,
        end: place.start + place.scale * record.duration,
        duration: record.duration,
        choices: [...place.choices],
        chosen: place.chosen,
        unsure: syncPlaceUnsure(place)
      }
      return piece
    })
  }))
  const problems = scan.items
    .filter((item) => item.problem !== '')
    .map((item) => ({ name: item.name, reason: item.problem }))
  const unmatched = usable
    .filter((item, k) => placeOf(scan, item) === null && !scan.dropped.has(k))
    .map((item) => ({ name: scan.items[item]!.name, reason: '没对上' }))
  let placedCount = 0
  let unsureCount = 0
  for (const item of usable) {
    const place = placeOf(scan, item)
    if (place === null) continue
    placedCount += 1
    if (syncPlaceUnsure(place)) unsureCount += 1
  }
  return {
    totalSeconds: totalSecondsOf(scan),
    placedCount,
    usableCount: usable.length,
    unsureCount,
    lanes,
    problems,
    unmatched
  }
}
