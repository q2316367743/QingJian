import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useWatermarkStore } from '../../stores/watermark'
import {
  decodeBase64Bitmap,
  safeMessage,
  stylesEqual
} from './lib'
import {
  paintPreviewWatermark,
  type WatermarkContent
} from './lib/textWatermarkPng'
import {
  defaultWatermarkStyle,
  type WatermarkPreview
} from '../../../src-dashou/contracts/watermark'

interface ViewSize {
  cssWidth: number
  cssHeight: number
  width: number
  height: number
}

export function useWatermarkPreview() {
  const store = useWatermarkStore()
  const boxEl = ref<HTMLElement | null>(null)
  const canvasEl = ref<HTMLCanvasElement | null>(null)
  const index = ref(0)
  const actual = ref(false)
  const loading = ref(false)
  const frameError = ref('')
  const imageError = ref('')
  const imageSource = shallowRef<ImageBitmap | null>(null)
  const imageSourceVersion = ref(-1)

  let frameBitmap: ImageBitmap | null = null
  let frameMeta: WatermarkPreview | null = null
  let frameView: ViewSize = { cssWidth: 480, cssHeight: 260, width: 480, height: 260 }
  let frameToken = 0
  let imageToken = 0
  let resizeObserver: ResizeObserver | null = null
  let resizeTimer: ReturnType<typeof setTimeout> | null = null
  let raf = 0
  let disposed = false

  const files = computed(() => store.state.files)
  const style = computed(() => store.state.style)
  const locked = computed(() => store.busy || store.preparing)
  const hasFile = computed(() => files.value.length > 0 && files.value[index.value] !== undefined)
  const currentFile = computed(() => files.value[index.value])
  const fileLabel = computed(() => {
    const file = currentFile.value
    if (file === undefined) return '还没有选视频'
    return `${index.value + 1}/${files.value.length} · ${file.name}`
  })
  const errorText = computed(() => frameError.value || imageError.value)
  const canvasLabel = computed(() =>
    currentFile.value === undefined ? '水印预览画面' : `水印预览画面：${currentFile.value.name}`
  )
  const isDefault = computed(() => stylesEqual(style.value, defaultWatermarkStyle()))

  const content = computed<WatermarkContent | null>(() => {
    const state = store.state
    if (state.mode === 'text') {
      const text = state.text.trim()
      return text === ''
        ? null
        : { mode: 'text', text, image: null, imageWidth: 0, imageHeight: 0 }
    }
    const bitmap = imageSource.value
    if (!state.hasImage || bitmap === null || imageSourceVersion.value !== state.imageVersion) {
      return null
    }
    const width = state.imageWidth > 0 ? state.imageWidth : (store.imageData?.width ?? 0)
    const height = state.imageHeight > 0 ? state.imageHeight : (store.imageData?.height ?? 0)
    return { mode: 'image', text: '', image: bitmap, imageWidth: width, imageHeight: height }
  })

  const filesKey = computed(() =>
    files.value
      .map((file) => `${file.id}:${file.name}:${file.width}x${file.height}`)
      .join('|')
  )

  function measureView(): ViewSize {
    const box = boxEl.value
    const cssWidth = Math.max(1, box?.clientWidth || 480)
    const cssHeight = Math.max(1, box?.clientHeight || 260)
    const dpr = window.devicePixelRatio || 1
    return {
      cssWidth,
      cssHeight,
      width: Math.max(1, Math.round(cssWidth * dpr)),
      height: Math.max(1, Math.round(cssHeight * dpr))
    }
  }

  function releaseFrame(): void {
    frameBitmap?.close()
    frameBitmap = null
    frameMeta = null
  }

  function releaseImage(): void {
    imageSource.value?.close()
    imageSource.value = null
    imageSourceVersion.value = -1
  }

  function draw(): void {
    const canvas = canvasEl.value
    if (canvas === null) return
    const view = measureView()
    if (canvas.width !== view.width || canvas.height !== view.height) {
      canvas.width = view.width
      canvas.height = view.height
    }
    const ctx = canvas.getContext('2d')
    if (ctx === null) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const bitmap = frameBitmap
    const meta = frameMeta
    if (bitmap === null || meta === null) return
    const fw = Math.max(1, meta.frameWidth)
    const fh = Math.max(1, meta.frameHeight)
    if (meta.actual) {
      const baseW = Math.max(1, frameView.width)
      const baseH = Math.max(1, frameView.height)
      const scale = canvas.width / baseW
      const cropW = Math.min(baseW, fw)
      const cropH = Math.min(baseH, fh)
      const destX = (canvas.width - cropW * scale) / 2
      const destY = (canvas.height - cropH * scale) / 2
      const sourceX = bitmap.width / fw
      const sourceY = bitmap.height / fh
      ctx.drawImage(
        bitmap,
        meta.cropX * sourceX,
        meta.cropY * sourceY,
        cropW * sourceX,
        cropH * sourceY,
        destX,
        destY,
        cropW * scale,
        cropH * scale
      )
      paintPreviewWatermark(
        ctx,
        fw,
        fh,
        { ox: destX - meta.cropX * scale, oy: destY - meta.cropY * scale, sx: scale, sy: scale },
        style.value,
        content.value,
        meta.x,
        meta.y
      )
      return
    }
    const fit = Math.min(canvas.width / bitmap.width, canvas.height / bitmap.height)
    const drawW = bitmap.width * fit
    const drawH = bitmap.height * fit
    const dx = (canvas.width - drawW) / 2
    const dy = (canvas.height - drawH) / 2
    ctx.drawImage(bitmap, dx, dy, drawW, drawH)
    paintPreviewWatermark(
      ctx,
      fw,
      fh,
      { ox: dx, oy: dy, sx: drawW / fw, sy: drawH / fh },
      style.value,
      content.value,
      meta.x,
      meta.y
    )
  }

  function scheduleRedraw(): void {
    if (disposed || raf !== 0) return
    raf = requestAnimationFrame(() => {
      raf = 0
      draw()
    })
  }

  async function loadFrame(): Promise<void> {
    if (disposed) return
    if (files.value.length === 0) {
      frameToken += 1
      loading.value = false
      frameError.value = ''
      releaseFrame()
      scheduleRedraw()
      return
    }
    if (locked.value) {
      loading.value = false
      return
    }
    if (index.value >= files.value.length) index.value = 0
    const token = ++frameToken
    loading.value = true
    frameError.value = ''
    releaseFrame()
    scheduleRedraw()
    const view = measureView()
    frameView = view
    try {
      const preview = await store.preview({
        file: index.value,
        actual: actual.value,
        viewWidth: view.width,
        viewHeight: view.height
      })
      if (token !== frameToken) return
      let bitmap: ImageBitmap
      try {
        bitmap = await decodeBase64Bitmap(preview.data, preview.mime)
      } catch {
        throw new Error('这一帧没能出预览，点“换一帧”或换个视频试试。')
      }
      if (token !== frameToken) {
        bitmap.close()
        return
      }
      frameBitmap = bitmap
      frameMeta = preview
    } catch (error) {
      if (token !== frameToken) return
      const message = safeMessage(error)
      if (message !== '已停止预览。') frameError.value = message
    } finally {
      if (token === frameToken) {
        loading.value = false
        scheduleRedraw()
      }
    }
  }

  async function syncImage(): Promise<void> {
    const token = ++imageToken
    const state = store.state
    if (state.mode !== 'image' || !state.hasImage) {
      imageError.value = ''
      releaseImage()
      scheduleRedraw()
      return
    }
    imageError.value = ''
    try {
      const data = await store.ensureImage()
      if (token !== imageToken) return
      if (data === null) {
        releaseImage()
        return
      }
      if (imageSource.value !== null && imageSourceVersion.value === state.imageVersion) {
        scheduleRedraw()
        return
      }
      let bitmap: ImageBitmap
      try {
        bitmap = await decodeBase64Bitmap(data.data, data.mime)
      } catch {
        throw new Error('水印图片打不开，请重新选一张。')
      }
      if (token !== imageToken) {
        bitmap.close()
        return
      }
      releaseImage()
      imageSource.value = bitmap
      imageSourceVersion.value = state.imageVersion
      scheduleRedraw()
    } catch (error) {
      if (token !== imageToken) return
      releaseImage()
      imageError.value = safeMessage(error)
    }
  }

  function newFrame(): void {
    if (!hasFile.value || locked.value) return
    void loadFrame()
  }

  function toggleActual(): void {
    if (!hasFile.value || locked.value) return
    actual.value = !actual.value
    void loadFrame()
  }

  function go(delta: number): void {
    if (locked.value || files.value.length <= 1) return
    const total = files.value.length
    index.value = ((index.value + delta) % total + total) % total
    void loadFrame()
  }

  function resetStyle(): void {
    if (locked.value) return
    store.setStyle(defaultWatermarkStyle())
  }

  watch(filesKey, (next, previous) => {
    if (next === previous) return
    index.value = 0
    void loadFrame()
  })

  watch(locked, (current) => {
    if (!current && files.value.length > 0 && frameMeta === null && frameError.value === '') {
      void loadFrame()
    }
  })

  watch(
    [() => store.state.mode, () => store.state.hasImage, () => store.state.imageVersion, () => store.state.imageName],
    () => {
      void syncImage()
    }
  )

  watch(() => store.state.style, scheduleRedraw, { deep: true })
  watch(
    () => `${store.state.style.placement}|${store.state.style.anchor}`,
    (next, previous) => {
      if (next === previous) return
      if (actual.value && hasFile.value && !locked.value) {
        void loadFrame()
        return
      }
      scheduleRedraw()
    }
  )
  watch(content, scheduleRedraw)

  function onResize(): void {
    if (actual.value && !locked.value && hasFile.value) {
      if (resizeTimer !== null) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        resizeTimer = null
        if (actual.value && !locked.value && hasFile.value) void loadFrame()
      }, 200)
    }
    scheduleRedraw()
  }

  onMounted(() => {
    if (boxEl.value !== null) {
      resizeObserver = new ResizeObserver(onResize)
      resizeObserver.observe(boxEl.value)
    }
    window.addEventListener('resize', onResize)
    void syncImage()
    if (files.value.length > 0) void loadFrame()
  })

  onBeforeUnmount(() => {
    disposed = true
    frameToken += 1
    imageToken += 1
    if (raf !== 0) cancelAnimationFrame(raf)
    if (resizeTimer !== null) clearTimeout(resizeTimer)
    resizeObserver?.disconnect()
    resizeObserver = null
    window.removeEventListener('resize', onResize)
    releaseFrame()
    releaseImage()
  })

  return {
    store,
    boxEl,
    canvasEl,
    actual,
    loading,
    errorText,
    files,
    hasFile,
    fileLabel,
    canvasLabel,
    content,
    isDefault,
    locked,
    newFrame,
    toggleActual,
    go,
    resetStyle
  }
}
