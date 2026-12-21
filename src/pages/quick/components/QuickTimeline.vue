<template>
  <div class="qk-timeline" :class="{ disabled }">
    <div class="qk-ruler" aria-hidden="true">
      <span
        v-for="tick in ticks"
        :key="tick.value"
        :class="['qk-tick', { 'is-first': tick.value === 0 }]"
        :style="{ left: `${tick.left}%` }"
      >
        <i class="qk-tick-line" />
        <span class="qk-tick-label numeric">{{ tick.label }}</span>
      </span>
    </div>

    <div
      ref="scrubEl"
      class="qk-scrub"
      role="group"
      aria-label="音轨时间线"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @dblclick="onDoubleClick"
    >
      <svg
        v-if="waveform.length > 0"
        class="qk-wave"
        :viewBox="`0 0 ${waveWidth} 100`"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path :d="wavePath" />
      </svg>
      <div v-else class="qk-wave-placeholder">
        <span v-if="waveLoading">正在读取音轨…</span>
        <span v-else-if="!hasAudio">这个视频没有声音</span>
        <span v-else>还没有音轨波形，可以照常切开和导出</span>
      </div>
      <span class="qk-center-line" aria-hidden="true" />

      <button
        v-for="(cut, index) in cuts"
        :key="cut"
        type="button"
        class="qk-cut-marker"
        :style="{ left: `${percentOf(cut)}%` }"
        :title="`移除切点 ${formatClock(cut, true)}`"
        :aria-label="`移除切点 ${formatClock(cut, true)}`"
        :disabled="disabled"
        @pointerdown.stop
        @click.stop="emit('removeCut', index)"
        @dblclick.stop
      >
        <span class="qk-cut-flag"><t-icon name="close" /></span>
      </button>

      <div
        class="qk-playhead"
        :class="{
          'at-start': percentOf(currentTime) < 12,
          'at-end': percentOf(currentTime) > 88
        }"
        :style="{ left: `${percentOf(currentTime)}%` }"
        aria-hidden="true"
      >
        <span class="qk-playhead-time numeric">{{ formatClock(currentTime, true) }}</span>
        <span class="qk-playhead-dot" />
      </div>
    </div>

    <div class="qk-blocks" role="group" aria-label="视频分块">
      <button
        v-for="block in blocks"
        :key="block.index"
        type="button"
        :class="['qk-block', { removed: block.removed }]"
        :style="{
          left: `${percentOf(block.start)}%`,
          width: `${percentOf(block.end - block.start)}%`
        }"
        :title="
          block.removed
            ? `第 ${block.index + 1} 段（已删除），点一下恢复`
            : `第 ${block.index + 1} 段，点一下删掉`
        "
        :aria-pressed="block.removed"
        :disabled="disabled"
        @click="emit('toggleBlock', block.index)"
      >
        <span class="qk-block-label">第 {{ block.index + 1 }} 段</span>
        <span class="qk-block-state">{{ block.removed ? '已删除' : '保留' }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { QuickBlock } from '../../../../src-dashou/contracts/quick'
import { formatClock } from '../lib'

const props = defineProps<{
  duration: number
  currentTime: number
  waveform: number[]
  waveLoading: boolean
  hasAudio: boolean
  cuts: number[]
  blocks: QuickBlock[]
  disabled: boolean
}>()

const emit = defineEmits<{
  seek: [time: number]
  addCut: [time: number]
  removeCut: [index: number]
  toggleBlock: [index: number]
}>()

const scrubEl = ref<HTMLElement | null>(null)
let dragging = false

const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600]

function percentOf(value: number): number {
  if (!Number.isFinite(props.duration) || props.duration <= 0) return 0
  return Math.min(100, Math.max(0, (value / props.duration) * 100))
}

function timeAt(clientX: number): number | null {
  const el = scrubEl.value
  if (el === null || !Number.isFinite(props.duration) || props.duration <= 0) return null
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return null
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return ratio * props.duration
}

function onPointerDown(event: PointerEvent): void {
  if (props.disabled || event.button !== 0) return
  const time = timeAt(event.clientX)
  if (time === null) return
  dragging = true
  scrubEl.value?.setPointerCapture(event.pointerId)
  emit('seek', time)
}

function onPointerMove(event: PointerEvent): void {
  if (!dragging) return
  const time = timeAt(event.clientX)
  if (time !== null) emit('seek', time)
}

function onPointerUp(event: PointerEvent): void {
  if (!dragging) return
  dragging = false
  if (scrubEl.value?.hasPointerCapture(event.pointerId) === true) {
    scrubEl.value.releasePointerCapture(event.pointerId)
  }
}

function onDoubleClick(event: MouseEvent): void {
  if (props.disabled) return
  const time = timeAt(event.clientX)
  if (time !== null) emit('addCut', time)
}

function tickStepOf(duration: number): number {
  for (const step of TICK_STEPS) {
    if (duration / step <= 6) return step
  }
  return 7200
}

const ticks = computed(() => {
  const duration = props.duration
  if (!Number.isFinite(duration) || duration <= 0) return []
  const step = tickStepOf(duration)
  const list: Array<{ value: number; left: number; label: string }> = []
  for (let value = 0; value <= duration + 0.0001; value += step) {
    list.push({ value, left: percentOf(value), label: formatClock(value) })
  }
  return list
})

const waveWidth = computed(() => Math.max(1, props.waveform.length - 1))

const wavePath = computed(() => {
  const data = props.waveform
  const count = data.length
  if (count === 0) return ''
  const top: string[] = []
  const bottom: string[] = []
  for (let index = 0; index < count; index += 1) {
    const value = Math.min(1, Math.max(0, data[index] ?? 0))
    const amp = 2 + value * 44
    const x = count > 1 ? index : 0.5
    top.push(`${x.toFixed(2)},${(50 - amp).toFixed(2)}`)
    bottom.push(`${x.toFixed(2)},${(50 + amp).toFixed(2)}`)
  }
  return `M0,50 L${top.join(' L')} L${bottom.reverse().join(' L')} Z`
})
</script>
