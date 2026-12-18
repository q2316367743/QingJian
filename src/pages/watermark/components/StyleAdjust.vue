<template>
  <div class="wm-panel-body" role="tabpanel">
    <div class="wm-row">
      <span class="wm-label">不透明度</span>
      <t-slider
        class="wm-slider"
        :value="opacityPct"
        :min="10"
        :max="100"
        :step="5"
        :disabled="disabled"
        :label="false"
        aria-label="不透明度"
        @change="onOpacity"
      />
      <span class="wm-value">{{ opacityPct }}%</span>
    </div>
    <div class="wm-row">
      <span class="wm-label">大小</span>
      <t-slider
        class="wm-slider"
        :value="scalePct"
        :min="50"
        :max="250"
        :step="10"
        :disabled="disabled"
        :label="false"
        aria-label="大小"
        @change="onScale"
      />
      <span class="wm-value">{{ scalePct }}%</span>
    </div>
    <div class="wm-row">
      <span class="wm-label">倾斜</span>
      <t-slider
        class="wm-slider"
        :value="angleDeg"
        :min="-45"
        :max="45"
        :step="3"
        :disabled="disabled"
        :label="false"
        aria-label="倾斜角度"
        @change="onAngle"
      />
      <span class="wm-value">{{ angleDeg }}°</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useWatermarkStore } from '../../../stores/watermark'
import { watermarkStyleWith, type WatermarkStyle } from '../../../../src-dashou/contracts/watermark'

const store = useWatermarkStore()
const style = computed(() => store.state.style)
const disabled = computed(() => store.state.running || store.preparing)
const opacityPct = computed(() => Math.round(style.value.opacity * 100))
const scalePct = computed(() => Math.round(style.value.scale * 100))
const angleDeg = computed(() => Math.round(style.value.angle))

function sliderValue(value: number | number[]): number {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
}

function apply(patch: Partial<WatermarkStyle>): void {
  if (disabled.value) return
  store.setStyle(watermarkStyleWith(style.value, patch))
}

function onOpacity(value: number | number[]): void {
  apply({ opacity: sliderValue(value) / 100 })
}

function onScale(value: number | number[]): void {
  apply({ scale: sliderValue(value) / 100 })
}

function onAngle(value: number | number[]): void {
  apply({ angle: sliderValue(value) })
}
</script>
