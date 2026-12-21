<template>
  <div
    class="motion-amp"
    :class="{ dark, lit, disabled }"
    role="group"
    aria-label="运镜幅度"
  >
    <button
      v-for="option in options"
      :key="option"
      type="button"
      class="motion-amp-item"
      :class="{ active: option === value }"
      :disabled="disabled"
      :aria-pressed="option === value"
      :aria-label="`幅度${option}`"
      :title="`幅度${option}`"
      @click="emit('change', option)"
    >
      {{ option }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { MOTION_AMPS, type MotionAmp } from '../../../../src-dashou/contracts/motion'

defineProps<{
  value: MotionAmp
  dark: boolean
  lit: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  (event: 'change', value: MotionAmp): void
}>()

// 从强到轻竖排：越往上越猛
const options = [...MOTION_AMPS].reverse()
</script>
