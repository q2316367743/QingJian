<template>
  <t-dialog
    :visible="visible"
    :header="title"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="piece" class="cm-sync">
      <p class="cm-sync-file" :title="piece.name">{{ piece.name }}</p>
      <p class="cm-sync-hint">这处分不清放在哪里，可以分别试听；试听会用系统播放器打开。</p>

      <div v-for="option in options" :key="option.index" class="cm-sync-choice">
        <div class="cm-sync-choice-text">
          <strong>第 {{ option.index + 1 }} 处</strong>
          <span>时间线 {{ formatTime(option.start) }} 处</span>
        </div>
        <div class="cm-sync-choice-actions">
          <t-button
            size="small"
            variant="outline"
            :disabled="busy"
            :loading="previewing === option.index"
            @click="previewAt(option.index)"
          >
            试听
          </t-button>
          <t-button
            size="small"
            theme="primary"
            :disabled="busy"
            :loading="choosing === option.index"
            @click="useAt(option.index)"
          >
            用第 {{ option.index + 1 }} 处
          </t-button>
        </div>
      </div>
    </div>

    <template #footer>
      <t-button
        variant="outline"
        theme="danger"
        :disabled="busy"
        :loading="dropping"
        @click="dropPiece"
      >
        都不对，这段不要了
      </t-button>
      <t-button variant="outline" @click="onVisible(false)">再看看</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import type { CameraPieceView } from '../../../../src-dashou/contracts/camera'
import { useCameraStore } from '../../../stores/camera'
import { formatTime, safeMessage } from '../lib'

const props = defineProps<{
  visible: boolean
  piece: CameraPieceView | null
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
}>()

const camera = useCameraStore()
const previewing = ref(-1)
const choosing = ref(-1)
const dropping = ref(false)
const busy = computed(
  () => camera.busy || previewing.value >= 0 || choosing.value >= 0 || dropping.value
)
const title = computed(() => (props.piece === null ? '' : '这段放在哪里？'))
const options = computed(() => {
  const value = props.piece
  if (value === null) return []
  const starts = value.choices.length > 0 ? value.choices : [value.start]
  return starts.map((start, index) => ({ index, start }))
})

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function previewAt(index: number): Promise<void> {
  const value = props.piece
  if (value === null || busy.value) return
  previewing.value = index
  try {
    const opened = await camera.preview(value.item, index)
    if (!opened) MessagePlugin.info('这段太短了，试听不了。')
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    previewing.value = -1
  }
}

async function useAt(index: number): Promise<void> {
  const value = props.piece
  if (value === null || busy.value) return
  choosing.value = index
  try {
    await camera.choose(value.item, index)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    choosing.value = -1
  }
}

async function dropPiece(): Promise<void> {
  const value = props.piece
  if (value === null || busy.value) return
  dropping.value = true
  try {
    await camera.drop(value.item)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    dropping.value = false
  }
}
</script>
