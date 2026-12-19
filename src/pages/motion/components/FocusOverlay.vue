<template>
  <div class="motion-focus-layer" aria-hidden="true">
    <div
      v-for="pulse in pulses"
      :key="`pulse-${pulse.t}`"
      class="motion-pulse"
      :style="pulse.style"
    />
    <template v-if="editable">
      <div
        v-for="(item, index) in boxes"
        :key="`focus-${index}`"
        class="motion-focus-box"
        :style="boxStyle(item.box)"
      >
        <span class="motion-focus-badge">{{ index + 1 }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { MotionPlanClick, MotionPlanFocus } from '../../../../src-dashou/contracts/motion'
import { clickPulseScale } from '../lib'

const props = defineProps<{
  focus: MotionPlanFocus[]
  clicks: MotionPlanClick[]
  time: number
  editable: boolean
}>()

const boxes = computed(() =>
  props.focus
    .filter((item) => Array.isArray(item.box) && item.box.length === 4)
    .map((item) => ({ box: item.box ?? [0, 0, 0, 0] }))
)

const pulses = computed(() => {
  const out: { t: number; style: Record<string, string> }[] = []
  for (const click of props.clicks) {
    const radius = clickPulseScale(props.time - click.t)
    if (radius === null) continue
    const age = props.time - click.t
    const q = Math.min(1, Math.max(0, age / 0.6))
    const size = `${(radius * 2 * 100).toFixed(2)}%`
    out.push({
      t: click.t,
      style: {
        left: `${(click.u * 100).toFixed(2)}%`,
        top: `${(click.v * 100).toFixed(2)}%`,
        width: size,
        height: size,
        opacity: `${(1 - q).toFixed(2)}`
      }
    })
  }
  return out
})

function boxStyle(box: number[]): Record<string, string> {
  const [x, y, w, h] = box
  return {
    left: `${(x * 100).toFixed(2)}%`,
    top: `${(y * 100).toFixed(2)}%`,
    width: `${(w * 100).toFixed(2)}%`,
    height: `${(h * 100).toFixed(2)}%`
  }
}
</script>
