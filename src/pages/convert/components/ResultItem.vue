<template>
  <div :class="['job-item', 'fj-card-flat', job.status]">
    <div class="job-main">
      <div class="job-top">
        <span class="job-name" :title="job.name">{{ job.name }}</span>
        <span class="job-meta">
          <t-tag size="small" variant="light">{{ convertActionLabel(job.action) }}</t-tag>
          <span class="job-status">{{ statusText }}</span>
        </span>
      </div>
      <t-progress
        :percentage="convertJobProgressOf(job)"
        :label="false"
        theme="line"
        size="small"
        :status="barStatus"
      />
      <p
        v-if="job.message && (job.status === 'done' || job.status === 'failed')"
        :class="[job.status === 'failed' ? 'job-error' : 'job-note']"
      >
        {{ job.message }}
      </p>
      <div v-if="job.outputs.length > 0" class="job-outputs">
        <button
          v-for="path in job.outputs"
          :key="path"
          type="button"
          class="output-chip"
          :title="fileNameOf(path)"
          @click="reveal(path)"
        >
          <t-icon name="folder-open" />
          <span>{{ fileNameOf(path) }}</span>
        </button>
      </div>
    </div>
    <t-button v-if="isActive(job.status)" variant="text" size="small" @click="cancel">
      取消
    </t-button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import {
  convertActionLabel,
  convertJobProgressOf,
  convertStatusLabel,
  fileNameOf
} from '../../../lib/format'
import type { ConvertJob, ConvertStatus } from '../../../../src-dashou/contracts/convert'

const props = defineProps<{ job: ConvertJob }>()
const app = useAppStore()

const statusText = computed(() => {
  if (isActive(props.job.status)) {
    return `${convertStatusLabel(props.job.status)} · ${convertJobProgressOf(props.job)}%`
  }
  return convertStatusLabel(props.job.status)
})

const barStatus = computed<'success' | 'error' | 'active' | undefined>(() => {
  if (props.job.status === 'done') return 'success'
  if (props.job.status === 'failed') return 'error'
  if (isActive(props.job.status)) return 'active'
  return undefined
})

function isActive(status: ConvertStatus): boolean {
  return status === 'pending' || status === 'running'
}

function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

async function cancel(): Promise<void> {
  try {
    await app.convertCancelJob(props.job.id)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function reveal(path: string): Promise<void> {
  try {
    await app.convertRevealPath(path)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.job-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
}

.job-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.job-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.job-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.job-meta {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}

.job-status {
  font-size: 11px;
  color: var(--fj-text-muted);
  white-space: nowrap;
}

.job-item.failed .job-status {
  color: var(--fj-danger);
}

.job-item.done .job-status {
  color: var(--fj-success);
}

.job-error {
  margin: 0;
  font-size: 11px;
  color: var(--fj-danger);
}

.job-note {
  margin: 0;
  font-size: 11px;
  color: var(--fj-text-muted);
}

.job-outputs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 84px;
  overflow-y: auto;
}

.output-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--fj-line);
  border-radius: 999px;
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

.output-chip span {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.output-chip:hover {
  border-color: var(--fj-accent);
  color: var(--fj-accent);
  background: var(--fj-accent-soft);
}
</style>
