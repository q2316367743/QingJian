<template>
  <t-dialog
    :visible="visible"
    :header="`查看智能校对改动（${fixes.length} 处）`"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="sub-proof">
      <p class="sub-proof-sub">这些改动已经写入字幕文件，可逐条查看。</p>
      <div class="sub-proof-list" aria-label="校对改动">
        <div v-for="(fix, index) in fixes" :key="`${fix.line}-${index}`" class="sub-proof-row">
          <div class="sub-proof-main">
            <div class="sub-proof-change">
              <span class="sub-proof-before">{{ fix.before }}</span>
              <span class="sub-proof-arrow" aria-hidden="true">→</span>
              <span class="sub-proof-after">{{ fix.after }}</span>
            </div>
            <p v-if="fix.why !== ''" class="sub-proof-why">{{ fix.why }}</p>
            <p v-else class="sub-proof-why">第 {{ fix.line }} 句</p>
          </div>
        </div>
      </div>
    </div>
    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">关闭</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import type { SubtitleAiFixView } from '../../../../src-dashou/contracts/subtitle'

defineProps<{ visible: boolean; fixes: SubtitleAiFixView[] }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()

function onVisible(value: boolean): void {
  emit('update:visible', value)
}
</script>
