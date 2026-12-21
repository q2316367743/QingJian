<template>
  <t-dialog
    :visible="visible"
    :header="title"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="result" class="mg-done">
      <p class="mg-done-sub">共 {{ result.clipCount }} 个视频</p>

      <div class="mg-done-group">
        <div class="mg-done-row">
          <t-icon name="folder-open" class="mg-done-icon" />
          <span class="mg-done-label">保存位置</span>
          <span class="mg-done-value" :title="result.folderName">{{ result.folderName }}</span>
        </div>
        <div class="mg-done-row">
          <t-icon name="layers" class="mg-done-icon" />
          <span class="mg-done-label">输出文件</span>
          <span class="mg-done-value" :title="result.name">{{ result.name }}</span>
        </div>
        <div class="mg-done-row">
          <t-icon name="time" class="mg-done-icon" />
          <span class="mg-done-label">总时长</span>
          <span class="mg-done-value">{{ formatDuration(result.durationSeconds) }}</span>
        </div>
        <div class="mg-done-row">
          <t-icon name="check" class="mg-done-icon" />
          <span class="mg-done-label">处理结果</span>
          <span class="mg-done-value">{{ resultText }}</span>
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
import { useMergeStore } from '../../../stores/merge'
import { formatDuration, safeMessage } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const store = useMergeStore()

const result = computed(() => store.result)
const title = '合并完成'

const resultText = computed(() => {
  const value = result.value
  if (value === null) return ''
  const base = `已把 ${value.clipCount} 个视频合并成一个视频`
  return value.cpuFallback ? `${base}，已用兼容方式导出` : base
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
