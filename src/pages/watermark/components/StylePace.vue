<template>
  <div class="wm-panel-body" role="tabpanel">
    <div class="wm-row">
      <span class="wm-label">显示</span>
      <div class="wm-seg" role="group" aria-label="显示方式">
        <button
          v-for="item in PACE_MODES"
          :key="String(item.value)"
          type="button"
          class="wm-seg-btn"
          :class="{ active: style.always === item.value }"
          :disabled="disabled"
          :aria-pressed="style.always === item.value"
          @click="apply({ always: item.value })"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
    <div class="wm-row">
      <span class="wm-label">每次显示</span>
      <div class="wm-step">
        <button
          type="button"
          class="wm-step-btn"
          :disabled="disabled || style.always || style.show <= 1"
          aria-label="少显示一秒"
          @click="stepSeconds('show', -1)"
        >
          <AppIcon name="minus" />
        </button>
        <span class="wm-step-value">{{ style.show }} 秒</span>
        <button
          type="button"
          class="wm-step-btn"
          :disabled="disabled || style.always || style.show >= K_WATERMARK_MAX_SHOW_SECONDS"
          aria-label="多显示一秒"
          @click="stepSeconds('show', 1)"
        >
          <AppIcon name="add" />
        </button>
      </div>
    </div>
    <div class="wm-row">
      <span class="wm-label">然后隐藏</span>
      <div class="wm-step">
        <button
          type="button"
          class="wm-step-btn"
          :disabled="disabled || style.always || style.hide <= 1"
          aria-label="少隐藏一秒"
          @click="stepSeconds('hide', -1)"
        >
          <AppIcon name="minus" />
        </button>
        <span class="wm-step-value">{{ style.hide }} 秒</span>
        <button
          type="button"
          class="wm-step-btn"
          :disabled="disabled || style.always || style.hide >= K_WATERMARK_MAX_HIDE_SECONDS"
          aria-label="多隐藏一秒"
          @click="stepSeconds('hide', 1)"
        >
          <AppIcon name="add" />
        </button>
      </div>
    </div>
    <p class="wm-note">预览是一帧，时隐时现在成片里才看得到。</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useWatermarkStore } from '../../../stores/watermark'
import AppIcon from '../../../components/common/AppIcon.vue'
import {
  K_WATERMARK_MAX_HIDE_SECONDS,
  K_WATERMARK_MAX_SHOW_SECONDS,
  watermarkStyleWith,
  type WatermarkStyle
} from '../../../../src-dashou/contracts/watermark'

const PACE_MODES = [
  { value: false, label: '时隐时现' },
  { value: true, label: '一直显示' }
] as const

const store = useWatermarkStore()
const style = computed(() => store.state.style)
const disabled = computed(() => store.state.running || store.preparing)

function apply(patch: Partial<WatermarkStyle>): void {
  if (disabled.value) return
  store.setStyle(watermarkStyleWith(style.value, patch))
}

function stepSeconds(key: 'show' | 'hide', delta: number): void {
  if (disabled.value || style.value.always) return
  const max = key === 'show' ? K_WATERMARK_MAX_SHOW_SECONDS : K_WATERMARK_MAX_HIDE_SECONDS
  const next = Math.max(1, Math.min(max, style.value[key] + delta))
  apply(key === 'show' ? { show: next } : { hide: next })
}
</script>
