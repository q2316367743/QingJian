<template>
  <div class="page home-page">
    <WindowHeader :show-progress="true" :progress="app.overallProgress / 100" :busy="app.hasRunning">
      <template #right>
        <button type="button" class="model-pill" @click="router.push('/settings')">
          <span :class="['model-dot', { ready: app.model.ready, downloading: app.model.downloading }]" />
          <span>{{ modelText }}</span>
        </button>
        <t-button variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="home-content">
        <ModuleGrid active="sound" @select="onSelectModule" />
        <p class="module-tip">当前开放「密音 · 人声分离」，其余工具正在陆续准备中。</p>

        <VideoPicker />

        <div class="home-actions">
          <t-button theme="primary" size="large" :disabled="work.count === 0" @click="goSound">
            <template #icon><t-icon name="microphone" /></template>
            下一步 · 人声分离
          </t-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleGrid from './components/ModuleGrid.vue'
import VideoPicker from './components/VideoPicker.vue'
import { useAppStore } from '../../stores/app'
import { useWorkStore } from '../../stores/work'

const router = useRouter()
const app = useAppStore()
const work = useWorkStore()

const modelText = computed(() => {
  if (app.model.downloading) return `模型下载 ${Math.round(app.model.progress * 100)}%`
  if (app.model.ready) return '模型已就绪'
  return '模型未下载'
})

function onSelectModule(id: string): void {
  if (id !== 'sound') {
    MessagePlugin.info('这个功能还在准备中。')
    return
  }
  if (work.count === 0) {
    MessagePlugin.info('先在下面添加要处理的视频。')
    return
  }
  void router.push('/sound')
}

function goSound(): void {
  if (work.count === 0) return
  void router.push('/sound')
}
</script>

<style scoped>
.home-content {
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.module-tip {
  margin: -4px 0 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.home-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: 2px;
}

.model-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--hairline);
  border-radius: 999px;
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.model-pill:hover {
  background: var(--glass-bg-hover);
  color: var(--text-primary);
}

.model-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-tertiary);
}

.model-dot.ready {
  background: var(--td-success-color);
}

.model-dot.downloading {
  background: var(--td-warning-color);
}
</style>
