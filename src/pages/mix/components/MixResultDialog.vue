<template>
  <t-dialog
    :visible="visible"
    :header="title"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="result" class="mx-done">
      <p class="mx-done-sub">{{ subtitle }}</p>

      <div v-if="result.outputs.length > 0" class="mx-done-group">
        <div class="mx-done-row">
          <t-icon name="folder-open" class="mx-done-icon" />
          <span class="mx-done-label">保存位置</span>
          <span class="mx-done-value" :title="result.folderName">{{ result.folderName }}</span>
        </div>
        <div class="mx-done-row">
          <t-icon name="swap" class="mx-done-icon" />
          <span class="mx-done-label">方式</span>
          <span class="mx-done-value">{{ modeText }}</span>
        </div>
        <div v-if="result.skippedSeconds >= 1" class="mx-done-row">
          <t-icon name="time" class="mx-done-icon" />
          <span class="mx-done-label">已跳过</span>
          <span class="mx-done-value">黑场和定格画面 {{ secondsLabel(result.skippedSeconds) }}</span>
        </div>
        <div class="mx-done-row">
          <t-icon name="check" class="mx-done-icon" />
          <span class="mx-done-label">处理结果</span>
          <span class="mx-done-value">{{ resultText }}</span>
        </div>
      </div>

      <div v-if="result.errors.length > 0" class="mx-done-failed">
        <strong>{{ result.errors.length }} 条成片没成功</strong>
        <div
          v-for="(item, index) in shownErrors"
          :key="`${item.name}-${index}`"
          class="mx-done-error"
        >
          <span class="mx-done-error-name" :title="item.name">{{ item.name }}</span>
          <span class="mx-done-error-msg">{{ plainText(item.message, '这条成片暂时没能生成。') }}</span>
        </div>
        <div v-if="moreErrors > 0" class="mx-done-row">
          <span class="mx-done-label"></span>
          <span class="mx-done-value">还有 {{ moreErrors }} 条没成功</span>
        </div>
      </div>
    </div>

    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">好的</t-button>
      <t-button v-if="result && result.outputs.length > 0" theme="primary" @click="openFolder">
        打开文件夹
      </t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useMixStore } from '../../../stores/mix'
import { plainText, safeMessage, secondsLabel } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const mix = useMixStore()

const result = computed(() => mix.result)

const title = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.canceled) return '已停止混剪'
  if (value.outputs.length === 0) return '混剪失败'
  return value.errors.length === 0 ? '混剪完成' : '部分完成'
})

const subtitle = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.canceled) return '这次生成的文件已经清理'
  if (value.outputs.length === 0) return '这次没有生成成片'
  return `共 ${value.outputs.length} 条成片`
})

const modeText = computed(() => {
  const value = result.value
  if (value === null) return ''
  const label = value.mode === 'smart' ? '穿插' : '首尾相接'
  return `${label}，用到 ${value.sourceCount} 个素材`
})

const resultText = computed(() => {
  const value = result.value
  if (value === null) return ''
  return `已生成 ${value.outputs.length} 条成片，已另存为新的视频`
})

const shownErrors = computed(() => (result.value?.errors ?? []).slice(0, 6))
const moreErrors = computed(() => Math.max(0, (result.value?.errors.length ?? 0) - 6))

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function openFolder(): Promise<void> {
  const value = result.value
  if (value === null || value.folder === '') return
  try {
    await mix.reveal(value.folder)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
