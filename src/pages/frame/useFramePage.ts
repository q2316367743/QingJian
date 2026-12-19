import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useFrameStore } from '../../stores/frame'
import { percentOf } from '../../lib/format'
import { PhoneModel } from './lib/phoneSpec'
import { renderPhoneFrame } from './lib/framePainter'
import { exportPlaceText, plainText, safeMessage } from './lib'
import type {
  FrameCollectResult,
  FrameMode,
  FramePickKind
} from '../../../src-dashou/contracts/frame'

export function useFramePage() {
  const router = useRouter()
  const store = useFrameStore()
  const dragging = ref(false)
  const compressOpen = ref(false)
  const pendingCompressKey = ref('')
  const previewCanvas = ref<HTMLCanvasElement | null>(null)

  const mode = computed(() => store.state.mode)
  const running = computed(() => store.running)
  const preparing = computed(() => store.preparing)
  const pageBusy = computed(() => store.busy)
  const headerProgress = computed(() => store.headerProgress)
  const runPercent = computed(() => percentOf(store.progress))
  const result = computed(() => store.result)
  const resultReady = computed(() => result.value !== null && !running.value)
  const exportText = computed(() => exportPlaceText(store.state.outputName))
  const hasOutput = computed(() => store.state.outputName !== '')
  const modelLabel = computed(() => PhoneModel.parse(store.state.modelKey).label)
  const noticeText = computed(() => {
    if (running.value || result.value !== null) return ''
    return plainText(store.message, '')
  })
  const stageText = computed(() => {
    if (preparing.value) return '正在准备外框…'
    if (running.value) return plainText(store.message, '正在加壳…')
    return '正在加壳…'
  })
  const idleHint = computed(() =>
    mode.value === 'collage'
      ? '拖入几张图片或几个视频，拼在一起'
      : '拖入图片或视频，马上加壳'
  )

  function back(): void {
    router.back()
  }

  function drawPreview(): void {
    const canvas = previewCanvas.value
    if (canvas === null) return
    renderPhoneFrame(canvas, PhoneModel.parse(store.state.modelKey))
  }

  async function startRun(compress: boolean, modelKey: string): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.run(compress, modelKey)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function handleCollectResult(res: FrameCollectResult): Promise<void> {
    if (res.canceled) return
    if (res.images === 0 && res.videos === 0) {
      MessagePlugin.info(
        res.skipped > 0
          ? '这些文件不支持或读不了，请换图片或视频再试。'
          : '没有找到可用的图片或视频，支持常见图片和视频格式。'
      )
      return
    }
    if (res.skipped > 0) {
      MessagePlugin.info(`有 ${res.skipped} 个文件不支持或读不了，已跳过。`)
    }
    if (res.needsCompress) {
      pendingCompressKey.value = res.modelKey
      compressOpen.value = true
      return
    }
    await startRun(false, res.modelKey)
  }

  async function chooseKind(kind: FramePickKind): Promise<void> {
    if (pageBusy.value) return
    try {
      const res = await store.pick(kind)
      await handleCollectResult(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function onDragOver(): void {
    if (pageBusy.value) return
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
    if (pageBusy.value) return
    const paths: string[] = []
    for (const item of Array.from(event.dataTransfer?.files ?? [])) {
      const path: unknown = Reflect.get(item, 'path')
      if (typeof path === 'string' && path.trim() !== '') paths.push(path)
    }
    if (paths.length === 0) {
      MessagePlugin.info('请把图片、视频或文件夹拖进来。')
      return
    }
    try {
      const res = await store.collect(paths)
      await handleCollectResult(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function redo(): Promise<void> {
    if (pageBusy.value) return
    try {
      const res = await store.redo()
      if (res !== null) await handleCollectResult(res)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function onCompressChoice(compress: boolean): Promise<void> {
    const key = pendingCompressKey.value || store.state.modelKey
    compressOpen.value = false
    pendingCompressKey.value = ''
    await startRun(compress, key)
  }

  function onCompressVisible(value: boolean): void {
    compressOpen.value = value
  }

  async function setModel(key: string): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.setModel(key)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function setMode(next: FrameMode): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.setMode(next)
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

  async function stop(): Promise<void> {
    try {
      await store.cancel()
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

  watch(
    () => store.state.modelKey,
    () => {
      drawPreview()
    },
    { flush: 'post' }
  )

  onMounted(async () => {
    try {
      await store.ensureReady()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
    drawPreview()
  })

  onBeforeUnmount(() => {
    store.unlistenAll()
  })

  return {
    store,
    dragging,
    compressOpen,
    previewCanvas,
    mode,
    running,
    preparing,
    pageBusy,
    headerProgress,
    runPercent,
    result,
    resultReady,
    exportText,
    hasOutput,
    modelLabel,
    noticeText,
    stageText,
    idleHint,
    back,
    chooseKind,
    onDragOver,
    onDragLeave,
    onDrop,
    redo,
    onCompressChoice,
    onCompressVisible,
    setModel,
    setMode,
    pickOutput,
    resetOutput,
    stop,
    reveal
  }
}
