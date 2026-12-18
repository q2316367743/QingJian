<template>
  <section class="wm-panel" aria-label="样式">
    <div class="wm-panel-head">
      <div>
        <h2 class="wm-panel-title">样式与预览</h2>
        <p class="wm-panel-sub">调样式、看效果，预设只存样式。</p>
      </div>
      <t-button size="small" variant="outline" :disabled="disabled" @click="emit('open-presets')">
        预设
      </t-button>
    </div>
    <div class="wm-tabs" role="tablist" aria-label="样式分类">
      <button
        v-for="item in TABS"
        :key="item.value"
        type="button"
        role="tab"
        class="wm-tab"
        :class="{ active: tab === item.value }"
        :aria-selected="tab === item.value"
        @click="tab = item.value"
      >
        {{ item.label }}
      </button>
    </div>
    <StyleLook v-if="tab === 'look'" />
    <StyleAdjust v-else-if="tab === 'adjust'" />
    <StylePlace v-else-if="tab === 'place'" />
    <StylePace v-else />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useWatermarkStore } from '../../../stores/watermark'
import StyleAdjust from './StyleAdjust.vue'
import StyleLook from './StyleLook.vue'
import StylePace from './StylePace.vue'
import StylePlace from './StylePlace.vue'

type Tab = 'look' | 'adjust' | 'place' | 'pace'
const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'look', label: '外观' },
  { value: 'adjust', label: '调节' },
  { value: 'place', label: '位置' },
  { value: 'pace', label: '节奏' }
]

const emit = defineEmits<{ 'open-presets': [] }>()
const store = useWatermarkStore()
const disabled = computed(() => store.state.running || store.preparing)
const tab = ref<Tab>(store.state.mode === 'image' ? 'adjust' : 'look')

watch(
  () => store.state.mode,
  (next) => {
    if (next === 'image') tab.value = 'adjust'
  }
)
</script>
