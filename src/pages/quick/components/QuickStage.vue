<template>
  <section class="fj-card-flat qk-stage" aria-label="视频预览与时间线">
    <div class="qk-preview">
      <video
        v-if="previewUrl !== '' && !previewFailed"
        ref="videoEl"
        class="qk-video"
        :src="previewUrl"
        preload="metadata"
        playsinline
        @loadedmetadata="onLoadedMetadata"
        @timeupdate="onTimeUpdate"
        @play="onPlay"
        @pause="onPause"
        @ended="onEnded"
        @error="onVideoError"
        @click="togglePlay"
      />
      <div v-else class="qk-preview-fallback">
        <t-icon name="video" />
        <span>{{ previewFailed ? '视频预览加载不了，仍可以切开和导出。' : '正在准备预览…' }}</span>
      </div>
    </div>

    <div class="qk-controls">
      <t-button
        size="small"
        variant="outline"
        :disabled="disabled || previewFailed"
        @click="togglePlay"
      >
        <template #icon><t-icon :name="playing ? 'pause' : 'play'" /></template>
        {{ playing ? '暂停' : '播放' }}
      </t-button>
      <span class="qk-clock numeric">
        {{ formatClock(currentTime, true) }} / {{ formatClock(duration, true) }}
      </span>
      <div class="qk-controls-right">
        <t-button
          v-if="store.cuts.length > 0"
          size="small"
          variant="text"
          :disabled="disabled"
          @click="clearCuts"
        >
          清空切点
        </t-button>
        <t-button size="small" theme="primary" :disabled="disabled || duration <= 0" @click="cutAtPlayhead">
          <template #icon><t-icon name="cut" /></template>
          切一刀
        </t-button>
      </div>
    </div>

    <QuickTimeline
      :source-key="store.source?.previewPath ?? ''"
      :duration="duration"
      :current-time="currentTime"
      :waveform="store.waveform"
      :wave-loading="store.waveLoading"
      :has-audio="hasAudio"
      :cuts="store.cuts"
      :blocks="store.blocks"
      :disabled="disabled"
      @seek="seekTo"
      @add-cut="addCutAt"
      @remove-cut="removeCut"
      @toggle-block="toggleBlock"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { routeUrl } from '@dashou/api'
import { MessagePlugin } from 'tdesign-vue-next'
import QuickTimeline from './QuickTimeline.vue'
import { useQuickStore } from '../../../stores/quick'
import { formatClock, safeMessage } from '../lib'

const store = useQuickStore()
const videoEl = ref<HTMLVideoElement | null>(null)
const currentTime = ref(0)
const playing = ref(false)
const previewFailed = ref(false)
let raf = 0

const duration = computed(() => Math.max(0, store.source?.duration ?? 0))
const hasAudio = computed(() => store.source?.hasAudio === true)
const offset = computed(() => Math.max(0, store.source?.startOffset ?? 0))
const disabled = computed(() => store.busy)
const previewUrl = computed(() => {
  const path = store.source?.previewPath ?? ''
  if (path === '') return ''
  return `${routeUrl('/quick/preview')}?v=${encodeURIComponent(path)}`
})

function clampTime(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(duration.value, Math.max(0, value))
}

function syncFromVideo(): void {
  const el = videoEl.value
  if (el === null) return
  currentTime.value = clampTime(el.currentTime - offset.value)
}

function stopRaf(): void {
  if (raf !== 0) {
    cancelAnimationFrame(raf)
    raf = 0
  }
}

function loop(): void {
  raf = 0
  syncFromVideo()
  if (playing.value) raf = requestAnimationFrame(loop)
}

function onLoadedMetadata(): void {
  const el = videoEl.value
  if (el === null) return
  if (offset.value > 0) el.currentTime = offset.value
  currentTime.value = 0
}

function onTimeUpdate(): void {
  if (!playing.value) syncFromVideo()
}

function onPlay(): void {
  playing.value = true
  if (raf === 0) raf = requestAnimationFrame(loop)
}

function onPause(): void {
  playing.value = false
  stopRaf()
  syncFromVideo()
}

function onEnded(): void {
  playing.value = false
  stopRaf()
  currentTime.value = duration.value
}

function onVideoError(): void {
  playing.value = false
  stopRaf()
  previewFailed.value = true
}

function togglePlay(): void {
  if (disabled.value || previewFailed.value) return
  const el = videoEl.value
  if (el === null) return
  if (el.paused) {
    void el.play().catch(() => undefined)
  } else {
    el.pause()
  }
}

function seekTo(time: number): void {
  const next = clampTime(time)
  currentTime.value = next
  const el = videoEl.value
  if (el !== null && !previewFailed.value) el.currentTime = Math.max(0, offset.value + next)
}

async function runAction(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

function addCutAt(time: number): void {
  if (disabled.value) return
  void runAction(() => store.addCut(clampTime(time)))
}

function cutAtPlayhead(): void {
  addCutAt(currentTime.value)
}

function removeCut(index: number): void {
  if (disabled.value) return
  void runAction(() => store.removeCut(index))
}

function toggleBlock(index: number): void {
  if (disabled.value) return
  void runAction(() => store.toggleBlock(index))
}

function clearCuts(): void {
  if (disabled.value) return
  void runAction(() => store.clearCuts())
}

watch(
  () => `${store.source?.previewPath ?? ''}|${offset.value}`,
  () => {
    stopRaf()
    playing.value = false
    previewFailed.value = false
    currentTime.value = 0
    void nextTick(() => {
      videoEl.value?.load()
    })
  }
)

onBeforeUnmount(() => {
  stopRaf()
})
</script>
