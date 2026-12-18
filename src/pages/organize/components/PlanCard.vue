<template>
  <section class="og-plan fj-card" aria-label="整理方案">
    <div class="plan-head">
      <div class="plan-title">
        <h3>整理方案</h3>
        <t-tag v-if="plan.review === 'done'" size="small" theme="success" variant="light">已复核</t-tag>
      </div>
      <button v-if="canBack" type="button" class="og-link" @click="$emit('back')">换一批</button>
    </div>

    <label class="folder-field">
      <span class="field-label">放进哪个文件夹</span>
      <t-input
        :value="plan.folder"
        :disabled="busy || executing"
        placeholder="文件夹名"
        size="small"
        @change="onFolderChange"
      />
      <span class="field-hint">会放进「整理」文件夹里；留空会用「{{ plan.defaultFolder }}」。</span>
    </label>

    <div v-if="plan.notes.length > 0" class="plan-notes">
      <p v-for="(note, index) in plan.notes" :key="index">{{ note }}</p>
    </div>

    <div v-if="plan.counts.length > 0" class="plan-counts">
      <t-tag v-for="item in plan.counts" :key="item.kind" size="small" variant="light">
        {{ item.label }} {{ item.count }}
      </t-tag>
    </div>

    <p v-if="plan.reviewMessage !== ''" class="plan-message">{{ plan.reviewMessage }}</p>

    <div class="plan-actions">
      <t-button
        v-if="aiAvailable"
        variant="outline"
        :loading="plan.review === 'running'"
        :disabled="busy || executing || plan.review === 'running'"
        @click="$emit('review')"
      >
        <template #icon><t-icon name="star" /></template>
        {{ reviewLabel }}
      </t-button>
      <span v-else class="plan-no-ai">这次先按本地规则排好，也可以自己逐项改。</span>
      <t-button
        class="execute-btn"
        theme="primary"
        :loading="executing"
        :disabled="busy || executing || plan.review === 'running'"
        @click="$emit('execute')"
      >
        <template #icon><t-icon name="folder-move" /></template>
        确认整理
      </t-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { OrganizePlanView } from '../../../../src-dashou/contracts/organize'

const props = withDefaults(
  defineProps<{
    plan: OrganizePlanView
    aiAvailable: boolean
    busy?: boolean
    executing?: boolean
    canBack?: boolean
  }>(),
  { busy: false, executing: false, canBack: false }
)

const emit = defineEmits<{
  (event: 'folder', folder: string): void
  (event: 'review'): void
  (event: 'execute'): void
  (event: 'back'): void
}>()

const reviewLabel = computed(() => {
  if (props.plan.review === 'running') return '正在复核'
  if (props.plan.review === 'done') return '再复核一次'
  return '智能复核'
})

function onFolderChange(value: unknown): void {
  if (typeof value !== 'string') return
  if (value.trim() === props.plan.folder) return
  emit('folder', value)
}
</script>

<style scoped>
.og-plan {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 12px 14px 13px;
}

.plan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.plan-title {
  display: flex;
  align-items: center;
  gap: 7px;
}

.plan-title h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.folder-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-muted);
}

.field-hint {
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-faint);
}

.plan-notes {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: var(--fj-radius-md);
  background: var(--fj-accent-soft-surface);
}

.plan-notes p {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--fj-text-muted);
}

.plan-notes p::before {
  content: '·';
  margin-right: 4px;
  color: var(--fj-accent);
  font-weight: 700;
}

.plan-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.plan-message {
  margin: 0;
  padding: 7px 9px;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.plan-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.plan-no-ai {
  font-size: 10px;
  line-height: 1.4;
  color: var(--fj-text-faint);
}

.execute-btn {
  margin-left: auto;
}
</style>
