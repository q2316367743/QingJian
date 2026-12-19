<template>
  <section class="fj-card frm-result" aria-label="处理结果">
    <div class="frm-result-head">
      <div class="frm-result-title">
        <strong>{{ title }}</strong>
        <span>{{ summary }}</span>
      </div>
      <t-button
        v-if="result.folder !== ''"
        size="small"
        variant="outline"
        @click="emit('reveal', result.folder)"
      >
        打开文件夹
      </t-button>
    </div>

    <div v-if="result.outputs.length > 0" class="frm-result-list">
      <div v-for="output in result.outputs" :key="output.path" class="frm-result-row">
        <span class="frm-result-icon">
          <AppIcon :name="output.kind === 'video' ? 'video' : 'image'" />
        </span>
        <span class="frm-result-name" :title="output.name">{{ output.name }}</span>
        <t-button size="small" variant="text" @click="emit('reveal', output.path)">
          在访达中显示
        </t-button>
      </div>
    </div>

    <p v-for="(note, index) in result.notes" :key="`note-${index}`" class="frm-result-note">
      <AppIcon name="info-circle" />
      <span>{{ note }}</span>
    </p>

    <div v-if="result.errors.length > 0" class="frm-result-failed">
      <strong>没成功的文件</strong>
      <div v-for="(item, index) in visibleErrors" :key="`error-${index}`" class="frm-result-error">
        <span class="frm-result-error-name" :title="item.name">{{ item.name || '文件' }}</span>
        <span class="frm-result-error-msg">{{ item.message }}</span>
      </div>
      <span v-if="remaining > 0" class="frm-result-more">还有 {{ remaining }} 个没成功。</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import { frameResultTitle, type FrameResult } from '../../../../src-dashou/contracts/frame'

const props = defineProps<{ result: FrameResult }>()
const emit = defineEmits<{ reveal: [path: string] }>()

const visibleErrors = computed(() => props.result.errors.slice(0, 3))
const remaining = computed(() => Math.max(0, props.result.errors.length - 3))
const title = computed(() => frameResultTitle(props.result))
const summary = computed(() => {
  const done = props.result.outputs.length
  const failed = props.result.errors.length
  if (done === 0 && failed === 0) return '这次没有可处理的文件。'
  if (failed > 0) return `完成 ${done} 个，${failed} 个没成功。`
  return `完成 ${done} 个，可以点“在访达中显示”查看。`
})
</script>
