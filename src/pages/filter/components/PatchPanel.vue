<template>
  <section class="fl-patch" aria-label="补录">
    <div class="fl-section-head">
      <h3>补录</h3>
      <span>用已有的录音替换说错的一段，或插到某个时间点</span>
    </div>
    <div class="fj-card-flat fl-patch-card">
      <template v-if="selected && selected.usable">
        <div class="fl-patch-actions">
          <span class="fl-patch-summary">
            {{ selected.patches.length > 0 ? `已补录 ${selected.patches.length} 段` : '还没有补录' }}
          </span>
          <t-button
            size="small"
            variant="outline"
            :loading="picking"
            :disabled="filter.busy"
            @click="choose"
          >
            选择已有录音
          </t-button>
        </div>
        <div v-if="selected.patches.length > 0" class="fl-patch-list">
          <div v-for="patch in selected.patches" :key="patch.id" class="fl-patch-row">
            <div class="fl-patch-info">
              <strong :title="patch.name">{{ patch.name }}</strong>
              <span>{{ kindText(patch) }} · {{ formatDuration(patch.seconds) }}</span>
            </div>
            <div class="fl-patch-btns">
              <t-button
                size="small"
                variant="text"
                :loading="previewing === `${patch.id}:patch`"
                @click="previewPatch(patch)"
              >
                听补录
              </t-button>
              <t-button
                size="small"
                variant="text"
                :loading="previewing === `${patch.id}:origin`"
                @click="previewOrigin(patch)"
              >
                听原处
              </t-button>
              <t-button
                size="small"
                variant="text"
                :disabled="filter.busy"
                @click="remove(patch.id)"
              >
                移除
              </t-button>
            </div>
          </div>
        </div>
        <p v-else class="fl-hint">
          需要替换或插入时，选择已有的录音；没有补录也能直接过滤。
        </p>
      </template>
      <p v-else class="fl-hint">先添加并选择一个能处理的文件，再添加补录。</p>
    </div>

    <PatchDialog
      v-if="selected && pickedPatch.path !== ''"
      v-model:visible="dialogVisible"
      :item="selected"
      :patch="pickedPatch"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useFilterStore } from '../../../stores/filter'
import PatchDialog from './PatchDialog.vue'
import { formatDuration, playPreview, safeMessage, timecodeOf } from '../lib'
import type {
  FilterPatchView,
  FilterPickPatchResult
} from '../../../../src-dashou/contracts/filter'

const filter = useFilterStore()
const selected = computed(() => filter.selected)
const picking = ref(false)
const previewing = ref('')
const dialogVisible = ref(false)
const pickedPatch = ref<FilterPickPatchResult>({
  canceled: true,
  path: '',
  name: '',
  seconds: 0
})

function kindText(patch: FilterPatchView): string {
  if (patch.kind === 'insert') return `插到 ${timecodeOf(patch.start)}`
  return `替换 ${timecodeOf(patch.start)} – ${timecodeOf(patch.end)}`
}

async function choose(): Promise<void> {
  if (picking.value || filter.busy) return
  picking.value = true
  try {
    const picked = await filter.pickPatch()
    if (picked.canceled) return
    pickedPatch.value = picked
    dialogVisible.value = true
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    picking.value = false
  }
}

async function previewPatch(patch: FilterPatchView): Promise<void> {
  if (previewing.value !== '') return
  previewing.value = `${patch.id}:patch`
  try {
    await playPreview((input) => filter.preview(input), { path: patch.path, start: 0, duration: 3 })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    previewing.value = ''
  }
}

async function previewOrigin(patch: FilterPatchView): Promise<void> {
  const item = filter.selected
  if (previewing.value !== '' || item === null) return
  previewing.value = `${patch.id}:origin`
  try {
    await playPreview((input) => filter.preview(input), {
      path: item.path,
      start: Math.max(0, patch.start - 1.5),
      duration: 3
    })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    previewing.value = ''
  }
}

async function remove(id: string): Promise<void> {
  const item = filter.selected
  if (item === null || filter.busy) return
  try {
    await filter.removePatch(item.path, id)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.fl-patch {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fl-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.fl-section-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.fl-section-head span {
  font-size: 11px;
  color: var(--fj-text-faint);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-patch-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
}

.fl-patch-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.fl-patch-summary {
  font-size: 11px;
  color: var(--fj-text-muted);
}

.fl-patch-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.fl-patch-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
}

.fl-patch-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fl-patch-info strong {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-patch-info span {
  font-size: 10px;
  color: var(--fj-text-faint);
}

.fl-patch-btns {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0;
}

.fl-hint {
  margin: 0;
  font-size: 10px;
  line-height: 1.5;
  color: var(--fj-text-faint);
}
</style>
