import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useWatermarkStore } from '../../stores/watermark'
import {
  exportPlaceText,
  isImageFileName,
  plainText,
  prepareOverlays,
  safeMessage
} from './lib'
import type { WatermarkPickKind } from '../../../src-dashou/contracts/watermark'

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

export function useWatermarkPage() {
  const router = useRouter()
  const store = useWatermarkStore()
  const dragging = ref(false)
  const presetsOpen = ref(false)
  const resultOpen = ref(false)

  const files = computed(() => store.state.files)
  const scanning = computed(() => store.state.scanning)
  const running = computed(() => store.state.running)
  const preparing = computed(() => store.preparing)
  const imageMode = computed(() => store.state.mode === 'image')
  const hasImage = computed(() => store.state.hasImage)
  const pageBusy = computed(() => store.busy || preparing.value)
  const headerProgress = computed(() => (preparing.value ? 0 : store.headerProgress))
  const scanPercent = computed(() => {
    const total = store.state.scanTotal
    return total > 0 ? Math.round((store.state.scanDone / total) * 100) : 0
  })
  const scanLabel = computed(() => {
    const text = store.state.scanText.trim()
    return text !== '' ? plainText(text, '正在读取视频信息') : '正在读取视频信息'
  })
  const showNotice = computed(() => !scanning.value && store.state.scanNotice.trim() !== '')
  const scanNotice = computed(() => plainText(store.state.scanNotice, ''))
  const exportText = computed(() =>
    exportPlaceText(files.value.length, store.state.exportDir, store.state.exportName)
  )
  const hasExport = computed(() => store.state.exportDir !== '' || store.state.exportName !== '')
  const watermarkReady = computed(() =>
    imageMode.value ? hasImage.value : store.state.text.trim() !== ''
  )
  const canRun = computed(
    () => files.value.length > 0 && !pageBusy.value && watermarkReady.value
  )
  const runPercent = computed(() => Math.round(Math.max(0, Math.min(1, store.state.progress)) * 100))
  const resultReady = computed(() => store.state.result !== null && !running.value)
  const imageButtonLabel = computed(() => {
    if (imageMode.value) return '换图'
    return hasImage.value ? '用图片' : '图片'
  })
  const textValue = computed({
    get: () => store.state.text,
    set: (value: string) => {
      if (!pageBusy.value) store.setText(value)
    }
  })
  const contentLabel = computed(() => {
    const state = store.state
    if (state.mode === 'text') {
      const text = state.text.trim()
      return text === '' ? '' : `文字水印：${shorten(text, 18)}`
    }
    return state.hasImage ? `图片水印：${shorten(state.imageName || '已选图片', 18)}` : ''
  })
  const summaryTitle = computed(() => {
    if (scanning.value) return scanLabel.value
    if (preparing.value) return '正在准备水印…'
    if (running.value) return '正在加水印…'
    if (files.value.length === 0) return '先选要加水印的视频'
    return contentLabel.value === '' ? '填好水印文字，或选一张图片' : contentLabel.value
  })
  const summarySub = computed(() => {
    if (scanning.value) return '正在读取视频信息，稍等片刻。'
    if (preparing.value) return '正在准备水印图，马上开始。'
    if (running.value) return plainText(store.state.message, '正在处理，请稍等。')
    if (files.value.length === 0) return '支持常见视频格式，可一次选多个文件或整个文件夹。'
    if (contentLabel.value === '') return '把文字填好，或选一张图片，就能开始。'
    return `共 ${files.value.length} 个视频，点“开始执行”生成成品。`
  })

  function back(): void {
    router.back()
  }

  async function chooseKind(kind: WatermarkPickKind): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.pick(kind)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function clearList(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.clearFiles()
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
    for (const file of Array.from(event.dataTransfer?.files ?? [])) {
      const path = Reflect.get(file, 'path')
      if (typeof path === 'string' && path.trim() !== '') paths.push(path)
    }
    if (paths.length === 0) {
      MessagePlugin.info('请把视频文件或文件夹拖进来。')
      return
    }
    const images = paths.filter((path) => isImageFileName(path))
    if (images.length === paths.length) {
      MessagePlugin.info(
        paths.length === 1 ? '请点“图片”按钮选水印图片。' : '一次只能用一张图片当水印。'
      )
      return
    }
    try {
      await store.collect(paths)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function pickImage(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.pickImage()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function onImageAction(): Promise<void> {
    if (pageBusy.value) return
    if (!imageMode.value && hasImage.value) {
      await switchMode('image')
      return
    }
    await pickImage()
  }

  async function switchMode(next: 'text' | 'image'): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.setMode(next)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function pickExport(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.pickOutput()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function resetExport(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.setOutput(null)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function start(): Promise<void> {
    if (!canRun.value) return
    store.setPreparing(true)
    try {
      await store.flushPending()
      if (store.state.mode === 'image') await store.ensureImage()
      const overlays = await prepareOverlays(store.state, store.imageData, (key, data) =>
        store.putOverlay(key, data)
      )
      await store.run(overlays)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    } finally {
      store.setPreparing(false)
    }
  }

  async function stop(): Promise<void> {
    try {
      await store.cancel()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  watch(
    () => store.state.result !== null,
    (hasResult) => {
      if (hasResult) resultOpen.value = true
    }
  )

  onMounted(async () => {
    try {
      await store.ensureReady()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  })

  onBeforeUnmount(() => {
    void store.flushPending().catch(() => undefined)
    store.unlistenAll()
  })

  return {
    store,
    dragging,
    presetsOpen,
    resultOpen,
    preparing,
    files,
    scanning,
    running,
    imageMode,
    pageBusy,
    headerProgress,
    scanPercent,
    scanLabel,
    showNotice,
    scanNotice,
    exportText,
    hasExport,
    canRun,
    runPercent,
    resultReady,
    imageButtonLabel,
    textValue,
    summaryTitle,
    summarySub,
    back,
    chooseKind,
    clearList,
    onDragOver,
    onDragLeave,
    onDrop,
    pickImage,
    onImageAction,
    switchMode,
    pickExport,
    resetExport,
    start,
    stop
  }
}
