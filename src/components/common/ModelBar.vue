<template>
  <section class="model-bar fj-card-flat" :class="{ ready: state.ready }" :aria-label="modelName">
    <div class="model-info">
      <span class="model-icon"><t-icon name="cloud" /></span>
      <div class="model-text">
        <strong>{{ title }}</strong>
        <span>{{ detail }}</span>
        <t-progress
          v-if="state.downloading"
          class="model-progress"
          :percentage="percentOf(state.progress)"
          :label="false"
          theme="line"
          size="small"
          status="active"
        />
      </div>
    </div>
    <div class="model-actions">
      <t-button v-if="state.downloading" variant="outline" size="small" @click="cancel">取消下载</t-button>
      <t-button v-else-if="!state.ready" theme="primary" size="small" @click="download">
        {{ actionLabel }}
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
import type { ModelPackId } from '../../../src-dashou/types'

const props = withDefaults(defineProps<{ pack?: ModelPackId }>(), { pack: 'separate' })
const app = useAppStore()

const state = computed(() => app.models[props.pack])
const modelName = computed(() => {
  if (props.pack === 'denoise') return '降噪模型'
  if (props.pack === 'vad') return '识别组件'
  if (props.pack === 'asr') return '去口误组件'
  return '人声分离模型'
})
const sizeHint = computed(() => {
  if (props.pack === 'denoise') return '约 10 MB'
  if (props.pack === 'vad') return '约 630 KB'
  if (props.pack === 'asr') return '约 310 MB'
  return '约 64 MB'
})
const actionLabel = computed(() => {
  if (props.pack === 'vad') return state.value.error ? '重新准备' : '准备识别组件'
  if (props.pack === 'asr') return state.value.error ? '重新准备' : '准备去口误组件'
  return state.value.error ? '重新下载' : '下载模型'
})

const title = computed(() => {
  if (state.value.ready) return modelName.value
  if (state.value.downloading) return `正在下载${modelName.value}`
  return `需要下载${modelName.value}`
})

const detail = computed(() => {
  if (state.value.downloading) {
    const percent = percentOf(state.value.progress)
    return `${percent}% · ${formatBytes(state.value.received)} / ${formatBytes(state.value.total)}`
  }
  if (state.value.ready) return '模型已保存在本机，随时可以开始处理。'
  if (state.value.error) return state.value.error
  if (props.pack === 'vad') return `首次使用需要准备${sizeHint.value}的识别组件，之后无需再次下载。`
  if (props.pack === 'asr') return `首次使用需要准备${sizeHint.value}的去口误组件，之后无需再次下载。`
  return `首次使用需要下载${sizeHint.value}的模型文件，之后无需再次下载。`
})

async function download(): Promise<void> {
  try {
    const next = await app.downloadModel(props.pack)
    if (next.notice) MessagePlugin.info(next.notice)
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

async function cancel(): Promise<void> {
  try {
    await app.cancelDownloadModel(props.pack)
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
  gap: 10px;
  padding: 10px 12px;
}

.model-info {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.model-icon {
  width: 30px;
  height: 30px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-size: 16px;
}

.model-bar.ready .model-icon {
  background: var(--fj-accent-soft-hover);
  color: var(--fj-accent);
}

.model-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.model-text strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.model-text > span {
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.model-progress {
  margin-top: 4px;
}

.model-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}
</style>
