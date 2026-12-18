<template>
  <section class="og-card-flat scan-card" aria-live="polite">
    <div v-if="org.scanning" class="scan-main">
      <div class="scan-top">
        <strong>正在查看文件夹…</strong>
        <t-button size="small" variant="text" @click="cancelScan">取消</t-button>
      </div>
      <t-progress :percentage="percent" :label="false" theme="line" size="small" status="active" />
      <span class="scan-sub">
        已查看 {{ org.state.scanDone }} / {{ org.state.scanTotal || '…' }} 个文件
      </span>
    </div>
    <div v-else class="scan-main">
      <strong>这次没有查看完成</strong>
      <p class="scan-sub">{{ org.state.scanError }}</p>
      <div class="og-actions">
        <t-button size="small" variant="outline" @click="rescan">重新查看</t-button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useOrganizeStore } from '../../../stores/organize'
import { safeMessage } from '../lib'

const org = useOrganizeStore()

const percent = computed(() => {
  if (org.state.scanTotal <= 0) return 0
  return Math.round(Math.min(1, org.state.scanDone / org.state.scanTotal) * 100)
})

async function cancelScan(): Promise<void> {
  try {
    await org.cancelScan()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function rescan(): Promise<void> {
  try {
    await org.scan()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.scan-card {
  gap: 6px;
}

.scan-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.scan-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.scan-top strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.scan-sub {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}
</style>
