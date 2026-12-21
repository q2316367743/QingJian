<template>
  <div class="page qk-page">
    <WindowHeader
      title="快剪"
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
        class="qk-content"
        @dragover.prevent="onDragOver"
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <ModuleIntro module="quick" />

        <div v-if="store.source === null" class="fj-card-flat qk-empty">
          <span class="qk-empty-icon"><t-icon name="edit" /></span>
          <template v-if="store.loading">
            <strong>{{ store.loadingText || '正在打开视频…' }}</strong>
            <p>稍等一会儿，马上就能开始剪。</p>
          </template>
          <template v-else>
            <strong>把视频拖进来，或点下面选择</strong>
            <p>一次剪一个视频。想剪哪几段就切哪几刀，不要的段落点一下删掉。</p>
            <t-button theme="primary" @click="onPick">
              <template #icon><t-icon name="video" /></template>
              选择视频
            </t-button>
          </template>
        </div>

        <template v-else>
          <div class="fj-card-flat qk-source">
            <span class="qk-source-icon"><t-icon name="video" /></span>
            <div class="qk-source-meta">
              <strong :title="store.source.name">{{ store.source.name }}</strong>
              <span>{{ sourceText }}</span>
            </div>
            <t-button size="small" variant="text" :disabled="store.busy" @click="onPick">换一个</t-button>
          </div>

          <p v-if="store.notice !== ''" class="qk-notice">{{ store.notice }}</p>

          <QuickStage />

          <div class="fj-card-flat qk-output">
            <span class="qk-pick-icon"><t-icon name="folder-open" /></span>
            <div class="qk-pick-meta">
              <strong>保存位置</strong>
              <span>{{ outputText }}</span>
            </div>
            <div class="qk-pick-actions">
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

          <QuickProgress />

          <section class="fj-card-flat qk-actions" aria-label="导出视频">
            <div class="qk-actions-row">
              <div class="qk-actions-text">
                <strong>{{ summaryTitle }}</strong>
                <span>{{ summaryText }}</span>
              </div>
              <div class="qk-actions-buttons">
                <t-button
                  v-if="showableResult && activeJob === null"
                  variant="outline"
                  :disabled="store.busy"
                  @click="resultDialog = true"
                >
                  查看结果
                </t-button>
                <t-button v-if="activeJob !== null" variant="outline" @click="cancelAll">
                  停止导出
                </t-button>
                <t-button
                  v-else
                  theme="primary"
                  :disabled="!canStart"
                  :loading="starting"
                  @click="start"
                >
                  导出视频
                </t-button>
              </div>
            </div>
          </section>

          <p class="qk-hint">原视频不会改动，导出的视频会另存为新文件。</p>
        </template>

        <div v-if="dragging" class="qk-drop-mask">
          <AppIcon name="upload" />
          <strong>{{ store.source === null ? '松开就打开视频' : '松开就换这个视频' }}</strong>
        </div>
      </div>
    </div>

    <QuickResultDialog v-model:visible="resultDialog" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import QuickStage from './components/QuickStage.vue'
import QuickProgress from './components/QuickProgress.vue'
import QuickResultDialog from './components/QuickResultDialog.vue'
import { useQuickStore } from '../../stores/quick'
import { dropFilePaths } from '../../lib/dropPaths'
import { formatDuration, safeMessage } from './lib'

const router = useRouter()
const store = useQuickStore()
const resultDialog = ref(false)
const starting = ref(false)
const dragging = ref(false)

const activeJob = computed(() => store.activeJob)
const showableResult = computed(() => store.result !== null)

const canStart = computed(
  () => store.source !== null && store.keptCount > 0 && !store.busy
)

const sourceText = computed(() => {
  const source = store.source
  if (source === null) return ''
  const parts = [`时长 ${formatDuration(source.duration)}`]
  parts.push(source.hasAudio ? '有声音' : '没有声音')
  return parts.join(' · ')
})

const outputText = computed(() => {
  if (store.exportName === '') return '不选就存到桌面，重名时会自动换个名字'
  return `导出的视频会存进「${store.exportName}」`
})

const summaryTitle = computed(() => {
  if (activeJob.value !== null) return '正在导出视频'
  if (store.loading) return '正在准备视频'
  if (store.keptCount === 0) return '至少要保留一段视频'
  if (store.cuts.length === 0) return '还没有切点'
  return `保留 ${store.keptCount} 段，共 ${formatDuration(store.keptSeconds)}`
})

const summaryText = computed(() => {
  const job = activeJob.value
  if (job !== null) return job.message || '请稍等…'
  if (store.loading) return store.loadingText || '正在读取视频信息…'
  if (store.keptCount === 0) return '把想留下的段落点回来，或者清空切点重新剪。'
  if (store.cuts.length === 0) return '播放到想剪的位置，点「切一刀」或双击时间线。现在导出就是整条视频。'
  if (store.removedCount > 0) {
    return `已删掉 ${store.removedCount} 段，导出后只保留这些片段，按原顺序拼成一条。`
  }
  return `共 ${store.blocks.length} 段，导出后按原顺序拼成一条。`
})

function back(): void {
  void router.push('/')
}

watch(showableResult, (ready, wasReady) => {
  if (ready && !wasReady) resultDialog.value = true
})

watch(
  () => store.result,
  (value) => {
    if (value === null) resultDialog.value = false
  }
)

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

async function onPick(): Promise<void> {
  try {
    await store.pick()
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

<style src="./quick.css"></style>
<style scoped>
.qk-page {
  height: 100%;
}
</style>
