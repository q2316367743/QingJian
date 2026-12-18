<template>
  <section class="og-batches" aria-label="批次">
    <div class="og-section-head">
      <h3>{{ heading }}</h3>
      <span>{{ batches.length }} 批 · 新的在前</span>
    </div>
    <div class="batch-list">
      <button
        v-for="batch in batches"
        :key="batch.id"
        type="button"
        class="batch-card fj-card"
        :disabled="disabled"
        :class="{ active: activeId === batch.id }"
        @click="$emit('select', batch.id)"
      >
        <span class="batch-top">
          <strong>{{ batch.defaultFolder }}</strong>
          <span class="batch-total">{{ batch.total }} 个素材</span>
        </span>
        <span class="batch-counts">
          <t-tag v-for="item in batch.counts" :key="item.kind" size="small" variant="light">
            {{ item.label }} {{ item.count }}
          </t-tag>
        </span>
        <span class="batch-go">
          <span>看看这一批怎么整理</span>
          <t-icon name="chevron-right" />
        </span>
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { OrganizeBatchInfo } from '../../../../src-dashou/contracts/organize'

withDefaults(
  defineProps<{
    batches: OrganizeBatchInfo[]
    heading?: string
    activeId?: string | null
    disabled?: boolean
  }>(),
  { heading: '找到这些批次', activeId: null, disabled: false }
)

defineEmits<{ (event: 'select', batchId: string): void }>()
</script>

<style scoped>
.og-batches {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.batch-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.batch-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 7px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--fj-line);
  background: var(--fj-surface);
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  box-shadow: none;
  transition:
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    background var(--fj-dur-fast) var(--fj-ease-out),
    box-shadow var(--fj-dur-fast) var(--fj-ease-out);
}

.batch-card:hover:not(:disabled) {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
  box-shadow: var(--fj-shadow-hover);
}

.batch-card:disabled {
  cursor: default;
  opacity: 0.7;
}

.batch-card.active {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
}

.batch-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.batch-top strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.batch-total {
  font-size: 11px;
  color: var(--fj-text-faint);
}

.batch-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.batch-go {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-accent);
}

.batch-go .t-icon {
  font-size: 13px;
}
</style>
