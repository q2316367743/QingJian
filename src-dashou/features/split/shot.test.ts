import assert from 'node:assert/strict'
import { test } from 'node:test'
import { frameStreamArgs } from '../shared/frameStream.ts'
import {
  SHOT_SENSITIVITY_CONFIG,
  ShotDetector,
  shotDetectFps,
  shotFrameSize
} from './shot.ts'

const W = 64
const H = 36

function solid(r: number, g: number, b: number): Uint8Array {
  const out = new Uint8Array(W * H * 3)
  for (let i = 0; i < W * H; i += 1) {
    out[i * 3] = r
    out[i * 3 + 1] = g
    out[i * 3 + 2] = b
  }
  return out
}

function mixed(a: readonly [number, number, number], b: readonly [number, number, number], t: number): Uint8Array {
  return solid(
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  )
}

function panFrame(offset: number): Uint8Array {
  const out = new Uint8Array(W * H * 3)
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const value = (x * 4 + offset * 4) % 256
      const i = (y * W + x) * 3
      out[i] = value
      out[i + 1] = value
      out[i + 2] = value
    }
  }
  return out
}

function makeDetector(fps = 30, sensitivity: 'low' | 'medium' | 'high' = 'medium'): ShotDetector {
  return new ShotDetector({ width: W, height: H, fps, sensitivity })
}

test('检测小图尺寸：长边 64、短边偶数至少 16', () => {
  assert.deepEqual(shotFrameSize(1920, 1080), [64, 36])
  assert.deepEqual(shotFrameSize(1080, 1920), [36, 64])
  assert.deepEqual(shotFrameSize(100, 100), [64, 64])
  assert.deepEqual(shotFrameSize(0, 0), [64, 36])
  assert.deepEqual(shotFrameSize(640, 360), [64, 36])
  assert.deepEqual(shotFrameSize(64, 3), [64, 16])
  assert.deepEqual(shotFrameSize(1000, 1), [64, 16])
})

test('检测帧率：不超过 30 照用，高帧率整数倍抽到 30 以下', () => {
  assert.equal(shotDetectFps('30/1'), 30)
  assert.equal(shotDetectFps('25/1'), 25)
  assert.ok(Math.abs(shotDetectFps('30000/1001') - 29.97002997002997) < 1e-9)
  assert.equal(shotDetectFps('50'), 25)
  assert.equal(shotDetectFps('60/1'), 30)
  assert.ok(Math.abs(shotDetectFps('59.94') - 29.97) < 1e-9)
  assert.equal(shotDetectFps('120/1'), 30)
  assert.equal(shotDetectFps('240/1'), 30)
  assert.equal(shotDetectFps('0/0'), 30)
  assert.equal(shotDetectFps(null), 30)
  assert.equal(shotDetectFps(undefined), 30)
  assert.equal(shotDetectFps('bad'), 30)
  assert.equal(shotDetectFps('30.5'), 30.5)
})

test('帧流参数：按检测帧率抽帧并缩成 rgb24 小图', () => {
  const args = frameStreamArgs({
    input: '/in.mp4',
    width: 64,
    height: 36,
    fps: 29.97,
    start: 0,
    duration: 2,
    output: '/work/frames.rgb'
  })
  assert.deepEqual(args.slice(0, 3), ['-y', '-loglevel', 'error'])
  assert.equal(args.includes('-ss'), false)
  assert.equal(args[args.indexOf('-i') + 1], '/in.mp4')
  assert.ok(args.includes('-an'))
  assert.ok(args.includes('-sn'))
  assert.ok(args.includes('-dn'))
  assert.equal(args[args.indexOf('-t') + 1], '2')
  assert.equal(args[args.indexOf('-vf') + 1], 'fps=29.9700,scale=64:36:flags=area,format=rgb24')
  assert.equal(args[args.indexOf('-pix_fmt') + 1], 'rgb24')
  assert.equal(args[args.indexOf('-f') + 1], 'rawvideo')
  assert.equal(args.at(-1), '/work/frames.rgb')

  const shifted = frameStreamArgs({
    input: '/in.mp4',
    width: 64,
    height: 36,
    fps: 30,
    start: 1.5,
    duration: 1,
    output: '/work/next.rgb'
  })
  assert.equal(shifted[shifted.indexOf('-ss') + 1], '1.5')
  assert.equal(shifted[shifted.indexOf('-t') + 1], '1')
})

test('灵敏度配置：灵敏度越高阈值越低', () => {
  assert.ok(SHOT_SENSITIVITY_CONFIG.low.adaptiveThreshold > SHOT_SENSITIVITY_CONFIG.medium.adaptiveThreshold)
  assert.ok(SHOT_SENSITIVITY_CONFIG.medium.adaptiveThreshold > SHOT_SENSITIVITY_CONFIG.high.adaptiveThreshold)
  assert.ok(SHOT_SENSITIVITY_CONFIG.low.minContent > SHOT_SENSITIVITY_CONFIG.medium.minContent)
  assert.ok(SHOT_SENSITIVITY_CONFIG.medium.minContent > SHOT_SENSITIVITY_CONFIG.high.minContent)
  assert.ok(SHOT_SENSITIVITY_CONFIG.low.histogramCut > SHOT_SENSITIVITY_CONFIG.high.histogramCut)
})

test('硬切：整幅换色给出一个切点', () => {
  const detector = makeDetector()
  const red = solid(255, 0, 0)
  const blue = solid(0, 0, 255)
  for (let i = 0; i < 15; i += 1) detector.addFrame(red)
  for (let i = 0; i < 15; i += 1) detector.addFrame(blue)
  assert.equal(detector.frameCount, 30)
  assert.deepEqual(detector.finish(), [0.5])
  assert.equal(detector.contentValues[0], 0)
  assert.ok(detector.contentValues[15]! > 15)
})

test('闪光：两帧白闪不被当成镜头切换', () => {
  const detector = makeDetector()
  const red = solid(255, 0, 0)
  const white = solid(255, 255, 255)
  for (let i = 0; i < 15; i += 1) detector.addFrame(red)
  detector.addFrame(white)
  detector.addFrame(white)
  for (let i = 0; i < 15; i += 1) detector.addFrame(red)
  assert.deepEqual(detector.finish(), [])
})

test('叠化：渐变更色只在过渡中点给出一个切点', () => {
  const detector = makeDetector()
  const red: [number, number, number] = [255, 0, 0]
  const yellow: [number, number, number] = [255, 255, 0]
  for (let i = 0; i < 45; i += 1) detector.addFrame(solid(...red))
  for (let i = 45; i < 75; i += 1) {
    detector.addFrame(mixed(red, yellow, (i - 44) / 31))
  }
  for (let i = 0; i < 45; i += 1) detector.addFrame(solid(...yellow))
  assert.deepEqual(detector.finish(), [2])
})

test('静止画面与缓慢平移不产生切点', () => {
  const still = makeDetector()
  const green = solid(0, 180, 0)
  for (let i = 0; i < 60; i += 1) still.addFrame(green)
  assert.deepEqual(still.finish(), [])
  assert.ok(still.contentValues.every((value) => value === 0))

  const pan = makeDetector()
  for (let i = 0; i < 60; i += 1) pan.addFrame(panFrame(i))
  assert.deepEqual(pan.finish(), [])
})

test('过短的输入与尺寸不正确的帧', () => {
  const detector = makeDetector()
  detector.addFrame(solid(1, 2, 3))
  detector.addFrame(solid(1, 2, 3))
  assert.deepEqual(detector.finish(), [])
  assert.throws(() => detector.addFrame(new Uint8Array(10)), /画面帧大小不正确/)
})
