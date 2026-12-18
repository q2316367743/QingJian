<template>
  <section class="picker" aria-label="待处理文件">
    <div class="cards">
      <button type="button" class="pick-card fj-drop" @click="pickFiles">
        <span class="card-icon"><t-icon name="add" /></span>
        <span class="card-text">
          <strong>添加视频或音频</strong>
          <span>点击选择单个或多个文件</span>
        </span>
      </button>

      <div class="target-card fj-card-flat">
        <span class="card-icon target"><t-icon name="folder-open" /></span>
        <span class="card-text">
          <strong>导出位置</strong>
          <span>结果保存在原文件所在文件夹</span>
        </span>
      </div>
    </div>

    <p class="hint">
      支持视频和音频，也可以
      <button type="button" class="link-btn" @click="pickFolder">选择整个文件夹</button>
    </p>

    <div v-if="work.count > 0" class="selected fj-card-flat">
      <div class="selected-head">
        <span class="selected-title">已选 {{ work.count }} 个文件 · {{ formatBytes(work.totalSize) }}</span>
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
      MessagePlugin.info('没有找到可以处理的视频或音频。')
      return
    }
    const added = work.addFiles(result.files)
    if (added === 0) MessagePlugin.info('这些文件已经在上面的列表里了。')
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
  gap: 8px;
}

.cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.pick-card,
.target-card {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 68px;
  padding: 12px;
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
}

.pick-card {
  cursor: pointer;
}

.card-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-accent-soft-hover);
  color: var(--fj-accent);
  font-size: 18px;
}

.card-icon.target {
  background: var(--fj-fill);
  color: var(--fj-text-muted);
}

.card-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.card-text strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.card-text span {
  font-size: 11px;
  color: var(--fj-text-muted);
  line-height: 1.45;
}

.hint {
  margin: 0 2px;
  font-size: 11px;
  color: var(--fj-text-faint);
  line-height: 1.6;
}

.link-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--fj-accent);
  font-family: inherit;
  font-size: inherit;
  font-weight: 600;
  cursor: pointer;
}

.link-btn:hover {
  text-decoration: underline;
}

.selected {
  overflow: hidden;
  box-shadow: var(--fj-shadow-card);
}

.selected-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--fj-line);
}

.selected-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-muted);
}

.file-list {
  max-height: 150px;
  overflow-y: auto;
  padding: 4px;
}

.file-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 6px;
  border-radius: var(--fj-radius-sm);
}

.file-row:hover {
  background: var(--fj-fill);
}

.file-icon {
  color: var(--fj-text-faint);
  font-size: 15px;
  flex: none;
}

.file-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--fj-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-size {
  flex: none;
  font-size: 11px;
  color: var(--fj-text-faint);
}

.remove-btn {
  flex: none;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: var(--fj-radius-sm);
  background: transparent;
  color: var(--fj-text-faint);
  cursor: pointer;
  font-size: 12px;
}

.remove-btn:hover {
  background: var(--fj-button-hover);
  color: var(--fj-text-strong);
}
</style>
