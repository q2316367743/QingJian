import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MixPace } from '../../contracts/mix.ts'
import type { MixRng, MontageClip } from './rules.ts'
import {
  WasteDetector,
  createMontageSource,
  planSmartMontage,
  shotsFromCuts,
  smartMontageCount,
  subtractRanges,
  usableRanges,
  type MixRange,
  type MontageSource
} from './rules-smart.ts'

function seeded(seed: number): MixRng {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  return {
    nextDouble: next,
    nextInt: (bound: number) => Math.floor(next() * bound)
  }
}

function clip(
  relativePath: string,
  duration: number,
  options: { w?: number; h?: number } = {}
): MontageClip {
  const base: MontageClip = {
    path: `/m/${relativePath}`,
    relativePath,
    duration,
    hasAudio: true,
    startOffset: 0
  }
  if (options.w !== undefined && options.h !== undefined) {
    return { ...base, width: options.w, height: options.h }
  }
  return base
}

function whole(relativePath: string, seconds: number): MontageSource {
  return createMontageSource(clip(relativePath, seconds), [{ start: 0, end: seconds }])
}

function us(seconds: number): number {
  return Math.round(seconds * 1e6)
}

function assertRanges(
  actual: readonly MixRange[],
  expected: ReadonlyArray<readonly [number, number]>,
  tolerance = 1e-6
): void {
  assert.equal(actual.length, expected.length, `区间数量：${JSON.stringify(actual)}`)
  actual.forEach((range, index) => {
    const pair = expected[index]
    assert.ok(pair !== undefined)
    assert.ok(
      Math.abs(range.start - pair[0]) <= tolerance,
      `第 ${index} 段起点 ${range.start} 应接近 ${pair[0]}`
    )
    assert.ok(
      Math.abs(range.end - pair[1]) <= tolerance,
      `第 ${index} 段终点 ${range.end} 应接近 ${pair[1]}`
    )
  })
}

test('subtractRanges：重叠、越界与完全覆盖', () => {
  assert.deepEqual(
    subtractRanges({ start: 0, end: 10 }, [
      { start: -1, end: 2 },
      { start: 1, end: 3 },
      { start: 9, end: 12 }
    ]),
    [{ start: 3, end: 9 }]
  )
  assert.deepEqual(subtractRanges({ start: 0, end: 10 }, [{ start: 0, end: 10 }]), [])
  assert.deepEqual(subtractRanges({ start: 0, end: 10 }, []), [{ start: 0, end: 10 }])
})

test('shotsFromCuts：每个切点都算，重复忽略，越界忽略', () => {
  assert.deepEqual(shotsFromCuts([3.0, 4.2, 4.2, 30], 10), [
    { start: 0, end: 3.0 },
    { start: 3.0, end: 4.2 },
    { start: 4.2, end: 10 }
  ])
  assert.deepEqual(shotsFromCuts([], 10), [{ start: 0, end: 10 }])
  assert.deepEqual(shotsFromCuts([], 0), [])
})

test('usableRanges：切换点让出、废片段扣除、最短长度与浮点边界', () => {
  assert.deepEqual(usableRanges({ duration: 10 }), [{ start: 0, end: 10 }])
  assertRanges(
    usableRanges({
      duration: 10,
      shots: [
        { start: 0, end: 4 },
        { start: 4, end: 10 }
      ]
    }),
    [
      [0, 3.9],
      [4.1, 10]
    ]
  )
  const cleaned = usableRanges({
    duration: 20,
    shots: [
      { start: 0, end: 8 },
      { start: 8, end: 8.5 },
      { start: 8.5, end: 20 }
    ],
    waste: [
      { start: 0, end: 1 },
      { start: 12, end: 15 }
    ]
  })
  assert.deepEqual(
    cleaned.map((item) => `${item.start.toFixed(1)}|${item.end.toFixed(1)}`),
    ['1.0|7.9', '8.6|12.0', '15.0|20.0']
  )
  const cutWaste = usableRanges({
    duration: 20,
    shots: [
      { start: 0, end: 10 },
      { start: 10, end: 20 }
    ],
    waste: [{ start: 9.5, end: 10.02 }]
  })
  assert.equal(cutWaste.length, 2)
  assert.ok(Math.abs(cutWaste[0]!.end - 9.5) < 1e-9)
  assert.ok(Math.abs(cutWaste[1]!.start - 10.1) < 1e-9)
  const exact = usableRanges({
    duration: 10,
    waste: [
      { start: 0, end: 2.0 },
      { start: 2.8, end: 10 }
    ]
  })
  assert.equal(exact.length, 1)
  assert.equal(usableRanges({ duration: 0 }).length, 0)
})

function lumaFrame(width: number, height: number, luma: (index: number) => number): Uint8Array {
  const frame = new Uint8Array(width * height * 3)
  for (let index = 0; index < width * height; index += 1) {
    const value = luma(index)
    frame[index * 3] = value
    frame[index * 3 + 1] = value
    frame[index * 3 + 2] = value
  }
  return frame
}

test('WasteDetector：黑场、定格与正常画面按阈值切段', () => {
  const width = 16
  const height = 16
  const detector = new WasteDetector({ width, height, fps: 10 })
  const rnd = seeded(1)
  const normal = (): Uint8Array =>
    lumaFrame(width, height, () => 60 + Math.floor(rnd.nextDouble() * 120))
  for (let index = 0; index < 20; index += 1) detector.addFrame(normal())
  for (let index = 0; index < 10; index += 1) detector.addFrame(lumaFrame(width, height, () => 2))
  for (let index = 0; index < 10; index += 1) detector.addFrame(normal())
  const still = lumaFrame(width, height, (index) => 40 + (index % 100))
  for (let index = 0; index < 35; index += 1) detector.addFrame(still)
  for (let index = 0; index < 10; index += 1) detector.addFrame(normal())
  assert.equal(detector.frameCount, 85)
  const waste = detector.finish()
  assert.equal(waste.length, 2)
  assert.ok(Math.abs(waste[0]!.start - 2.0) <= 0.11)
  assert.ok(Math.abs(waste[0]!.end - 3.0) <= 0.11)
  assert.ok(Math.abs(waste[1]!.start - 4.0) <= 0.11)
  assert.ok(Math.abs(waste[1]!.end - 7.5) <= 0.11)
})

test('WasteDetector：一两帧黑和不到三秒的定格不算', () => {
  const width = 8
  const height = 8
  const detector = new WasteDetector({ width, height, fps: 10 })
  const rnd = seeded(2)
  const normal = (): Uint8Array =>
    lumaFrame(width, height, () => 60 + Math.floor(rnd.nextDouble() * 120))
  for (let index = 0; index < 10; index += 1) detector.addFrame(normal())
  detector.addFrame(lumaFrame(width, height, () => 0))
  detector.addFrame(lumaFrame(width, height, () => 0))
  for (let index = 0; index < 5; index += 1) detector.addFrame(normal())
  const still = normal()
  for (let index = 0; index < 25; index += 1) detector.addFrame(still)
  detector.addFrame(normal())
  assert.deepEqual(detector.finish(), [])
})

test('WasteDetector：小范围运动不算定格，黑底动态字幕不算黑场', () => {
  const width = 64
  const height = 36
  const detector = new WasteDetector({ width, height, fps: 10 })
  for (let frameIndex = 0; frameIndex < 50; frameIndex += 1) {
    detector.addFrame(
      lumaFrame(width, height, (index) => {
        const x = index % width
        const y = Math.floor(index / width)
        if (x >= 58 && y >= 30) return 80 + ((frameIndex * 37 + index) % 90)
        return 120
      })
    )
  }
  for (let frameIndex = 0; frameIndex < 50; frameIndex += 1) {
    detector.addFrame(
      lumaFrame(width, height, (index) => {
        if (Math.floor(index / width) !== 18) return 0
        return (index + frameIndex) % 3 === 0 ? 235 : 0
      })
    )
  }
  assert.deepEqual(detector.finish(), [])
})

function flatPieces(plan: ReturnType<typeof planSmartMontage>): {
  input: string
  start: number
  duration: number
}[] {
  return plan.flatMap((pieces) => pieces.map((piece) => ({ ...piece })))
}

test('穿插规划：每条正好单条时长，同一段画面只用一次', () => {
  const sources = [whole('a.mp4', 60), whole('b.mp4', 60), whole('c.mp4', 60)]
  const paces: MixPace[] = ['fast', 'medium', 'slow']
  for (const pace of paces) {
    const plan = planSmartMontage(sources, 15, { pace, random: seeded(7) })
    assert.ok(plan.length > 0)
    const used = new Map<string, Array<[number, number]>>()
    for (const pieces of plan) {
      const total = pieces.reduce((sum, piece) => sum + us(piece.duration), 0)
      assert.equal(total, us(15), pace)
      for (const piece of pieces) {
        const ranges = used.get(piece.input) ?? []
        ranges.push([us(piece.start), us(piece.start) + us(piece.duration)])
        used.set(piece.input, ranges)
      }
    }
    for (const ranges of used.values()) {
      ranges.sort((a, b) => a[0] - b[0])
      for (let index = 1; index < ranges.length; index += 1) {
        assert.ok(ranges[index]![0] >= ranges[index - 1]![1], '画面重复了')
      }
    }
  }
})

test('穿插规划：相邻两段尽量来自不同素材', () => {
  const sources = [whole('a.mp4', 60), whole('b.mp4', 60), whole('c.mp4', 60)]
  const plan = planSmartMontage(sources, 20, { random: seeded(3) })
  let same = 0
  let pairs = 0
  for (const pieces of plan) {
    for (let index = 1; index < pieces.length; index += 1) {
      pairs += 1
      if (pieces[index]!.input === pieces[index - 1]!.input) same += 1
    }
  }
  assert.ok(pairs > 10)
  assert.ok(same / pairs < 0.1)
})

test('穿插规划：素材加起来超过 72 分钟也能规划', () => {
  const big = Array.from({ length: 30 }, (_, index) => whole(`v${index}.mp4`, 180))
  const plan = planSmartMontage(big, 30, { random: seeded(1), maxCount: 5 })
  assert.equal(plan.length, 5)
})

test('穿插规划：任何组合下总时长精确且每段不短于 0.4 秒', () => {
  const paces: MixPace[] = ['fast', 'medium', 'slow']
  for (let seed = 0; seed < 60; seed += 1) {
    const rnd = seeded(seed)
    const sourceCount = 2 + rnd.nextInt(5)
    const sources: MontageSource[] = []
    for (let sourceIndex = 0; sourceIndex < sourceCount; sourceIndex += 1) {
      const ranges: MixRange[] = []
      const rangeCount = 1 + rnd.nextInt(8)
      for (let k = 0; k < rangeCount; k += 1) {
        const start = k * 20.0
        ranges.push({ start, end: start + 0.8 + rnd.nextDouble() * 9 })
      }
      sources.push(createMontageSource(clip(`s${sourceIndex}.mp4`, 200), ranges))
    }
    const target = 3 + rnd.nextDouble() * 20
    for (const pace of paces) {
      const plan = planSmartMontage(sources, target, { pace, random: seeded(seed) })
      for (const pieces of plan) {
        const total = pieces.reduce((sum, piece) => sum + us(piece.duration), 0)
        assert.equal(total, us(target), `seed=${seed} ${pace}`)
        for (const piece of pieces) {
          assert.ok(
            piece.duration >= 0.4 - 1e-6,
            `seed=${seed} ${pace} ${JSON.stringify(piece)}`
          )
        }
      }
    }
  }
})

test('穿插规划：快切素材不到节奏下限也能用', () => {
  const quick = Array.from({ length: 3 }, (_, sourceIndex) =>
    createMontageSource(
      clip(`q${sourceIndex}.mp4`, 40),
      Array.from({ length: 10 }, (_, k) => ({ start: k * 2.0, end: k * 2.0 + 1.6 }))
    )
  )
  const plan = planSmartMontage(quick, 10, { pace: 'slow', random: seeded(4) })
  assert.ok(plan.length >= 3)
})

test('穿插规划：非法单条时长返回空，每段长度在节奏范围内，条数接近预估', () => {
  const sources = [whole('a.mp4', 60), whole('b.mp4', 60), whole('c.mp4', 60)]
  assert.deepEqual(planSmartMontage(sources, Number.NaN), [])
  assert.deepEqual(planSmartMontage(sources, Number.POSITIVE_INFINITY), [])
  assert.deepEqual(planSmartMontage(sources, -1), [])

  const medium = planSmartMontage(sources, 30, { pace: 'medium', random: seeded(11) })
  for (const pieces of medium) {
    pieces.forEach((piece, index) => {
      assert.ok(piece.duration <= 4 * 1.25 + 1e-6)
      if (index < pieces.length - 1) assert.ok(piece.duration >= 0.8 - 1e-6)
    })
  }
  const standard = planSmartMontage(sources, 15, { random: seeded(1) })
  assert.ok(standard.length >= 10 && standard.length <= 12)
  assert.equal(smartMontageCount(sources, 15), 12)
})

test('穿插规划：只取能用的范围里的画面', () => {
  const sources = [
    createMontageSource(clip('a.mp4', 100), [
      { start: 10, end: 20 },
      { start: 50, end: 60 }
    ]),
    createMontageSource(clip('b.mp4', 100), [{ start: 0, end: 15 }])
  ]
  const plan = planSmartMontage(sources, 8, { random: seeded(5) })
  assert.ok(plan.length > 0)
  for (const piece of flatPieces(plan)) {
    const inRange = piece.input.endsWith('a.mp4')
      ? (piece.start >= 10 - 1e-6 && piece.start + piece.duration <= 20 + 1e-6) ||
        (piece.start >= 50 - 1e-6 && piece.start + piece.duration <= 60 + 1e-6)
      : piece.start + piece.duration <= 15 + 1e-6
    assert.ok(inRange, JSON.stringify(piece))
  }
})

test('穿插规划：只有一个素材也能出，且不从头连续往后取', () => {
  const plan = planSmartMontage([whole('a.mp4', 120)], 12, { random: seeded(2) })
  assert.ok(plan.length >= 8)
  const first = plan[0]
  assert.ok(first !== undefined)
  let contiguous = 0
  for (let index = 1; index < first.length; index += 1) {
    const previous = first[index - 1]!
    const current = first[index]!
    if (us(current.start) === us(previous.start) + us(previous.duration)) contiguous += 1
  }
  assert.equal(contiguous, 0)
})

test('穿插规划：不够一条、空素材、单条很短、限制条数与同种子可复现', () => {
  const sources = [whole('a.mp4', 60), whole('b.mp4', 60), whole('c.mp4', 60)]
  assert.deepEqual(planSmartMontage([whole('a.mp4', 5)], 10, { random: seeded(1) }), [])
  assert.deepEqual(planSmartMontage([], 10), [])
  const short = planSmartMontage(sources, 1, { pace: 'slow', random: seeded(1) })
  assert.ok(short.length > 0)
  assert.ok(
    short.every((pieces) => pieces.reduce((sum, piece) => sum + us(piece.duration), 0) === us(1))
  )
  assert.equal(planSmartMontage(sources, 10, { random: seeded(1), maxCount: 3 }).length, 3)
  assert.deepEqual(
    planSmartMontage(sources, 15, { random: seeded(9) }),
    planSmartMontage(sources, 15, { random: seeded(9) })
  )
})
