<template>
  <div class="page settings-page">
    <WindowHeader title="设置" :back="true" @back="back">
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="回到首页" @click="back">
          <template #icon><t-icon name="home" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="settings-content">
        <section class="panel fj-card">
          <div class="panel-head">
            <h3>外观</h3>
            <span>轻剪跟随窗口切换深浅色。</span>
          </div>
          <div class="theme-options" role="radiogroup" aria-label="外观">
            <button
              v-for="option in THEMES"
              :key="option.id"
              type="button"
              role="radio"
              :aria-checked="theme === option.id"
              :class="['theme-option', { active: theme === option.id }]"
              @click="choose(option.id)"
            >
              <t-icon :name="option.icon" />
              <span>{{ option.label }}</span>
            </button>
          </div>
        </section>

        <section class="panel fj-card">
          <div class="panel-head">
            <h3>密音模型</h3>
            <span>模型只保存在本机，文件不会上传。</span>
          </div>
          <div class="model-list">
            <ModelBar pack="separate" />
            <ModelBar pack="denoise" />
          </div>
        </section>

        <section class="panel fj-card">
          <div class="panel-head">
            <h3>整理识别组件</h3>
            <span>用来区分口播和成片，只保存在本机。</span>
          </div>
          <div class="model-list">
            <ModelBar pack="vad" />
          </div>
        </section>

        <section class="panel fj-card">
          <div class="panel-head">
            <h3>过滤去口误组件</h3>
            <span>用来找出重复和改口，只保存在本机。</span>
          </div>
          <div class="model-list">
            <ModelBar pack="asr" />
          </div>
        </section>

        <section class="panel fj-card">
          <div class="panel-head">
            <h3>关于轻剪</h3>
            <span>版本 {{ versionText }}</span>
          </div>
          <p class="about-text">提取音频、统一音量、降噪，分离人声与配乐；也能按类型起名归档、找出重复和相似素材，改尺寸换格式、压缩图片、处理 PDF，或剪掉说话停顿、去口误与补录。</p>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModelBar from '../../components/common/ModelBar.vue'
import { useAppStore } from '../../stores/app'
import { readStoredTheme, setThemeMode } from '../../lib/theme'
import type { ThemeMode } from '../../../src-dashou/types'

interface ThemeOption {
  id: ThemeMode
  label: string
  icon: string
}

const THEMES: ThemeOption[] = [
  { id: 'system', label: '跟随系统', icon: 'desktop' },
  { id: 'light', label: '浅色', icon: 'sunny' },
  { id: 'dark', label: '深色', icon: 'moon' }
]

const router = useRouter()
const app = useAppStore()
const theme = ref<ThemeMode>(readStoredTheme())

const versionText = computed(() => (app.version ? `v${app.version}` : 'v1.0.0'))

function choose(mode: ThemeMode): void {
  setThemeMode(mode)
  theme.value = mode
}

function back(): void {
  void router.push('/')
}
</script>

<style scoped>
.settings-content {
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px 16px;
  border-radius: var(--fj-radius-xl);
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.panel-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.panel-head span {
  font-size: 11px;
  color: var(--fj-text-faint);
  text-align: right;
}

.model-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.theme-options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.theme-option {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 42px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-md);
  background: var(--fj-button);
  color: var(--fj-text-muted);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    color var(--fj-dur-fast) var(--fj-ease-out);
}

.theme-option .t-icon {
  font-size: 16px;
  color: var(--fj-accent);
}

.theme-option:hover {
  background: var(--fj-button-hover);
  color: var(--fj-text-strong);
}

.theme-option.active {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
  color: var(--fj-accent);
  font-weight: 600;
}

.about-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.65;
  color: var(--fj-text-muted);
}
</style>
