import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useMotionStore } from '../../stores/motion'
import { percentOf } from '../../lib/format'
import { motionExportText, plainText, safeMessage } from './lib'
import type {
  MotionAmp,
  MotionCollectResult,
  MotionCurve,
  MotionLook,
  MotionOptionsInput,
  MotionStyle
} from '../../../src-dashou/contracts/motion'

export function useMotionPage() {
  const router = useRouter()
  const store = useMotionStore()
  const dragging = ref(false)

  const state = computed(() => store.state)
  const view = computed(() => store.view)
  const viewError = computed(() => store.viewError)
  const result = computed(() => store.result)
  const running = computed(() => store.running)
  const pageBusy = computed(() => store.busy)
  const localBusy = computed(() => store.localBusy)
  const booted = computed(() => store.booted)
  const headerProgress = computed(() => store.progress)
  const runPercent = computed(() => percentOf(store.progress))
  const hasPreview = computed(() => store.hasPreview)
  const resultReady = computed(() => result.value !== null && !running.value)
  const hasOutput = computed(() => state.value.outputName !== '')
  const outputText = computed(() => motionExportText(state.value.outputName))
  const unavailableText = computed(() => {
    if (!booted.value) return ''
    return state.value.available ? '' : plainText(state.value.unavailable, '运镜现在用不了，请重新安装轻剪。')
  })
  const activeFileName = computed(() => {
    const file = state.value.files[state.value.previewIndex]
    if (file === undefined) return ''
    if (state.value.files.length > 1) return `${file.name}（共 ${state.value.files.length} 个）`
    return file.name
  })
  const editableFocus = computed(
    () => view.value !== null && !view.value.video && !pageBusy.value && view.value.still !== null
  )
  const stageText = computed(() => {
    if (state.value.analyzing !== null) return `正在分析录屏… ${percentOf(state.value.analyzing)}%`
    if (running.value) return plainText(state.value.message, '正在出片…')
    if (localBusy.value) return '正在准备画面…'
    return ''
  })
  const noticeText = computed(() => {
    if (unavailableText.value !== '') return ''
    if (viewError.value !== '') return plainText(viewError.value, '')
    if (!running.value && result.value === null) return plainText(state.value.message, '')
    return ''
  })
  const focusHint = computed(() => {
    const current = view.value
    if (current === null) return ''
    if (current.video) return '录屏会跟着鼠标和画面变化自动运镜。'
    if (editableFocus.value) return '点一下画面加一处重点，最多 6 处；再点一下已有的重点可以删掉。'
    return ''
  })

  function back(): void {
    router.back()
  }

  async function handleCollect(res: MotionCollectResult): Promise<void> {
    if (res.files.length === 0 && res.error !== '') {
      MessagePlugin.info(
        plainText(res.error, '没有找到可用的截图或录屏，支持常见图片和录屏格式。')
      )
      return
    }
    if (res.canceled) return
    if (res.files.length === 0) {
      MessagePlugin.info('没有找到可用的截图或录屏，支持常见图片和录屏格式。')
      return
    }
    if (res.skipped > 0) {
      MessagePlugin.info(`有 ${res.skipped} 个文件不支持或读不了，已跳过。`)
    }
    if (res.failed > 0 && res.view !== null) {
      MessagePlugin.info(`排在前面的 ${res.failed} 个读不了，已换成能读的文件。`)
    }
  }

  async function chooseFiles(): Promise<void> {
    if (pageBusy.value) return
    try {
      const res = await store.pick()
      await handleCollect(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function clearFiles(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.clearFiles()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function onDragOver(): void {
    if (pageBusy.value || unavailableText.value !== '') return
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
    if (pageBusy.value || unavailableText.value !== '') return
    const paths: string[] = []
    for (const item of Array.from(event.dataTransfer?.files ?? [])) {
      const path: unknown = Reflect.get(item, 'path')
      if (typeof path === 'string' && path.trim() !== '') paths.push(path)
    }
    if (paths.length === 0) {
      MessagePlugin.info('请把截图或录屏拖进来。')
      return
    }
    try {
      const res = await store.collect(paths)
      await handleCollect(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function applyOptions(patch: MotionOptionsInput): Promise<void> {
    if (pageBusy.value) return
    try {
      const res = await store.setOptions(patch)
      if (res.error !== '' && res.changed) {
        MessagePlugin.info(plainText(res.error, '预览没做出来，请再试一次。'))
      }
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function setStyle(value: MotionStyle): void {
    void applyOptions({ style: value })
  }

  function setAmp(value: MotionAmp): void {
    void applyOptions({ amp: value })
  }

  function setCurve(value: MotionCurve): void {
    void applyOptions({ curve: value })
  }

  function setLook(value: MotionLook): void {
    void applyOptions({ look: value })
  }

  async function toggleFocus(u: number, v: number): Promise<void> {
    if (pageBusy.value || !editableFocus.value) return
    try {
      const res = await store.toggleFocus(u, v)
      if (res.error !== '' && res.changed) {
        MessagePlugin.info(plainText(res.error, '预览没做出来，请再试一次。'))
      }
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function shoot(): Promise<void> {
    if (pageBusy.value || !hasPreview.value) return
    try {
      await store.run()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function stop(): Promise<void> {
    try {
      await store.cancel()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function pickOutput(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.pickOutput()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function resetOutput(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.setOutput(null)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function reveal(path: string): Promise<void> {
    try {
      await store.reveal(path)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function open(path: string): Promise<void> {
    try {
      await store.open(path)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function loadFrame(index: number): Promise<string | null> {
    return store.loadFrame(index)
  }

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
    dragging,
    state,
    view,
    viewError,
    result,
    running,
    pageBusy,
    localBusy,
    booted,
    headerProgress,
    runPercent,
    hasPreview,
    resultReady,
    hasOutput,
    outputText,
    unavailableText,
    activeFileName,
    editableFocus,
    stageText,
    noticeText,
    focusHint,
    back,
    chooseFiles,
    clearFiles,
    onDragOver,
    onDragLeave,
    onDrop,
    setStyle,
    setAmp,
    setCurve,
    setLook,
    toggleFocus,
    shoot,
    stop,
    pickOutput,
    resetOutput,
    reveal,
    open,
    loadFrame
  }
}
