<template>
  <div class="app-shell">
    <div class="env-glow" aria-hidden="true" />
    <div class="app-stage">
      <div v-if="app.bootError" class="boot-state">
        <div class="empty-state">
          <t-icon name="info-circle" />
          <strong>轻剪没有启动成功</strong>
          <p>{{ app.bootError }}</p>
          <t-button theme="primary" @click="retry">重试</t-button>
        </div>
      </div>
      <div v-else-if="!app.ready" class="boot-state">
        <t-loading size="large" />
        <span class="boot-text">正在准备轻剪</span>
      </div>
      <RouterView v-else />
    </div>
  </div>
</template>

<script setup lang="ts">
import { useAppStore } from './stores/app'

const app = useAppStore()

async function retry(): Promise<void> {
  app.bootError = ''
  try {
    await app.subscribe()
  } catch {
    // 事件订阅失败不阻塞状态重试
  }
  await app.bootstrap()
}
</script>

<style scoped>
.app-shell {
  position: relative;
  height: 100vh;
  background: var(--env-base);
  overflow: hidden;
}

.app-stage {
  position: relative;
  z-index: 1;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.boot-state {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-secondary);
}

.boot-text {
  font-size: 12px;
  color: var(--text-tertiary);
}

.boot-state .empty-state {
  min-height: 0;
}

.boot-state .t-button {
  margin-top: 8px;
}
</style>
