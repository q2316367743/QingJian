<template>
  <section v-if="result" class="sp-result" aria-label="分割结果">
    <div class="sp-section-head">
      <h3>分割结果</h3>
      <span>{{ headRight }}</span>
    </div>
    <div class="fj-card-flat sp-result-card">
      <p v-if="result.canceled" class="sp-result-note">
        已取消，这次生成的文件都清理干净了，原视频没有改动。
      </p>
      <template v-else>
        <div class="sp-result-summary">
          <div class="sp-result-summary-text">
            <strong>{{ headline }}</strong>
            <span>{{ summaryText }}</span>
          </div>
          <t-button
            v-if="result.folder !== '' && result.clips.length > 0"
            size="small"
            variant="outline"
            @click="reveal(result.folder, '找不到保存位置了。')"
          >
            在访达显示
          </t-button>
        </div>

        <div v-if="result.clips.length > 0" class="sp-clip-list">
          <div v-for="clip in result.clips" :key="clip.output" class="sp-clip-row">
            <div class="sp-clip-info">
              <strong :title="clip.name">{{ clip.name }}</strong>
              <span>{{ clipMeta(clip.start, clip.end, clip.speed) }}</span>
            </div>
            <t-button
              size="small"
              variant="text"
              @click="reveal(clip.output, '找不到这个片段了，可能已被移走。')"
            >
              显示
            </t-button>
          </div>
        </div>

        <div v-if="result.errors.length > 0" class="sp-result-errors">
          <strong>{{ result.errors.length }} 段没成功</strong>
          <div
            v-for="(item, index) in result.errors"
            :key="`${item.name}-${index}`"
            class="sp-result-error"
          >
            <span class="sp-result-error-name" :title="item.name">{{ item.name }}</span>
            <span class="sp-result-error-msg">{{ plainText(item.message, '这段暂时没能生成。') }}</span>
          </div>
        </div>

        <div v-if="result.notes.length > 0" class="sp-notes">
          <div v-for="(note, index) in result.notes" :key="index" class="sp-note-row">
            <t-icon name="info-circle" />
            <span>{{ plainText(note, '有些内容被跳过了。') }}</span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useSplitStore } from '../../../stores/split'
import { clipMeta, plainText, safeMessage } from '../lib'

const split = useSplitStore()

const result = computed(() => split.result)

const headRight = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.canceled) return '已停止'
  if (value.folderName !== '') return `保存在「${value.folderName}」`
  return '完成'
})

const headline = computed(() => {
  const value = result.value
  if (value === null) return ''
  if (value.clips.length > 0) return `已生成 ${value.clips.length} 个片段`
  return '没有生成片段'
})

const summaryText = computed(() => {
  const value = result.value
  if (value === null) return ''
  const parts: string[] = []
  if (value.folderName !== '') parts.push(`保存位置：${value.folderName}`)
  if (value.clips.length > 0) {
    parts.push(
      value.cpuFallbackClips > 0
        ? `其中 ${value.cpuFallbackClips} 段硬件编码失败，改用 CPU`
        : '已另存为新的视频'
    )
  }
  if (value.errors.length > 0) parts.push(`${value.errors.length} 段没成功`)
  if (parts.length === 0) return '原视频没有改动，可以调整参数再试一次。'
  return `${parts.join('；')}。`
})

async function reveal(path: string, fallback: string): Promise<void> {
  try {
    await split.reveal(path)
  } catch (error) {
    const message = safeMessage(error)
    MessagePlugin.error(message === '操作没有成功，请重试。' ? fallback : message)
  }
}
</script>
