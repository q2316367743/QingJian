<template>
  <section class="sound-menu" aria-label="密音工具">
    <div class="file-card fj-card">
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
        :title="tab.soon ? `${tab.name} · 还在准备中` : `${tab.name} · ${tab.desc}`"
        @click="onTab(tab.id)"
      >
        <span class="tab-icon"><t-icon :name="tab.icon" /></span>
        <span class="tab-body">
          <span class="tab-head">
            <strong class="tab-name">{{ tab.name }}</strong>
            <span v-if="tab.badge" class="tab-badge">{{ tab.badge }}</span>
          </span>
          <span class="tab-desc">{{ tab.desc }}</span>
        </span>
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
  gap: 8px;
}

.file-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 10px 12px;
}

.file-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-accent-soft-hover);
  color: var(--fj-accent);
  font-size: 17px;
}

.file-meta {
  flex: 1;
  min-width: 120px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.file-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-sub {
  font-size: 11px;
  color: var(--fj-text-faint);
}

.file-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0;
  margin-left: auto;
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

.tab-head {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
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

.tab-card.soon .tab-name {
  color: var(--fj-text-muted);
}

.tab-badge {
  padding: 0 5px;
  border-radius: 999px;
  background: var(--fj-fill);
  color: var(--fj-text-faint);
  font-size: 9px;
  line-height: 15px;
  white-space: nowrap;
}

.tab-card.active .tab-badge {
  background: var(--fj-accent-soft-hover);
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
  color: var(--fj-text-faint);
}
</style>
