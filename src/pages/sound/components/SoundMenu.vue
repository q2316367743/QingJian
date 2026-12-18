<template>
  <section class="sound-menu" aria-label="密音工具">
    <div class="tabs">
      <button
        v-for="tab in TABS"
        :key="tab.id"
        type="button"
        :class="['tab-card', { active: work.action === tab.id }]"
        :aria-pressed="work.action === tab.id"
        :title="`${tab.name} · ${tab.desc} · ${tab.usage}`"
        @click="work.setAction(tab.id)"
      >
        <span class="tab-icon"><t-icon :name="tab.icon" /></span>
        <span class="tab-body">
          <strong class="tab-name">{{ tab.name }}</strong>
          <span class="tab-desc">{{ tab.desc }}</span>
        </span>
      </button>
    </div>

    <p class="menu-hint">{{ hint }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useWorkStore } from '../../../stores/work'
import type { SoundAction } from '../../../../src-dashou/types'

interface SoundTab {
  id: SoundAction
  name: string
  desc: string
  usage: string
  icon: string
}

const TABS: SoundTab[] = [
  { id: 'extract', name: '提取音频', desc: '视频的声音存成 WAV', usage: '剪辑、配音用', icon: 'audio' },
  { id: 'loudness', name: '音量统一', desc: '忽大忽小调成一样响', usage: '多条素材、合集', icon: 'chart-bar' },
  { id: 'denoise', name: '降噪', desc: '去掉底噪、电流声', usage: '口播、录屏、网课', icon: 'filter' },
  { id: 'separate', name: '人声分离', desc: '人声、配乐各存一份', usage: '去背景音乐、要伴奏', icon: 'microphone' }
]

const work = useWorkStore()

const hint = computed(() => {
  const active = TABS.find((tab) => tab.id === work.action) ?? TABS[0]
  const folder = work.count > 1 ? '，多个文件放进新建文件夹' : ''
  return `${active.usage}；结果保存在原文件所在文件夹${folder}。`
})
</script>

<style scoped>
.sound-menu {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.tab-card {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    box-shadow var(--fj-dur-fast) var(--fj-ease-out);
}

.tab-card:hover {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
}

.tab-card.active {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
  box-shadow: var(--fj-shadow-hover);
}

.tab-icon {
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

.tab-card.active .tab-icon {
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.tab-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tab-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.tab-card.active .tab-name {
  color: var(--fj-accent);
}

.tab-desc {
  font-size: 10px;
  line-height: 1.4;
  color: var(--fj-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-hint {
  margin: 0 2px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-faint);
}
</style>
