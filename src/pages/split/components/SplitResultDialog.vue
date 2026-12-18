<template>
  <t-dialog
    :visible="visible"
    :header="title"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="result" class="sp-done">
      <p class="sp-done-sub">{{ subtitle }}</p>

      <div v-if="result.clips.length > 0" class="sp-done-group">
        <div class="sp-done-row">
          <t-icon name="folder-open" class="sp-done-icon" />
          <span class="sp-done-label">保存位置</span>
          <span class="sp-done-value" :title="result.folderName">{{ result.folderName }}</span>
        </div>
        <div class="sp-done-row">
          <t-icon name="check" class="sp-done-icon" />
          <span class="sp-done-label">处理结果</span>
          <span class="sp-done-value">{{ resultText }}</span>
        </div>
      </div>

      <div v-if="result.errors.length > 0" class="sp-done-failed">
        <strong>{{ result.errors.length }} 个片段没成功</strong>
        <div
          v-for="(item, index) in result.errors"
          :key="`${item.name}-${index}`"
          class="sp-done-error"
        >
          <span class="sp-done-error-name" :title="item.name">{{ item.name }}</span>
          <span class="sp-done-error-msg">{{ plainText(item.message, '这段暂时没能生成。') }}</span>
        </div>
      </div>

      <div v-if="shownNotes.length > 0" class="sp-done-group">
        <div v-for="(note, index) in shownNotes" :key="index" class="sp-done-row">
          <t-icon name="info-circle" class="sp-done-icon" />
          <span class="sp-done-label">提示</span>
          <span class="sp-done-value">{{ plainText(note, '有些内容被跳过了。') }}</span>
        </div>
        <div v-if="moreNotes > 0" class="sp-done-row">
          <t-icon name="info-circle" class="sp-done-icon" />
          <span class="sp-done-label"></span>
          <span class="sp-done-value">还有 {{ moreNotes }} 条类似提示</span>
        </div>
      </div>
    </div>

    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">好的</t-button>
      <t-button v-if="result && result.clips.length > 0" theme="primary" @click="openFolder">
        打开文件夹
      </t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useSplitStore } from '../../../stores/split'
import { plainText, safeMessage } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const split = useSplitStore()

const result = computed(() => split.result)

const title = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.clips.length === 0) return '分割失败'
  return value.errors.length === 0 ? '处理完成' : '部分完成'
})

const subtitle = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.clips.length === 0) return '这次没有生成片段'
  return `共 ${value.clips.length} 个片段`
})

const resultText = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.cpuFallbackClips > 0) {
    return `已生成 ${value.clips.length} 段，其中 ${value.cpuFallbackClips} 段硬件编码失败，改用 CPU`
  }
  return `已生成 ${value.clips.length} 段，已另存为新的视频`
})

const shownNotes = computed(() => (result.value?.notes ?? []).slice(0, 4))
const moreNotes = computed(() => Math.max(0, (result.value?.notes.length ?? 0) - 4))

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function openFolder(): Promise<void> {
  const value = result.value
  if (value === null || value.folder === '') return
  try {
    await split.reveal(value.folder)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
