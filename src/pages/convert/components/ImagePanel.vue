<template>
  <section class="cv-panel">
    <div class="cv-head">
      <h3>处理方式</h3>
      <span>图片默认保持原比例</span>
    </div>
    <div class="cv-grid cols-2" role="radiogroup" aria-label="图片处理方式">
      <button
        v-for="task in TASKS"
        :key="task.id"
        type="button"
        role="radio"
        :aria-checked="conv.imageTask === task.id"
        :class="['cv-card', { active: conv.imageTask === task.id }]"
        @click="conv.imageTask = task.id"
      >
        <span class="cv-card-head">
          <span class="cv-name">{{ task.label }}</span>
          <span class="cv-check"><t-icon v-if="conv.imageTask === task.id" name="check" /></span>
        </span>
        <span class="cv-desc">{{ task.desc }}</span>
      </button>
    </div>

    <template v-if="conv.imageTask === 'format'">
      <div class="cv-head">
        <h3>转成什么格式</h3>
        <span>带透明的图片会保留透明</span>
      </div>
      <div class="cv-grid cols-3" role="radiogroup" aria-label="目标图片格式">
        <button
          v-for="item in formats"
          :key="item.format"
          type="button"
          role="radio"
          :aria-checked="conv.imageFormat === item.format"
          :class="['cv-card', { active: conv.imageFormat === item.format }]"
          :title="`${item.label} · ${item.caption}`"
          @click="conv.imageFormat = item.format"
        >
          <span class="cv-card-head">
            <span class="cv-name">{{ item.label }}</span>
            <span class="cv-check"><t-icon v-if="conv.imageFormat === item.format" name="check" /></span>
          </span>
          <span class="cv-desc">{{ item.caption }}</span>
        </button>
      </div>
      <p class="cv-hint">带透明转到 JPG 时会自动改存 PNG；已经是这种格式的不重复转换。</p>
    </template>

    <p v-else class="cv-note">{{ activeNote }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import {
  IMAGE_FORMAT_OPTIONS,
  capabilitiesAllow
} from '../../../../src-dashou/contracts/convert'
import { useAppStore } from '../../../stores/app'
import { useConvertStore, type ImageTask } from '../../../stores/convert'

const TASKS: { id: ImageTask; label: string; desc: string }[] = [
  { id: 'format', label: '转格式', desc: '换成常用图片格式' },
  { id: 'compress', label: '压小一点', desc: '长边太大自动缩小' },
  { id: 'ico', label: '做成图标', desc: '生成多种尺寸图标' },
  { id: 'pdf', label: '合成 PDF', desc: '每张图一页装进 PDF' }
]

const app = useAppStore()
const conv = useConvertStore()

const formats = computed(() =>
  IMAGE_FORMAT_OPTIONS.filter((item) => capabilitiesAllow(app.convertCapabilities, item.needs))
)

const activeNote = computed(() => {
  if (conv.imageTask === 'compress') {
    return '尺寸太大的图会自动等比缩小；压完没有更小就保留原图。适合发消息、传邮件前减小体积。'
  }
  if (conv.imageTask === 'ico') {
    return '按原图生成多种常用图标尺寸，透明背景保留；小图不会放大。'
  }
  return '按列表顺序每张一页合成 PDF；带透明的图片会合成白底，页面统一大小。'
})

watchEffect(() => {
  const list = formats.value
  if (list.length === 0) return
  if (list.some((item) => item.format === conv.imageFormat)) return
  const first = list[0]
  if (first !== undefined) conv.imageFormat = first.format
})
</script>
