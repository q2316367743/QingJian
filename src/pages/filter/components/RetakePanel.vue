<template>
  <section class="fl-retake" aria-label="去口误">
    <div class="fj-card-flat fl-retake-card">
      <div class="fl-retake-head">
        <span class="fl-retake-icon"><t-icon name="microphone" /></span>
        <div class="fl-retake-title">
          <strong>去口误</strong>
          <span>说话时说错又重说的地方，只保留最后一遍。</span>
        </div>
        <t-switch v-model="dropProxy" :disabled="!filter.asrReady || filter.busy" />
      </div>

      <template v-if="!filter.asrReady">
        <div class="fl-asr-guide">
          <div class="fl-asr-text">
            <strong>{{ downloading ? '正在准备去口误组件' : '还没有准备去口误组件' }}</strong>
            <span>{{ asrDetail }}</span>
            <t-progress
              v-if="downloading"
              class="fl-asr-progress"
              :percentage="percentOf(asr.progress)"
              :label="false"
              theme="line"
              size="small"
              status="active"
            />
          </div>
          <t-button v-if="downloading" variant="outline" size="small" @click="cancelDownload">
            取消
          </t-button>
          <t-button v-else theme="primary" size="small" @click="download">
            {{ error ? '重新准备' : '准备组件（约 310MB）' }}
          </t-button>
        </div>
        <p class="fl-hint">不准备也能用上面的方式正常过滤。</p>
      </template>

      <template v-else>
        <div class="fl-retake-row">
          <span class="fl-retake-status">{{ statusText }}</span>
          <t-button
            v-if="targets.length > 0"
            size="small"
            variant="outline"
            :loading="filter.listening"
            :disabled="filter.busy && !filter.listening"
            @click="listen"
          >
            {{ filter.listening ? '正在找…' : unlistened.length > 0 ? '找出重复说的话' : '重新找口误' }}
          </t-button>
        </div>
        <t-progress
          v-if="filter.listening"
          :percentage="percentOf(filter.listenProgress)"
          :label="false"
          theme="line"
          size="small"
          status="active"
        />
        <p v-if="listenFailed !== ''" class="fl-hint">{{ listenFailed }}</p>
        <p class="fl-hint">
          {{ filter.dropRetakes ? '过滤时会一并处理找到的口误；分不出停顿的文件只换补录，不剪停顿也不动口误。' : '去口误已关闭，过滤时只剪停顿和补录。' }}
        </p>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../../stores/app'
import { useFilterStore } from '../../../stores/filter'
import { formatBytes, messageOf, percentOf } from '../../../lib/format'
import { safeMessage } from '../lib'

const app = useAppStore()
const filter = useFilterStore()

const asr = computed(() => app.models.asr)
const downloading = computed(() => asr.value.downloading)
const error = computed(() => asr.value.error)

const dropProxy = computed({
  get: () => filter.dropRetakes,
  set: (value: boolean) => filter.setDropRetakes(value)
})

const asrDetail = computed(() => {
  if (asr.value.downloading) {
    return `已下载 ${formatBytes(asr.value.received)} / ${formatBytes(asr.value.total)}，完成后打开开关就能用。`
  }
  if (asr.value.error) return asr.value.error
  return '用来找出说话时的重复和改口，约 310MB，只需准备一次。'
})

const listenFailed = computed(() => {
  const job = filter.latestJob
  return job !== null && job.kind === 'listen' && job.status === 'failed'
    ? job.message || '去口误暂时用不了，已跳过这一遍，仍可正常过滤。'
    : ''
})

const targets = computed(() => filter.items.filter((item) => item.usable && !item.silent))
const unlistened = computed(() => targets.value.filter((item) => !item.listened))

const statusText = computed(() => {
  if (filter.listening) return filter.latestJob?.message || '正在找口误…'
  const selected = filter.selected
  if (selected !== null && selected.noPauses) {
    return `「${selected.name}」分不出停顿，找到的口误不会参与过滤，仍可只换补录。`
  }
  if (selected !== null && selected.usable && !selected.silent && selected.listened) {
    return selected.retakes.length > 0
      ? `「${selected.name}」找到 ${selected.retakes.length} 处可能的口误。`
      : `「${selected.name}」没有找到明显的口误。`
  }
  if (targets.value.length === 0) return '添加有声音的文件后，可以找出重复说的话。'
  if (unlistened.value.length > 0) {
    return `还有 ${unlistened.value.length}/${targets.value.length} 个文件没找过口误。`
  }
  return '这些文件都已经找过口误。'
})

async function download(): Promise<void> {
  try {
    const next = await app.downloadModel('asr')
    if (next.notice) MessagePlugin.info(next.notice)
  } catch (err) {
    MessagePlugin.error(messageOf(err))
  }
}

async function cancelDownload(): Promise<void> {
  try {
    await app.cancelDownloadModel('asr')
  } catch (err) {
    MessagePlugin.error(messageOf(err))
  }
}

async function listen(): Promise<void> {
  try {
    await filter.listen()
  } catch (err) {
    MessagePlugin.error(safeMessage(err))
  }
}
</script>

<style scoped>
.fl-retake-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
}

.fl-retake-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.fl-retake-icon {
  width: 28px;
  height: 28px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
  color: var(--fj-text-muted);
  font-size: 15px;
}

.fl-retake-title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fl-retake-title strong {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-retake-title span {
  font-size: 11px;
  line-height: 1.45;
  color: var(--fj-text-muted);
}

.fl-asr-guide,
.fl-retake-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 9px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-md);
  background: var(--fj-fill);
}

.fl-asr-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.fl-asr-text strong {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-asr-text span,
.fl-retake-status {
  font-size: 10px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.fl-retake-status {
  flex: 1;
  min-width: 0;
}

.fl-asr-progress {
  margin-top: 3px;
}

.fl-hint {
  margin: 0;
  font-size: 10px;
  line-height: 1.5;
  color: var(--fj-text-faint);
}
</style>
