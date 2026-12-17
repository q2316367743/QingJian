<template>
  <section class="model-bar" :class="{ ready: app.model.ready }" aria-label="人声分离模型">
    <div class="model-info">
      <span class="model-icon"><t-icon name="cloud" /></span>
      <div class="model-text">
        <strong>{{ title }}</strong>
        <span>{{ detail }}</span>
        <t-progress
          v-if="app.model.downloading"
          class="model-progress"
          :percentage="percentOf(app.model.progress)"
          :label="false"
          theme="line"
          size="small"
          status="active"
        />
      </div>
    </div>
    <div class="model-actions">
      <t-button v-if="app.model.downloading" variant="outline" size="small" @click="cancel">取消下载</t-button>
      <t-button v-else-if="!app.model.ready" theme="primary" size="small" @click="download">
        {{ app.model.error ? '重新下载' : '下载模型' }}
      </t-button>
      <t-tag v-else theme="success" variant="light" size="small">已就绪</t-tag>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../stores/app'
import { formatBytes, messageOf, percentOf } from '../../lib/format'

const app = useAppStore()

const title = computed(() => {
  if (app.model.ready) return '人声分离模型'
  if (app.model.downloading) return '正在下载人声分离模型'
  return '需要下载人声分离模型'
})

const detail = computed(() => {
  if (app.model.downloading) {
    const percent = percentOf(app.model.progress)
    return `${percent}% · ${formatBytes(app.model.received)} / ${formatBytes(app.model.total)}`
  }
  if (app.model.ready) return '模型已保存在本机，随时可以开始处理。'
  if (app.model.error) return app.model.error
  return '首次使用需要下载约 64 MB 的模型文件，之后无需再次下载。'
})

async function download(): Promise<void> {
  try {
    await app.downloadModel()
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

async function cancel(): Promise<void> {
  try {
    await app.cancelDownloadModel()
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}
</script>

<style scoped>
.model-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
}

.model-bar.ready {
  border-color: var(--hairline);
}

.model-info {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.model-icon {
  width: 34px;
  height: 34px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-size: 18px;
}

.model-bar.ready .model-icon {
  background: var(--td-brand-color-light);
  color: var(--td-brand-color);
}

.model-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.model-text strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.model-text > span {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.model-progress {
  margin-top: 6px;
}

.model-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
