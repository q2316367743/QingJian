<template>
  <section class="mode-picker" aria-label="输出内容">
    <div class="section-head">
      <h3>保留什么</h3>
      <span>选择要导出的内容，开始后按队列逐个处理。</span>
    </div>
    <div class="mode-cards" role="radiogroup" aria-label="人声分离输出">
      <button
        v-for="option in OPTIONS"
        :key="option.id"
        type="button"
        role="radio"
        :aria-checked="work.mode === option.id"
        :class="['mode-card', { active: work.mode === option.id }]"
        @click="work.setMode(option.id)"
      >
        <span class="mode-top">
          <span class="mode-icon"><t-icon :name="option.icon" /></span>
          <span class="mode-check"><t-icon v-if="work.mode === option.id" name="check" /></span>
        </span>
        <strong class="mode-name">{{ option.label }}</strong>
        <span class="mode-desc">{{ option.desc }}</span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useWorkStore } from '../../../stores/work'
import type { SeparateMode } from '../../../../src-dashou/types'

interface ModeOption {
  id: SeparateMode
  label: string
  desc: string
  icon: string
}

const OPTIONS: ModeOption[] = [
  { id: 'vocals', label: '只保留人声', desc: '去掉环境音，留下说话与演唱', icon: 'microphone' },
  { id: 'accompaniment', label: '只保留环境音', desc: '去掉人声，留下配乐与现场声', icon: 'sound' },
  { id: 'both', label: '两份都导出', desc: '人声和环境音各保存一份', icon: 'layers' }
]

const work = useWorkStore()
</script>

<style scoped>
.mode-picker {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.section-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.section-head span {
  font-size: 11px;
  color: var(--fj-text-faint);
  text-align: right;
}

.mode-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.mode-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px;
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

.mode-card:hover {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
}

.mode-card.active {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
  box-shadow: var(--fj-shadow-hover);
}

.mode-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 2px;
}

.mode-icon {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-size: 15px;
}

.mode-card.active .mode-icon {
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.mode-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.mode-card.active .mode-name {
  color: var(--fj-accent);
}

.mode-desc {
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-faint);
}

.mode-check {
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--fj-separator);
  color: transparent;
  font-size: 10px;
}

.mode-card.active .mode-check {
  border-color: var(--fj-accent-solid);
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}
</style>
