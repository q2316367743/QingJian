<template>
  <div class="motion-viewer-wrap">
    <div v-if="view === null" class="motion-empty">
      <template v-if="analyzing !== null">
        <span class="motion-spinner" aria-hidden="true" />
        <strong>正在看录屏… {{ percentOf(analyzing) }}%</strong>
        <t-progress
          :percentage="percentOf(analyzing)"
          :label="false"
          theme="line"
          size="small"
          status="active"
        />
      </template>
      <template v-else-if="busy">
        <span class="motion-spinner" aria-hidden="true" />
        <strong>正在准备画面…</strong>
      </template>
      <template v-else-if="errorText !== ''">
        <AppIcon name="info-circle" />
        <strong>{{ errorText }}</strong>
        <span>换一张截图或一段录屏再试试。</span>
      </template>
      <template v-else>
        <AppIcon name="upload" />
        <strong>拖入截图或录屏</strong>
        <span>这里会播放镜头运动的预览</span>
      </template>
    </div>

    <div
      v-else
      ref="surfaceEl"
      class="motion-surface"
      :class="[`look-${look}`, { editable }]"
      role="img"
      aria-label="运镜取景器预览"
      @click="onSurfaceClick"
    >
      <template v-if="geometry !== null">
        <div class="motion-board" :style="boardStyle">
          <img v-if="boardSrc !== null" class="motion-board-img" :src="boardSrc" alt="" draggable="false" />
          <div v-else class="motion-board-loading">正在读取画面…</div>
          <div
            v-if="geometry.dim > 0.01"
            class="motion-dim"
            :style="{ opacity: Math.min(0.85, geometry.dim).toFixed(2) }"
          />
          <FocusOverlay
            :focus="focus"
            :clicks="clicks"
            :time="elapsed / 1000"
            :editable="editable"
          />
        </div>
        <div
          v-for="(layer, index) in geometry.layers"
          :key="`layer-${index}`"
          class="motion-layer"
          :style="layerStyle(layer)"
        />
      </template>
      <div v-if="editable && !busy" class="motion-edit-tip">点一下画面可以加或删重点</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, type CSSProperties } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import FocusOverlay from './FocusOverlay.vue'
import { percentOf } from '../../../lib/format'
import { motionFrameIndex, type MotionLook, type MotionPreviewView } from '../../../../src-dashou/contracts/motion'
import {
  plainText,
  screenToBoard,
  viewerFrameIndex,
  viewerGeometry,
  viewerLoopMs,
  type ViewerGeometry
} from '../lib'

const props = defineProps<{
  view: MotionPreviewView | null
  look: MotionLook
  editable: boolean
  busy: boolean
  analyzing: number | null
  viewError: string
  loadFrame: (index: number) => Promise<string | null>
}>()

const emit = defineEmits<{
  (event: 'focus', u: number, v: number): void
}>()

const surfaceEl = ref<HTMLElement | null>(null)
const width = ref(0)
const height = ref(0)
const elapsed = ref(0)
const frameUrl = ref<string | null>(null)
let observer: ResizeObserver | null = null
let raf = 0
let startAt = 0
let loopMs = 1000
let loadToken = 0

const errorText = computed(() => plainText(props.viewError, ''))
const plan = computed(() => props.view?.preview.plan ?? null)
const focus = computed(() => plan.value?.focus ?? [])
const clicks = computed(() => plan.value?.clicks ?? [])
const frameIndex = computed(() =>
  props.view === null ? 0 : viewerFrameIndex(props.view.preview, elapsed.value)
)
const layerCount = computed(() =>
  props.view?.preview.layers === true ? (plan.value?.focus.length ?? 0) : 0
)
const geometry = computed<ViewerGeometry | null>(() => {
  const currentPlan = plan.value
  const currentView = props.view
  if (currentPlan === null || currentView === null) return null
  const row = currentView.preview.frames[frameIndex.value]
  return viewerGeometry(
    currentPlan,
    row,
    layerCount.value,
    width.value > 1 ? width.value : 480,
    height.value > 1 ? height.value : 270
  )
})

const stillSrc = computed(() => {
  const still = props.view?.still
  if (!still) return null
  return `data:${still.mime};base64,${still.data}`
})
const boardSrc = computed(() => {
  if (props.view === null) return null
  return props.view.video ? frameUrl.value : stillSrc.value
})

const spriteIndex = computed(() => {
  const currentView = props.view
  if (currentView === null || !currentView.video) return -1
  return motionFrameIndex(currentView.preview, frameIndex.value, currentView.frameFps, currentView.frameCount)
})

const boardStyle = computed<CSSProperties>(() => {
  const current = geometry.value
  if (current === null) return {}
  return {
    width: `${current.boardW.toFixed(2)}px`,
    height: `${current.boardH.toFixed(2)}px`,
    transform: current.board.css
  }
})

function layerStyle(layer: ViewerGeometry['layers'][number]): CSSProperties {
  const current = geometry.value
  const image = boardSrc.value
  return {
    width: `${layer.w.toFixed(2)}px`,
    height: `${layer.h.toFixed(2)}px`,
    transform: layer.plane.css,
    backgroundImage: image === null ? 'none' : `url("${image}")`,
    backgroundSize: `${current?.boardW.toFixed(2) ?? '0'}px ${current?.boardH.toFixed(2) ?? '0'}px`,
    backgroundPosition: `-${layer.bgX.toFixed(2)}px -${layer.bgY.toFixed(2)}px`
  }
}

function measure(): void {
  const el = surfaceEl.value
  if (el === null) return
  const rect = el.getBoundingClientRect()
  if (rect.width > 1 && rect.height > 1) {
    width.value = rect.width
    height.value = rect.height
  }
}

function stopLoop(): void {
  if (raf !== 0) cancelAnimationFrame(raf)
  raf = 0
}

function startLoop(): void {
  stopLoop()
  if (props.view === null) {
    elapsed.value = 0
    return
  }
  loopMs = viewerLoopMs(props.view.preview)
  startAt = performance.now()
  const tick = (now: number): void => {
    if (props.view === null) {
      raf = 0
      return
    }
    elapsed.value = (now - startAt) % loopMs
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
}

function onSurfaceClick(event: MouseEvent): void {
  if (!props.editable || props.busy || geometry.value === null || surfaceEl.value === null) return
  const rect = surfaceEl.value.getBoundingClientRect()
  const hit = screenToBoard(
    geometry.value.board,
    event.clientX - rect.left,
    event.clientY - rect.top,
    geometry.value.boardW,
    geometry.value.boardH
  )
  if (hit !== null) emit('focus', hit.u, hit.v)
}

watch(
  surfaceEl,
  (el, old) => {
    if (old && observer) observer.unobserve(old)
    if (el) {
      if (observer === null) observer = new ResizeObserver(() => measure())
      observer.observe(el)
      measure()
    } else if (observer) {
      observer.disconnect()
      observer = null
    }
  },
  { flush: 'post' }
)

watch(
  () => props.view?.generation,
  () => {
    elapsed.value = 0
    frameUrl.value = null
    startLoop()
  },
  { immediate: true }
)

watch(
  () => ({ index: spriteIndex.value, generation: props.view?.generation }),
  async (value) => {
    const token = ++loadToken
    if (value.index < 0 || value.generation === undefined) return
    try {
      const url = await props.loadFrame(value.index)
      if (token === loadToken) frameUrl.value = url
    } catch {
      if (token === loadToken) frameUrl.value = null
    }
  },
  { immediate: true }
)

onMounted(() => {
  measure()
  if (props.view !== null) startLoop()
})

onBeforeUnmount(() => {
  stopLoop()
  if (observer) observer.disconnect()
  observer = null
})
</script>
