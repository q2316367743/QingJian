<template>
  <div class="page settings-page">
    <WindowHeader title="设置" :back="true" @back="back">
      <template #right>
        <t-button variant="text" shape="circle" title="回到首页" @click="back">
          <template #icon><t-icon name="home" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="settings-content">
        <section class="panel">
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

        <section class="panel">
          <div class="panel-head">
            <h3>人声分离模型</h3>
            <span>模型只保存在本机，视频不会上传。</span>
          </div>
          <ModelBar />
        </section>

        <section class="panel">
          <div class="panel-head">
            <h3>关于轻剪</h3>
            <span>版本 {{ versionText }}</span>
          </div>
          <p class="about-text">把视频里的人声和环境音分开，导出音频保存在原视频所在文件夹。</p>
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
  max-width: 760px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-xl);
  background: var(--glass-card);
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

.panel-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.panel-head span {
  font-size: 12px;
  color: var(--text-tertiary);
}

.theme-options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.theme-option {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 48px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}

.theme-option .t-icon {
  font-size: 17px;
}

.theme-option:hover {
  background: var(--glass-bg-hover);
  color: var(--text-primary);
}

.theme-option.active {
  border-color: var(--td-brand-color);
  background: var(--td-brand-color-light);
  color: var(--td-brand-color);
  font-weight: 600;
}

.about-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-secondary);
}
</style>
