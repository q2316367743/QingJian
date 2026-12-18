<template>
  <section class="cv-panel">
    <div class="cv-head">
      <h3>转成什么格式</h3>
      <span>只保留声音，内容不变</span>
    </div>

    <div v-for="group in groups" :key="group.name" class="cv-group">
      <span class="cv-group-label">{{ group.name }}</span>
      <div class="cv-grid cols-3" role="radiogroup" :aria-label="`${group.name}格式`">
        <button
          v-for="item in group.items"
          :key="item.format"
          type="button"
          role="radio"
          :aria-checked="conv.audioFormat === item.format"
          :class="['cv-card', { active: conv.audioFormat === item.format }]"
          :title="`${item.label} · ${item.description}`"
          @click="conv.audioFormat = item.format"
        >
          <span class="cv-card-head">
            <span class="cv-name">{{ item.label }}</span>
            <span class="cv-check"><t-icon v-if="conv.audioFormat === item.format" name="check" /></span>
          </span>
          <span class="cv-desc">{{ item.description }}</span>
        </button>
      </div>
    </div>

    <p class="cv-hint">文件名会带上原格式；重名时自动加编号，多个文件放进新建文件夹。</p>
  </section>
</template>

<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { AUDIO_FORMAT_OPTIONS, capabilitiesAllow } from '../../../../src-dashou/contracts/convert'
import { useAppStore } from '../../../stores/app'
import { useConvertStore } from '../../../stores/convert'

const GROUP_ORDER = ['常用', '无损', '专业']

const app = useAppStore()
const conv = useConvertStore()

const available = computed(() =>
  AUDIO_FORMAT_OPTIONS.filter((item) => capabilitiesAllow(app.convertCapabilities, item.needs))
)

const groups = computed(() =>
  GROUP_ORDER.map((name) => ({
    name,
    items: available.value.filter((item) => item.group === name)
  })).filter((group) => group.items.length > 0)
)

watchEffect(() => {
  const list = available.value
  if (list.length === 0) return
  if (list.some((item) => item.format === conv.audioFormat)) return
  const first = list[0]
  if (first !== undefined) conv.audioFormat = first.format
})
</script>
