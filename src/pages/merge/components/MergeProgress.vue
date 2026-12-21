<template>
  <div v-if="activeJob" class="fj-card-flat mg-banner">
    <div class="mg-banner-text">
      <strong>正在合并视频</strong>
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
  <div v-else-if="lastState === 'canceled'" class="fj-card-flat mg-banner">
    <div class="mg-banner-text">
      <strong>已停止合并</strong>
      <span>这次生成的文件已经清理，可以调整后再试。</span>
    </div>
  </div>
  <div v-else-if="lastState === 'failed'" class="fj-card-flat mg-banner error">
    <div class="mg-banner-text">
      <strong>合并没有成功</strong>
      <span>{{ lastMessage || '请稍后再试。' }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { percentOf } from '../../../lib/format'
import { useMergeStore } from '../../../stores/merge'

const store = useMergeStore()

const activeJob = computed(() => store.activeJob)

const lastJob = computed(() => {
  const jobs = store.jobs
  for (let index = jobs.length - 1; index >= 0; index -= 1) {
    const job = jobs[index]
    if (job !== undefined && job.status !== 'running' && job.status !== 'pending') return job
  }
  return null
})

const lastState = computed(() => {
  if (store.result !== null) return ''
  const job = lastJob.value
  if (job === null) return ''
  return job.status === 'canceled' || job.status === 'failed' ? job.status : ''
})

const lastMessage = computed(() => lastJob.value?.message ?? '')
</script>
