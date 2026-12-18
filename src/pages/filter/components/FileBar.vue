<template>
  <section
    class="fl-file"
    aria-label="待过滤文件"
    @dragover.prevent="dragging = true"
    @dragleave="dragging = false"
    @drop.prevent="onDrop"
  >
    <div class="fj-card fl-pick" :class="{ dragging }">
      <span class="fl-pick-icon"><t-icon name="folder-open" /></span>
      <div class="fl-pick-meta">
        <strong>{{ title }}</strong>
        <span>{{ subline }}</span>
      </div>
      <div class="fl-pick-actions">
        <t-button size="small" variant="outline" :disabled="filter.busy" @click="pick('files')">
          选择文件
        </t-button>
        <t-button size="small" variant="text" :disabled="filter.busy" @click="pick('folder')">
          选择文件夹
        </t-button>
      </div>
    </div>

    <div v-if="filter.items.length > 0" class="fj-card-flat fl-list">
      <div class="fl-list-head">
        <span>已添加 {{ filter.items.length }} 个文件{{ selectedHint }}</span>
        <button type="button" class="fl-link" @click="expanded = !expanded">
          {{ expanded ? '收起列表' : '展开列表' }}
        </button>
      </div>
      <div v-if="expanded" class="fl-rows">
        <button
          v-for="item in filter.items"
          :key="item.path"
          type="button"
          class="fl-row"
          :class="{ active: item.path === filter.selectedPath, muted: !item.usable }"
          :title="item.relative || item.name"
          @click="filter.selectItem(item.path)"
        >
          <span class="fl-row-icon">
            <t-icon :name="item.kind === 'video' ? 'video' : 'audio'" />
          </span>
          <span class="fl-row-name">{{ item.relative || item.name }}</span>
          <span class="fl-row-status" :class="{ warn: !item.usable || item.noPauses }">
            {{ statusOf(item) }}
          </span>
          <span class="fl-row-time">{{ formatDuration(item.duration) }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useFilterStore } from '../../../stores/filter'
import { formatDuration, safeMessage } from '../lib'
import type { FilterItemView } from '../../../../src-dashou/contracts/filter'

const filter = useFilterStore()
const expanded = ref(true)
const dragging = ref(false)

const title = computed(() => {
  const first = filter.items[0]
  if (!first) return '还没有添加要过滤的文件'
  return filter.items.length > 1 ? `${first.name} 等 ${filter.items.length} 个` : first.name
})

const subline = computed(() =>
  filter.items.length === 0
    ? '添加视频或音频，也可以把文件拖到这里'
    : '选一个文件查看预估、去口误和补录；文件不会互相影响'
)

const selectedHint = computed(() =>
  filter.selected && filter.items.length > 1 ? ` · 当前 ${filter.selected.name}` : ''
)

function statusOf(item: FilterItemView): string {
  if (!item.usable) return item.problem || '这个文件用不了'
  if (item.noPauses) return item.problem || '几乎没有停顿'
  if (item.silent) return '没有声音'
  const parts: string[] = []
  if (item.patches.length > 0) parts.push(`${item.patches.length} 段补录`)
  if (item.retakes.length > 0) parts.push(`${item.retakes.length} 处口误`)
  return parts.length > 0 ? parts.join(' · ') : item.kind === 'video' ? '视频' : '音频'
}

async function pick(kind: 'files' | 'folder'): Promise<void> {
  try {
    const count = await filter.pick(kind)
    if (count === 0) MessagePlugin.info('没有选择要过滤的文件。')
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onDrop(event: DragEvent): Promise<void> {
  dragging.value = false
  if (filter.busy) return
  const dropped = Array.from(event.dataTransfer?.files ?? [])
  const paths: string[] = []
  for (const file of dropped) {
    const raw: unknown = Reflect.get(file, 'path')
    if (typeof raw === 'string' && raw !== '') paths.push(raw)
  }
  if (paths.length === 0) {
    MessagePlugin.info('请用上面的按钮选择文件或文件夹。')
    return
  }
  try {
    await filter.scan(paths)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.fl-file {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.fl-pick {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 10px 12px;
  transition: border-color var(--fj-dur-fast) var(--fj-ease-out), background var(--fj-dur-fast) var(--fj-ease-out);
}

.fl-pick.dragging {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
}

.fl-pick-icon {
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

.fl-pick-meta {
  flex: 1;
  min-width: 120px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fl-pick-meta strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-pick-meta span {
  font-size: 11px;
  color: var(--fj-text-faint);
}

.fl-pick-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.fl-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
}

.fl-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--fj-text-faint);
}

.fl-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--fj-accent);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}

.fl-rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 132px;
  overflow-y: auto;
}

.fl-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 7px;
  border: 1px solid transparent;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.fl-row:hover {
  background: var(--fj-accent-soft-surface);
}

.fl-row.active {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
}

.fl-row.muted .fl-row-name {
  color: var(--fj-text-faint);
}

.fl-row-icon {
  flex: none;
  color: var(--fj-accent);
  font-size: 13px;
}

.fl-row.muted .fl-row-icon {
  color: var(--fj-text-faint);
}

.fl-row-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-row-status {
  flex: none;
  max-width: 130px;
  font-size: 10px;
  color: var(--fj-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-row-status.warn {
  color: var(--fj-warning, var(--fj-accent));
}

.fl-row-time {
  flex: none;
  font-size: 10px;
  color: var(--fj-text-faint);
  font-variant-numeric: tabular-nums;
}
</style>
