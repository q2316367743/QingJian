<template>
  <section class="mx-source" aria-label="素材与保存位置">
    <div class="fj-card mx-pick">
      <span class="mx-pick-icon"><t-icon name="swap" /></span>
      <div class="mx-pick-meta">
        <strong :title="title">{{ title }}</strong>
        <span>{{ subline }}</span>
      </div>
      <div class="mx-pick-actions">
        <t-button size="small" variant="outline" :disabled="mix.running" @click="$emit('pick-source')">
          {{ mix.source === '' ? '选择目录' : '更换目录' }}
        </t-button>
      </div>
    </div>
    <p v-if="mix.scanNotice !== ''" class="mx-notice">{{ mix.scanNotice }}</p>

    <div class="fj-card-flat mx-output">
      <span class="mx-pick-icon"><t-icon name="folder-open" /></span>
      <div class="mx-pick-meta">
        <strong>保存位置</strong>
        <span>{{ outputText }}</span>
      </div>
      <div class="mx-pick-actions">
        <t-button size="small" variant="text" :disabled="mix.running" @click="$emit('pick-export')">
          {{ mix.exportDir === '' ? '选择文件夹' : '更换' }}
        </t-button>
        <t-button
          v-if="mix.exportDir !== ''"
          size="small"
          variant="text"
          :disabled="mix.running"
          @click="$emit('reset-export')"
        >
          改回默认
        </t-button>
      </div>
    </div>

    <div class="fj-card-flat mx-target">
      <div class="mx-target-meta">
        <label for="mx-target-input">单个成片时长</label>
        <span>每条成片按这个时长来合成</span>
      </div>
      <div class="mx-target-entry">
        <t-input
          id="mx-target-input"
          v-model="target"
          size="small"
          inputmode="decimal"
          placeholder="例如 30"
          autocomplete="off"
          :disabled="mix.running"
        />
        <span class="mx-target-unit">秒</span>
      </div>
      <p class="mx-target-count" :class="{ warn: countWarn }">{{ countText }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { montageCount, mixTargetInputError } from '../../../../src-dashou/contracts/mix'
import { useMixStore } from '../../../stores/mix'
import { formatDuration } from '../lib'

defineEmits<{
  'pick-source': []
  'pick-export': []
  'reset-export': []
}>()

const mix = useMixStore()

const target = computed({
  get: () => mix.targetText,
  set: (value: string) => mix.setTargetText(value)
})

const title = computed(() =>
  mix.source === '' ? '还没有选择素材目录' : `素材 · ${mix.sourceName}`
)

const subline = computed(() => {
  if (mix.scanning) {
    return mix.scanTotal > 0
      ? `正在读取素材时长 ${mix.scanDone}/${mix.scanTotal}`
      : '正在读取素材时长…'
  }
  if (mix.source === '') return '选择一个文件夹，会读取里面和一级子文件夹里的视频'
  const base = `共 ${mix.clips.length} 个素材 · 总时长 ${formatDuration(mix.totalSeconds)}`
  if (mix.analyzedAll) return `${base} · 可用画面 ${formatDuration(mix.usableSeconds)}`
  return base
})

const outputText = computed(() => {
  if (mix.exportName === '') return '不选就存到桌面，成片会收进新建的文件夹'
  return `成片会收进「${mix.exportName}」里新建的文件夹`
})

const count = computed(() => {
  const error = mixTargetInputError(mix.targetText)
  if (error !== null) return 0
  const base =
    mix.options.mode === 'smart' && mix.analyzedAll ? mix.usableSeconds : mix.totalSeconds
  return montageCount(base, Number(mix.targetText.trim()))
})

const countWarn = computed(() => {
  if (mix.source === '' || mix.clips.length === 0) return false
  const error = mixTargetInputError(mix.targetText)
  if (error !== null) return mix.targetText.trim() !== ''
  return count.value === 0
})

const countText = computed(() => {
  if (mix.scanning && mix.clips.length === 0) return '读取素材中，稍后显示可合成的数量'
  if (mix.source === '' || mix.clips.length === 0) return '选好素材目录后显示可合成的数量'
  const error = mixTargetInputError(mix.targetText)
  if (error !== null) {
    return mix.targetText.trim() === '' ? '填写单个成片时长后显示可合成的数量' : error
  }
  if (count.value === 0) return '现在还不够合成一条，调短单个成片时长再试'
  return `可合成数量：约 ${count.value} 条`
})
</script>
