import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  REVIEW_EVENT,
  REVIEW_WORD_KINDS,
  type ReviewBootstrap,
  type ReviewCheck,
  type ReviewCollectResult,
  type ReviewFixStage,
  type ReviewIssue,
  type ReviewItemView,
  type ReviewKind,
  type ReviewLevel,
  type ReviewMediaView,
  type ReviewPhase,
  type ReviewRevealInput,
  type ReviewStage,
  type ReviewState,
  type ReviewWords,
  type ReviewWordHit,
  type ReviewWordKind,
  type ReviewWordsInput
} from '../../src-dashou/contracts/review'

interface RecordLike {
  [key: string]: unknown
}

const KINDS: readonly ReviewKind[] = [
  'loud', 'quiet', 'peak', 'uneven', 'headSilence', 'earlyPause', 'headBlack', 'headFreeze',
  'tailBlack', 'tailFreeze', 'platformMark', 'location', 'hdr', 'noSound', 'lowQuality',
  'lowFps', 'words', 'landscape'
]
const LEVELS: readonly ReviewLevel[] = ['fix', 'look', 'info']
const PHASES: readonly ReviewPhase[] = ['idle', 'reviewing', 'reviewed', 'fixing', 'fixed']
const STAGES: readonly ReviewStage[] = ['waiting', 'checking', 'listening', 'done', 'failed']
const WORDS: readonly ReviewWords[] = ['pending', 'done', 'noModel', 'none', 'failed']
const CHECKS: readonly ReviewCheck[] = ['sound', 'head', 'tail']
const FIX_STAGES: readonly ReviewFixStage[] = ['none', 'waiting', 'fixing', 'done', 'failed']

function isRecord(value: unknown): value is RecordLike {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function optionOf<T extends string>(value: unknown, options: readonly T[]): T | null {
  if (typeof value !== 'string') return null
  return options.find((option) => option === value) ?? null
}

function clamp01(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

function textOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function normalizeHit(value: unknown): ReviewWordHit | null {
  if (!isRecord(value)) return null
  const kind = optionOf<ReviewWordKind>(value.kind, REVIEW_WORD_KINDS)
  if (kind === null) return null
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0
  return { at, word: textOf(value.word), kind, sentence: textOf(value.sentence) }
}

function normalizeHits(value: unknown): ReviewWordHit[] {
  if (!Array.isArray(value)) return []
  const out: ReviewWordHit[] = []
  for (const item of value) {
    const hit = normalizeHit(item)
    if (hit !== null) out.push(hit)
  }
  return out
}

function normalizeIssue(value: unknown): ReviewIssue | null {
  if (!isRecord(value)) return null
  const kind = optionOf(value.kind, KINDS)
  const level = optionOf(value.level, LEVELS)
  if (kind === null || level === null) return null
  const cut = Array.isArray(value.cut) && value.cut.length >= 2
    ? [Number(value.cut[0]), Number(value.cut[1])] as [number, number]
    : null
  return {
    kind,
    level,
    title: textOf(value.title),
    detail: textOf(value.detail),
    action: typeof value.action === 'string' ? value.action : null,
    cut: cut !== null && Number.isFinite(cut[0]) && Number.isFinite(cut[1]) ? cut : null,
    hits: normalizeHits(value.hits),
    gain: typeof value.gain === 'number' && Number.isFinite(value.gain) ? value.gain : null
  }
}

function normalizeIssues(value: unknown): ReviewIssue[] {
  if (!Array.isArray(value)) return []
  const out: ReviewIssue[] = []
  for (const item of value) {
    const issue = normalizeIssue(item)
    if (issue !== null) out.push(issue)
  }
  return out
}

function normalizeKinds(value: unknown): ReviewKind[] {
  if (!Array.isArray(value)) return []
  const out: ReviewKind[] = []
  for (const item of value) {
    const kind = optionOf(item, KINDS)
    if (kind !== null && !out.includes(kind)) out.push(kind)
  }
  return out
}

function normalizeChecks(value: unknown): ReviewCheck[] {
  if (!Array.isArray(value)) return []
  const out: ReviewCheck[] = []
  for (const item of value) {
    const check = optionOf(item, CHECKS)
    if (check !== null && !out.includes(check)) out.push(check)
  }
  return out
}

function normalizeMedia(value: unknown): ReviewMediaView | null {
  if (!isRecord(value)) return null
  return {
    duration: typeof value.duration === 'number' && Number.isFinite(value.duration) ? value.duration : 0,
    hasVideo: value.hasVideo === true,
    hasAudio: value.hasAudio === true,
    width: typeof value.width === 'number' && Number.isFinite(value.width) ? value.width : null,
    height: typeof value.height === 'number' && Number.isFinite(value.height) ? value.height : null,
    fps: typeof value.fps === 'number' && Number.isFinite(value.fps) ? value.fps : null
  }
}

function normalizeItem(value: unknown): ReviewItemView | null {
  if (!isRecord(value)) return null
  const id = textOf(value.id)
  if (id === '') return null
  return {
    id,
    name: textOf(value.name),
    stage: optionOf(value.stage, STAGES) ?? 'waiting',
    progress: clamp01(value.progress, 0),
    error: textOf(value.error),
    media: normalizeMedia(value.media),
    words: optionOf(value.words, WORDS) ?? 'pending',
    issues: normalizeIssues(value.issues),
    after: Array.isArray(value.after) ? normalizeIssues(value.after) : null,
    off: normalizeKinds(value.off),
    chosenKinds: normalizeKinds(value.chosenKinds),
    unchecked: normalizeChecks(value.unchecked),
    recheckMissing: value.recheckMissing === true,
    wordsChecked: value.wordsChecked === true,
    publishable: value.publishable === true,
    fixStage: optionOf(value.fixStage, FIX_STAGES) ?? 'none',
    fixProgress: clamp01(value.fixProgress, 0),
    fixError: textOf(value.fixError),
    outputName: textOf(value.outputName),
    fixedCount: typeof value.fixedCount === 'number' && Number.isFinite(value.fixedCount) ? value.fixedCount : 0
  }
}

function emptyState(): ReviewState {
  return {
    phase: 'idle',
    running: false,
    progress: 0,
    message: '',
    outputName: '',
    wordsOn: true,
    ignored: [],
    items: []
  }
}

function normalizeState(previous: ReviewState, raw: unknown): ReviewState {
  if (!isRecord(raw)) return previous
  const items: ReviewItemView[] = []
  if (Array.isArray(raw.items)) {
    for (const item of raw.items) {
      const view = normalizeItem(item)
      if (view !== null) items.push(view)
    }
  }
  return {
    phase: optionOf(raw.phase, PHASES) ?? previous.phase,
    running: typeof raw.running === 'boolean' ? raw.running : previous.running,
    progress: clamp01(raw.progress, 0),
    message: textOf(raw.message),
    outputName: textOf(raw.outputName),
    wordsOn: typeof raw.wordsOn === 'boolean' ? raw.wordsOn : previous.wordsOn,
    ignored: Array.isArray(raw.ignored)
      ? raw.ignored.filter((word): word is string => typeof word === 'string')
      : previous.ignored,
    items: Array.isArray(raw.items) ? items : previous.items
  }
}

/** 审片页状态桥：同步待审文件、检查与修正进度、问题和保存位置。 */
export const useReviewStore = defineStore('review', () => {
  const state = ref<ReviewState>(emptyState())
  const localBusy = ref(false)
  const booted = ref(false)
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  const running = computed(() => state.value.running)
  const busy = computed(() => localBusy.value || state.value.running)
  const progress = computed(() => state.value.progress)
  const message = computed(() => state.value.message)

  function applyState(raw: unknown): void {
    state.value = normalizeState(state.value, raw)
  }

  function applyBootstrap(data: ReviewBootstrap): void {
    applyState(data.state)
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<ReviewState>(REVIEW_EVENT, (event) => {
        applyState(event.payload)
      })
    } catch (error) {
      subscribed = false
      unlisten = null
      throw error
    }
  }

  async function ensureReady(): Promise<void> {
    await subscribe().catch(() => undefined)
    if (bootPromise !== null) return bootPromise
    bootPromise = (async () => {
      try {
        const data: ReviewBootstrap = await api.reviewBootstrap()
        applyBootstrap(data)
      } finally {
        bootPromise = null
        booted.value = true
      }
    })()
    return bootPromise
  }

  async function refreshState(): Promise<void> {
    try {
      const data: ReviewBootstrap = await api.reviewBootstrap()
      applyBootstrap(data)
    } catch {
      // 刷新失败时保持当前界面
    }
  }

  async function pick(): Promise<ReviewCollectResult> {
    localBusy.value = true
    try {
      await ensureReady()
      const res = await api.reviewPick()
      if (res.state !== null) applyState(res.state)
      return res
    } finally {
      localBusy.value = false
    }
  }

  async function collect(paths: string[]): Promise<ReviewCollectResult> {
    localBusy.value = true
    try {
      await ensureReady()
      const res = await api.reviewCollectPaths({ paths })
      if (res.state !== null) applyState(res.state)
      return res
    } finally {
      localBusy.value = false
    }
  }

  async function run(): Promise<void> {
    localBusy.value = true
    try {
      await api.reviewRun()
      await refreshState()
    } finally {
      localBusy.value = false
    }
  }

  async function cancel(): Promise<void> {
    await api.reviewCancel()
  }

  async function clear(): Promise<void> {
    localBusy.value = true
    try {
      await api.reviewClear()
      await refreshState()
    } finally {
      localBusy.value = false
    }
  }

  async function toggle(id: string, kind: ReviewKind): Promise<void> {
    await api.reviewToggle({ id, kind })
    await refreshState()
  }

  async function setWords(input: ReviewWordsInput): Promise<void> {
    await api.reviewSetWords(input)
    await refreshState()
  }

  async function listenAgain(): Promise<void> {
    localBusy.value = true
    try {
      await api.reviewListenAgain()
      await refreshState()
    } finally {
      localBusy.value = false
    }
  }

  async function fix(): Promise<void> {
    localBusy.value = true
    try {
      await api.reviewFix()
      await refreshState()
    } finally {
      localBusy.value = false
    }
  }

  async function pickOutput(): Promise<string | null> {
    localBusy.value = true
    try {
      await ensureReady()
      const path = await api.reviewPickOutput()
      if (path !== null) await refreshState()
      return path
    } finally {
      localBusy.value = false
    }
  }

  async function setOutput(path: string | null): Promise<void> {
    localBusy.value = true
    try {
      await api.reviewSetOutput({ path })
      await refreshState()
    } finally {
      localBusy.value = false
    }
  }

  async function reveal(input: ReviewRevealInput = {}): Promise<void> {
    await api.reviewReveal(input)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    localBusy,
    booted,
    running,
    busy,
    progress,
    message,
    ensureReady,
    refreshState,
    pick,
    collect,
    run,
    cancel,
    clear,
    toggle,
    setWords,
    listenAgain,
    fix,
    pickOutput,
    setOutput,
    reveal,
    unlistenAll
  }
})
