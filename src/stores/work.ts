import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { PickedVideo, SeparateMode, SoundAction } from '../../src-dashou/types'

export const useWorkStore = defineStore('work', () => {
  const files = ref<PickedVideo[]>([])
  const action = ref<SoundAction>('separate')
  const mode = ref<SeparateMode>('both')
  const mergeVideo = ref(false)

  const totalSize = computed(() => files.value.reduce((sum, file) => sum + file.size, 0))
  const count = computed(() => files.value.length)

  function addFiles(incoming: PickedVideo[]): number {
    const seen = new Set(files.value.map((file) => file.path))
    let added = 0
    for (const file of incoming) {
      if (seen.has(file.path)) continue
      files.value.push(file)
      seen.add(file.path)
      added += 1
    }
    return added
  }

  function removeFile(path: string): void {
    files.value = files.value.filter((file) => file.path !== path)
  }

  function clearFiles(): void {
    files.value = []
  }

  function setAction(value: SoundAction): void {
    action.value = value
  }

  function setMode(value: SeparateMode): void {
    mode.value = value
  }

  function setMergeVideo(value: boolean): void {
    mergeVideo.value = value
  }

  return {
    files,
    action,
    mode,
    mergeVideo,
    totalSize,
    count,
    addFiles,
    removeFile,
    clearFiles,
    setAction,
    setMode,
    setMergeVideo
  }
})
