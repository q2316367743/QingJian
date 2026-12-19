import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useAppStore } from '../../stores/app'
import { useSubtitleStore } from '../../stores/subtitle'
import { formatBytes, messageOf, percentOf } from '../../lib/format'
import { isAudioFileName } from '../../../src-dashou/contracts/media'
import { copyToClipboard, exportPlaceText, plainText, safeMessage } from './lib'

const SKIPPED_MESSAGE = '有文件没有用上，已跳过。'

export function useSubtitlePage() {
  const router = useRouter()
  const store = useSubtitleStore()
  const app = useAppStore()
  const dragging = ref(false)
  const proofreadOpen = ref(false)
  const starting = ref(false)
  let lastCopied = ''

  const asr = computed(() => app.models.asr)
  const modelReady = computed(() => asr.value.ready)
  const modelDownloading = computed(() => asr.value.downloading)
  const modelPercent = computed(() => percentOf(asr.value.progress))
  const modelDetail = computed(() => {
    const state = asr.value
    if (state.downloading) {
      return `已下载 ${formatBytes(state.received)} / ${formatBytes(state.total)}，完成后就能开始识别。`
    }
    if (state.error) return plainText(state.error, '识别组件没有准备好，请再试一次。')
    return '用来把视频和音频里的说话转成字幕，约 310MB，只需准备一次。'
  })

  const file = computed(() => store.file)
  const script = computed(() => store.script)
  const outputName = computed(() => store.outputName)
  const running = computed(() => store.running)
  const result = computed(() => store.result)
  const pageBusy = computed(() => running.value || starting.value)
  const headerProgress = computed(() => store.headerProgress)
  const runPercent = computed(() => percentOf(store.progress / 100))
  const exportText = computed(() => exportPlaceText(outputName.value))
  const hasOutput = computed(() => outputName.value !== '')
  const resultReady = computed(() => result.value !== null && !running.value)
  const noticeText = computed(() => {
    if (running.value || result.value !== null) return ''
    return plainText(store.message, '')
  })
  const canRun = computed(
    () => file.value !== null && modelReady.value && !pageBusy.value
  )
  const fixes = computed(() => result.value?.aiFixes ?? [])
  const sourceIcon = computed(() =>
    isAudioFileName(file.value?.name ?? '') ? 'audio' : 'video'
  )

  const summaryTitle = computed(() => {
    if (running.value) return plainText(store.message, '正在识别…')
    if (file.value === null) return '先选要识别的视频或音频'
    if (!modelReady.value) return '先准备好识别组件'
    if (script.value !== null) return '已加上口播稿，识别后按稿校对'
    return '识别完会整理成带时间的字幕'
  })
  const summarySub = computed(() => {
    if (running.value) return '完成后会生成字幕文件和文案，并自动复制文案。'
    if (file.value === null) return '一次识别一个文件，拖入视频、音频或口播稿都可以。'
    if (!modelReady.value) return '准备好后就能开始识别。'
    if (script.value !== null) return '说的和稿子不一样的地方不会按稿子改。'
    return '可加上口播稿和常用词，让错字更少；开启智能校对会多找一遍。'
  })

  function back(): void {
    router.back()
  }

  async function pickFile(): Promise<void> {
    if (pageBusy.value) return
    try {
      const picked = await store.pick()
      if (!picked.canceled && picked.skipped > 0) {
        MessagePlugin.info(SKIPPED_MESSAGE)
      }
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function clearFile(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.clearFile()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function onDragOver(): void {
    if (pageBusy.value) return
    dragging.value = true
  }

  function onDragLeave(event: DragEvent): void {
    const current = event.currentTarget
    const next = event.relatedTarget
    if (current instanceof Node && next instanceof Node && current.contains(next)) return
    dragging.value = false
  }

  async function onDrop(event: DragEvent): Promise<void> {
    dragging.value = false
    if (pageBusy.value) return
    const paths: string[] = []
    for (const item of Array.from(event.dataTransfer?.files ?? [])) {
      const path: unknown = Reflect.get(item, 'path')
      if (typeof path === 'string' && path.trim() !== '') paths.push(path)
    }
    if (paths.length === 0) {
      MessagePlugin.info('请把视频、音频或口播稿文件拖进来。')
      return
    }
    try {
      const collected = await store.collect(paths)
      if (collected.skipped > 0) MessagePlugin.info(SKIPPED_MESSAGE)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function pickOutput(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.pickOutput()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function resetOutput(): Promise<void> {
    if (pageBusy.value) return
    try {
      await store.setOutput(null)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function downloadModel(): Promise<void> {
    try {
      const next = await app.downloadModel('asr')
      if (next.notice) MessagePlugin.info(next.notice)
    } catch (error) {
      MessagePlugin.error(messageOf(error))
    }
  }

  async function cancelDownload(): Promise<void> {
    try {
      await app.cancelDownloadModel('asr')
    } catch (error) {
      MessagePlugin.error(messageOf(error))
    }
  }

  async function start(): Promise<void> {
    if (!canRun.value) return
    starting.value = true
    proofreadOpen.value = false
    try {
      await store.flushPending()
      await store.run()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    } finally {
      starting.value = false
    }
  }

  async function stop(): Promise<void> {
    try {
      await store.cancel()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function copyResult(): Promise<void> {
    const value = result.value
    if (value === null) return
    const ok = await copyToClipboard(value.text)
    if (ok) MessagePlugin.success('文案已复制到剪贴板。')
    else MessagePlugin.info('没有复制成功，请再试一次。')
  }

  async function reveal(path: string): Promise<void> {
    try {
      await store.reveal(path)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function openProofread(): void {
    if (fixes.value.length > 0) proofreadOpen.value = true
  }

  watch(
    () => store.state.result,
    async (value) => {
      if (value === null || value.srtPath === lastCopied) return
      lastCopied = value.srtPath
      const ok = await copyToClipboard(value.text)
      if (ok) {
        MessagePlugin.success(
          value.totalFixes > 0
            ? `处理完成，改了 ${value.totalFixes} 处错字，文案已复制到剪贴板。`
            : '处理完成，文案已复制到剪贴板。'
        )
      } else {
        MessagePlugin.info('字幕已生成，可以点“复制文案”复制。')
      }
    }
  )

  onMounted(async () => {
    try {
      await store.ensureReady()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  })

  onBeforeUnmount(() => {
    void store.flushPending().catch(() => undefined)
    store.unlistenAll()
  })

  return {
    store,
    dragging,
    proofreadOpen,
    starting,
    asr,
    modelReady,
    modelDownloading,
    modelPercent,
    modelDetail,
    file,
    script,
    outputName,
    running,
    result,
    pageBusy,
    headerProgress,
    runPercent,
    exportText,
    hasOutput,
    resultReady,
    noticeText,
    canRun,
    fixes,
    sourceIcon,
    summaryTitle,
    summarySub,
    back,
    pickFile,
    clearFile,
    onDragOver,
    onDragLeave,
    onDrop,
    pickOutput,
    resetOutput,
    downloadModel,
    cancelDownload,
    start,
    stop,
    copyResult,
    reveal,
    openProofread
  }
}
