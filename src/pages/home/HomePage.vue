<template>
  <div class="page home-page">
    <WindowHeader :show-progress="true" :progress="app.overallProgress / 100" :busy="app.hasRunning">
      <template #right>
        <button type="button" class="model-pill" title="模型与组件" @click="router.push('/settings')">
          <span :class="['model-dot', modelState]" />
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
        <p class="module-tip">当前开放「整理」「转换」「密音」「过滤」：整理按类型起名归档并找出重复；转换做改尺寸、换格式、压图片、处理 PDF；密音做提取、统一音量、降噪、人声分离；过滤剪掉说话的停顿，也能去口误和补录。</p>

        <VideoPicker />

        <div class="home-actions">
          <t-button class="next-btn" theme="primary" :disabled="work.count === 0" @click="goSound">
            <template #icon><t-icon name="microphone" /></template>
            下一步 · 密音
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
  const list = [app.models.separate, app.models.denoise, app.models.vad, app.models.asr]
  const downloading = list.find((item) => item.downloading)
  if (downloading) return `模型下载 ${Math.round(downloading.progress * 100)}%`
  if (list.every((item) => item.ready)) return '模型已就绪'
  if (list.some((item) => item.ready)) return '模型部分就绪'
  return '模型未下载'
})

const modelState = computed(() => {
  const list = [app.models.separate, app.models.denoise, app.models.vad, app.models.asr]
  if (list.some((item) => item.downloading)) return 'downloading'
  if (list.every((item) => item.ready)) return 'ready'
  return ''
})

function onSelectModule(id: string): void {
  if (id === 'convert') {
    void router.push('/convert')
    return
  }
  if (id === 'organize') {
    void router.push('/organize')
    return
  }
  if (id === 'filter') {
    void router.push('/filter')
    return
  }
  if (id !== 'sound') {
    MessagePlugin.info('这个功能还在准备中。')
    return
  }
  if (work.count === 0) {
    MessagePlugin.info('先在下面添加要处理的视频或音频。')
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
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.module-tip {
  margin: -4px 2px 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-faint);
}

.home-actions {
  display: flex;
  padding-top: 2px;
}

.next-btn {
  width: 100%;
  height: 40px;
  border-radius: var(--fj-radius-md);
  font-size: 14px;
}

.model-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: var(--fj-button);
  color: var(--fj-text-muted);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    color var(--fj-dur-fast) var(--fj-ease-out);
}

.model-pill:hover {
  background: var(--fj-button-hover);
  color: var(--fj-text-strong);
}

.model-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--fj-text-faint);
}

.model-dot.ready {
  background: var(--fj-success);
}

.model-dot.downloading {
  background: var(--fj-warning);
}
</style>
