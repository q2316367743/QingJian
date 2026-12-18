import {
  K_SYNC_SAMPLE_RATE,
  K_SYNC_SURE,
  SyncSpectra,
  syncGccPhat,
  syncMatch,
  type SyncAudio,
  type SyncMatch
} from './math.ts'

/**
 * 机位纯规则（从飞剪 `tongbu.dart` 移植）：两两比对、细对与时钟、布局、
 * 时钟换算、布局与投票。不读写文件、不启动进程。
 */

export interface SyncEdge {
  a: number
  b: number
  match: SyncMatch
}

/** 子文件和父文件的时间换算：父文件第 a + b × t 秒 = 子文件第 t 秒。 */
export interface SyncMap {
  a: number
  b: number
}

export interface SyncPlace {
  start: number
  scale: number
  /** 靠哪个文件挂上来的；基准文件是 null */
  parent: number | null
  /** 有两个时是“拿不准”的：两处都像 */
  choices: number[]
  /** 当前用的那处（时间线上的起点下标） */
  chosen: number
  score: number
}

export function syncPlaceUnsure(place: SyncPlace): boolean {
  return place.choices.length > 1
}

export interface SyncLayout {
  places: Array<SyncPlace | null>
  reference: number
}

/** 时间线多长（秒）：最晚结束的文件。 */
export function syncLayoutTotal(layout: SyncLayout, durations: readonly number[]): number {
  let end = 0
  for (let i = 0; i < layout.places.length; i += 1) {
    const place = layout.places[i]
    if (place === null || place === undefined) continue
    const duration = durations[i] ?? 0
    end = Math.max(end, place.start + place.scale * duration)
  }
  return end
}

/** 所有文件两两比，留下够可信的连线。 */
export function syncMatchAll(
  envs: readonly Float32Array[],
  options: { progress?: (done: number, total: number) => void } = {}
): SyncEdge[] {
  const spectra = new SyncSpectra()
  const edges: SyncEdge[] = []
  const total = (envs.length * (envs.length - 1)) / 2
  let done = 0
  for (let i = 0; i < envs.length; i += 1) {
    for (let j = i + 1; j < envs.length; j += 1) {
      const match = syncMatch(envs[i]!, envs[j]!, { spectra, ida: i, idb: j })
      if (match !== null) edges.push({ a: i, b: j, match })
      done += 1
      options.progress?.(done, total)
    }
  }
  return edges
}

const SYNC_WIN = 4.0
const SYNC_SEARCH = 0.06

/** 子文件 child 的第 tc 秒在父文件 parent 里是第几秒（粗略位置：子文件开头在父文件第 offset 秒）。 */
function refineAt(parent: SyncAudio, child: SyncAudio, offset: number, tc: number): number | null {
  const sr = K_SYNC_SAMPLE_RATE
  const c0 = Math.round(tc * sr)
  const pad = Math.round(SYNC_SEARCH * sr)
  const r0 = Math.round((offset + tc) * sr) - pad
  // 窗口不超出两边文件：重叠只有几秒时缩短窗口，至少 1 秒。
  const count = Math.min(
    Math.round(SYNC_WIN * sr),
    Math.min(child.length - c0, parent.length - r0 - 2 * pad)
  )
  if (c0 < 0 || count < sr || r0 < 0) return null
  const ref = parent.read(r0, count + 2 * pad)
  const seg = new Float64Array(count + 2 * pad)
  seg.set(child.read(c0, count), pad)
  const d = syncGccPhat(ref, seg, pad)
  return (r0 + pad + d) / sr
}

/**
 * 在粗略位置 offset 附近细对：重叠的开头对一次；重叠够长时结尾再对一次，算出时钟快慢。
 * 细对失败时按粗略位置、不拉伸。
 */
export function syncRefine(parent: SyncAudio, child: SyncAudio, offset: number): SyncMap {
  const dp = parent.length / K_SYNC_SAMPLE_RATE
  const dc = child.length / K_SYNC_SAMPLE_RATE
  const ov0 = Math.max(0, -offset)
  const ov1 = Math.min(dc, dp - offset)
  const head = ov0 + 0.3
  const tail = ov1 - SYNC_WIN - 0.3
  const h = refineAt(parent, child, offset, head)
  if (h === null) return { a: offset, b: 1 }
  if (tail - head > 8) {
    const t = refineAt(parent, child, offset, tail)
    if (t !== null) {
      const b = (t - h) / (tail - head)
      // 差出千分之二以上不是时钟问题，是对错了一头：不拉伸。
      if (Math.abs(b - 1) <= 0.002) return { a: h - b * head, b }
    }
  }
  return { a: h - head, b: 1 }
}

/** 能当骨架的文件至少多长：长录音里很少有整段重复的内容，比出来的位置靠得住。 */
export const K_SYNC_ANCHOR_SECONDS = 20

export interface SyncPlaceOptions {
  choices?: ReadonlyMap<number, number>
  dropped?: ReadonlySet<number>
}


function placeAll(
  audio: readonly SyncAudio[],
  video: readonly boolean[],
  edges: readonly SyncEdge[],
  choices: ReadonlyMap<number, number>,
  dropped: ReadonlySet<number>,
  scales: ReadonlyMap<number, number>
): SyncLayout {
  const n = audio.length
  const live: number[] = []
  for (let i = 0; i < n; i += 1) if (!dropped.has(i)) live.push(i)
  if (live.length === 0) {
    return { places: Array<SyncPlace | null>(n).fill(null), reference: -1 }
  }
  const longest = (ids: readonly number[]): number =>
    ids.reduce((x, y) => (audio[y]!.length > audio[x]!.length ? y : x))
  const usable = edges.filter((e) => !dropped.has(e.a) && !dropped.has(e.b))

  // 从连上的文件最多的那一组里挑起点（一样多比连线分数）：混进一个毫不相干、又最长的视频时，
  // 不能拿它当起点，把别的都挂不上（审查 R07）。互不相连的几组不硬拼，只放这一组，别的算没对上。
  const group = new Map<number, number>()
  for (const i of live) group.set(i, i)
  const root = (i: number): number => {
    const parent = group.get(i)!
    if (parent === i) return i
    const found = root(parent)
    group.set(i, found)
    return found
  }
  for (const e of usable) group.set(root(e.a), root(e.b))
  const members = new Map<number, number[]>()
  const weight = new Map<number, number>()
  for (const i of live) {
    const r = root(i)
    const list = members.get(r) ?? []
    list.push(i)
    members.set(r, list)
  }
  for (const e of usable) {
    const r = root(e.a)
    weight.set(r, (weight.get(r) ?? 0) + e.match.score)
  }
  const keys = [...members.keys()]
  let bestRoot = keys[0]!
  for (const key of keys) {
    const countCompare = members.get(key)!.length - members.get(bestRoot)!.length
    if (countCompare > 0 || (countCompare === 0 && (weight.get(key) ?? 0) > (weight.get(bestRoot) ?? 0))) {
      bestRoot = key
    }
  }
  const groupMembers = members.get(bestRoot)!
  const videos = groupMembers.filter((i) => video[i])
  const ref = longest(videos.length === 0 ? groupMembers : videos)
  const places: Array<SyncPlace | null> = new Array<SyncPlace | null>(n).fill(null)
  places[ref] = { start: 0, scale: 1, parent: null, choices: [], chosen: 0, score: 0 }
  const anchor = (i: number): boolean => audio[i]!.length >= K_SYNC_ANCHOR_SECONDS * K_SYNC_SAMPLE_RATE

  // c 的开头在 p 的第几秒（match.offset 是 b 的开头在 a 的第几秒）。
  const offsetOf = (e: SyncEdge, p: number, o: number): number => (e.a === p ? o : -o)

  const attach = (
    p: number,
    c: number,
    offset: number,
    extra: { choices?: number[]; chosen?: number; score?: number } = {}
  ): SyncPlace => {
    const parent = places[p]!
    const map = syncRefine(audio[p]!, audio[c]!, offset)
    return {
      start: parent.start + parent.scale * map.a,
      // 视频的时钟就是时间线的时钟（视频不拉伸）；录音按量出来的快慢。
      scale: video[c] ? 1 : (scales.get(c) ?? parent.scale * map.b),
      parent: p,
      choices: extra.choices ?? [],
      chosen: extra.chosen ?? 0,
      score: extra.score ?? 0
    }
  }

  // 1. 骨架。
  if (anchor(ref)) {
    for (;;) {
      let best: { edge: SyncEdge; p: number; c: number } | null = null
      for (const e of usable) {
        if (e.match.alternative !== null || !anchor(e.a) || !anchor(e.b)) continue
        for (const [p, c] of [
          [e.a, e.b],
          [e.b, e.a]
        ] as const) {
          if (places[p] !== null && places[c] === null && (best === null || e.match.score > best.edge.match.score)) {
            best = { edge: e, p, c }
          }
        }
      }
      if (best === null) break
      places[best.c] = attach(best.p, best.c, offsetOf(best.edge, best.p, best.edge.match.offset), {
        score: best.edge.match.score
      })
    }
  }

  // 2. 剩下的（短片段、没连上骨架的），每次挂和已挂文件连线最强的那个。
  for (;;) {
    let nextItem: number | null = null
    let nextScore = -1
    for (const e of usable) {
      for (const [p, c] of [
        [e.a, e.b],
        [e.b, e.a]
      ] as const) {
        if (places[p] !== null && places[c] === null && e.match.score > nextScore) {
          nextItem = c
          nextScore = e.match.score
        }
      }
    }
    if (nextItem === null) break
    const c = nextItem
    // 每条连线说的位置（时间线上的起点，粗略），拿不准的连线两处都算。
    const votes: Array<{ at: number; score: number; parent: number; offset: number }> = []
    for (const e of usable) {
      const p = e.a === c ? e.b : e.b === c ? e.a : -1
      if (p < 0) continue
      const pl = places[p]
      if (pl === null || pl === undefined) continue
      const samples: Array<[number, number]> = [[e.match.offset, e.match.score]]
      if (e.match.alternative !== null) samples.push([e.match.alternative, e.match.second])
      for (const [o, z] of samples) {
        const off = offsetOf(e, p, o)
        votes.push({ at: pl.start + pl.scale * off, score: z, parent: p, offset: off })
      }
    }
    votes.sort((x, y) => x.at - y.at)
    // 挨得近（0.1 秒以内）的归成一处，分数相加；每处用其中最可信的那条连线细对。
    const spots: Array<{ score: number; parent: number; offset: number; top: number }> = []
    let bucket: Array<{ at: number; score: number; parent: number; offset: number }> = []
    const flush = (): void => {
      if (bucket.length === 0) return
      const top = bucket.reduce((x, y) => (y.score > x.score ? y : x))
      spots.push({
        score: bucket.reduce((sum, v) => sum + v.score, 0),
        parent: top.parent,
        offset: top.offset,
        top: top.score
      })
      bucket = []
    }
    for (const v of votes) {
      if (bucket.length > 0 && v.at - bucket[bucket.length - 1]!.at > 0.1) flush()
      bucket.push(v)
    }
    flush()
    spots.sort((x, y) => y.score - x.score)
    const unsure = spots.length > 1 && spots[1]!.score * K_SYNC_SURE > spots[0]!.score
    if (!unsure) {
      places[c] = attach(spots[0]!.parent, c, spots[0]!.offset, { score: spots[0]!.top })
      continue
    }
    const two = spots.slice(0, 2).map((s) => attach(s.parent, c, s.offset, { score: s.top }))
    const rawPick = choices.get(c) ?? 0
    const pick = Math.min(1, Math.max(0, rawPick))
    const got = two[pick]!
    places[c] = {
      start: got.start,
      scale: got.scale,
      parent: got.parent,
      choices: two.map((s) => s.start),
      chosen: pick,
      score: got.score
    }
  }
  let origin = Number.POSITIVE_INFINITY
  for (const p of places) if (p !== null) origin = Math.min(origin, p.start)
  const shifted = places.map((p) =>
    p === null
      ? null
      : {
          ...p,
          start: p.start - origin,
          choices: p.choices.map((choice) => choice - origin)
        }
  )
  return { places: shifted, reference: ref }
}

/** 把文件挂到时间线上：骨架、短片段投票、录音时钟快慢复量后重挂。 */
export function syncPlace(
  audio: readonly SyncAudio[],
  video: readonly boolean[],
  edges: readonly SyncEdge[],
  options: SyncPlaceOptions = {}
): SyncLayout {
  const choices = options.choices ?? new Map<number, number>()
  const dropped = options.dropped ?? new Set<number>()
  const first = placeAll(audio, video, edges, choices, dropped, new Map<number, number>())
  const scales = new Map<number, number>()
  const sec = (i: number): number => audio[i]!.length / K_SYNC_SAMPLE_RATE
  for (let c = 0; c < first.places.length; c += 1) {
    const pc = first.places[c]
    if (pc === null || pc === undefined || video[c]) continue
    let best: number | null = null
    let most = 12.0 // 至少重叠 12 秒才量得准
    for (let q = 0; q < first.places.length; q += 1) {
      const pq = first.places[q]
      if (pq === null || pq === undefined || !video[q]) continue
      const overlap =
        Math.min(pc.start + pc.scale * sec(c), pq.start + sec(q)) - Math.max(pc.start, pq.start)
      if (overlap > most) {
        most = overlap
        best = q
      }
    }
    if (best === null) continue
    const map = syncRefine(audio[best]!, audio[c]!, pc.start - first.places[best]!.start)
    if (map.b !== 1) scales.set(c, map.b)
  }
  return scales.size === 0
    ? first
    : placeAll(audio, video, edges, choices, dropped, scales)
}
