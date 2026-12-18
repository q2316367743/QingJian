<template>
  <section v-if="hasContent" class="result-list" aria-label="处理结果">
    <div class="section-head">
      <h3>处理结果 <span class="count numeric">{{ app.convertJobs.length }}</span></h3>
      <button v-if="app.convertFinishedCount > 0" type="button" class="cv-link" @click="clearFinished">
        清空已完成
      </button>
    </div>

    <div v-if="showSummary" class="summary fj-card-flat">
      <span v-if="doneCount > 0">成功处理 <strong>{{ doneCount }}</strong> 个文件</span>
      <span v-if="failedCount > 0" class="fail-text">
        {{ doneCount > 0 ? '，' : '' }}有 <strong class="fail-strong">{{ failedCount }}</strong> 个没有成功
      </span>
    </div>

    <div v-if="conv.preErrors.length > 0" class="pre-errors fj-card-flat">
      <div class="pre-head">
        <span>有 {{ conv.preErrors.length }} 个文件没能开始处理</span>
        <button type="button" class="cv-link" @click="conv.resetPreErrors()">清除</button>
      </div>
      <div v-for="(item, index) in conv.preErrors" :key="`${item.name}-${index}`" class="pre-row">
        <span class="pre-name" :title="item.name">{{ item.name }}</span>
        <span class="pre-message">{{ item.message }}</span>
      </div>
    </div>

    <div v-if="app.convertJobs.length > 0" class="jobs">
      <ResultItem v-for="job in app.convertJobs" :key="job.id" :job="job" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import ResultItem from './ResultItem.vue'
import { useAppStore } from '../../../stores/app'
import { useConvertStore } from '../../../stores/convert'

const app = useAppStore()
const conv = useConvertStore()

const doneCount = computed(() => app.convertJobs.filter((job) => job.status === 'done').length)
const failedCount = computed(() => app.convertJobs.filter((job) => job.status === 'failed').length)
const showSummary = computed(() => doneCount.value > 0 || failedCount.value > 0)
const hasContent = computed(() => app.convertJobs.length > 0 || conv.preErrors.length > 0)

function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

async function clearFinished(): Promise<void> {
  try {
    await app.convertClearFinished()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.result-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.section-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.count {
  margin-left: 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--fj-text-faint);
}

.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  padding: 8px 12px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.summary strong {
  color: var(--fj-text-strong);
  font-weight: 600;
}

.summary .fail-strong {
  color: var(--fj-danger);
}

.pre-errors {
  padding: 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.pre-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-muted);
}

.pre-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 11px;
  line-height: 1.45;
}

.pre-name {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pre-message {
  flex: 1 1 50%;
  color: var(--fj-danger);
}

.jobs {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
