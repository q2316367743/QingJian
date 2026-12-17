<template>
  <section class="sound-menu" aria-label="密音工具">
    <div class="file-card">
      <span class="file-icon"><t-icon name="video" /></span>
      <div class="file-meta">
        <strong class="file-name" :title="firstName">{{ firstName }}</strong>
        <span class="file-sub">{{ subline }}</span>
      </div>
      <div class="file-actions">
        <t-button size="small" variant="text" @click="pick('files')">添加视频</t-button>
        <t-button size="small" variant="text" @click="pick('folder')">选择文件夹</t-button>
        <t-button v-if="work.count > 0" size="small" variant="text" @click="work.clearFiles()">清空</t-button>
      </div>
    </div>

    <div class="tabs">
      <button
        v-for="tab in TABS"
        :key="tab.id"
        type="button"
        :class="['tab-card', { active: tab.id === 'sound', soon: tab.soon }]"
        :aria-pressed="tab.id === 'sound'"
        @click="onTab(tab.id)"
      >
        <span class="tab-top">
          <span class="tab-icon"><t-icon :name="tab.icon" /></span>
          <span v-if="tab.badge" class="tab-badge">{{ tab.badge }}</span>
        </span>
        <strong class="tab-name">{{ tab.name }}</strong>
        <span class="tab-desc">{{ tab.desc }}</span>
      </button>
    </div>

    <p class="menu-hint">结果保存在原视频所在文件夹，文件名带「人声」或「环境音」。</p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { useWorkStore } from '../../../stores/work'
import { formatBytes, messageOf } from '../../../lib/format'

interface SoundTab {
  id: string
  name: string
  desc: string
  icon: string
  badge: string
  soon: boolean
}

const TABS: SoundTab[] = [
  { id: 'extract', name: '提取音频', desc: '保留声音，导出音频文件', icon: 'audio', badge: '', soon: true },
  { id: 'volume', name: '音量统一', desc: '自动拉平片段响度', icon: 'chart-bar', badge: '直接开始', soon: true },
  { id: 'denoise', name: '降噪', desc: '压低背景杂音', icon: 'filter', badge: '直接开始', soon: true },
  { id: 'sound', name: '人声分离', desc: '人声与环境音分开导出', icon: 'microphone', badge: '不到 1 分钟', soon: false }
]

const app = useAppStore()
const work = useWorkStore()

const firstName = computed(() => {
  const first = work.files[0]
  if (!first) return '还没有选择视频'
  return work.count > 1 ? `${first.name} 等 ${work.count} 个` : first.name
})

const subline = computed(() => {
  if (work.count === 0) return '先添加视频或文件夹，再开始处理'
  return `视频 · 共 ${work.count} 个 · ${formatBytes(work.totalSize)}`
})

async function pick(kind: 'files' | 'folder'): Promise<void> {
  try {
    const result = await app.pickVideos(kind)
    if (result.canceled) return
    if (result.files.length === 0) {
      MessagePlugin.info('没有找到可以处理的视频。')
      return
    }
    const added = work.addFiles(result.files)
    if (added === 0) MessagePlugin.info('这些视频已经在列表里了。')
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

function onTab(id: string): void {
  if (id === 'sound') return
  MessagePlugin.info('这个功能还在准备中。')
}
</script>

<style scoped>
.sound-menu {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.file-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-xl);
  background: var(--glass-card);
}

.file-icon {
  width: 42px;
  height: 42px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--td-brand-color-light);
  color: var(--td-brand-color);
  font-size: 20px;
}

.file-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.file-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-sub {
  font-size: 12px;
  color: var(--text-tertiary);
}

.file-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}

.tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.tab-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
  color: var(--text-primary);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.tab-card:hover {
  background: var(--glass-bg-hover);
  border-color: var(--hairline-strong);
}

.tab-card.active {
  border-color: var(--td-brand-color);
  background: var(--glass-bg-strong);
  box-shadow: 0 4px 16px var(--td-brand-color-light);
}

.tab-card.soon {
  color: var(--text-secondary);
}

.tab-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.tab-icon {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-size: 17px;
}

.tab-card.active .tab-icon {
  background: var(--td-brand-color);
  color: var(--on-brand);
}

.tab-badge {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--glass-bg-soft);
  color: var(--text-tertiary);
  font-size: 10px;
  white-space: nowrap;
}

.tab-card.active .tab-badge {
  background: var(--td-brand-color-light);
  color: var(--td-brand-color);
}

.tab-name {
  font-size: 14px;
  font-weight: 600;
}

.tab-card.soon .tab-name {
  color: var(--text-secondary);
}

.tab-desc {
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.menu-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}
</style>
