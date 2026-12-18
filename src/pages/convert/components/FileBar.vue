<template>
  <section class="file-bar" aria-label="待处理文件">
    <div class="fj-card file-card">
      <span class="file-icon"><t-icon :name="kindIcon" /></span>
      <div class="file-meta">
        <strong class="file-name" :title="title">{{ title }}</strong>
        <span class="file-sub">{{ subline }}</span>
      </div>
      <div class="file-actions">
        <t-button size="small" variant="text" @click="pick('files')">添加文件</t-button>
        <t-button size="small" variant="text" @click="pick('folder')">添加文件夹</t-button>
        <t-button v-if="conv.count > 0" size="small" variant="text" @click="clearAll">清空</t-button>
      </div>
    </div>

    <div v-if="conv.count > 0" class="fj-card-flat selected">
      <div class="selected-head">
        <span class="selected-title">已选 {{ conv.count }} 个 · {{ formatBytes(conv.totalSize) }}</span>
        <div class="selected-actions">
          <button type="button" class="cv-link" @click="expanded = !expanded">
            {{ expanded ? '收起列表' : '展开列表' }}
          </button>
        </div>
      </div>
      <div v-if="expanded" class="file-list">
        <div v-for="file in conv.files" :key="file.path" class="file-row">
          <span class="row-icon"><t-icon :name="iconForName(file.name)" /></span>
          <span class="row-name" :title="file.name">{{ file.name }}</span>
          <span class="row-size numeric">{{ formatBytes(file.size) }}</span>
          <button type="button" class="remove-btn" title="移除" @click="conv.removeFile(file.path)">
            <t-icon name="close" />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { useConvertStore } from '../../../stores/convert'
import { formatBytes } from '../../../lib/format'
import {
  CONVERT_KIND_LABELS,
  convertKindForName,
  type ConvertKind
} from '../../../../src-dashou/contracts/convert'

const KIND_ORDER: ConvertKind[] = ['video', 'audio', 'image', 'pdf']
const ICONS: Record<ConvertKind, string> = {
  video: 'video',
  audio: 'audio',
  image: 'image',
  pdf: 'file-pdf'
}

const app = useAppStore()
const conv = useConvertStore()
const expanded = ref(false)

const kindIcon = computed(() => (conv.activeKind === null ? 'file' : ICONS[conv.activeKind]))

const title = computed(() => {
  const first = conv.files[0]
  if (!first) return '还没有选择文件'
  return conv.count > 1 ? `${first.name} 等 ${conv.count} 个` : first.name
})

const subline = computed(() => {
  if (conv.count === 0) return '视频、音频、图片、PDF 都能处理'
  const parts = KIND_ORDER.filter((kind) => conv.groups[kind].length > 0).map(
    (kind) => `${CONVERT_KIND_LABELS[kind].label} ${conv.groups[kind].length}`
  )
  return `${parts.join(' · ')} · ${formatBytes(conv.totalSize)}`
})

watch(
  () => conv.count,
  (value) => {
    if (value === 0) expanded.value = false
  }
)

function iconForName(name: string): string {
  const kind = convertKindForName(name)
  return kind === null ? 'file' : ICONS[kind]
}

function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

async function pick(kind: 'files' | 'folder'): Promise<void> {
  try {
    const result = await app.convertPick(kind)
    if (result.canceled) return
    if (result.files.length === 0) {
      MessagePlugin.info(
        result.skipped > 0 ? '没有找到支持的文件。' : '没有找到可以处理的文件。'
      )
      return
    }
    const added = conv.addFiles(result.files)
    if (added === 0) {
      MessagePlugin.info('这些文件已经在列表里了。')
      return
    }
    if (result.skipped > 0) {
      MessagePlugin.info(`已添加 ${added} 个文件，跳过 ${result.skipped} 个不支持的文件。`)
    }
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

function clearAll(): void {
  conv.clearFiles()
  expanded.value = false
}
</script>

<style scoped>
.file-bar {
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

.selected {
  overflow: hidden;
  box-shadow: var(--fj-shadow-card);
}

.selected-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
}

.selected-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-muted);
}

.selected-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
}

.file-list {
  max-height: 118px;
  overflow-y: auto;
  padding: 4px;
  border-top: 1px solid var(--fj-line);
}

.file-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 6px;
  border-radius: var(--fj-radius-sm);
}

.file-row:hover {
  background: var(--fj-fill);
}

.row-icon {
  flex: none;
  color: var(--fj-text-faint);
  font-size: 14px;
}

.row-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--fj-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row-size {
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
