<template>
  <section v-if="result" class="fl-result" aria-label="过滤结果">
    <div class="fl-section-head">
      <h3>过滤结果</h3>
      <span>{{ result.canceled ? '已停止' : result.folderName !== '' ? `保存在「${result.folderName}」` : '完成' }}</span>
    </div>
    <div class="fj-card-flat fl-result-card">
      <p v-if="result.canceled" class="fl-result-note">
        已取消，这次生成的文件都清理干净了，原文件没有改动。
      </p>
      <template v-else>
        <div class="fl-result-summary">
          <div class="fl-result-summary-text">
            <strong>{{ headline }}</strong>
            <span>{{ subline }}</span>
          </div>
          <t-button
            v-if="result.folder !== '' && result.results.length > 0"
            size="small"
            variant="outline"
            @click="reveal(result.folder)"
          >
            在访达显示
          </t-button>
        </div>

        <div v-if="result.results.length > 0" class="fl-result-list">
          <div v-for="row in result.results" :key="row.output" class="fl-result-row">
            <div class="fl-result-info">
              <strong :title="row.relative || row.name">{{ row.relative || row.name }}</strong>
              <span>
                {{ formatDuration(row.originalSeconds) }} → {{ formatDuration(row.processedSeconds) }}
                · {{ row.untouched ? '几乎没停顿，原样保留' : `剪掉 ${row.removedSegments} 处停顿` }}
              </span>
            </div>
            <t-button size="small" variant="text" @click="reveal(row.output)">显示</t-button>
          </div>
        </div>

        <div v-if="result.errors.length > 0" class="fl-result-errors">
          <strong>有 {{ result.errors.length }} 个文件没成功</strong>
          <div v-for="item in result.errors" :key="item.name" class="fl-result-error">
            <span :title="item.name">{{ item.name }}</span>
            <span>{{ plain(item.message, '这个文件没能处理成功，换一种方式再试。') }}</span>
          </div>
        </div>

        <p v-if="result.results.length === 0 && result.errors.length === 0" class="fl-result-note">
          这些文件几乎没有停顿，原文件保持不动，没有生成新文件。
        </p>
        <p v-else-if="result.untouched > 0 && result.results.length > 0" class="fl-result-note">
          其中 {{ result.untouched }} 个文件几乎没停顿，原样保留在结果里。
        </p>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useFilterStore } from '../../../stores/filter'
import { formatDuration, safeMessage } from '../lib'

const filter = useFilterStore()
const result = computed(() => filter.result)

const headline = computed(() => {
  const value = result.value
  if (value === null) return ''
  const ok = value.results.filter((row) => !row.untouched).length
  if (ok > 0) return `已过滤 ${ok} 个文件`
  if (value.results.length > 0) return '这些文件原样保留'
  return '这次没有生成新文件'
})

const subline = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.errors.length > 0) return `还有 ${value.errors.length} 个文件没成功，原因在下面。`
  if (value.results.length > 0) return '点文件名旁边的「显示」，可以直接找到结果。'
  return '原文件没有改动，可以换一种方式再试。'
})

function plain(text: string, fallback: string): string {
  return /[\u3400-\u9fff]/.test(text) ? text : fallback
}

async function reveal(path: string): Promise<void> {
  try {
    await filter.reveal(path)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.fl-result {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fl-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.fl-section-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
}

.fl-section-head span {
  font-size: 11px;
  color: var(--fj-text-faint);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-result-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
}

.fl-result-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.fl-result-summary-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.fl-result-summary-text strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-result-summary-text span {
  font-size: 11px;
  line-height: 1.45;
  color: var(--fj-text-muted);
}

.fl-result-list,
.fl-result-errors {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.fl-result-row,
.fl-result-error {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
}

.fl-result-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fl-result-info strong {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-strong);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fl-result-info span {
  font-size: 10px;
  color: var(--fj-text-faint);
}

.fl-result-errors > strong {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-result-error {
  align-items: flex-start;
  flex-direction: column;
  gap: 1px;
  font-size: 10px;
  color: var(--fj-text-muted);
}

.fl-result-error span:first-child {
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-result-note {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--fj-text-muted);
}
</style>
