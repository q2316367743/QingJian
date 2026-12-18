<template>
  <t-dialog
    :visible="visible"
    :header="title"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div v-if="result" class="cm-result">
      <p class="cm-result-sub">{{ subtitle }}</p>

      <template v-if="result.outputs.length > 0">
        <div class="cm-result-group">
          <div class="cm-result-row">
            <t-icon name="folder-open" class="cm-result-icon" />
            <span class="cm-result-label">保存位置</span>
            <span class="cm-result-value" :title="result.folderName">{{ result.folderName }}</span>
          </div>
          <div class="cm-result-row">
            <t-icon name="check" class="cm-result-icon" />
            <span class="cm-result-label">对齐结果</span>
            <span class="cm-result-value">共 {{ result.outputs.length }} 个文件</span>
          </div>
        </div>

        <div class="cm-result-list" aria-label="对齐好的文件">
          <div v-for="item in result.outputs" :key="item.path" class="cm-result-file">
            <t-icon :name="iconOf(item.name)" class="cm-result-icon" />
            <span class="cm-result-name" :title="item.name">{{ item.name }}</span>
          </div>
        </div>

        <div v-if="result.check !== ''" class="cm-result-check">
          <div class="cm-result-check-text">
            <strong>对齐检查</strong>
            <span>多台画面拼在一起，方便核对口型是否同步。</span>
          </div>
          <t-button size="small" variant="outline" :loading="checking" @click="openCheck">
            打开看看
          </t-button>
        </div>
      </template>

      <div v-if="result.errors.length > 0" class="cm-result-failed">
        <strong>{{ result.errors.length }} 项没成功</strong>
        <div
          v-for="(item, index) in shownErrors"
          :key="`${item.name}-${index}`"
          class="cm-result-error"
        >
          <span class="cm-result-error-name" :title="item.name">{{ item.name }}</span>
          <span class="cm-result-error-msg">
            {{ plainText(item.message, '这一项暂时没能生成。') }}
          </span>
        </div>
        <div v-if="moreErrors > 0" class="cm-result-row">
          <span class="cm-result-label"></span>
          <span class="cm-result-value">还有 {{ moreErrors }} 项没成功</span>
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
import { useCameraStore } from '../../../stores/camera'
import { plainText, safeMessage } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()

const camera = useCameraStore()
const checking = ref(false)
const opening = ref(false)

const result = computed(() => camera.result)

const title = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.outputs.length === 0) return '对齐没有成功'
  return value.errors.length === 0 ? '对齐好了' : '部分完成'
})

const subtitle = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.outputs.length === 0) return '这次没有生成对齐文件'
  return `已生成 ${value.outputs.length} 个对齐文件，收在新建的文件夹里`
})

const shownErrors = computed(() => (result.value?.errors ?? []).slice(0, 6))
const moreErrors = computed(() => Math.max(0, (result.value?.errors.length ?? 0) - 6))

function iconOf(name: string): string {
  return name.toLowerCase().endsWith('.wav') ? 'audio' : 'video'
}

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function openFolder(): Promise<void> {
  const value = result.value
  if (value === null || value.folder === '') return
  opening.value = true
  try {
    await camera.reveal(value.folder)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    opening.value = false
  }
}

async function openCheck(): Promise<void> {
  checking.value = true
  try {
    await camera.openCheck()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    checking.value = false
  }
}
</script>
