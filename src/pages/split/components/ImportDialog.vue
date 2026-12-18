<template>
  <t-dialog
    :visible="visible"
    header="选择导入类型"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="sp-import">
      <button type="button" class="fj-card sp-import-card" @click="choose('folder')">
        <span class="sp-import-icon"><t-icon name="folder-open" /></span>
        <span class="sp-import-meta">
          <strong>文件夹</strong>
          <span>分割文件夹里的所有视频</span>
        </span>
        <t-icon name="arrow-right" class="sp-import-go" />
      </button>
      <button type="button" class="fj-card sp-import-card" @click="choose('file')">
        <span class="sp-import-icon"><t-icon name="video" /></span>
        <span class="sp-import-meta">
          <strong>单个视频</strong>
          <span>只分割选中的视频</span>
        </span>
        <t-icon name="arrow-right" class="sp-import-go" />
      </button>
    </div>
    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">取消</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { MessagePlugin } from 'tdesign-vue-next'
import { useSplitStore } from '../../../stores/split'
import { safeMessage } from '../lib'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const split = useSplitStore()

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function choose(kind: 'file' | 'folder'): Promise<void> {
  try {
    await split.pickInput(kind)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
