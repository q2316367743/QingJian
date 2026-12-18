<template>
  <div class="wm-panel-body" role="tabpanel">
    <p v-if="imageMode" class="wm-note">
      图片水印用图片本来的样子，颜色、边缘、加粗只对文字水印有用。不透明度、大小、倾斜在“调节”里调。
    </p>
    <template v-else>
      <div class="wm-row">
        <span class="wm-label">颜色</span>
        <div class="wm-colors" role="group" aria-label="文字颜色">
          <button
            v-for="item in WATERMARK_COLORS"
            :key="item.value"
            type="button"
            class="wm-color"
            :class="{ active: style.color === item.value }"
            :style="{ background: item.hex }"
            :disabled="disabled"
            :aria-label="`颜色 ${item.hex}`"
            :aria-pressed="style.color === item.value"
            @click="apply({ color: item.value })"
          />
        </div>
      </div>
      <div class="wm-row">
        <span class="wm-label">边缘</span>
        <div class="wm-seg" role="group" aria-label="文字边缘">
          <button
            v-for="item in WATERMARK_EDGES"
            :key="item.value"
            type="button"
            class="wm-seg-btn"
            :class="{ active: style.edge === item.value }"
            :disabled="disabled"
            :aria-pressed="style.edge === item.value"
            @click="apply({ edge: item.value })"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
      <div class="wm-row">
        <span class="wm-label">加粗</span>
        <t-switch v-model="bold" :disabled="disabled" aria-label="加粗" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useWatermarkStore } from '../../../stores/watermark'
import {
  WATERMARK_COLORS,
  WATERMARK_EDGES,
  watermarkStyleWith,
  type WatermarkStyle
} from '../../../../src-dashou/contracts/watermark'

const store = useWatermarkStore()
const style = computed(() => store.state.style)
const disabled = computed(() => store.state.running || store.preparing)
const imageMode = computed(() => store.state.mode === 'image')

function apply(patch: Partial<WatermarkStyle>): void {
  if (disabled.value) return
  store.setStyle(watermarkStyleWith(style.value, patch))
}

const bold = computed({
  get: () => style.value.bold,
  set: (value: boolean) => apply({ bold: value })
})
</script>
