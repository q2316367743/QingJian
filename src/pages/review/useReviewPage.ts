import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../stores/app'
import { useReviewStore } from '../../stores/review'
import { dropFilePaths } from '../../lib/dropPaths'
import {
  reviewFixCount,
  reviewFixable,
  reviewListHead,
  reviewListProgress,
  reviewMissingModel,
  reviewOutputText,
  plainText,
  safeMessage
} from './lib'
import type { ReviewCollectResult, ReviewItemView, ReviewKind } from '../../../src-dashou/contracts/review'

export function useReviewPage() {
  const router = useRouter()
  const store = useReviewStore()
  const app = useAppStore()
  const dragging = ref(false)
  const selectedId = ref<string | null>(null)
  const fixOpen = ref(false)
  const wordsOpen = ref(false)

  const state = computed(() => store.state)
  const items = computed(() => state.value.items)
  const booted = computed(() => store.booted)
  const busy = computed(() => store.busy)
  const localBusy = computed(() => store.localBusy)
  const headerProgress = computed(() => {
    if (busy.value) return state.value.progress
    return state.value.phase === 'reviewed' || state.value.phase === 'fixed' ? 1 : 0
  })
  const detailItem = computed<ReviewItemView | null>(() => {
    if (items.value.length === 0) return null
    if (items.value.length === 1) return items.value[0]
    if (selectedId.value === null) return null
    return items.value.find((item) => item.id === selectedId.value) ?? null
  })
  const showList = computed(() => items.value.length > 1 && detailItem.value === null)
  const listHead = computed(() => reviewListHead(state.value))
  const listProgress = computed(() => reviewListProgress(state.value))
  const fixCount = computed(() => reviewFixCount(state.value))
  const fixable = computed(() => reviewFixable(state.value))
  const missingModel = computed(() => reviewMissingModel(state.value))
  const outputText = computed(() =>
    reviewOutputText(state.value.outputName, fixCount.value, state.value.phase)
  )
  const canStop = computed(
    () =>
      state.value.phase === 'reviewing' ||
      state.value.phase === 'fixing' ||
      state.value.phase === 'idle' ||
      (state.value.phase === 'reviewed' && busy.value)
  )

  function back(): void {
    router.back()
  }

  function openItem(id: string): void {
    selectedId.value = id
  }

  function closeDetail(): void {
    selectedId.value = null
  }

  function handleCollect(res: ReviewCollectResult): void {
    if (res.canceled) return
    if (res.error !== '') {
      MessagePlugin.info(plainText(res.error, '这些文件不支持或读不了，请换成视频或音频再试。'))
      return
    }
    if (res.skipped > 0) {
      MessagePlugin.info(`有 ${res.skipped} 个文件不支持或读不了，已跳过。`)
    }
  }

  async function chooseFiles(): Promise<void> {
    if (busy.value) return
    try {
      const res = await store.pick()
      handleCollect(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function onDragOver(): void {
    if (busy.value) return
    dragging.value = true
  }

  function onDragLeave(event: DragEvent): void {
    const current = event.currentTarget
    const next = event.relatedTarget
    if (current instanceof Node && next instanceof Node && current.contains(next)) return
    dragging.value = false
  }

  async function onDrop(event: DragEvent): Promise<void> {
    dragging.value = false
    if (busy.value) return
    const paths = dropFilePaths(event)
    if (paths.length === 0) {
      MessagePlugin.info('请把视频或音频拖进来。')
      return
    }
    try {
      const res = await store.collect(paths)
      handleCollect(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function toggleIssue(id: string, kind: ReviewKind): Promise<void> {
    if (busy.value) return
    try {
      await store.toggle(id, kind)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function ignoreWord(word: string): Promise<void> {
    if (busy.value || word.trim() === '') return
    const ignored = [...new Set([...state.value.ignored, word.trim()])]
    try {
      await store.setWords({ ignored })
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function openFix(): void {
    if (fixCount.value <= 0 || busy.value) return
    fixOpen.value = true
  }

  async function confirmFix(): Promise<void> {
    fixOpen.value = false
    if (busy.value) return
    try {
      await store.fix()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function closeFix(): void {
    fixOpen.value = false
  }

  function openWords(): void {
    wordsOpen.value = true
  }

  async function saveWords(enabled: boolean, ignored: string[]): Promise<void> {
    try {
      await store.setWords({ enabled, ignored })
      wordsOpen.value = false
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function closeWords(): void {
    wordsOpen.value = false
  }

  async function stop(): Promise<void> {
    try {
      await store.cancel()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function clearReview(): Promise<void> {
    if (busy.value) return
    try {
      await store.clear()
      selectedId.value = null
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function pickOutput(): Promise<void> {
    if (busy.value) return
    try {
      await store.pickOutput()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function resetOutput(): Promise<void> {
    if (busy.value) return
    try {
      await store.setOutput(null)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function reveal(id?: string): Promise<void> {
    try {
      await store.reveal(id === undefined ? {} : { id })
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function modelAction(): Promise<void> {
    if (busy.value) return
    const asr = app.models.asr
    try {
      if (asr.ready) {
        await store.listenAgain()
        return
      }
      if (asr.downloading) return
      const next = await app.downloadModel('asr')
      if (next.ready) await store.listenAgain()
      else if (next.error !== '') MessagePlugin.error(plainText(next.error, '识别模型没下载成，请再试一次。'))
      else MessagePlugin.info('识别模型下载好后会自动补听口播。')
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function recheckMissingModel(): Promise<void> {
    if (!app.models.asr.ready || busy.value) return
    if (!state.value.items.some((item) => item.words === 'noModel')) return
    try {
      await store.listenAgain()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  watch(() => app.models.asr.ready, (ready) => {
    if (ready) void recheckMissingModel()
  })

  onMounted(async () => {
    try {
      await store.ensureReady()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  })

  onBeforeUnmount(() => {
    store.unlistenAll()
  })

  return {
    state,
    items,
    booted,
    busy,
    localBusy,
    headerProgress,
    detailItem,
    showList,
    listHead,
    listProgress,
    fixCount,
    fixable,
    missingModel,
    outputText,
    canStop,
    fixOpen,
    wordsOpen,
    dragging,
    back,
    openItem,
    closeDetail,
    chooseFiles,
    onDragOver,
    onDragLeave,
    onDrop,
    toggleIssue,
    ignoreWord,
    openFix,
    closeFix,
    confirmFix,
    openWords,
    saveWords,
    closeWords,
    stop,
    clearReview,
    pickOutput,
    resetOutput,
    reveal,
    modelAction
  }
}
