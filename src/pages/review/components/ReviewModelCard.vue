<template>
  <div class="review-card review-model">
    <span class="review-model-text">口播还没查：要先下载识别模型（和字幕页同一个，下载一次就行）</span>
    <t-button
      size="small"
      variant="text"
      :disabled="busy || asr.downloading"
      @click="emit('action')"
    >
      {{ actionText }}
    </t-button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useAppStore } from '../../../stores/app'
import { percentOf } from '../../../lib/format'

defineProps<{ busy: boolean }>()
const emit = defineEmits<{ (event: 'action'): void }>()

const app = useAppStore()
const asr = computed(() => app.models.asr)
const actionText = computed(() => {
  if (asr.value.downloading) return `正在准备识别模型 … ${percentOf(asr.value.progress)}%`
  return asr.value.ready ? '继续查口播' : '下载并查口播'
})
</script>
