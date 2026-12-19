<template>
  <section class="fj-card motion-result" aria-label="出片结果">
    <div class="motion-result-head">
      <div class="motion-result-title">
        <strong>{{ title }}</strong>
        <span>{{ summary }}</span>
      </div>
      <t-button
        v-if="result.folder !== ''"
        size="small"
        variant="outline"
        @click="emit('open', result.folder)"
      >
        打开文件夹
      </t-button>
    </div>

    <div v-if="result.outputs.length > 0" class="motion-result-list">
      <div v-for="output in result.outputs" :key="output.path" class="motion-result-row">
        <span class="motion-result-icon">
          <AppIcon name="video" />
        </span>
        <span class="motion-result-name" :title="output.name">{{ output.name }}</span>
        <t-button size="small" variant="text" @click="emit('open', output.path)">
          打开
        </t-button>
        <t-button size="small" variant="text" @click="emit('reveal', output.path)">
          在访达中显示
        </t-button>
      </div>
    </div>

    <p v-if="result.canceled" class="motion-result-note">
      <AppIcon name="info-circle" />
      <span>{{ canceledText }}</span>
    </p>

    <div v-if="result.errors.length > 0" class="motion-result-failed">
      <strong>没成功的文件</strong>
      <div v-for="(item, index) in visibleErrors" :key="`error-${index}`" class="motion-result-error">
        <span class="motion-result-error-name" :title="item.name">{{ item.name || '文件' }}</span>
        <span class="motion-result-error-msg">{{ item.message }}</span>
      </div>
      <span v-if="remaining > 0" class="motion-result-more">还有 {{ remaining }} 个没成功。</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import type { MotionResult } from '../../../../src-dashou/contracts/motion'
import { plainText } from '../lib'

const props = defineProps<{
  result: MotionResult
  message: string
}>()

const emit = defineEmits<{
  (event: 'reveal', path: string): void
  (event: 'open', path: string): void
}>()

const visibleErrors = computed(() => props.result.errors.slice(0, 3))
const remaining = computed(() => Math.max(0, props.result.errors.length - 3))

const title = computed(() => {
  const done = props.result.outputs.length
  if (props.result.single && done === 1) {
    const name = props.result.outputs[0]?.name ?? ''
    return props.result.canceled ? `已停止：${name}` : name
  }
  if (done > 0) return `已出片 ${done} 条`
  if (props.result.canceled) return '已停止'
  return '这次没有生成成品'
})

const summary = computed(() => {
  const done = props.result.outputs.length
  const failed = props.result.errors.length
  if (props.result.canceled) {
    return done > 0 ? `先出了 ${done} 条，可以打开或在访达中查看。` : '这次没有生成成品。'
  }
  if (done === 0 && failed > 0) return '没有生成成品，可以看下面的原因。'
  if (failed > 0) return `完成 ${done} 条，${failed} 条没成功。`
  if (done > 0) return '运镜成片已完成，可以打开或点“在访达中显示”。'
  return plainText(props.message, '没有生成成品。')
})

const canceledText = computed(() => {
  if (props.result.outputs.length > 0) return '已经停下，先出的成片保留在上面。'
  return plainText(props.message, '已经停下，这次没有生成成品。')
})
</script>
