<template>
  <section class="og-result fj-card" aria-label="整理结果">
    <div class="result-head">
      <span :class="['result-icon', { done: !result.canceled }]">
        <t-icon :name="result.canceled ? 'info-circle' : 'check'" />
      </span>
      <div class="result-title">
        <strong>{{ title }}</strong>
        <span>{{ subline }}</span>
      </div>
    </div>

    <div v-if="result.folderPath !== '' || result.trashPath !== ''" class="result-actions">
      <t-button
        v-if="result.folderPath !== ''"
        theme="primary"
        size="small"
        @click="reveal(result.folderPath)"
      >
        <template #icon><t-icon name="folder-open" /></template>
        在访达中显示整理文件夹
      </t-button>
      <t-button
        v-if="trashCount > 0 && result.trashPath !== ''"
        variant="outline"
        size="small"
        @click="reveal(result.trashPath)"
      >
        查看待删（{{ trashCount }}）
      </t-button>
    </div>

    <div v-if="result.failed.length > 0" class="result-failed">
      <strong>这些文件没能移动（{{ result.failed.length }}）</strong>
      <div v-for="item in result.failed" :key="item.name" class="failed-row">
        <span class="failed-name" :title="item.name">{{ item.name }}</span>
        <span class="failed-msg">{{ item.message }}</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { OrganizeResult } from '../../../../src-dashou/contracts/organize'
import { formatBytes } from '../../../lib/format'

const props = defineProps<{ result: OrganizeResult }>()
const emit = defineEmits<{ (event: 'reveal', path: string): void }>()

const trashCount = computed(() => props.result.moved.filter((item) => item.trash).length)
const movedCount = computed(() => props.result.moved.length - trashCount.value)

const title = computed(() => {
  if (props.result.canceled) return '已取消整理'
  if (movedCount.value === 0 && props.result.failed.length > 0) return '没有文件移动成功'
  if (movedCount.value === 0 && trashCount.value > 0) return '已整理好重复文件'
  return `已整理 ${movedCount.value} 个文件`
})

const subline = computed(() => {
  const parts: string[] = []
  if (movedCount.value > 0 && props.result.folderPath !== '' && props.result.folderName !== '') {
    parts.push(`保存在「整理」里的「${props.result.folderName}」`)
  }
  if (trashCount.value > 0 && props.result.trashPath !== '') {
    const size = formatBytes(props.result.trashBytes)
    parts.push(
      movedCount.value > 0
        ? `另有 ${trashCount.value} 个重复文件（${size}）放进了待删`
        : `${trashCount.value} 个重复文件（${size}）放进了「待删」`
    )
  }
  if (parts.length > 0) return parts.join('，')
  if (props.result.canceled) return '文件都还在原处。'
  if (props.result.failed.length > 0) return '文件都还在原处，请看下面的原因。'
  return '没有可显示的整理文件夹。'
})

function reveal(path: string): void {
  if (path !== '') emit('reveal', path)
}
</script>

<style scoped>
.og-result {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
}

.result-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.result-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-size: 16px;
}

.result-icon.done {
  background: var(--fj-accent-soft-hover);
  color: var(--fj-accent);
}

.result-title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.result-title strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.result-title span {
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.result-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.result-failed {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-top: 8px;
  border-top: 1px solid var(--fj-line);
}

.result-failed > strong {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.failed-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  border-radius: var(--fj-radius-sm);
  background: var(--fj-fill);
}

.failed-name {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.failed-msg {
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-danger);
}
</style>
