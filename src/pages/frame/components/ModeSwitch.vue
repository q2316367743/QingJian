<template>
  <div class="frm-mode" role="group" aria-label="处理方式">
    <button
      type="button"
      :class="['frm-mode-btn', { active: mode === 'single' }]"
      :aria-pressed="mode === 'single'"
      :disabled="disabled"
      @click="choose('single')"
    >
      单个
    </button>
    <button
      type="button"
      :class="['frm-mode-btn', { active: mode === 'collage' }]"
      :aria-pressed="mode === 'collage'"
      :disabled="disabled"
      @click="choose('collage')"
    >
      拼贴
    </button>
  </div>
</template>

<script setup lang="ts">
import type { FrameMode } from '../../../../src-dashou/contracts/frame'

const props = defineProps<{ mode: FrameMode; disabled?: boolean }>()
const emit = defineEmits<{ 'update:mode': [value: FrameMode] }>()

function choose(next: FrameMode): void {
  if (props.disabled === true || next === props.mode) return
  emit('update:mode', next)
}
</script>
