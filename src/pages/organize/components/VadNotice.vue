<template>
  <section class="og-vad fj-card-flat" role="status" aria-label="识别组件">
    <span class="vad-icon"><t-icon name="sound" /></span>
    <div class="vad-text">
      <strong>分成口播和成片需要先准备好识别组件</strong>
      <span>{{ detail }}</span>
    </div>
    <div class="vad-actions">
      <t-button v-if="state.downloading" size="small" variant="outline" @click="cancel">
        取消准备
      </t-button>
      <t-button v-else size="small" theme="primary" @click="prepare">
        {{ state.error ? '重新准备' : '准备识别组件' }}
      </t-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { formatBytes, messageOf, percentOf } from '../../../lib/format'

const app = useAppStore()
const state = computed(() => app.models.vad)

const detail = computed(() => {
  if (state.value.downloading) {
    const percent = percentOf(state.value.progress)
    return `${percent}% · ${formatBytes(state.value.received)} / ${formatBytes(state.value.total)}`
  }
  if (state.value.error) return state.value.error
  return '没有它时，口播和成片会先按文件名和画面判断；准备好后重新查看一次会更准。'
})

async function prepare(): Promise<void> {
  try {
    const next = await app.downloadModel('vad')
    if (next.notice) MessagePlugin.info(next.notice)
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

async function cancel(): Promise<void> {
  try {
    await app.cancelDownloadModel('vad')
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}
</script>

<style scoped>
.og-vad {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
}

.vad-icon {
  width: 28px;
  height: 28px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  color: var(--fj-warning);
  font-size: 15px;
}

.vad-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.vad-text strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.vad-text span {
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.vad-actions {
  flex: none;
}
</style>
