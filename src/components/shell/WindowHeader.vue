<template>
  <header class="window-header drag-region">
    <div class="header-left no-drag">
      <t-button v-if="back" class="back-btn" variant="text" shape="circle" title="返回" @click="$emit('back')">
        <template #icon><t-icon name="chevron-left" /></template>
      </t-button>
      <slot name="left">
        <template v-if="back">
          <span v-if="title" class="page-title">{{ title }}</span>
        </template>
        <template v-else>
          <div class="brand" aria-label="轻剪">
            <span class="brand-word">轻</span>
            <span class="brand-line" aria-hidden="true" />
            <span class="brand-word">剪</span>
          </div>
          <span v-if="title" class="page-title">{{ title }}</span>
        </template>
      </slot>
    </div>

    <div class="header-center no-drag">
      <slot name="center">
        <div v-if="showProgress" class="progress-box">
          <span class="progress-percent numeric">{{ percent }}%</span>
          <t-progress
            class="progress-line"
            :percentage="percent"
            :label="false"
            theme="line"
            size="small"
            :status="busy ? 'active' : undefined"
          />
        </div>
      </slot>
    </div>

    <div class="header-right no-drag">
      <slot name="right" />
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { percentOf } from '../../lib/format'

const props = withDefaults(
  defineProps<{
    title?: string
    back?: boolean
    showProgress?: boolean
    progress?: number
    busy?: boolean
  }>(),
  { title: '', back: false, showProgress: false, progress: 0, busy: false }
)

defineEmits<{ (event: 'back'): void }>()

const percent = computed(() => percentOf(props.progress))
</script>

<style scoped>
.window-header {
  height: 64px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 18px 0 86px;
  border-bottom: 1px solid var(--hairline);
  background: var(--chrome-bg);
  backdrop-filter: blur(24px) saturate(160%);
  -webkit-backdrop-filter: blur(24px) saturate(160%);
  position: relative;
  z-index: 5;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 32px;
  user-select: none;
}

.brand-word {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: 2px;
  color: var(--text-primary);
}

.brand-line {
  width: 2px;
  height: 17px;
  border-radius: 1px;
  background: var(--td-brand-color);
  transform: rotate(8deg);
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}

.header-center {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: center;
}

.progress-box {
  width: min(360px, 100%);
  display: flex;
  align-items: center;
  gap: 12px;
}

.progress-percent {
  min-width: 42px;
  text-align: right;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary);
}

.progress-line {
  flex: 1;
  min-width: 80px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.back-btn {
  margin-left: -6px;
}
</style>
