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
        <span class="mode-icon"><t-icon :name="option.icon" /></span>
        <span class="mode-text">
          <strong>{{ option.label }}</strong>
          <span>{{ option.desc }}</span>
        </span>
        <span class="mode-check"><t-icon v-if="work.mode === option.id" name="check" /></span>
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
  gap: 10px;
}

.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.section-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.section-head span {
  font-size: 12px;
  color: var(--text-tertiary);
}

.mode-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.mode-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
  color: var(--text-primary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.mode-card:hover {
  background: var(--glass-bg-hover);
  border-color: var(--hairline-strong);
}

.mode-card.active {
  border-color: var(--td-brand-color);
  background: var(--glass-bg-strong);
  box-shadow: 0 4px 16px var(--td-brand-color-light);
}

.mode-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-size: 17px;
}

.mode-card.active .mode-icon {
  background: var(--td-brand-color);
  color: var(--on-brand);
}

.mode-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.mode-text strong {
  font-size: 13px;
  font-weight: 600;
}

.mode-text span {
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.mode-check {
  flex: none;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--hairline-strong);
  color: transparent;
  font-size: 11px;
}

.mode-card.active .mode-check {
  border-color: var(--td-brand-color);
  background: var(--td-brand-color);
  color: var(--on-brand);
}
</style>
