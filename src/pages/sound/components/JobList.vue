<template>
  <section v-if="app.jobs.length > 0" class="job-list" aria-label="处理队列">
    <div class="section-head">
      <h3>处理队列 <span class="count">{{ app.jobs.length }}</span></h3>
      <button v-if="app.finishedCount > 0" type="button" class="link-btn" @click="clearFinished">清空已完成</button>
    </div>

    <div class="jobs">
      <div v-for="job in app.jobs" :key="job.id" :class="['job-item', job.status]">
        <div class="job-main">
          <div class="job-top">
            <span class="job-name" :title="job.name">{{ job.name }}</span>
            <span class="job-meta">
              <t-tag size="small" variant="light">{{ modeLabel(job.mode) }}</t-tag>
              <span class="job-status">{{ statusText(job) }}</span>
            </span>
          </div>
          <t-progress
            :percentage="jobProgressOf(job)"
            :label="false"
            theme="line"
            size="small"
            :status="barStatus(job)"
          />
          <p v-if="job.status === 'failed' && job.message" class="job-error">{{ job.message }}</p>
          <div v-if="job.outputs.length > 0" class="job-outputs">
            <button
              v-for="path in job.outputs"
              :key="path"
              type="button"
              class="output-chip"
              :title="fileName(path)"
              @click="reveal(path)"
            >
              <t-icon name="folder-open" />
              <span>{{ outputLabel(path) }} · {{ fileName(path) }}</span>
            </button>
          </div>
        </div>
        <t-button v-if="isActive(job.status)" variant="text" size="small" @click="cancel(job.id)">取消</t-button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { jobProgressOf, messageOf, modeLabel, outputLabel, percentOf, statusLabel } from '../../../lib/format'
import type { JobItem, JobStatus } from '../../../../src-dashou/types'

const app = useAppStore()

function isActive(status: JobStatus): boolean {
  return status === 'pending' || status === 'decoding' || status === 'separating' || status === 'encoding'
}

function statusText(job: JobItem): string {
  if (isActive(job.status)) return `${statusLabel(job.status)} · ${percentOf(job.progress)}%`
  return statusLabel(job.status)
}

function barStatus(job: JobItem): 'success' | 'error' | 'active' | undefined {
  if (job.status === 'done') return 'success'
  if (job.status === 'failed') return 'error'
  if (isActive(job.status)) return 'active'
  return undefined
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

async function cancel(id: string): Promise<void> {
  try {
    await app.cancelJob(id)
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

async function reveal(path: string): Promise<void> {
  try {
    await app.revealPath(path)
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

async function clearFinished(): Promise<void> {
  try {
    await app.clearFinished()
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}
</script>

<style scoped>
.job-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.section-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.count {
  margin-left: 4px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-tertiary);
}

.link-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--td-brand-color);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.jobs {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.job-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
}

.job-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.job-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.job-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.job-meta {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}

.job-status {
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.job-item.failed .job-status {
  color: var(--danger-color);
}

.job-item.done .job-status {
  color: var(--td-success-color);
}

.job-error {
  margin: 0;
  font-size: 12px;
  color: var(--danger-color);
}

.job-outputs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.output-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--hairline);
  border-radius: 999px;
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}

.output-chip span {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.output-chip:hover {
  border-color: var(--td-brand-color);
  color: var(--td-brand-color);
  background: var(--td-brand-color-light);
}
</style>
