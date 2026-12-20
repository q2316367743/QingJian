import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  convertKindForName,
  type ConvertAudioFormat,
  type ConvertImageFormat,
  type ConvertKind,
  type ConvertVideoCodec
} from '../../src-dashou/contracts/convert'
import type { PickedVideo } from '../../src-dashou/types'

export type VideoTask = 'resize' | 'format'
export type ImageTask = 'format' | 'compress' | 'ico' | 'pdf'
export type PdfTask = 'pdf-to-jpg' | 'pdf-to-png' | 'pdf-split' | 'pdf-merge'

export interface BatchError {
  name: string
  message: string
}

const KIND_ORDER: ConvertKind[] = ['video', 'audio', 'image', 'pdf']

/** 转换页的已选文件、分类与每类当前选项；文件分组规则与 core 共用 `convertKindForName`。 */
export const useConvertStore = defineStore('convert', () => {
  const files = ref<PickedVideo[]>([])
  const activeKind = ref<ConvertKind | null>(null)
  const outputDir = ref<string | null>(null)
  const preErrors = ref<BatchError[]>([])
  const manualBusy = ref(false)

  const videoTask = ref<VideoTask>('resize')
  const videoRatio = ref('16:9')
  const videoFormat = ref('.mp4')
  const videoCodec = ref<ConvertVideoCodec>('h264')
  const audioFormat = ref<ConvertAudioFormat>('mp3')
  const imageTask = ref<ImageTask>('format')
  const imageFormat = ref<ConvertImageFormat>('jpg')
  const pdfTask = ref<PdfTask>('pdf-to-jpg')

  const groups = computed<Record<ConvertKind, PickedVideo[]>>(() => {
    const result: Record<ConvertKind, PickedVideo[]> = { video: [], audio: [], image: [], pdf: [] }
    for (const file of files.value) {
      const kind = convertKindForName(file.name)
      if (kind !== null) result[kind].push(file)
    }
    return result
  })

  const defaultKind = computed<ConvertKind | null>(() => {
    let best: ConvertKind | null = null
    let bestCount = 0
    for (const kind of KIND_ORDER) {
      const count = groups.value[kind].length
      if (count > bestCount) {
        best = kind
        bestCount = count
      }
    }
    return best
  })

  const currentFiles = computed<PickedVideo[]>(() =>
    activeKind.value === null ? [] : groups.value[activeKind.value]
  )
  const count = computed(() => files.value.length)
  const totalSize = computed(() => files.value.reduce((sum, file) => sum + file.size, 0))
  const currentSize = computed(() =>
    currentFiles.value.reduce((sum, file) => sum + file.size, 0)
  )

  function sizeOf(path: string): number | undefined {
    return files.value.find((file) => file.path === path)?.size
  }

  function addFiles(incoming: PickedVideo[]): number {
    const seen = new Set(files.value.map((file) => file.path.toLowerCase()))
    const wasEmpty = files.value.length === 0
    let added = 0
    for (const file of incoming) {
      const key = file.path.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      files.value.push(file)
      added += 1
    }
    if (added > 0) {
      if (wasEmpty || activeKind.value === null || groups.value[activeKind.value].length === 0) {
        activeKind.value = defaultKind.value
      }
    }
    return added
  }

  function removeFile(path: string): void {
    files.value = files.value.filter((file) => file.path !== path)
    if (activeKind.value === null || groups.value[activeKind.value].length === 0) {
      activeKind.value = defaultKind.value
    }
  }

  function removeFiles(paths: string[]): void {
    const drop = new Set(paths)
    files.value = files.value.filter((file) => !drop.has(file.path))
    if (activeKind.value === null || groups.value[activeKind.value].length === 0) {
      activeKind.value = defaultKind.value
    }
  }

  function clearFiles(): void {
    files.value = []
    activeKind.value = null
  }

  function setActiveKind(kind: ConvertKind): void {
    if (groups.value[kind].length > 0) activeKind.value = kind
  }

  function setOutputDir(path: string | null): void {
    outputDir.value = path
  }

  function resetPreErrors(): void {
    preErrors.value = []
  }

  function addPreError(name: string, message: string): void {
    preErrors.value.push({ name, message })
  }

  function setManualBusy(value: boolean): void {
    manualBusy.value = value
  }

  return {
    files,
    activeKind,
    outputDir,
    preErrors,
    manualBusy,
    videoTask,
    videoRatio,
    videoFormat,
    videoCodec,
    audioFormat,
    imageTask,
    imageFormat,
    pdfTask,
    groups,
    defaultKind,
    currentFiles,
    count,
    totalSize,
    currentSize,
    sizeOf,
    addFiles,
    removeFile,
    removeFiles,
    clearFiles,
    setActiveKind,
    setOutputDir,
    resetPreErrors,
    addPreError,
    setManualBusy
  }
})
