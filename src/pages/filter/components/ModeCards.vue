<template>
  <section class="fl-modes" aria-label="过滤方式">
    <div class="fl-section-head">
      <h3>过滤方式</h3>
      <span>{{ headHint }}</span>
    </div>
    <div class="fl-mode-grid">
      <button
        v-for="option in FILTER_MODES"
        :key="option.id"
        type="button"
        class="fl-mode"
        :class="{ active: filter.mode === option.id, muted: !worthOf(option.id) }"
        :disabled="filter.busy || filter.selected === null"
        :title="option.tooltip"
        @click="filter.setMode(option.id)"
      >
        <span class="fl-mode-top">
          <strong>{{ option.label }}</strong>
          <span class="fl-mode-check"><t-icon name="check" /></span>
        </span>
        <span class="fl-mode-usage">{{ option.usage }}</span>
        <span class="fl-mode-main">{{ mainText(option.id) }}</span>
        <span class="fl-mode-sub">{{ subText(option.id) }}</span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { FILTER_MODES, type FilterMode } from '../../../../src-dashou/contracts/filter'
import { useFilterStore } from '../../../stores/filter'
import { formatDuration } from '../lib'

const filter = useFilterStore()

const headHint = computed(() => {
  const item = filter.selected
  if (item === null) return '添加文件后查看能剪掉多少'
  return `按「${item.name}」预估`
})

function worthOf(mode: FilterMode): boolean {
  const item = filter.selected
  if (item === null || !item.usable || item.noPauses) return false
  return item.estimates[mode].worth
}

function mainText(mode: FilterMode): string {
  const item = filter.selected
  if (item === null) return '添加文件后查看'
  if (!item.usable) return item.problem || '这个文件暂时剪不了'
  if (item.noPauses) return '分不出停顿'
  const estimate = item.estimates[mode]
  if (!estimate.worth) return '几乎没有停顿'
  return `剪后 ${formatDuration(estimate.seconds)}`
}

function subText(mode: FilterMode): string {
  const item = filter.selected
  if (item === null) return '会剪掉说话之间的空白'
  if (!item.usable) return '换一个文件试试'
  const estimate = item.estimates[mode]
  if (item.noPauses || !estimate.worth) {
    return `原长 ${formatDuration(item.duration)}，不用剪`
  }
  return `少了 ${formatDuration(estimate.removed)} · 剪掉 ${estimate.removedSegments} 处`
}
</script>

<style scoped>
.fl-modes {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fl-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.fl-section-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.fl-section-head span {
  font-size: 11px;
  color: var(--fj-text-faint);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-mode-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.fl-mode {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  min-height: 112px;
  padding: 10px 10px 9px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    box-shadow var(--fj-dur-fast) var(--fj-ease-out);
}

.fl-mode:hover:not(:disabled) {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
}

.fl-mode:disabled {
  cursor: default;
  opacity: 0.7;
}

.fl-mode.active {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
  box-shadow: var(--fj-shadow-hover);
  opacity: 1;
}

.fl-mode.muted:not(.active) {
  border-style: dashed;
  background: var(--fj-fill);
  opacity: 0.72;
}

.fl-mode-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.fl-mode-top strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.fl-mode.active .fl-mode-top strong {
  color: var(--fj-accent);
}

.fl-mode-check {
  width: 15px;
  height: 15px;
  flex: none;
  display: grid;
  place-items: center;
  border: 1px solid var(--fj-separator);
  border-radius: 50%;
  color: transparent;
  font-size: 9px;
}

.fl-mode.active .fl-mode-check {
  border-color: var(--fj-accent-solid);
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.fl-mode-usage {
  font-size: 10px;
  color: var(--fj-text-faint);
}

.fl-mode-main {
  margin-top: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  line-height: 1.35;
}

.fl-mode.muted .fl-mode-main {
  color: var(--fj-text-muted);
}

.fl-mode-sub {
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-muted);
}
</style>
