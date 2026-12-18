<template>
  <div v-if="kinds.length > 1" class="kind-tabs" role="tablist" aria-label="文件类型">
    <button
      v-for="kind in kinds"
      :key="kind"
      type="button"
      role="tab"
      :aria-selected="conv.activeKind === kind"
      :aria-label="`${labelOf(kind)} ${conv.groups[kind].length}${unitOf(kind)}`"
      :class="['kind-tab', { active: conv.activeKind === kind }]"
      @click="conv.setActiveKind(kind)"
    >
      <t-icon :name="ICONS[kind]" />
      <span>{{ labelOf(kind) }}</span>
      <span class="kind-count numeric">{{ conv.groups[kind].length }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useConvertStore } from '../../../stores/convert'
import {
  CONVERT_KIND_LABELS,
  type ConvertKind
} from '../../../../src-dashou/contracts/convert'

const KIND_ORDER: ConvertKind[] = ['video', 'audio', 'image', 'pdf']
const ICONS: Record<ConvertKind, string> = {
  video: 'video',
  audio: 'audio',
  image: 'image',
  pdf: 'file-pdf'
}

const conv = useConvertStore()
const kinds = computed(() => KIND_ORDER.filter((kind) => conv.groups[kind].length > 0))

function labelOf(kind: ConvertKind): string {
  return CONVERT_KIND_LABELS[kind].label
}

function unitOf(kind: ConvertKind): string {
  return CONVERT_KIND_LABELS[kind].unit
}
</script>

<style scoped>
.kind-tabs {
  display: flex;
  gap: 6px;
}

.kind-tab {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--fj-line);
  border-radius: 999px;
  background: var(--fj-surface);
  color: var(--fj-text-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    color var(--fj-dur-fast) var(--fj-ease-out);
}

.kind-tab:hover {
  border-color: var(--fj-accent-border);
  color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
}

.kind-tab.active {
  border-color: var(--fj-accent-solid);
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.kind-count {
  font-size: 10px;
  font-weight: 500;
  opacity: 0.85;
}
</style>
