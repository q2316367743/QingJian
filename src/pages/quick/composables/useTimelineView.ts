import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type ComponentPublicInstance,
  type CSSProperties
} from 'vue'

const MIN_ZOOM = 1
const MAX_ZOOM = 24

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export interface TimelineViewOptions {
  duration: () => number
  currentTime: () => number
  sourceKey: () => string
  isSeeking: () => boolean
}

export function useTimelineView(options: TimelineViewOptions) {
  const viewportEl = ref<HTMLElement | null>(null)
  const rulerEl = ref<HTMLElement | null>(null)
  const scrollbarEl = ref<HTMLElement | null>(null)
  const zoom = ref(MIN_ZOOM)
  const scrollLeft = ref(0)
  const viewportWidth = ref(0)
  const panning = ref(false)
  let observer: ResizeObserver | null = null
  let panState: { startX: number; startScroll: number } | null = null
  let scrollState: { startX: number; startScroll: number } | null = null
  let zoomToken = 0

  const maxScroll = computed(() => Math.max(0, viewportWidth.value * (zoom.value - 1)))
  const zoomed = computed(() => zoom.value > MIN_ZOOM + 0.001)

  function clampScroll(value: number): number {
    return clamp(value, 0, maxScroll.value)
  }

  function setScroll(value: number): void {
    const next = clampScroll(value)
    scrollLeft.value = next
    const view = viewportEl.value
    if (view !== null && Math.abs(view.scrollLeft - next) > 0.5) view.scrollLeft = next
  }

  function syncWidth(): void {
    const view = viewportEl.value
    if (view === null) return
    viewportWidth.value = view.clientWidth
    if (scrollLeft.value > maxScroll.value) setScroll(maxScroll.value)
  }

  function onScroll(): void {
    const view = viewportEl.value
    if (view !== null) scrollLeft.value = view.scrollLeft
  }

  function zoomAt(requested: number, clientX?: number): void {
    const next = clamp(requested, MIN_ZOOM, MAX_ZOOM)
    if (Math.abs(next - zoom.value) < 0.001) return
    const view = viewportEl.value
    const width = viewportWidth.value
    if (view === null || width <= 0) {
      zoom.value = next
      return
    }
    const rect = view.getBoundingClientRect()
    const anchor = clamp((clientX ?? rect.left + width / 2) - rect.left, 0, width)
    const oldContent = width * zoom.value
    const ratio = oldContent > 0 ? (scrollLeft.value + anchor) / oldContent : 0
    zoom.value = next
    const desired = clamp(ratio * width * next - anchor, 0, width * (next - 1))
    scrollLeft.value = desired
    const token = (zoomToken += 1)
    void nextTick(() => {
      if (token !== zoomToken) return
      const el = viewportEl.value
      if (el === null) return
      const max = Math.max(0, el.scrollWidth - el.clientWidth)
      el.scrollLeft = clamp(desired, 0, max)
      scrollLeft.value = el.scrollLeft
    })
  }

  function resetView(): void {
    zoomToken += 1
    zoom.value = MIN_ZOOM
    scrollLeft.value = 0
    const view = viewportEl.value
    if (view !== null) view.scrollLeft = 0
  }

  function onWheel(event: WheelEvent): void {
    if (viewportEl.value === null) return
    if (event.ctrlKey) {
      event.preventDefault()
      const raw = event.deltaY !== 0 ? event.deltaY : event.deltaX
      if (raw === 0) return
      const unit = event.deltaMode === 1 ? 0.06 : event.deltaMode === 2 ? 1 : 0.0022
      zoomAt(zoom.value * Math.exp(-raw * unit), event.clientX)
      return
    }
    if (!zoomed.value) return
    const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey
    if (!horizontal) return
    const raw = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX
    if (raw === 0) return
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportWidth.value : 1
    setScroll(scrollLeft.value + raw * unit)
  }

  function onRulerDown(event: PointerEvent): void {
    if (!zoomed.value || event.button !== 0) return
    const ruler = rulerEl.value
    if (ruler === null) return
    event.preventDefault()
    panState = { startX: event.clientX, startScroll: scrollLeft.value }
    panning.value = true
    ruler.setPointerCapture(event.pointerId)
  }

  function onRulerMove(event: PointerEvent): void {
    if (panState === null) return
    setScroll(panState.startScroll - (event.clientX - panState.startX))
  }

  function onRulerUp(event: PointerEvent): void {
    if (panState === null) return
    panState = null
    panning.value = false
    const ruler = rulerEl.value
    if (ruler !== null && ruler.hasPointerCapture(event.pointerId)) {
      ruler.releasePointerCapture(event.pointerId)
    }
  }

  function onRulerDoubleClick(): void {
    if (zoomed.value) resetView()
  }

  function thumbMetrics(trackWidth: number): { thumbWidth: number; maxLeft: number } {
    const width = trackWidth > 0 ? trackWidth : viewportWidth.value
    const raw = width > 0 ? Math.max(24, width / zoom.value) : width
    const thumbWidth = Math.min(width, raw)
    return { thumbWidth, maxLeft: Math.max(0, width - thumbWidth) }
  }

  const thumbStyle = computed<CSSProperties>(() => {
    const width = viewportWidth.value
    const { thumbWidth, maxLeft } = thumbMetrics(width)
    const left = maxScroll.value > 0 ? (scrollLeft.value / maxScroll.value) * maxLeft : 0
    return { width: `${thumbWidth}px`, transform: `translateX(${left}px)` }
  })

  function onScrollbarDown(event: PointerEvent): void {
    const track = scrollbarEl.value
    if (!zoomed.value || track === null || event.button !== 0) return
    event.preventDefault()
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return
    const { thumbWidth, maxLeft } = thumbMetrics(rect.width)
    const clickX = event.clientX - rect.left
    const currentLeft = maxScroll.value > 0 ? (scrollLeft.value / maxScroll.value) * maxLeft : 0
    if (clickX < currentLeft || clickX > currentLeft + thumbWidth) {
      const left = clamp(clickX - thumbWidth / 2, 0, maxLeft)
      setScroll(maxLeft > 0 ? (left / maxLeft) * maxScroll.value : 0)
    }
    scrollState = { startX: event.clientX, startScroll: scrollLeft.value }
    track.setPointerCapture(event.pointerId)
  }

  function onScrollbarMove(event: PointerEvent): void {
    if (scrollState === null) return
    const track = scrollbarEl.value
    if (track === null) return
    const rect = track.getBoundingClientRect()
    const { maxLeft } = thumbMetrics(rect.width)
    if (maxLeft <= 0) return
    const ratio = maxScroll.value / maxLeft
    setScroll(scrollState.startScroll + (event.clientX - scrollState.startX) * ratio)
  }

  function onScrollbarUp(event: PointerEvent): void {
    if (scrollState === null) return
    scrollState = null
    const track = scrollbarEl.value
    if (track !== null && track.hasPointerCapture(event.pointerId)) {
      track.releasePointerCapture(event.pointerId)
    }
  }

  function followPlayhead(time: number): void {
    if (!zoomed.value || options.isSeeking() || panning.value || scrollState !== null) return
    const width = viewportWidth.value
    const duration = options.duration()
    if (width <= 0 || !Number.isFinite(duration) || duration <= 0) return
    const x = (clamp(time, 0, duration) / duration) * width * zoom.value
    const left = scrollLeft.value
    const pad = Math.min(56, width * 0.14)
    if (x < left + pad || x > left + width - pad) setScroll(x - width / 2)
  }

  watch(() => options.currentTime(), followPlayhead)
  watch(() => options.sourceKey(), resetView)

  function asElement(el: Element | ComponentPublicInstance | null): HTMLElement | null {
    return el instanceof HTMLElement ? el : null
  }

  function setViewportEl(el: Element | ComponentPublicInstance | null): void {
    viewportEl.value = asElement(el)
  }

  function setRulerEl(el: Element | ComponentPublicInstance | null): void {
    rulerEl.value = asElement(el)
  }

  function setScrollbarEl(el: Element | ComponentPublicInstance | null): void {
    scrollbarEl.value = asElement(el)
  }

  onMounted(() => {
    syncWidth()
    const view = viewportEl.value
    if (view !== null) {
      observer = new ResizeObserver(syncWidth)
      observer.observe(view)
    }
  })

  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })

  return {
    setViewportEl,
    setRulerEl,
    setScrollbarEl,
    zoom,
    zoomed,
    scrollLeft,
    viewportWidth,
    panning,
    thumbStyle,
    onScroll,
    onWheel,
    onRulerDown,
    onRulerMove,
    onRulerUp,
    onRulerDoubleClick,
    onScrollbarDown,
    onScrollbarMove,
    onScrollbarUp
  }
}
