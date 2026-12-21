<template>
  <t-dialog
    :visible="visible"
    header="导出完成"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="result" class="qk-done">
      <p class="qk-done-sub">共保留 {{ result.segmentCount }} 段</p>

      <div class="qk-done-group">
        <div class="qk-done-row">
          <t-icon name="folder-open" class="qk-done-icon" />
          <span class="qk-done-label">保存位置</span>
          <span class="qk-done-value" :title="result.folderName">{{ result.folderName }}</span>
        </div>
        <div class="qk-done-row">
          <t-icon name="video" class="qk-done-icon" />
          <span class="qk-done-label">输出文件</span>
          <span class="qk-done-value" :title="result.name">{{ result.name }}</span>
        </div>
        <div class="qk-done-row">
          <t-icon name="time" class="qk-done-icon" />
          <span class="qk-done-label">总时长</span>
          <span class="qk-done-value">{{ formatDuration(result.durationSeconds) }}</span>
        </div>
        <div class="qk-done-row">
          <t-icon name="cut" class="qk-done-icon" />
          <span class="qk-done-label">保留片段</span>
          <span class="qk-done-value">{{ segmentText }}</span>
        </div>
        <div class="qk-done-row">
          <t-icon name="check" class="qk-done-icon" />
          <span class="qk-done-label">处理结果</span>
          <span class="qk-done-value">{{ resultText }}</span>
        </div>
      </div>
    </div>

    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">好的</t-button>
      <t-button v-if="result" theme="primary" @click="openFolder">打开文件夹</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useQuickStore } from '../../../stores/quick'
import { formatDuration, safeMessage } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const store = useQuickStore()

const result = computed(() => store.result)

const segmentText = computed(() => {
  const value = result.value
  if (value === null) return ''
  const base = `${value.segmentCount} 段`
  return value.removedSeconds > 0 ? `${base}，去掉 ${formatDuration(value.removedSeconds)}` : base
})

const resultText = computed(() => {
  const value = result.value
  if (value === null) return ''
  return value.cpuFallback ? '已导出快剪视频，已用兼容方式导出' : '已导出快剪视频'
})

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function openFolder(): Promise<void> {
  const value = result.value
  if (value === null || value.folder === '') return
  try {
    await store.reveal(value.folder)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
