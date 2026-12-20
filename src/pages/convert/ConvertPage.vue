<template>
  <div class="page convert-page">
    <WindowHeader
      title="转换"
      :back="true"
      :show-progress="true"
      :progress="app.convertOverallProgress / 100"
      :busy="busy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="cv-content">
        <ModuleIntro module="convert" />
        <FileBar />
        <KindTabs />
        <VideoPanel v-if="conv.activeKind === 'video'" />
        <AudioPanel v-else-if="conv.activeKind === 'audio'" />
        <ImagePanel v-else-if="conv.activeKind === 'image'" />
        <PdfPanel v-else-if="conv.activeKind === 'pdf'" />
        <p v-else class="cv-hint">先添加视频、音频、图片或 PDF 文件，再选处理方式。</p>
        <OutputPlace />
        <ResultList />
      </div>
    </div>

    <footer class="convert-footer">
      <span class="footer-note">{{ footerNote }}</span>
      <div class="footer-actions">
        <t-button v-if="app.convertActiveCount > 0" variant="outline" @click="cancelAll">取消全部</t-button>
        <t-button
          class="start-btn"
          theme="primary"
          :disabled="!canStart"
          :loading="starting || conv.manualBusy"
          @click="start"
        >
          <template #icon><t-icon :name="startIcon" /></template>
          {{ startLabel }}{{ count > 0 ? `（${count}）` : '' }}
        </t-button>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import FileBar from './components/FileBar.vue'
import KindTabs from './components/KindTabs.vue'
import VideoPanel from './components/VideoPanel.vue'
import AudioPanel from './components/AudioPanel.vue'
import ImagePanel from './components/ImagePanel.vue'
import PdfPanel from './components/PdfPanel.vue'
import OutputPlace from './components/OutputPlace.vue'
import ResultList from './components/ResultList.vue'
import { useAppStore } from '../../stores/app'
import { useConvertStore } from '../../stores/convert'
import { convertActionLabel } from '../../lib/format'
import { startManualConvert } from './lib/pdfRun'
import {
  videoFormatSupportsCodec,
  type ConvertAction,
  type ConvertStartInput
} from '../../../src-dashou/contracts/convert'

const router = useRouter()
const app = useAppStore()
const conv = useConvertStore()
const starting = ref(false)

const count = computed(() => conv.currentFiles.length)
const busy = computed(() => app.convertHasRunning || conv.manualBusy)

const currentAction = computed<ConvertAction | null>(() => {
  switch (conv.activeKind) {
    case 'video':
      if (conv.videoTask === 'resize') return 'video-resize'
      return conv.videoFormat === '.gif' ? 'video-gif' : 'video-format'
    case 'audio':
      return 'audio-convert'
    case 'image':
      if (conv.imageTask === 'format') return 'image-format'
      if (conv.imageTask === 'compress') return 'image-compress'
      if (conv.imageTask === 'ico') return 'image-ico'
      return 'image-pdf'
    case 'pdf':
      return conv.pdfTask
    default:
      return null
  }
})

const startLabel = computed(() =>
  currentAction.value === null ? '开始处理' : convertActionLabel(currentAction.value)
)

const startIcon = computed(() => {
  const action = currentAction.value
  if (action === null) return 'refresh'
  if (action === 'video-resize') return 'frame'
  if (action === 'video-gif') return 'play'
  if (action === 'video-format') return 'swap'
  if (action === 'audio-convert') return 'audio'
  if (action === 'image-compress') return 'minus'
  if (action === 'image-ico') return 'grid'
  if (action === 'image-pdf' || action.startsWith('pdf-')) return 'file-pdf'
  return 'refresh'
})

const canStart = computed(() => count.value > 0 && !conv.manualBusy && !starting.value)

const footerNote = computed(() => {
  if (count.value === 0) return '先添加文件，再选择处理方式。'
  if (conv.outputDir !== null) return '结果保存到选定的文件夹。'
  if (count.value > 1) return '结果默认保存在原文件所在文件夹，多个文件会放进新建文件夹。'
  return '结果默认保存在原文件所在文件夹。'
})

function safeMessage(error: unknown): string {
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '操作没有成功，请重试。'
}

function back(): void {
  void router.push('/')
}

async function start(): Promise<void> {
  if (starting.value || conv.manualBusy) return
  const kind = conv.activeKind
  const action = currentAction.value
  const files = [...conv.currentFiles]
  if (kind === null || action === null || files.length === 0) {
    MessagePlugin.info('先添加要处理的文件。')
    return
  }
  if (kind === 'pdf' && action === 'pdf-merge' && files.length < 2) {
    MessagePlugin.info('至少要选两份 PDF 才能合并。')
    return
  }
  starting.value = true
  try {
    if (kind === 'pdf' || action === 'image-pdf') {
      const result = await startManualConvert({ action, files, outputDir: conv.outputDir })
      if (result.started) {
        MessagePlugin.success('已开始处理。')
        if (result.skipped > 0) MessagePlugin.info(`有 ${result.skipped} 份 PDF 只有一页，已跳过。`)
      } else if (result.errors.length > 0) {
        MessagePlugin.warning('有些文件读不了，已跳过。')
      } else if (result.skipped > 0) {
        MessagePlugin.info('只有一页的 PDF 不用拆分。')
      } else {
        MessagePlugin.info('没有可以处理的文件。')
      }
      return
    }
    const input: ConvertStartInput = {
      action,
      files: files.map((file) => file.path),
      outputDir: conv.outputDir ?? undefined
    }
    if (kind === 'video' && action === 'video-resize') input.ratio = conv.videoRatio
    if (kind === 'video' && action === 'video-format') {
      input.format = conv.videoFormat
      if (videoFormatSupportsCodec(conv.videoFormat)) input.codec = conv.videoCodec
    }
    if (kind === 'audio') input.format = conv.audioFormat
    if (kind === 'image' && action === 'image-format') input.format = conv.imageFormat
    const result = await app.convertStart(input)
    if (result.jobIds.length === 0) {
      MessagePlugin.info('没有可以处理的文件。')
      return
    }
    conv.removeFiles(files.map((file) => file.path))
    MessagePlugin.success('已加入处理队列。')
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    starting.value = false
  }
}

async function cancelAll(): Promise<void> {
  try {
    await app.convertCancelAll()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

onMounted(() => {
  void app.ensureConvertCapabilities()
})
</script>

<style src="./convert.css"></style>

<style scoped>
.convert-footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--fj-line);
  background: var(--fj-window);
}

.footer-note {
  font-size: 11px;
  color: var(--fj-text-faint);
  line-height: 1.4;
}

.footer-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}

.start-btn {
  height: 36px;
  border-radius: var(--fj-radius-md);
  font-size: 13px;
}
</style>
