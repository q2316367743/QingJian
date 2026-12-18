import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import { useAppStore } from './app'
import {
  FILTER_DEFAULT_MODE,
  FILTER_EVENT,
  isFilterMode,
  type FilterBootstrap,
  type FilterItemView,
  type FilterMode,
  type FilterPatchInput,
  type FilterPickPatchResult,
  type FilterPreviewInput,
  type FilterPreviewResult,
  type FilterResult,
  type FilterRunInput,
  type FilterState
} from '../../src-dashou/contracts/filter'

const MODE_KEY = 'filter.mode'
const DROP_RETAKE_KEY = 'filter.dropRetakes'

function emptyState(): FilterState {
  return {
    items: [],
    scanBase: '',
    scanning: false,
    listening: false,
    listenProgress: 0,
    running: false,
    jobs: [],
    result: null
  }
}

function readMode(): FilterMode {
  try {
    const stored = window.localStorage.getItem(MODE_KEY)
    return isFilterMode(stored) ? stored : FILTER_DEFAULT_MODE
  } catch {
    return FILTER_DEFAULT_MODE
  }
}

function readDropRetakes(): boolean {
  try {
    const stored = window.localStorage.getItem(DROP_RETAKE_KEY)
    return stored === 'on' || stored === '1'
  } catch {
    return false
  }
}

/** 过滤页状态桥：同步 core 事件、记住选择的模式与去口误开关。 */
export const useFilterStore = defineStore('filter', () => {
  const app = useAppStore()
  const state = ref<FilterState>(emptyState())
  const mode = ref<FilterMode>(readMode())
  const dropRetakes = ref(readDropRetakes())
  const selectedPath = ref('')
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  const items = computed<FilterItemView[]>(() => state.value.items)
  const scanning = computed(() => state.value.scanning)
  const listening = computed(() => state.value.listening)
  const listenProgress = computed(() => state.value.listenProgress)
  const running = computed(() => state.value.running)
  const result = computed<FilterResult | null>(() => state.value.result)
  const jobs = computed(() => state.value.jobs)
  const selected = computed<FilterItemView | null>(() => {
    const current = items.value.find((item) => item.path === selectedPath.value)
    if (current !== undefined) return current
    return items.value.find((item) => item.usable) ?? items.value[0] ?? null
  })
  const activeJob = computed(
    () => state.value.jobs.find((job) => job.status === 'pending' || job.status === 'running') ?? null
  )
  const latestJob = computed(() => state.value.jobs[state.value.jobs.length - 1] ?? null)
  const asrReady = computed(() => app.models.asr.ready)
  const busy = computed(
    () => state.value.scanning || state.value.listening || state.value.running
  )
  const headerProgress = computed(() => activeJob.value?.progress ?? 0)
  const headerBusy = computed(() => busy.value)

  function applyState(next: FilterState): void {
    if (!next || typeof next !== 'object') return
    state.value = {
      items: Array.isArray(next.items) ? next.items : [],
      scanBase: typeof next.scanBase === 'string' ? next.scanBase : '',
      scanning: next.scanning === true,
      listening: next.listening === true,
      listenProgress: typeof next.listenProgress === 'number' ? next.listenProgress : 0,
      running: next.running === true,
      jobs: Array.isArray(next.jobs) ? next.jobs : [],
      result: next.result ?? null
    }
    if (selectedPath.value === '' || !state.value.items.some((item) => item.path === selectedPath.value)) {
      selectedPath.value = state.value.items.find((item) => item.usable)?.path ?? ''
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<FilterState>(FILTER_EVENT, (event) => applyState(event.payload))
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
        const data: FilterBootstrap = await api.filterBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  function setMode(next: FilterMode): void {
    if (!isFilterMode(next)) return
    mode.value = next
    try {
      window.localStorage.setItem(MODE_KEY, next)
    } catch {
      // 记不住只影响下次默认模式
    }
  }

  function setDropRetakes(value: boolean): void {
    dropRetakes.value = value
    try {
      window.localStorage.setItem(DROP_RETAKE_KEY, value ? 'on' : 'off')
    } catch {
      // 记不住只影响下次默认开关
    }
  }

  function selectItem(path: string): void {
    selectedPath.value = path
  }

  async function pick(kind: 'files' | 'folder'): Promise<number> {
    const picked = await api.filterPick(kind)
    if (picked.canceled || picked.files.length === 0) return 0
    await api.filterScan({ files: picked.files.map((file) => file.path) })
    return picked.files.length
  }

  async function scan(files: string[]): Promise<void> {
    await api.filterScan({ files })
  }

  async function listen(): Promise<void> {
    await api.filterListen()
  }

  async function pickPatch(): Promise<FilterPickPatchResult> {
    return api.filterPickPatch()
  }

  async function setPatch(input: FilterPatchInput): Promise<void> {
    await api.filterSetPatch(input)
  }

  async function removePatch(itemPath: string, id: string): Promise<void> {
    await api.filterRemovePatch({ itemPath, id })
  }

  async function preview(input: FilterPreviewInput): Promise<FilterPreviewResult> {
    return api.filterPreview(input)
  }

  async function run(input: FilterRunInput): Promise<void> {
    await api.filterRun(input)
  }

  async function cancelJob(id: string): Promise<void> {
    await api.filterCancelJob(id)
  }

  async function cancelAll(): Promise<void> {
    await api.filterCancelAll()
  }

  async function clearFinished(): Promise<void> {
    await api.filterClearFinished()
  }

  async function reveal(path: string): Promise<void> {
    await api.filterRevealPath(path)
  }

  function unlistenAll(): void {
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    items,
    scanning,
    listening,
    listenProgress,
    running,
    result,
    jobs,
    selected,
    selectedPath,
    activeJob,
    latestJob,
    asrReady,
    busy,
    headerProgress,
    headerBusy,
    mode,
    dropRetakes,
    ensureReady,
    setMode,
    setDropRetakes,
    selectItem,
    pick,
    scan,
    listen,
    pickPatch,
    setPatch,
    removePatch,
    preview,
    run,
    cancelJob,
    cancelAll,
    clearFinished,
    reveal,
    unlistenAll
  }
})
