<template>
  <section class="home-tasks" aria-label="任务">
    <div class="group-head">
      <span class="group-name">任务</span>
      <span class="group-line" aria-hidden="true" />
      <span v-if="summary" class="group-meta">{{ summary }}</span>
    </div>

    <p v-if="tasks.length === 0" class="task-empty">还没有任务，开始某个功能后会显示在这里。</p>

    <div v-else class="task-list">
      <button
        v-for="task in tasks"
        :key="task.key"
        type="button"
        :class="['task-item', task.status, { active: isActive(task) }]"
        :title="`${task.title} · 前往${moduleOf(task).name}`"
        @click="$emit('open', task.moduleId)"
      >
        <span class="task-icon" aria-hidden="true">
          <t-icon :name="moduleOf(task).icon" />
        </span>
        <span class="task-main">
          <span class="task-top">
            <span class="task-title">{{ task.title }}</span>
            <span :class="['task-state', task.status]">{{ stateText(task) }}</span>
          </span>
          <span class="task-detail" :title="detailOf(task)">{{ detailOf(task) }}</span>
          <t-progress
            v-if="task.status === 'running'"
            class="task-progress"
            :percentage="barPercent(task)"
            :label="false"
            theme="line"
            size="small"
            status="active"
          />
        </span>
        <t-icon class="task-arrow" name="chevron-right" aria-hidden="true" />
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { HOME_MODULES, type HomeModuleId } from '../lib/modules'
import type { HomeTask } from '../lib/tasks'

const props = defineProps<{ tasks: HomeTask[] }>()
defineEmits<{ (event: 'open', id: HomeModuleId): void }>()

const activeCount = computed(
  () => props.tasks.filter((task) => task.status === 'running' || task.status === 'pending').length
)
const finishedCount = computed(() => props.tasks.length - activeCount.value)
const summary = computed(() => {
  const parts: string[] = []
  if (activeCount.value > 0) parts.push(`进行中 ${activeCount.value}`)
  if (finishedCount.value > 0) parts.push(`已结束 ${finishedCount.value}`)
  return parts.join(' · ')
})

function moduleOf(task: HomeTask) {
  return HOME_MODULES[task.moduleId]
}

function isActive(task: HomeTask): boolean {
  return task.status === 'running' || task.status === 'pending'
}

function barPercent(task: HomeTask): number {
  return task.progress ?? 0
}

function stateText(task: HomeTask): string {
  if (task.status === 'pending') return '等待处理'
  if (task.status === 'running') {
    return task.progress === null ? '进行中' : `进行中 ${task.progress}%`
  }
  if (task.status === 'done') return '已完成'
  if (task.status === 'failed') return '处理失败'
  return '已取消'
}

function detailOf(task: HomeTask): string {
  const parts = [moduleOf(task).name]
  if (task.stage !== '') parts.push(task.stage)
  if (task.message !== '') parts.push(task.message)
  return parts.join(' · ')
}
</script>

<style scoped>
.home-tasks {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 2px;
}

.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 2px;
}

.group-name {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--fj-text-muted);
  white-space: nowrap;
}

.group-line {
  flex: 1;
  height: 1px;
  background: var(--fj-line);
}

.group-meta {
  font-size: 11px;
  color: var(--fj-text-faint);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.task-empty {
  margin: 0;
  padding: 11px 12px;
  border: 1px dashed var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
  color: var(--fj-text-faint);
  font-size: 11px;
  text-align: center;
}

.task-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.task-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out);
}

.task-item:hover {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
}

.task-item.active {
  border-color: var(--fj-accent-border);
}

.task-icon {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-accent-soft);
  color: var(--fj-accent);
  font-size: 16px;
}

.task-item.running .task-icon {
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.task-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.task-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.task-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.task-state {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.task-state.running {
  background: var(--fj-accent-tint);
  color: var(--fj-accent);
}

.task-state.done {
  background: var(--fj-success-soft);
  color: var(--fj-success);
}

.task-state.failed {
  background: var(--fj-danger-soft);
  color: var(--fj-danger);
}

.task-state.canceled {
  color: var(--fj-text-faint);
}

.task-detail {
  font-size: 11px;
  line-height: 1.4;
  color: var(--fj-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.task-item.failed .task-detail {
  color: var(--fj-danger);
}

.task-progress {
  margin-top: 3px;
}

.task-arrow {
  flex: none;
  font-size: 14px;
  color: var(--fj-text-faint);
}

.task-item:hover .task-arrow {
  color: var(--fj-accent);
}
</style>
