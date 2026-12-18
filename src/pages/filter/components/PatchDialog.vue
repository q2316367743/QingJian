<template>
  <t-dialog
    :visible="visible"
    header="添加补录"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="fl-pd">
      <div class="fl-pd-file">
        <strong>{{ patch.name }}</strong>
        <span>{{ formatDuration(patch.seconds) }} · 补到「{{ item.name }}」</span>
      </div>

      <div class="fl-pd-field">
        <span class="fl-pd-label">怎么用这段录音</span>
        <div class="fl-segment">
          <button type="button" :class="{ active: kind === 'replace' }" @click="setKind('replace')">
            替换原话
          </button>
          <button type="button" :class="{ active: kind === 'insert' }" @click="setKind('insert')">
            插入到此处
          </button>
        </div>
      </div>

      <div class="fl-pd-field">
        <span class="fl-pd-label">{{ kind === 'replace' ? '替换从哪里开始' : '插到第几秒' }}</span>
        <t-input v-model="startText" placeholder="例如 01:23.5 或 83.5" clearable />
      </div>

      <div v-if="kind === 'replace'" class="fl-pd-field">
        <span class="fl-pd-label">替换到哪里结束</span>
        <t-input v-model="endText" placeholder="例如 01:30 或 90" clearable />
      </div>

      <p class="fl-pd-hint">
        {{ kind === 'replace'
          ? '这一段原话会被这段录音替换，后面的内容自动接上。'
          : '原内容不变，这段录音会插到指定时间点。' }}
      </p>

      <div class="fl-pd-listen">
        <t-button
          size="small"
          variant="outline"
          :loading="previewing === 'patch'"
          @click="previewPatch"
        >
          听补录（前 3 秒）
        </t-button>
        <t-button
          size="small"
          variant="outline"
          :loading="previewing === 'origin'"
          @click="previewOrigin"
        >
          听原处（3 秒）
        </t-button>
        <span v-if="previewNote !== ''" class="fl-pd-note">{{ previewNote }}</span>
      </div>
    </div>

    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">先不用</t-button>
      <t-button theme="primary" :disabled="filter.busy" @click="confirm">加入补录</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useFilterStore } from '../../../stores/filter'
import { formatDuration, parseTimecode, playPreview, safeMessage, timecodeOf } from '../lib'
import type {
  FilterItemView,
  FilterPatchKind,
  FilterPickPatchResult
} from '../../../../src-dashou/contracts/filter'

const props = defineProps<{
  visible: boolean
  item: FilterItemView
  patch: FilterPickPatchResult
}>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const filter = useFilterStore()

const kind = ref<FilterPatchKind>('replace')
const startText = ref('00:00.0')
const endText = ref('00:03.0')
const previewing = ref<'' | 'patch' | 'origin'>('')
const previewNote = ref('')

watch(
  () => props.visible,
  (value) => {
    if (!value) return
    kind.value = 'replace'
    startText.value = timecodeOf(0)
    endText.value = timecodeOf(Math.min(props.item.duration, Math.max(0.5, props.patch.seconds)))
    previewing.value = ''
    previewNote.value = ''
  }
)

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

function setKind(next: FilterPatchKind): void {
  kind.value = next
  previewNote.value = ''
}

function startSeconds(): number | null {
  const value = parseTimecode(startText.value)
  if (value === null) {
    previewNote.value = '时间格式不对，例如 01:23.5 或 83.5。'
    return null
  }
  if (value > props.item.duration + 0.05) {
    previewNote.value = `这个文件只有 ${formatDuration(props.item.duration)}。`
    return null
  }
  return Math.min(value, props.item.duration)
}

async function previewPatch(): Promise<void> {
  previewing.value = 'patch'
  previewNote.value = ''
  try {
    await playPreview((input) => filter.preview(input), { path: props.patch.path, start: 0, duration: 3 })
  } catch (error) {
    previewNote.value = safeMessage(error)
  } finally {
    previewing.value = ''
  }
}

async function previewOrigin(): Promise<void> {
  const start = startSeconds()
  if (start === null) return
  previewing.value = 'origin'
  previewNote.value = ''
  try {
    await playPreview((input) => filter.preview(input), {
      path: props.item.path,
      start: Math.max(0, start - 1.5),
      duration: 3
    })
  } catch (error) {
    previewNote.value = safeMessage(error)
  } finally {
    previewing.value = ''
  }
}

async function confirm(): Promise<void> {
  const start = startSeconds()
  if (start === null) {
    MessagePlugin.info(previewNote.value || '请填写正确的时间。')
    return
  }
  let end = start
  if (kind.value === 'replace') {
    const parsed = parseTimecode(endText.value)
    if (parsed === null || parsed <= start) {
      MessagePlugin.info('结束时间要晚于开始时间。')
      return
    }
    end = Math.min(parsed, props.item.duration)
    if (end <= start) {
      MessagePlugin.info('这段范围太短了，往后再一点。')
      return
    }
  }
  try {
    await filter.setPatch({
      itemPath: props.item.path,
      patchPath: props.patch.path,
      kind: kind.value,
      start,
      end,
      seconds: props.patch.seconds
    })
    MessagePlugin.success('已加入补录。')
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.fl-pd {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fl-pd-file {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
}

.fl-pd-file strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-pd-file span {
  font-size: 11px;
  color: var(--fj-text-muted);
}

.fl-pd-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.fl-pd-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-muted);
}

.fl-segment {
  display: flex;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
}

.fl-segment button {
  flex: 1;
  height: 28px;
  border: 0;
  border-radius: var(--fj-radius-md);
  background: transparent;
  color: var(--fj-text-muted);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.fl-segment button.active {
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.fl-pd-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--fj-text-faint);
}

.fl-pd-listen {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.fl-pd-note {
  font-size: 11px;
  color: var(--fj-text-muted);
}
</style>
