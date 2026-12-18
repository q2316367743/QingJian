import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import { useCameraStore } from '../../stores/camera'
import type {
  CameraPickKind,
  CameraPickResult,
  CameraPieceView
} from '../../../src-dashou/contracts/camera'
import { plainText, safeMessage } from './lib'

/** 机位页的展示文案与交互动作；只做界面编排，对齐和出文件都在 core。 */
export function useCameraPage() {
  const router = useRouter()
  const camera = useCameraStore()
  const dragging = ref(false)
  const starting = ref(false)
  const sheetOpen = ref(false)
  const syncPiece = ref<CameraPieceView | null>(null)
  const resultOpen = ref(false)

  const scan = computed(() => camera.scan)
  const showableResult = computed(() => camera.result !== null)
  const stopped = computed(
    () => !camera.busy && camera.result === null && camera.message === '已停止'
  )
  const notice = computed(() => {
    if (camera.analyzing) return ''
    const text = camera.analyzeText
    if (text === '') return ''
    return plainText(text, '这批文件没有对齐成功，请重新选择。')
  })
  const dropTitle = computed(() => {
    if (camera.analyzing) return '正在对齐这批文件'
    if (scan.value !== null) return `同一场的 ${camera.items.length} 个文件`
    return '把同一场录的视频或录音拖到这里'
  })
  const dropSub = computed(() => {
    if (camera.analyzing) return camera.analyzeText || '请稍等…'
    if (scan.value !== null) return `已对齐 ${scan.value.placedCount} 个 · 再选一次会重新对齐`
    return '也可以选多个文件，或选装着它们的文件夹'
  })
  const allNotes = computed(() => {
    const value = scan.value
    if (value === null) return []
    return [...value.problems, ...value.unmatched]
  })
  const hasNotes = computed(() => allNotes.value.length > 0)
  const shownNotes = computed(() => allNotes.value.slice(0, 6))
  const moreNotes = computed(() => Math.max(0, allNotes.value.length - 6))
  const canRun = computed(
    () => scan.value !== null && scan.value.lanes.length > 0 && !camera.busy
  )
  const exportText = computed(() => {
    if (camera.exportName === '') return '不选就存到桌面，对齐好的文件会收进新建的文件夹'
    return `对齐好的文件会收进「${camera.exportName}」里新建的文件夹`
  })
  const stageTitle = computed(() => {
    if (camera.analyzeStage === 'reading') {
      return `正在读声音 ${camera.analyzeDone}/${camera.analyzeTotal}`
    }
    if (camera.analyzeStage === 'matching') return '正在比对声音'
    if (camera.analyzeStage === 'placing') return '正在排时间线'
    return '正在对齐机位'
  })
  const summaryTitle = computed(() => {
    if (camera.analyzing) return '正在对齐机位'
    if (camera.running) return '正在出对齐好的文件'
    if (scan.value === null) return '选好同一场录的文件后开始对齐'
    if (scan.value.lanes.length === 0) return '还没有对上的文件'
    return '可以出对齐好的文件了'
  })
  const summaryText = computed(() => {
    if (camera.analyzing) return camera.analyzeText || '请稍等…'
    if (camera.running) return camera.message || '请稍等…'
    const value = scan.value
    if (value === null) return '拖进来或点上面的按钮选取，文件不会被改动。'
    const parts = [`共 ${value.usableCount} 个有声文件，已对齐 ${value.placedCount} 个`]
    if (value.unsureCount > 0) parts.push(`有 ${value.unsureCount} 处拿不准，点黄色片段确认位置`)
    if (value.lanes.length === 0) parts.push('换一批文件或调整后再试一次')
    return parts.join('；')
  })

  function back(): void {
    void router.push('/')
  }

  async function usePicked(picked: CameraPickResult): Promise<void> {
    if (picked.canceled) return
    if (picked.files.length === 0) {
      MessagePlugin.info(
        picked.skipped > 0
          ? `没有找到能对齐的文件，已跳过 ${picked.skipped} 个。`
          : '没有找到能对齐的视频或录音。'
      )
      return
    }
    if (picked.skipped > 0) MessagePlugin.info(`已跳过 ${picked.skipped} 个不支持的文件。`)
    await camera.analyze(picked.files)
  }

  async function chooseKind(kind: CameraPickKind): Promise<void> {
    if (camera.busy) return
    try {
      const picked = await camera.pick(kind)
      await usePicked(picked)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function onDrop(event: DragEvent): Promise<void> {
    dragging.value = false
    if (camera.busy) return
    const paths: string[] = []
    for (const file of Array.from(event.dataTransfer?.files ?? [])) {
      const path = Reflect.get(file, 'path')
      if (typeof path === 'string' && path.trim() !== '') paths.push(path)
    }
    if (paths.length === 0) {
      MessagePlugin.info('请把文件夹里的视频或录音拖进来。')
      return
    }
    try {
      const collected = await camera.collect(paths)
      await usePicked(collected)
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  function openSync(piece: CameraPieceView): void {
    if (camera.busy) return
    syncPiece.value = piece
    sheetOpen.value = true
  }

  async function pickExport(): Promise<void> {
    try {
      await camera.pickExport()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function resetExport(): Promise<void> {
    try {
      await camera.resetExport()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  async function start(): Promise<void> {
    starting.value = true
    try {
      await camera.run()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    } finally {
      starting.value = false
    }
  }

  async function stop(): Promise<void> {
    try {
      await camera.cancel()
    } catch (error) {
      MessagePlugin.error(safeMessage(error))
    }
  }

  // 按“是否有可展示结果”的真假变化触发：状态刷新重建 result 对象时不重复弹窗。
  watch(showableResult, (ready, wasReady) => {
    if (ready && !wasReady) resultOpen.value = true
  })

  onMounted(() => {
    void camera.ensureReady().catch((error: unknown) => {
      MessagePlugin.error(safeMessage(error))
    })
  })

  onUnmounted(() => {
    camera.unlistenAll()
  })

  return {
    router,
    camera,
    dragging,
    starting,
    sheetOpen,
    syncPiece,
    resultOpen,
    scan,
    stopped,
    notice,
    dropTitle,
    dropSub,
    hasNotes,
    shownNotes,
    moreNotes,
    canRun,
    exportText,
    stageTitle,
    summaryTitle,
    summaryText,
    back,
    chooseKind,
    onDrop,
    openSync,
    pickExport,
    resetExport,
    start,
    stop
  }
}
