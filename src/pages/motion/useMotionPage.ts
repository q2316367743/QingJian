import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useMotionStore } from '../../stores/motion'
import { percentOf } from '../../lib/format'
import { dropFilePaths } from '../../lib/dropPaths'
import { plainText, safeMessage } from './lib'
import {
  MOTION_AMPS,
  MOTION_CURVES,
  MOTION_STYLES,
  type MotionAmp,
  type MotionCollectResult,
  type MotionCurve,
  type MotionLook,
  type MotionOptionsInput,
  type MotionStyle
} from '../../../src-dashou/contracts/motion'

export function useMotionPage() {
  const router = useRouter()
  const store = useMotionStore()
  const dragging = ref(false)
  const styleFlash = ref(0)

  const state = computed(() => store.state)
  const view = computed(() => store.view)
  const viewError = computed(() => store.viewError)
  const result = computed(() => store.result)
  const running = computed(() => store.running)
  const pageBusy = computed(() => store.busy)
  const booted = computed(() => store.booted)
  const headerProgress = computed(() => store.progress)
  const runPercent = computed(() => percentOf(store.progress))
  const hasPreview = computed(() => store.hasPreview)
  const canShoot = computed(() => hasPreview.value && !running.value && !pageBusy.value)
  const preparing = computed(
    () => pageBusy.value && !running.value && state.value.analyzing === null
  )
  const resultReady = computed(() => result.value !== null && !running.value)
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
  const noticeText = computed(() => {
    if (unavailableText.value !== '') return ''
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
  const curveItems = MOTION_CURVES.map((value) => ({ value, label: value }))

  let lastStyle: MotionStyle | null = null
  watch(
    booted,
    (ready) => {
      if (ready) lastStyle = state.value.style
    },
    { immediate: true }
  )
  watch(
    () => state.value.style,
    (value) => {
      if (!booted.value || lastStyle === null) return
      if (value === lastStyle) return
      lastStyle = value
      styleFlash.value += 1
    }
  )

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
    const paths = dropFilePaths(event)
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
      if (res.error !== '') {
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

  function selectCurve(value: string): void {
    const next = MOTION_CURVES.find((item) => item === value)
    if (next !== undefined) setCurve(next)
  }

  function stepStyle(direction: 1 | -1): void {
    const current = MOTION_STYLES.indexOf(state.value.style)
    const next = MOTION_STYLES[Math.min(MOTION_STYLES.length - 1, Math.max(0, current + direction))]
    if (next !== undefined && next !== state.value.style) setStyle(next)
  }

  function stepAmp(direction: 1 | -1): void {
    const current = MOTION_AMPS.indexOf(state.value.amp)
    const next = MOTION_AMPS[Math.min(MOTION_AMPS.length - 1, Math.max(0, current + direction))]
    if (next !== undefined && next !== state.value.amp) setAmp(next)
  }

  async function toggleFocus(u: number, v: number): Promise<void> {
    if (pageBusy.value || !editableFocus.value) return
    try {
      const res = await store.toggleFocus(u, v)
      if (res.error !== '') {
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

  function onPlace(value: 'desktop' | 'pick'): void {
    if (value === 'desktop') void resetOutput()
    else void pickOutput()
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
    styleFlash,
    state,
    view,
    viewError,
    result,
    running,
    pageBusy,
    booted,
    headerProgress,
    runPercent,
    hasPreview,
    canShoot,
    preparing,
    resultReady,
    unavailableText,
    activeFileName,
    editableFocus,
    noticeText,
    focusHint,
    curveItems,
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
    selectCurve,
    stepStyle,
    stepAmp,
    toggleFocus,
    shoot,
    stop,
    onPlace,
    reveal,
    open,
    loadFrame
  }
}
