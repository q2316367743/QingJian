<template>
  <section class="picker" aria-label="待处理视频">
    <div class="cards">
      <button type="button" class="card pick-card" @click="pickFiles">
        <span class="card-icon"><t-icon name="add" /></span>
        <span class="card-text">
          <strong>添加视频</strong>
          <span>点击选择单个或多个视频</span>
        </span>
        <t-icon name="chevron-right" class="card-arrow" />
      </button>

      <div class="card target-card">
        <span class="card-icon"><t-icon name="folder-open" /></span>
        <span class="card-text">
          <strong>导出位置</strong>
          <span>结果保存在原视频所在文件夹</span>
        </span>
        <span class="target-mark">原目录</span>
      </div>
    </div>

    <p class="hint">
      支持单个视频或多个视频，也可以
      <button type="button" class="link-btn" @click="pickFolder">选择整个文件夹</button>
    </p>

    <div v-if="work.count > 0" class="selected">
      <div class="selected-head">
        <span class="selected-title">已选 {{ work.count }} 个视频 · {{ formatBytes(work.totalSize) }}</span>
        <button type="button" class="link-btn" @click="work.clearFiles()">清空</button>
      </div>
      <div class="file-list">
        <div v-for="file in work.files" :key="file.path" class="file-row">
          <span class="file-icon"><t-icon name="video" /></span>
          <span class="file-name" :title="file.name">{{ file.name }}</span>
          <span class="file-size numeric">{{ formatBytes(file.size) }}</span>
          <button type="button" class="remove-btn" title="移除" @click="work.removeFile(file.path)">
            <t-icon name="close" />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { useWorkStore } from '../../../stores/work'
import { formatBytes, messageOf } from '../../../lib/format'

const app = useAppStore()
const work = useWorkStore()

async function pick(kind: 'files' | 'folder'): Promise<void> {
  try {
    const result = await app.pickVideos(kind)
    if (result.canceled) return
    if (result.files.length === 0) {
      MessagePlugin.info('没有找到可以处理的视频。')
      return
    }
    const added = work.addFiles(result.files)
    if (added === 0) MessagePlugin.info('这些视频已经在上面的列表里了。')
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}

function pickFiles(): void {
  void pick('files')
}

function pickFolder(): void {
  void pick('folder')
}
</script>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cards {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 12px;
}

.card {
  position: relative;
  min-height: 86px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border: 1px dashed var(--hairline-strong);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
  color: var(--text-primary);
  font-family: inherit;
  text-align: left;
}

.pick-card {
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out);
}

.pick-card:hover {
  background: var(--glass-bg-hover);
  border-color: var(--td-brand-color);
}

.target-card {
  border-style: solid;
  border-color: var(--hairline);
}

.card-icon {
  width: 42px;
  height: 42px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--td-brand-color-light);
  color: var(--td-brand-color);
  font-size: 21px;
}

.card-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.card-text strong {
  font-size: 14px;
  font-weight: 600;
}

.card-text span {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.card-arrow {
  color: var(--text-tertiary);
  font-size: 18px;
  flex: none;
}

.target-mark {
  flex: none;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--glass-bg-soft);
  color: var(--text-tertiary);
  font-size: 11px;
}

.hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
  line-height: 1.6;
}

.link-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--td-brand-color);
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.selected {
  overflow: hidden;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
}

.selected-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--hairline);
}

.selected-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.file-list {
  max-height: 176px;
  overflow-y: auto;
  padding: 4px 6px;
}

.file-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
}

.file-row:hover {
  background: var(--glass-bg-soft);
}

.file-icon {
  color: var(--text-tertiary);
  font-size: 16px;
  flex: none;
}

.file-name {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-size {
  flex: none;
  font-size: 12px;
  color: var(--text-tertiary);
}

.remove-btn {
  flex: none;
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  font-size: 13px;
}

.remove-btn:hover {
  background: var(--glass-bg-hover);
  color: var(--text-primary);
}
</style>
