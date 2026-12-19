<template>
  <section class="fj-card motion-controls" aria-label="运镜设置">
    <div class="motion-controls-body">
      <div class="motion-row">
        <span class="motion-row-label">样式</span>
        <div class="motion-chips motion-style-chips">
          <button
            v-for="option in MOTION_STYLES"
            :key="option"
            type="button"
            :class="['motion-chip', { active: option === styleName }]"
            :disabled="disabled"
            :aria-pressed="option === styleName"
            @click="emit('update:style', option)"
          >
            {{ option }}
          </button>
        </div>
      </div>
      <div class="motion-row">
        <span class="motion-row-label">幅度</span>
        <div class="motion-chips">
          <button
            v-for="option in MOTION_AMPS"
            :key="option"
            type="button"
            :class="['motion-chip', { active: option === amp }]"
            :disabled="disabled"
            :aria-pressed="option === amp"
            @click="emit('update:amp', option)"
          >
            {{ option }}
          </button>
        </div>
      </div>
      <div class="motion-row">
        <span class="motion-row-label">节奏</span>
        <div class="motion-chips">
          <button
            v-for="option in MOTION_CURVES"
            :key="option"
            type="button"
            :class="['motion-chip', { active: option === curve }]"
            :disabled="disabled"
            :aria-pressed="option === curve"
            @click="emit('update:curve', option)"
          >
            {{ option }}
          </button>
        </div>
      </div>
      <div class="motion-row">
        <span class="motion-row-label">外观</span>
        <div class="motion-chips">
          <button
            v-for="option in MOTION_LOOKS"
            :key="option"
            type="button"
            :class="['motion-chip', 'motion-look-chip', { active: option === look }]"
            :disabled="disabled"
            :aria-pressed="option === look"
            @click="emit('update:look', option)"
          >
            <span :class="['motion-look-dot', lookClass(option)]" />
            <span>{{ option }}</span>
          </button>
        </div>
      </div>
      <p class="motion-look-hint">{{ lookHint }}</p>
    </div>

    <div class="motion-shutter-wrap">
      <button
        type="button"
        class="motion-shutter"
        :class="{ shooting: running }"
        :style="shutterStyle"
        :disabled="disabled || (!running && !canShoot)"
        :aria-label="running ? '停止出片' : '出片'"
        :title="running ? '停止出片' : '按快门出片'"
        @click="onShutter"
      >
        <AppIcon :name="running ? 'stop' : 'play'" />
      </button>
      <span class="motion-shutter-label">{{ running ? `${percentOf(progress)}%` : '出片' }}</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import { percentOf } from '../../../lib/format'
import {
  MOTION_AMPS,
  MOTION_CURVES,
  MOTION_LOOKS,
  MOTION_STYLES,
  type MotionAmp,
  type MotionCurve,
  type MotionLook,
  type MotionStyle
} from '../../../../src-dashou/contracts/motion'

const props = defineProps<{
  styleName: MotionStyle
  amp: MotionAmp
  curve: MotionCurve
  look: MotionLook
  hasPreview: boolean
  busy: boolean
  running: boolean
  progress: number
  disabled?: boolean
}>()

const emit = defineEmits<{
  (event: 'update:style', value: MotionStyle): void
  (event: 'update:amp', value: MotionAmp): void
  (event: 'update:curve', value: MotionCurve): void
  (event: 'update:look', value: MotionLook): void
  (event: 'shoot'): void
  (event: 'stop'): void
}>()

const canShoot = computed(() => props.hasPreview && !props.running && !props.busy && !props.disabled)
const shutterStyle = computed(() => `--motion-progress: ${percentOf(props.progress)}%`)
const lookHint = computed(() => {
  if (props.look === '透明') return '透明底出片，能叠在别的画面上。'
  if (props.look === '浅色') return '浅色底带影子，画面更清爽。'
  return '深色底，更有氛围。'
})

function lookClass(option: MotionLook): string {
  if (option === '浅色') return 'light'
  if (option === '透明') return 'clear'
  return 'dark'
}

function onShutter(): void {
  if (props.running) {
    emit('stop')
    return
  }
  if (canShoot.value) emit('shoot')
}
</script>
