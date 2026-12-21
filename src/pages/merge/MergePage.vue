<template>
  <div class="page mg-page">
    <WindowHeader
      title="合并"
      :back="true"
      :show-progress="true"
      :progress="store.headerProgress"
      :busy="store.headerBusy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div
        class="mg-content"
        @dragover.prevent="onDragOver"
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <ModuleIntro module="merge" />
        <ClipList />

        <div class="fj-card-flat mg-output">
          <span class="mg-pick-icon"><t-icon name="folder-open" /></span>
          <div class="mg-pick-meta">
            <strong>保存位置</strong>
            <span>{{ outputText }}</span>
          </div>
          <div class="mg-pick-actions">
            <t-button size="small" variant="text" :disabled="store.busy" @click="onPickExport">
              {{ store.exportDir === '' ? '选择文件夹' : '更换' }}
            </t-button>
            <t-button
              v-if="store.exportDir !== ''"
              size="small"
              variant="text"
              :disabled="store.busy"
              @click="onResetExport"
            >
              改回默认
            </t-button>
          </div>
        </div>

        <MergeProgress />

        <section class="fj-card-flat mg-actions" aria-label="开始合并">
          <div class="mg-actions-row">
            <div class="mg-actions-text">
              <strong>{{ summaryTitle }}</strong>
              <span>{{ summaryText }}</span>
            </div>
            <div class="mg-actions-buttons">
              <t-button
                v-if="showableResult && activeJob === null"
                variant="outline"
                :disabled="store.adding"
                @click="resultDialog = true"
              >
                查看结果
              </t-button>
              <t-button v-if="activeJob !== null" variant="outline" @click="cancelAll">
                停止合并
              </t-button>
              <t-button
                v-else
                theme="primary"
                :disabled="!canStart"
                :loading="starting"
                @click="start"
              >
                开始合并
              </t-button>
            </div>
          </div>
        </section>

        <p class="mg-hint">原视频不会改动，合并后的视频会另存为新文件。</p>

        <div v-if="dragging" class="mg-drop-mask">
          <AppIcon name="upload" />
          <strong>松开就添加视频</strong>
        </div>
      </div>
    </div>

    <MergeResultDialog v-model:visible="resultDialog" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import ClipList from './components/ClipList.vue'
import MergeProgress from './components/MergeProgress.vue'
import MergeResultDialog from './components/MergeResultDialog.vue'
import { useMergeStore } from '../../stores/merge'
import { dropFilePaths } from '../../lib/dropPaths'
import { formatDuration, safeMessage } from './lib'

const router = useRouter()
const store = useMergeStore()
const resultDialog = ref(false)
const starting = ref(false)
const dragging = ref(false)

const activeJob = computed(() => store.activeJob)
const showableResult = computed(() => store.result !== null)

const canStart = computed(
  () => store.clips.length >= 2 && !store.running && !store.adding
)

const outputText = computed(() => {
  if (store.exportName === '') return '不选就存到桌面，重名时会自动换个名字'
  return `合并后的视频会存进「${store.exportName}」`
})

const summaryTitle = computed(() => {
  if (activeJob.value !== null) return '正在合并视频'
  if (store.adding) return '正在读取视频信息'
  const count = store.clips.length
  if (count === 0) return '还没有待合并的视频'
  if (count < 2) return '还差一个视频'
  return `当前共 ${count} 个视频`
})

const summaryText = computed(() => {
  const job = activeJob.value
  if (job !== null) return job.message || '请稍等…'
  if (store.adding) {
    return store.addTotal > 0
      ? `已读取 ${store.addDone}/${store.addTotal}，读完就能开始。`
      : '正在读取视频信息，请稍等…'
  }
  const count = store.clips.length
  if (count === 0) return '把视频拖进来，或点上面的按钮选择。'
  if (count < 2) return '至少要有两个视频才能合并。'
  return `按当前顺序首尾相接，预计总时长 ${formatDuration(store.totalSeconds)}。`
})

function back(): void {
  void router.push('/')
}

watch(showableResult, (ready, wasReady) => {
  if (ready && !wasReady) resultDialog.value = true
})

function onDragOver(): void {
  if (store.busy) return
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
  if (store.busy) return
  const paths = dropFilePaths(event)
  if (paths.length === 0) {
    MessagePlugin.info('请把视频拖进来。')
    return
  }
  try {
    await store.collectPaths(paths)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onPickExport(): Promise<void> {
  try {
    await store.pickExport()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onResetExport(): Promise<void> {
  try {
    await store.resetExport()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function cancelAll(): Promise<void> {
  try {
    await store.cancelAll()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function start(): Promise<void> {
  starting.value = true
  try {
    await store.run()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    starting.value = false
  }
}

onMounted(() => {
  void store.ensureReady().catch((error: unknown) => {
    MessagePlugin.error(safeMessage(error))
  })
})

onUnmounted(() => {
  store.unlistenAll()
})
</script>

<style src="./merge.css"></style>
<style scoped>
.mg-page {
  height: 100%;
}
</style>
