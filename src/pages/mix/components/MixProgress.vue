<template>
  <div v-if="activeJob" class="fj-card-flat mx-banner">
    <div class="mx-banner-text">
      <strong>{{ stageTitle }}</strong>
      <span>{{ activeJob.message || '请稍等…' }}</span>
    </div>
    <t-progress
      :percentage="percentOf(activeJob.progress)"
      :label="false"
      theme="line"
      size="small"
      status="active"
    />
  </div>
  <div v-else-if="canceledResult" class="fj-card-flat mx-banner">
    <div class="mx-banner-text">
      <strong>已停止混剪</strong>
      <span>这次生成的文件已经清理，可以调整后再试。</span>
    </div>
  </div>
  <div v-else-if="failedJob" class="fj-card-flat mx-banner error">
    <div class="mx-banner-text">
      <strong>混剪没有成功</strong>
      <span>{{ failedJob.message || '请稍后再试。' }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { percentOf } from '../../../lib/format'
import { useMixStore } from '../../../stores/mix'

const mix = useMixStore()

const activeJob = computed(() => mix.activeJob)
const canceledResult = computed(() => mix.result !== null && mix.result.canceled)

const failedJob = computed(() => {
  if (mix.result !== null) return null
  const jobs = mix.jobs
  for (let index = jobs.length - 1; index >= 0; index -= 1) {
    const job = jobs[index]
    if (job !== undefined && job.status === 'failed') return job
  }
  return null
})

const stageTitle = computed(() => {
  const job = activeJob.value
  if (job === null) return ''
  if (job.phase === 'analyze') return `正在分析镜头 ${percentOf(job.progress)}%`
  return '正在生成成片'
})
</script>
