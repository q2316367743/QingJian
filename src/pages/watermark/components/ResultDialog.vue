<template>
  <t-dialog
    :visible="visible"
    :header="title"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="result" class="wm-result">
      <p class="wm-dialog-sub">{{ subtitle }}</p>
      <div v-if="result.outputs.length > 0" class="wm-result-group">
        <div class="wm-result-row">
          <AppIcon name="folder-open" />
          <span class="wm-result-label">保存位置</span>
          <span class="wm-result-value" :title="result.folderName">{{ result.folderName }}</span>
        </div>
        <div class="wm-result-row">
          <AppIcon name="check" />
          <span class="wm-result-label">水印成品</span>
          <span class="wm-result-value">共 {{ result.outputs.length }} 个文件</span>
        </div>
      </div>
      <div v-if="result.outputs.length > 0" class="wm-result-list" aria-label="水印成品">
        <div v-for="item in result.outputs" :key="item.path" class="wm-result-file">
          <AppIcon name="video" />
          <span class="wm-result-name" :title="item.name">{{ item.name }}</span>
        </div>
      </div>
      <div v-if="result.errors.length > 0" class="wm-result-failed">
        <strong>{{ result.errors.length }} 项没成功</strong>
        <div
          v-for="(item, index) in shownErrors"
          :key="`${item.name}-${index}`"
          class="wm-result-error"
        >
          <span class="wm-result-error-name" :title="item.name">{{ item.name }}</span>
          <span class="wm-result-error-msg">
            {{ plainText(item.message, '这个视频的水印没有加上。') }}
          </span>
        </div>
        <div v-if="moreErrors > 0" class="wm-result-row">
          <span class="wm-result-label" />
          <span class="wm-result-value">还有 {{ moreErrors }} 项没成功</span>
        </div>
      </div>
    </div>
    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">好的</t-button>
      <t-button
        v-if="result && result.outputs.length > 0"
        theme="primary"
        :loading="opening"
        @click="openFolder"
      >
        打开文件夹
      </t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useWatermarkStore } from '../../../stores/watermark'
import AppIcon from '../../../components/common/AppIcon.vue'
import { plainText, safeMessage } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()

const store = useWatermarkStore()
const opening = ref(false)
const result = computed(() => store.state.result)

const title = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.outputs.length === 0) return '水印没有成功'
  return value.errors.length === 0 ? (value.single ? '水印加好了' : '水印都加好了') : '部分完成'
})

const subtitle = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.outputs.length === 0) return '这次没有生成水印成品'
  return value.single
    ? '已生成 1 个带水印的视频'
    : `已生成 ${value.outputs.length} 个带水印的视频，收在新建的文件夹里`
})

const shownErrors = computed(() => (result.value?.errors ?? []).slice(0, 6))
const moreErrors = computed(() => Math.max(0, (result.value?.errors.length ?? 0) - 6))

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function openFolder(): Promise<void> {
  const value = result.value
  if (value === null || value.outputs.length === 0 || value.folder === '') return
  opening.value = true
  try {
    await store.reveal(value.folder)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    opening.value = false
  }
}
</script>
