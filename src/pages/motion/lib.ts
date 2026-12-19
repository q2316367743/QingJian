import {
  matchMotionViewerLayers,
  type MotionPlan,
  type MotionPreview
} from '../../../src-dashou/contracts/motion'

/** 把异常转成给人看的一句话；core 已给结论时直接沿用。 */
export function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

/** 去掉可能夹带的技术细节；没有可读结论时退回默认文案。 */
export function plainText(text: string, fallback: string): string {
  const value = typeof text === 'string' ? text.trim() : ''
  return value !== '' && /[\u3400-\u9fff]/.test(value) ? value : fallback
}

export function motionExportText(outputName: string): string {
  const name = typeof outputName === 'string' ? outputName.trim() : ''
  if (name === '') return '不选就存到桌面，重名会自动加序号，原素材不会被改动。'
  return `成片会存进「${name}」。`
}

/** 取景器相机参数（与 Swift/Dart 的取景器一致）。 */
export const VIEWER_BOARD_W = 2
export const VIEWER_TAN_HALF = 0.36
export const VIEWER_FULL_DIST = 3.25
export const VIEWER_FRONT = 0.009

export interface ViewerFrame {
  u: number
  v: number
  z: number
  yaw: number
  pitch: number
  roll: number
  bob: number
}

export interface ViewerLayer {
  box: number[]
  lift: number
  scale: number
  pull: number
  dim: number
}

export interface ViewerPlane {
  css: string
  m11: number
  m12: number
  m14: number
  m21: number
  m22: number
  m24: number
  m41: number
  m42: number
  m44: number
}

interface Vec3 {
  x: number
  y: number
  z: number
}

interface Basis {
  pos: Vec3
  right: Vec3
  up: Vec3
  fwd: Vec3
  cx: number
  cy: number
  k: number
}

const DEFAULT_FRAME: ViewerFrame = { u: 0.5, v: 0.5, z: 1, yaw: 0, pitch: 0, roll: 0, bob: 0 }

/** preview 每帧一行：前 7 个数是镜头，layers 时后面每 4 个数是一块重点。 */
export function readViewerFrame(row: number[] | undefined, layerCount: number): {
  frame: ViewerFrame
  layers: { lift: number; scale: number; pull: number; dim: number }[]
} {
  if (!Array.isArray(row) || row.length < 7) return { frame: DEFAULT_FRAME, layers: [] }
  const frame: ViewerFrame = {
    u: row[0] ?? 0.5,
    v: row[1] ?? 0.5,
    z: row[2] ?? 1,
    yaw: row[3] ?? 0,
    pitch: row[4] ?? 0,
    roll: row[5] ?? 0,
    bob: row[6] ?? 0
  }
  const layers: { lift: number; scale: number; pull: number; dim: number }[] = []
  for (let i = 0; i < layerCount; i += 1) {
    const base = 7 + i * 4
    layers.push({
      lift: row[base] ?? 0,
      scale: row[base + 1] ?? 1,
      pull: row[base + 2] ?? 0,
      dim: row[base + 3] ?? 0
    })
  }
  return { frame, layers }
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  }
}

function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s }
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z }
}

function normalize(a: Vec3, fallback: Vec3): Vec3 {
  const len = Math.hypot(a.x, a.y, a.z)
  return len > 1e-6 ? scale(a, 1 / len) : fallback
}

function buildBasis(frame: ViewerFrame, aspect: number, width: number, height: number): Basis {
  const cw = VIEWER_BOARD_W
  const ch = cw / aspect
  const focus: Vec3 = {
    x: (frame.u - 0.5) * cw,
    y: (0.5 - frame.v) * ch + frame.bob,
    z: VIEWER_FRONT
  }
  const dir = normalize(
    {
      x: Math.cos(frame.pitch) * Math.sin(frame.yaw),
      y: Math.sin(frame.pitch),
      z: Math.cos(frame.pitch) * Math.cos(frame.yaw)
    },
    { x: 0, y: 0, z: 1 }
  )
  const dist = VIEWER_FULL_DIST / Math.max(0.15, frame.z)
  const pos = add(focus, scale(dir, dist))
  const fwd = scale(dir, -1)
  const rawRight = normalize({ x: -fwd.z, y: 0, z: fwd.x }, { x: 1, y: 0, z: 0 })
  const rawUp = normalize(cross(rawRight, fwd), { x: 0, y: 1, z: 0 })
  const cr = Math.cos(frame.roll)
  const sr = Math.sin(frame.roll)
  const right = add(scale(rawRight, cr), scale(rawUp, sr))
  const up = add(scale(rawUp, cr), scale(rawRight, -sr))
  const fw = Math.min(width, (height * 16) / 9) * 0.84
  return {
    pos,
    right,
    up,
    fwd,
    cx: width / 2,
    cy: height / 2 - 4,
    k: fw / 2 / VIEWER_TAN_HALF
  }
}

/** 把一块局部像素平面投影成 CSS matrix3d：origin 是 (0,0) 的世界坐标，ax/ay 是每像素偏移。 */
function planeProjection(
  basis: Basis,
  origin: Vec3,
  ax: Vec3,
  ay: Vec3
): ViewerPlane {
  const d0 = sub(origin, basis.pos)
  const fa = dot(basis.fwd, ax)
  const ua = dot(basis.up, ax)
  const ra = dot(basis.right, ax)
  const fb = dot(basis.fwd, ay)
  const ub = dot(basis.up, ay)
  const rb = dot(basis.right, ay)
  const f0 = dot(basis.fwd, d0)
  const u0 = dot(basis.up, d0)
  const r0 = dot(basis.right, d0)
  const m11 = basis.cx * fa + basis.k * ra
  const m21 = basis.cy * fa - basis.k * ua
  const m41 = fa
  const m12 = basis.cx * fb + basis.k * rb
  const m22 = basis.cy * fb - basis.k * ub
  const m42 = fb
  const m14 = basis.cx * f0 + basis.k * r0
  const m24 = basis.cy * f0 - basis.k * u0
  const m44 = f0
  const css = `matrix3d(${m11},${m21},0,${m41},${m12},${m22},0,${m42},0,0,1,0,${m14},${m24},0,${m44})`
  return { css, m11, m12, m14, m21, m22, m24, m41, m42, m44 }
}

export interface ViewerGeometry {
  boardW: number
  boardH: number
  board: ViewerPlane
  layers: {
    box: number[]
    lift: number
    scale: number
    pull: number
    dim: number
    w: number
    h: number
    plane: ViewerPlane
    bgX: number
    bgY: number
  }[]
  dim: number
}

/** 按当前画框尺寸、镜头帧与重点块，算出画板与浮起块的投影矩阵。 */
export function viewerGeometry(
  plan: MotionPlan,
  row: number[] | undefined,
  layerCount: number,
  width: number,
  height: number
): ViewerGeometry {
  const aspect = plan.width > 0 && plan.height > 0 ? plan.width / plan.height : 1
  const boardW = Math.max(1, width)
  const boardH = Math.max(1, height)
  const parsed = readViewerFrame(row, 0)
  const layerPairs = matchMotionViewerLayers(plan.focus, row, layerCount)
  const basis = buildBasis(parsed.frame, aspect, boardW, boardH)
  const fw = Math.min(boardW, (boardH * 16) / 9) * 0.84
  const bw = (fw * VIEWER_BOARD_W) / (2 * VIEWER_FULL_DIST * VIEWER_TAN_HALF)
  const bh = bw / aspect
  const ch = VIEWER_BOARD_W / aspect
  const board = planeProjection(
    basis,
    { x: -VIEWER_BOARD_W / 2, y: ch / 2 + parsed.frame.bob, z: VIEWER_FRONT },
    { x: VIEWER_BOARD_W / bw, y: 0, z: 0 },
    { x: 0, y: -ch / bh, z: 0 }
  )
  let dim = 0
  const layers: ViewerGeometry['layers'] = []
  for (const pair of layerPairs) {
    const box = pair.box
    const state = pair.layer
    const w = Math.max(1, box[2] * bw)
    const h = Math.max(1, box[3] * bh)
    const worldW = box[2] * VIEWER_BOARD_W * state.scale
    const worldH = box[3] * ch * state.scale
    const centerX = (box[0] + box[2] / 2 - 0.5) * VIEWER_BOARD_W * (1 - state.pull)
    const centerY = (0.5 - box[1] - box[3] / 2) * ch * (1 - state.pull)
    const plane = planeProjection(
      basis,
      { x: centerX - worldW / 2, y: centerY + worldH / 2, z: VIEWER_FRONT + 0.002 + state.lift },
      { x: worldW / w, y: 0, z: 0 },
      { x: 0, y: -worldH / h, z: 0 }
    )
    dim = Math.max(dim, state.dim)
    layers.push({
      box, lift: state.lift, scale: state.scale, pull: state.pull, dim: state.dim,
      w, h, plane, bgX: box[0] * bw, bgY: box[1] * bh
    })
  }
  return { boardW: bw, boardH: bh, board, layers, dim }
}

/** 把取景框里的点击位置反算成画板上的 0..1 坐标；不在画面里返回 null。 */
export function screenToBoard(
  plane: ViewerPlane,
  sx: number,
  sy: number,
  boardW: number,
  boardH: number
): { u: number; v: number } | null {
  const a = plane.m11 - sx * plane.m41
  const b = plane.m12 - sx * plane.m42
  const d = plane.m21 - sy * plane.m41
  const e = plane.m22 - sy * plane.m42
  const c = sx * plane.m44 - plane.m14
  const f = sy * plane.m44 - plane.m24
  const det = a * e - b * d
  if (Math.abs(det) < 1e-8) return null
  const x = (c * e - b * f) / det
  const y = (a * f - c * d) / det
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const u = x / boardW
  const v = y / boardH
  if (u < -0.02 || u > 1.02 || v < -0.02 || v > 1.02) return null
  return { u: Math.min(1, Math.max(0, u)), v: Math.min(1, Math.max(0, v)) }
}

/** 取景器循环播放时长：成片时长后停 0.8 秒再从头播。 */
export function viewerLoopMs(preview: MotionPreview): number {
  const duration = preview.plan.duration > 0 ? preview.plan.duration : 1
  return (duration + 0.8) * 1000
}

export function viewerFrameIndex(preview: MotionPreview, elapsedMs: number): number {
  const total = preview.frames.length
  if (total <= 0) return 0
  const raw = Math.floor((elapsedMs / 1000) * preview.fps)
  return Math.min(total - 1, Math.max(0, raw))
}

/** 刚点击后光圈扩散（0 秒为点击时刻，0.6 秒内消失）。 */
export function clickPulseScale(ageSeconds: number): number | null {
  if (!Number.isFinite(ageSeconds) || ageSeconds < 0 || ageSeconds > 0.6) return null
  const q = ageSeconds / 0.6
  const smooth = q * q * (3 - 2 * q)
  return 0.004 + 0.031 * smooth
}
