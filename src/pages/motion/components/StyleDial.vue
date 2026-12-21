<template>
  <div
    ref="rootEl"
    class="motion-dial"
    :class="{ disabled, ready }"
    role="tablist"
    aria-label="运镜样式"
    @wheel="onWheel"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="endDrag"
    @pointercancel="endDrag"
    @pointerleave="endDrag"
  >
    <div ref="trackEl" class="motion-dial-track" :style="trackStyle">
      <button
        v-for="option in MOTION_STYLES"
        :key="option"
        type="button"
        role="tab"
        :aria-selected="option === value"
        :class="['motion-dial-item', { active: option === value }]"
        :disabled="disabled"
        @click="choose(option)"
      >
        {{ option }}
      </button>
    </div>
    <span class="motion-dial-dot" aria-hidden="true" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
import { MOTION_STYLES, type MotionStyle } from '../../../../src-dashou/contracts/motion'

const props = defineProps<{
  value: MotionStyle
  disabled?: boolean
}>()

const emit = defineEmits<{
  (event: 'change', value: MotionStyle): void
}>()

const rootEl = ref<HTMLElement | null>(null)
const trackEl = ref<HTMLElement | null>(null)
const offset = ref(0)
const ready = ref(false)
let observer: ResizeObserver | null = null
let pressX: number | null = null
let dragAcc = 0
let dragged = false
let lastWheel = 0

const trackStyle = computed<CSSProperties>(() => ({
  transform: `translateX(${offset.value.toFixed(2)}px)`
}))

function measure(): void {
  const root = rootEl.value
  const track = trackEl.value
  if (root === null || track === null || root.clientWidth <= 0) return
  const index = MOTION_STYLES.indexOf(props.value)
  const item = track.children[index]
  if (!(item instanceof HTMLElement)) return
  offset.value = root.clientWidth / 2 - (item.offsetLeft + item.offsetWidth / 2)
}

function step(direction: 1 | -1): void {
  const current = MOTION_STYLES.indexOf(props.value)
  const next = Math.min(MOTION_STYLES.length - 1, Math.max(0, current + direction))
  const option = MOTION_STYLES[next]
  if (option !== undefined && option !== props.value) emit('change', option)
}

function choose(option: MotionStyle): void {
  if (props.disabled) return
  if (dragged) {
    dragged = false
    return
  }
  if (option !== props.value) emit('change', option)
}

function onWheel(event: WheelEvent): void {
  if (props.disabled) return
  const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX
  if (delta === 0) return
  event.preventDefault()
  const now = Date.now()
  if (now - lastWheel < 160) return
  lastWheel = now
  step(delta > 0 ? 1 : -1)
}

function onPointerDown(event: PointerEvent): void {
  if (props.disabled || event.button !== 0) return
  pressX = event.clientX
  dragAcc = 0
  dragged = false
}

function onPointerMove(event: PointerEvent): void {
  if (pressX === null) return
  dragAcc += event.clientX - pressX
  pressX = event.clientX
  if (Math.abs(dragAcc) > 4) dragged = true
  if (Math.abs(dragAcc) > 42) {
    step(dragAcc < 0 ? 1 : -1)
    dragAcc = 0
  }
}

function endDrag(): void {
  pressX = null
}

watch(
  () => props.value,
  () => {
    void nextTick(measure)
  }
)

onMounted(() => {
  measure()
  ready.value = true
  void document.fonts.ready.then(() => measure())
  const root = rootEl.value
  if (root !== null) {
    observer = new ResizeObserver(() => measure())
    observer.observe(root)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
</script>
