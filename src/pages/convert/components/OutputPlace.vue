<template>
  <section class="output-place" aria-label="导出位置">
    <div class="fj-card-flat place-card">
      <span class="place-icon"><t-icon name="folder-open" /></span>
      <div class="place-meta">
        <strong>导出位置</strong>
        <span>{{ placeText }}</span>
      </div>
      <div class="place-actions">
        <t-button size="small" variant="text" @click="pickFolder">
          {{ conv.outputDir === null ? '选择文件夹' : '更换' }}
        </t-button>
        <t-button v-if="conv.outputDir !== null" size="small" variant="text" @click="conv.setOutputDir(null)">
          改回默认
        </t-button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { useConvertStore } from '../../../stores/convert'
import { fileNameOf } from '../../../lib/format'

const app = useAppStore()
const conv = useConvertStore()

const placeText = computed(() => {
  if (conv.outputDir === null) return '默认存到原文件所在文件夹，多个结果会放进新建文件夹'
  const trimmed = conv.outputDir.replace(/[\\/]+$/, '')
  const name = fileNameOf(trimmed)
  return name === '' ? '结果保存到选定的文件夹' : `结果保存到选定文件夹：${name}`
})

function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

async function pickFolder(): Promise<void> {
  try {
    const dir = await app.convertPickOutput()
    if (dir === null) return
    conv.setOutputDir(dir)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.place-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
}

.place-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-size: 16px;
}

.place-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.place-meta strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.place-meta span {
  font-size: 11px;
  line-height: 1.45;
  color: var(--fj-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

.place-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0;
}
</style>
