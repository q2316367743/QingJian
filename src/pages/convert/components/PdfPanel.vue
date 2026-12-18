<template>
  <section class="cv-panel">
    <div class="cv-head">
      <h3>处理方式</h3>
      <span>{{ headHint }}</span>
    </div>
    <div class="cv-grid cols-2" role="radiogroup" aria-label="PDF 处理方式">
      <button
        v-for="item in PDF_ACTION_OPTIONS"
        :key="item.action"
        type="button"
        role="radio"
        :aria-checked="conv.pdfTask === item.action"
        :class="['cv-card', { active: conv.pdfTask === item.action }]"
        :title="`${item.label} · ${item.description} · ${item.usage}`"
        @click="conv.pdfTask = item.action"
      >
        <span class="cv-card-head">
          <span class="cv-name">{{ item.label }}</span>
          <span class="cv-check"><t-icon v-if="conv.pdfTask === item.action" name="check" /></span>
        </span>
        <span class="cv-desc">{{ item.description }}</span>
        <span class="cv-usage">{{ item.usage }}</span>
      </button>
    </div>

    <p class="cv-hint">{{ activeHint }}</p>
    <p class="cv-note"><strong>有密码的 PDF</strong> 需要先去密码再转换；扫描件、图片型 PDF 也能正常处理。</p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { PDF_ACTION_OPTIONS } from '../../../../src-dashou/contracts/convert'
import { useConvertStore, type PdfTask } from '../../../stores/convert'

const HINTS: Record<PdfTask, { head: string; hint: string }> = {
  'pdf-to-jpg': {
    head: '每页一张 JPG 图片',
    hint: '适合发平台；页数多时自动放进新建文件夹。'
  },
  'pdf-to-png': {
    head: '每页一张 PNG 图片',
    hint: '文字更清楚；页数多时自动放进新建文件夹。'
  },
  'pdf-split': {
    head: '每页拆成单独的 PDF',
    hint: '只有一页的 PDF 会自动跳过；多个文件分别拆开放进新建文件夹。'
  },
  'pdf-merge': {
    head: '按文件名顺序合成一个 PDF',
    hint: '至少选两份 PDF；合并后文件名带「合并」。'
  }
}

const conv = useConvertStore()

const headHint = computed(() => HINTS[conv.pdfTask].head)
const activeHint = computed(() => HINTS[conv.pdfTask].hint)
</script>
