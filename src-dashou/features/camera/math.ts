/**
 * 机位对齐用到的数学（从飞剪 `tongbu_math.dart` 1:1 移植）：
 * FFT、声音起伏曲线、允许只重叠一部分的相似度、只看相位的细对。
 * 都是纯计算，不读写文件；长录音可按采样点分块喂入。
 */

const TAU = Math.PI * 2

/** 读声音用的采样率：8000 Hz 单声道，说话的起伏都在里面，数据量小。 */
export const K_SYNC_SAMPLE_RATE = 8000
/** 声音起伏曲线每格 80 个采样点（10 毫秒）。 */
export const K_SYNC_HOP = 80
/** 起伏曲线每秒几格。 */
export const K_SYNC_ENV_RATE = K_SYNC_SAMPLE_RATE / K_SYNC_HOP
/** 至少重叠 3 秒才比。 */
export const K_SYNC_MIN_OVERLAP = 300
/** 最像的位置分数至少比第二像的高这么多倍，才算有把握。 */
export const K_SYNC_SURE = 1.5

const twiddles = new Map<number, { cos: Float64Array; sin: Float64Array }>()

function twiddle(n: number): { cos: Float64Array; sin: Float64Array } {
  const found = twiddles.get(n)
  if (found !== undefined) return found
  const half = n >> 1
  const cos = new Float64Array(half)
  const sin = new Float64Array(half)
  for (let k = 0; k < half; k += 1) {
    cos[k] = Math.cos((TAU * k) / n)
    sin[k] = Math.sin((TAU * k) / n)
  }
  const value = { cos, sin }
  twiddles.set(n, value)
  return value
}

/** 原地 FFT，长度必须是 2 的幂；inverse 时不除以长度。 */
export function syncFft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  if (n <= 1) return
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1
    for (; (j & bit) !== 0; bit >>= 1) {
      j ^= bit
    }
    j ^= bit
    if (i < j) {
      const tr = re[i]!
      const ti = im[i]!
      re[i] = re[j]!
      im[i] = im[j]!
      re[j] = tr
      im[j] = ti
    }
  }
  const { cos, sin } = twiddle(n)
  const sign = inverse ? 1 : -1
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const step = n / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0, t = 0; k < half; k += 1, t += step) {
        const c = cos[t]!
        const s = sign * sin[t]!
        const a = i + k
        const b = a + half
        const xr = re[b]! * c - im[b]! * s
        const xi = re[b]! * s + im[b]! * c
        re[b] = re[a]! - xr
        im[b] = im[a]! - xi
        re[a] = re[a]! + xr
        im[a] = im[a]! + xi
      }
    }
  }
}

/** 不小于 n 的 2 的幂。 */
export function syncPow2(n: number): number {
  let size = 1
  while (size < n) size <<= 1
  return size
}

const ENV_N = 512
const ENV_WINDOW = new Float64Array(ENV_N)
for (let i = 0; i < ENV_N; i += 1) {
  ENV_WINDOW[i] = 0.5 - 0.5 * Math.cos((TAU * i) / (ENV_N - 1))
}

const ENV_BANDS: Array<[number, number]> = (() => {
  const edges: number[] = []
  for (let i = 0; i <= 24; i += 1) edges.push(300 * Math.pow(3400 / 300, i / 24))
  const result: Array<[number, number]> = []
  for (let b = 0; b < 24; b += 1) {
    let lo = -1
    let hi = -1
    for (let k = 0; k <= ENV_N / 2; k += 1) {
      const freq = (k * K_SYNC_SAMPLE_RATE) / ENV_N
      if (freq >= edges[b]! && freq < edges[b + 1]!) {
        if (lo < 0) lo = k
        hi = k
      }
    }
    result.push([lo, hi])
  }
  return result
})()

/**
 * 一条声音的「起伏曲线」：每 10 毫秒一格，300~3400 Hz 分 24 个频带，
 * 看能量往上冲了多少，再减去附近半秒的平均，只留起伏。
 * 一段一段喂 8000 Hz 单声道（-1~1），最后 close() 拿结果。
 */
export class SyncEnvelope {
  private readonly pending: number[] = []
  private readonly flux: number[] = []
  private last: Float64Array | null = null
  private readonly re = new Float64Array(ENV_N)
  private readonly im = new Float64Array(ENV_N)
  private readonly magA = new Float64Array(ENV_N / 2 + 1)
  private readonly magB = new Float64Array(ENV_N / 2 + 1)
  private closed: Float32Array | null = null

  /** 已经喂了多少个采样点。 */
  samples = 0

  add(chunk: ArrayLike<number>): void {
    this.samples += chunk.length
    for (let i = 0; i < chunk.length; i += 1) this.pending.push(chunk[i]!)
    let start = 0
    // 两帧装进一次复数 FFT（一帧当实部、一帧当虚部），快一倍。
    while (start + K_SYNC_HOP + ENV_N <= this.pending.length) {
      for (let i = 0; i < ENV_N; i += 1) {
        this.re[i] = this.pending[start + i]! * ENV_WINDOW[i]!
        this.im[i] = this.pending[start + K_SYNC_HOP + i]! * ENV_WINDOW[i]!
      }
      syncFft(this.re, this.im)
      const a = this.magA
      const b = this.magB
      for (let k = 0; k <= ENV_N / 2; k += 1) {
        const j = (ENV_N - k) % ENV_N
        const xr = this.re[k]!
        const xi = this.im[k]!
        const yr = this.re[j]!
        const yi = -this.im[j]!
        const p = xr + yr
        const q = xi + yi
        const u = xi - yi
        const v = xr - yr
        a[k] = 0.5 * Math.sqrt(p * p + q * q)
        b[k] = 0.5 * Math.sqrt(u * u + v * v)
      }
      this.frame(a)
      this.frame(b)
      start += 2 * K_SYNC_HOP
    }
    if (start > 0) this.pending.splice(0, start)
  }

  private frame(mag: Float64Array): void {
    const bands = new Float64Array(24)
    for (let b = 0; b < 24; b += 1) {
      const [lo, hi] = ENV_BANDS[b]!
      let sum = 0
      if (lo >= 0) {
        for (let k = lo; k <= hi; k += 1) sum += mag[k]!
      }
      bands[b] = Math.log(1 + sum * 50)
    }
    const last = this.last
    let flux = 0
    if (last !== null) {
      for (let b = 0; b < 24; b += 1) {
        const diff = bands[b]! - last[b]!
        if (diff > 0) flux += diff
      }
    }
    this.flux.push(flux)
    this.last = bands
  }

  /** 剩下还能凑一帧的，补零和下一帧一起算（只补一次）。 */
  close(): Float32Array {
    if (this.closed !== null) return this.closed
    if (this.pending.length >= ENV_N) {
      this.add(new Array<number>(K_SYNC_HOP).fill(0))
      this.samples -= K_SYNC_HOP
    }
    this.pending.length = 0
    const n = this.flux.length
    const out = new Float32Array(n)
    const cum = new Float64Array(n + 1)
    for (let i = 0; i < n; i += 1) cum[i + 1] = cum[i]! + this.flux[i]!
    for (let i = 0; i < n; i += 1) {
      const lo = Math.max(0, i - 25)
      const hi = Math.min(n, i + 25)
      out[i] = this.flux[i]! - (cum[hi]! - cum[lo]!) / 50
    }
    this.closed = out
    return out
  }
}

export interface SyncMatch {
  /** b 的开头在 a 的第几秒（可以是负的） */
  offset: number
  r: number
  /** r × √重叠格数 */
  score: number
  /** 第二像的分数 */
  second: number
  overlap: number
  /** 两处差不多像（同一句话说了两遍）时第二处的 offset；有把握为 null */
  alternative: number | null
}

/** 缓存一条曲线在某个长度下的频谱，同一个长文件跟很多段比时不重复算。 */
export class SyncSpectra {
  private readonly cache = new Map<string, { re: Float64Array; im: Float64Array }>()

  of(
    id: number,
    x: Float32Array,
    size: number
  ): { re: Float64Array; im: Float64Array } {
    const key = `${id}:${size}`
    const found = this.cache.get(key)
    if (found !== undefined) return found
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    for (let i = 0; i < x.length; i += 1) re[i] = x[i]!
    syncFft(re, im)
    const value = { re, im }
    this.cache.set(key, value)
    return value
  }
}

export interface SyncMatchOptions {
  spectra?: SyncSpectra
  ida?: number
  idb?: number
}

/** b 在 a 上每种错位下，只看重叠部分的相似度，找最像的。不够可信返回 null。 */
export function syncMatch(
  a: Float32Array,
  b: Float32Array,
  options: SyncMatchOptions = {}
): SyncMatch | null {
  const n = a.length
  const m = b.length
  if (n < K_SYNC_MIN_OVERLAP || m < K_SYNC_MIN_OVERLAP) return null
  const size = syncPow2(n + m)
  const shared = options.spectra !== undefined && options.ida !== undefined && options.idb !== undefined
  const cache = shared ? options.spectra! : new SyncSpectra()
  const ida = shared ? options.ida! : 0
  const idb = shared ? options.idb! : 1
  const { re: ar, im: ai } = cache.of(ida, a, size)
  const { re: br, im: bi } = cache.of(idb, b, size)
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let k = 0; k < size; k += 1) {
    // A × conj(B)
    re[k] = ar[k]! * br[k]! + ai[k]! * bi[k]!
    im[k] = ai[k]! * br[k]! - ar[k]! * bi[k]!
  }
  syncFft(re, im, true)
  const ca = new Float64Array(n + 1)
  const ca2 = new Float64Array(n + 1)
  const cb = new Float64Array(m + 1)
  const cb2 = new Float64Array(m + 1)
  for (let i = 0; i < n; i += 1) {
    ca[i + 1] = ca[i]! + a[i]!
    ca2[i + 1] = ca2[i]! + a[i]! * a[i]!
  }
  for (let i = 0; i < m; i += 1) {
    cb[i + 1] = cb[i]! + b[i]!
    cb2[i + 1] = cb2[i]! + b[i]! * b[i]!
  }
  // 每个错位 L（b[j] 对着 a[j+L]）的分数。
  const count = n + m - 1
  const score = new Float64Array(count)
  const rs = new Float64Array(count)
  const ks = new Int32Array(count)
  for (let idx = 0; idx < count; idx += 1) {
    const lag = idx - (m - 1)
    const j0 = Math.max(0, -lag)
    const j1 = Math.min(m, n - lag)
    const k = j1 - j0
    if (k < K_SYNC_MIN_OVERLAP) continue
    const sab = re[((lag % size) + size) % size]! / size
    const sa = ca[j1 + lag]! - ca[j0 + lag]!
    const sa2 = ca2[j1 + lag]! - ca2[j0 + lag]!
    const sb = cb[j1]! - cb[j0]!
    const sb2 = cb2[j1]! - cb2[j0]!
    const va = sa2 - (sa * sa) / k
    const vb = sb2 - (sb * sb) / k
    if (va <= 1e-9 || vb <= 1e-9) continue
    const r = (sab - (sa * sb) / k) / Math.sqrt(va * vb)
    rs[idx] = r
    ks[idx] = k
    score[idx] = r * Math.sqrt(k)
  }
  let best = 0
  for (let i = 1; i < count; i += 1) {
    if (score[i]! > score[best]!) best = i
  }
  // 第二像、第三像的位置（都隔开 2 秒以外）。
  let second = -1
  let third = -1
  for (let i = 0; i < count; i += 1) {
    if (Math.abs(i - best) > 200 && (second < 0 || score[i]! > score[second]!)) second = i
  }
  for (let i = 0; i < count; i += 1) {
    if (Math.abs(i - best) > 200 && Math.abs(i - second) > 200 && (third < 0 || score[i]! > score[third]!)) {
      third = i
    }
  }
  const at = (i: number): number => (i < 0 ? 0 : Math.max(0, score[i]!))
  const z = score[best]!
  const z2 = at(second)
  const z3 = at(third)
  if (rs[best]! < 0.2 || z < 8) return null
  // 最像的明显高出第二像的：有把握。两处差不多、但都明显高出其余的（同一句话说了两遍）：拿不准，两处都给。
  // 都差不多（分不出在哪）：没对上。
  const sure = z >= K_SYNC_SURE * z2
  if (!sure && !(z2 >= K_SYNC_SURE * z3 && z2 >= 8)) return null
  const sec = (idx: number): number => (idx - (m - 1)) / K_SYNC_ENV_RATE
  return {
    offset: sec(best),
    r: rs[best]!,
    score: z,
    second: z2,
    overlap: ks[best]! / K_SYNC_ENV_RATE,
    alternative: sure ? null : sec(second)
  }
}

/**
 * GCC-PHAT：只看相位、不管音色和回声，算 b 相对 a 晚了几个采样点（a[t] ≈ b[t − d]），
 * 精确到零点几个采样点。只在 ±maxShift 里找。
 */
export function syncGccPhat(a: Float64Array, b: Float64Array, maxShift: number): number {
  const size = syncPow2(a.length + b.length)
  const ar = new Float64Array(size)
  const ai = new Float64Array(size)
  const br = new Float64Array(size)
  const bi = new Float64Array(size)
  ar.set(a.subarray(0, Math.min(a.length, size)))
  br.set(b.subarray(0, Math.min(b.length, size)))
  syncFft(ar, ai)
  syncFft(br, bi)
  for (let k = 0; k < size; k += 1) {
    const re = ar[k]! * br[k]! + ai[k]! * bi[k]!
    const im = ai[k]! * br[k]! - ar[k]! * bi[k]!
    const mag = Math.sqrt(re * re + im * im) + 1e-12
    ar[k] = re / mag
    ai[k] = im / mag
  }
  syncFft(ar, ai, true)
  const at = (d: number): number => ar[((d % size) + size) % size]!
  let bestD = -maxShift
  for (let d = -maxShift; d <= maxShift; d += 1) {
    if (at(d) > at(bestD)) bestD = d
  }
  let frac = 0
  if (bestD > -maxShift && bestD < maxShift) {
    const y0 = at(bestD - 1)
    const y1 = at(bestD)
    const y2 = at(bestD + 1)
    const den = y0 - 2 * y1 + y2
    if (Math.abs(den) > 1e-12) frac = (0.5 * (y0 - y2)) / den
  }
  return bestD + frac
}

/** 一条声音：8000 Hz 单声道，按采样点读一段（读到外面的部分补 0）。 */
export interface SyncAudio {
  readonly length: number
  read(from: number, count: number): Float64Array
}

/** 内存里的一条声音（测试、短素材用）。 */
export class SyncMemoryAudio implements SyncAudio {
  readonly samples: Float64Array

  constructor(samples: Float64Array) {
    this.samples = samples
  }

  get length(): number {
    return this.samples.length
  }

  read(from: number, count: number): Float64Array {
    const out = new Float64Array(count)
    const lo = Math.max(0, from)
    const hi = Math.min(this.samples.length, from + count)
    if (hi > lo) out.set(this.samples.subarray(lo, hi), lo - from)
    return out
  }
}

/** 16 位小端 PCM 字节（8000 Hz 单声道）按需读，长录音不用转成 Float64 整条放进内存。 */
export class SyncPcmAudio implements SyncAudio {
  readonly length: number
  private readonly bytes: Uint8Array

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.length = Math.floor(bytes.length / 2)
  }

  read(from: number, count: number): Float64Array {
    const out = new Float64Array(count)
    const lo = Math.max(0, from)
    const hi = Math.min(this.length, from + count)
    for (let i = lo; i < hi; i += 1) {
      const offset = i * 2
      let value = this.bytes[offset]! | (this.bytes[offset + 1]! << 8)
      if (value >= 0x8000) value -= 0x10000
      out[i - from] = value / 32768
    }
    return out
  }
}

/** 把 16 位小端 PCM 转成 -1~1 的浮点采样（分块计算起伏曲线用）。 */
export function pcmToSamples(bytes: Uint8Array, fromSample = 0, count?: number): Float64Array {
  const available = Math.max(0, Math.floor(bytes.length / 2) - fromSample)
  const n = Math.max(0, Math.min(count ?? available, available))
  const out = new Float64Array(n)
  for (let i = 0; i < n; i += 1) {
    const offset = (fromSample + i) * 2
    let value = bytes[offset]! | (bytes[offset + 1]! << 8)
    if (value >= 0x8000) value -= 0x10000
    out[i] = value / 32768
  }
  return out
}
