<template>
  <div class="motion-bottom">
    <div class="motion-bottom-side motion-bottom-left">
      <div class="motion-look-dots" role="group" aria-label="画面底色">
        <button
          v-for="option in MOTION_LOOKS"
          :key="option"
          type="button"
          class="motion-look"
          :class="{ active: option === look }"
          :disabled="busy"
          :aria-pressed="option === look"
          :aria-label="`背景${option}`"
          :title="lookTips[option]"
          @click="emit('update:look', option)"
        >
          <span class="motion-look-swatch" :class="lookClass(option)" />
        </button>
      </div>
    </div>

    <button
      type="button"
      class="motion-shutter"
      :class="{ shooting: running }"
      :style="shutterStyle"
      :disabled="!live"
      :aria-label="shutterLabel"
      :title="shutterLabel"
      @click="onPress"
    >
      <span class="motion-shutter-ring" aria-hidden="true" />
      <span class="motion-shutter-core" aria-hidden="true" />
    </button>

    <div class="motion-bottom-side motion-bottom-right">
      <div v-if="activeFileName !== ''" class="motion-file-tag">
        <span class="motion-file-name" :title="activeFileName">{{ activeFileName }}</span>
        <button
          v-if="!running"
          type="button"
          class="motion-file-clear"
          :disabled="busy"
          aria-label="清空文件"
          title="清空文件"
          @click="emit('clear')"
        >
          <AppIcon name="close" />
        </button>
      </div>
      <SelectChip
        :text="outputName !== '' ? outputName : '桌面'"
        :icon="outputName !== '' ? 'folder' : 'desktop'"
        :title="placeTitle"
        :items="placeItems"
        :active="outputName !== '' ? '' : 'desktop'"
        :disabled="busy"
        menu-placement="above"
        menu-align="right"
        @select="onPlace"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import SelectChip from './SelectChip.vue'
import { percentOf } from '../../../lib/format'
import { MOTION_LOOKS, type MotionLook } from '../../../../src-dashou/contracts/motion'

const props = defineProps<{
  look: MotionLook
  busy: boolean
  running: boolean
  progress: number
  canShoot: boolean
  activeFileName: string
  outputName: string
}>()

const emit = defineEmits<{
  (event: 'update:look', value: MotionLook): void
  (event: 'shoot'): void
  (event: 'stop'): void
  (event: 'clear'): void
  (event: 'place', value: 'desktop' | 'pick'): void
}>()

const lookTips: Record<MotionLook, string> = {
  深色: '深色底，出 MP4',
  浅色: '浅色底带影子，出 MP4',
  透明: '透明底，出 MOV，能叠在别的画面上'
}

const placeItems = [
  { value: 'desktop', label: '桌面', icon: 'desktop' },
  { value: 'pick', label: '选择其他文件夹…', icon: 'folder-add' }
]

const live = computed(() => props.running || props.canShoot)
const shutterStyle = computed(() => `--motion-progress: ${percentOf(props.progress)}%`)
const shutterLabel = computed(() => {
  if (props.running) return '停止出片'
  if (props.canShoot) return '出片'
  if (props.busy) return '正在准备画面…'
  return '先拖入截图或录屏'
})
const placeTitle = computed(() =>
  props.outputName !== '' ? `成片会存进「${props.outputName}」` : '成片会存到桌面，重名会自动加序号。'
)

function lookClass(option: MotionLook): string {
  if (option === '浅色') return 'light'
  if (option === '透明') return 'clear'
  return 'dark'
}

function onPress(): void {
  if (props.running) {
    emit('stop')
    return
  }
  if (props.canShoot) emit('shoot')
}

function onPlace(value: string): void {
  if (value === 'desktop') emit('place', 'desktop')
  else if (value === 'pick') emit('place', 'pick')
}
</script>
