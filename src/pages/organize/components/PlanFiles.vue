<template>
  <section class="og-section" aria-label="会保留的文件">
    <div class="og-section-head">
      <h3>保留并起名（{{ kept.length }}）</h3>
      <span>可以改分类和标题</span>
    </div>
    <div class="og-card-flat files-card">
      <div v-for="entry in kept" :key="entry.path" class="file-row">
        <div class="file-info">
          <strong :title="entry.outputName">{{ entry.outputName }}</strong>
          <span :title="entry.name">原文件：{{ entry.name }} · {{ entryMeta(entry) }}</span>
        </div>
        <div class="file-controls">
          <t-select
            class="kind-select"
            size="small"
            :value="entry.kind"
            :options="KIND_OPTIONS"
            :disabled="disabled"
            @change="onKindChange(entry.path, $event)"
          />
          <t-input
            class="title-input"
            size="small"
            :value="entry.title"
            :disabled="disabled"
            placeholder="标题"
            @change="onTitleChange(entry, $event)"
          />
        </div>
      </div>
    </div>
  </section>

  <section v-if="duplicates.length > 0" class="og-section" aria-label="重复的文件">
    <div class="og-section-head">
      <h3>重复（{{ duplicates.length }}）</h3>
      <span>会放进「待删」，不会直接删掉</span>
    </div>
    <div class="og-card-flat">
      <div v-for="dup in duplicates" :key="dup.filePath" class="dup-row">
        <span class="dup-icon"><t-icon name="copy" /></span>
        <div class="dup-info">
          <strong :title="dup.fileName">{{ dup.fileName }}</strong>
          <span :title="dup.sameName">和「{{ dup.sameName }}」一样，这份会放进待删</span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type {
  OrganizePlanDup,
  OrganizePlanEntry,
  TidyKind
} from '../../../../src-dashou/contracts/organize'
import { KIND_OPTIONS, entryMeta, isTidyKind } from '../lib'

withDefaults(
  defineProps<{
    kept: OrganizePlanEntry[]
    duplicates: OrganizePlanDup[]
    disabled?: boolean
  }>(),
  { disabled: false }
)

const emit = defineEmits<{
  (event: 'kind', path: string, kind: TidyKind): void
  (event: 'title', path: string, title: string): void
}>()

function onKindChange(path: string, value: unknown): void {
  if (!isTidyKind(value)) return
  emit('kind', path, value)
}

function onTitleChange(entry: OrganizePlanEntry, value: unknown): void {
  if (typeof value !== 'string') return
  if (value.trim() === entry.title) return
  emit('title', entry.path, value)
}
</script>

<style scoped>
.files-card {
  gap: 0;
  padding: 0;
}

.file-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 11px;
  border-bottom: 1px solid var(--fj-line);
}

.file-row:last-child {
  border-bottom: 0;
}

.file-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.file-info strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-info span {
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.kind-select {
  width: 96px;
  flex: none;
}

.title-input {
  flex: 1;
  min-width: 0;
}

.dup-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.dup-icon {
  width: 22px;
  height: 22px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-sm);
  background: var(--fj-fill);
  color: var(--fj-text-faint);
  font-size: 12px;
}

.dup-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.dup-info strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dup-info span {
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
