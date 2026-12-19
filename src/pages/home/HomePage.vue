<template>
  <div class="page home-page">
    <WindowHeader :show-progress="true" :progress="app.overallProgress / 100" :busy="app.hasRunning">
      <template #right>
        <button type="button" class="model-pill" title="模型与组件" @click="router.push('/settings')">
          <span :class="['model-dot', modelState]" />
          <span>{{ modelText }}</span>
        </button>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="home-content">
        <ModuleGrid @select="onSelectModule" />
        <p class="module-tip">当前开放「整理」「转换」「密音」「过滤」「分割」「混剪」「机位」「水印」「字幕」「加壳」「运镜」「审片」：整理按类型起名归档并找出重复；转换做改尺寸、换格式、压图片、处理 PDF；密音做提取、统一音量、降噪、人声分离；过滤剪掉说话的停顿，也能去口误和补录；分割按镜头或时长把视频切成多段；混剪把素材拼成一批成片；机位按声音把同一场的多路画面和录音对齐到同一条时间线；水印给画面加文字或图片标志，可调整大小、位置和显示节奏；字幕把视频或音频里的说话转成带时间的字幕和纯文案，还能按口播稿和常用词改错字；加壳把图片或视频装进手机外框展示，支持单张、批量与多张图片或多段视频拼贴；运镜把截图或录屏做成带镜头运动的视频，样式、幅度和外观可调，透明底能叠在别的画面上；审片在发出去前把声音、开头结尾画面、文件信息和口播敏感说法查一遍，能修的问题一键修好。</p>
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
import { useAppStore } from '../../stores/app'

const router = useRouter()
const app = useAppStore()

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

const MODULE_ROUTES: Record<string, string> = {
  split: '/split',
  mix: '/mix',
  camera: '/camera',
  watermark: '/watermark',
  subtitle: '/subtitle',
  frame: '/frame',
  motion: '/motion',
  review: '/review',
  filter: '/filter',
  organize: '/organize',
  convert: '/convert',
  sound: '/sound'
}

function onSelectModule(id: string): void {
  const route = MODULE_ROUTES[id]
  if (route) {
    void router.push(route)
    return
  }
  MessagePlugin.info('这个功能还在准备中。')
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
