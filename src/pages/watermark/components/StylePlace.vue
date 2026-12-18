<template>
  <div class="wm-panel-body" role="tabpanel">
    <div class="wm-row">
      <span class="wm-label">摆法</span>
      <div class="wm-seg" role="group" aria-label="水印摆法">
        <button
          v-for="item in WATERMARK_PLACEMENTS"
          :key="item.value"
          type="button"
          class="wm-seg-btn"
          :class="{ active: style.placement === item.value }"
          :disabled="disabled"
          :aria-pressed="style.placement === item.value"
          @click="apply({ placement: item.value })"
        >
          {{ item.label }}
        </button>
      </div>
    </div>
    <p v-if="style.placement === 'roam'" class="wm-note">
      每 {{ cycle }} 秒换一个位置，落在画面中间一带。每个视频的位置各不相同，预览里看到的是其中一处。
    </p>
    <template v-else-if="style.placement === 'fixed'">
      <div class="wm-anchor-head">
        <span class="wm-anchor-title">放在{{ anchorLabel }}</span>
        <span class="wm-anchor-sub">{{ anchorHint }}</span>
      </div>
      <div class="wm-grid" role="group" aria-label="固定位置">
        <button
          v-for="item in anchors"
          :key="item.value"
          type="button"
          class="wm-anchor"
          :class="{ active: style.anchor === item.value }"
          :disabled="disabled"
          :aria-label="item.label"
          :aria-pressed="style.anchor === item.value"
          @click="apply({ anchor: item.value })"
        >
          <span class="wm-dot" />
        </button>
      </div>
    </template>
    <template v-else>
      <div class="wm-row">
        <span class="wm-label">疏密</span>
        <div class="wm-seg" role="group" aria-label="平铺疏密">
          <button
            v-for="item in WATERMARK_DENSITIES"
            :key="item.value"
            type="button"
            class="wm-seg-btn"
            :class="{ active: style.density === item.value }"
            :disabled="disabled"
            :aria-pressed="style.density === item.value"
            @click="apply({ density: item.value })"
          >
            {{ item.label }}
          </button>
        </div>
      </div>
      <p class="wm-note">水印重复铺满整个画面，裁掉一角也去不掉。</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useWatermarkStore } from '../../../stores/watermark'
import {
  WATERMARK_ANCHORS,
  WATERMARK_DENSITIES,
  WATERMARK_PLACEMENTS,
  watermarkAnchorOption,
  watermarkCycleSeconds,
  watermarkStyleWith,
  type WatermarkStyle
} from '../../../../src-dashou/contracts/watermark'

const anchors = WATERMARK_ANCHORS
const store = useWatermarkStore()
const style = computed(() => store.state.style)
const disabled = computed(() => store.state.running || store.preparing)
const cycle = computed(() => watermarkCycleSeconds(style.value))
const anchorLabel = computed(() => watermarkAnchorOption(style.value.anchor).label)
const anchorHint = computed(() =>
  style.value.anchor === 'center' ? '画面的正中间' : '离画面边缘留一点空'
)

function apply(patch: Partial<WatermarkStyle>): void {
  if (disabled.value) return
  store.setStyle(watermarkStyleWith(style.value, patch))
}
</script>
