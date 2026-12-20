<template>
  <div class="page split-page">
    <WindowHeader
      title="分割"
      :back="true"
      :show-progress="true"
      :progress="split.headerProgress"
      :busy="split.headerBusy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="sp-content">
        <ModuleIntro module="split" />
        <section
          class="sp-file"
          aria-label="导入视频"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onDrop"
        >
          <div class="fj-card sp-pick" :class="{ dragging }">
            <span class="sp-pick-icon">
              <t-icon :name="split.input?.isDir ? 'folder-open' : 'cut'" />
            </span>
            <div class="sp-pick-meta">
              <strong :title="inputTitle">{{ inputTitle }}</strong>
              <span>{{ inputSubline }}</span>
            </div>
            <div class="sp-pick-actions">
              <t-button size="small" variant="outline" :disabled="split.busy" @click="importDialog = true">
                选择导入
              </t-button>
            </div>
          </div>
        </section>

        <div class="fj-card-flat sp-output" aria-label="保存位置">
          <span class="sp-output-icon"><t-icon name="folder-open" /></span>
          <div class="sp-pick-meta">
            <strong>保存位置</strong>
            <span>{{ outputText }}</span>
          </div>
          <div class="sp-pick-actions">
            <t-button size="small" variant="text" :disabled="split.busy" @click="pickOutput">
              {{ split.exportDir === '' ? '选择文件夹' : '更换' }}
            </t-button>
            <t-button
              v-if="split.exportDir !== ''"
              size="small"
              variant="text"
              :disabled="split.busy"
              @click="resetOutput"
            >
              改回默认
            </t-button>
          </div>
        </div>

        <div v-if="activeJob" class="fj-card-flat sp-banner">
          <div class="sp-banner-row">
            <div class="sp-banner-text">
              <strong>正在分割</strong>
              <span>{{ activeJob.message || '请稍等…' }}</span>
            </div>
            <t-button size="small" variant="outline" @click="cancelAll">取消</t-button>
          </div>
          <t-progress
            :percentage="percentOf(activeJob.progress)"
            :label="false"
            theme="line"
            size="small"
            status="active"
          />
        </div>
        <div v-else-if="failedJob" class="fj-card-flat sp-banner error">
          <div class="sp-banner-text">
            <strong>分割没有成功</strong>
            <span>{{ failedJob.message || '请稍后再试。' }}</span>
          </div>
        </div>

        <section class="sp-modes" aria-label="分割方式">
          <div class="sp-section-head">
            <h3>分割方式</h3>
            <span>{{ modeHint }}</span>
          </div>
          <div class="sp-mode-grid">
            <button type="button" class="sp-mode" :disabled="!canStart" @click="durationOpen = true">
              <span class="sp-mode-top">
                <span class="sp-mode-icon"><t-icon name="time" /></span>
                <span class="sp-mode-go">开始</span>
              </span>
              <strong>按时长分割</strong>
              <span>在设定的时长区间内随机切分</span>
            </button>
            <button type="button" class="sp-mode" :disabled="!canStart" @click="shotOpen = true">
              <span class="sp-mode-top">
                <span class="sp-mode-icon"><t-icon name="cut" /></span>
                <span class="sp-mode-go">开始</span>
              </span>
              <strong>按镜头分割</strong>
              <span>自动检测镜头切换点进行切分</span>
            </button>
          </div>
        </section>

        <p v-if="split.input === null && !split.busy" class="sp-hint">
          先选择要分割的视频或文件夹。
        </p>

        <SegmentList />
      </div>
    </div>

    <footer class="sp-footer">
      <span class="sp-footer-note">{{ footerNote }}</span>
      <div class="sp-footer-actions">
        <t-button v-if="split.busy" variant="outline" @click="cancelAll">取消</t-button>
        <t-button
          v-if="showableResult && !split.busy"
          variant="outline"
          @click="resultDialog = true"
        >
          查看结果
        </t-button>
      </div>
    </footer>

    <ImportDialog v-model:visible="importDialog" />
    <DurationForm v-model:visible="durationOpen" />
    <ShotForm v-model:visible="shotOpen" />
    <SplitResultDialog v-model:visible="resultDialog" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import ImportDialog from './components/ImportDialog.vue'
import DurationForm from './components/DurationForm.vue'
import ShotForm from './components/ShotForm.vue'
import SegmentList from './components/SegmentList.vue'
import SplitResultDialog from './components/SplitResultDialog.vue'
import { useSplitStore } from '../../stores/split'
import { percentOf } from '../../lib/format'
import { safeMessage } from './lib'

const router = useRouter()
const split = useSplitStore()
const importDialog = ref(false)
const durationOpen = ref(false)
const shotOpen = ref(false)
const resultDialog = ref(false)
const dragging = ref(false)

const activeJob = computed(() => split.activeJob)

const failedJob = computed(() => {
  if (split.result !== null) return null
  const jobs = split.jobs
  for (let index = jobs.length - 1; index >= 0; index -= 1) {
    const job = jobs[index]
    if (job !== undefined && job.status === 'failed') return job
  }
  return null
})

const canStart = computed(() => split.input !== null && !split.busy)
const showableResult = computed(() => split.result !== null && !split.result.canceled)

const inputTitle = computed(() => {
  const input = split.input
  if (input === null) return '还没有选择要分割的视频或文件夹'
  return input.isDir ? `文件夹 · ${input.name}` : input.name
})

const inputSubline = computed(() => {
  const input = split.input
  if (input === null) return '可以选择一个视频或文件夹，也可以直接拖到这里'
  if (input.isDir) return '会分割文件夹第一层的所有视频，按文件名顺序处理'
  return '只分割选中的这个视频'
})

const outputText = computed(() => {
  if (split.exportName === '') return '默认放在原视频旁边，片段会收进新建文件夹'
  return `片段会收进「${split.exportName}」里新建的文件夹`
})

const modeHint = computed(() => {
  if (split.input === null) return '先选择要分割的视频'
  if (split.busy) return '正在分割，请稍等'
  return '选一种方式开始'
})

const footerNote = computed(() => {
  if (split.busy) return '正在分割，需要停下来的话点取消。'
  if (split.input === null) return '先选择要分割的视频或文件夹；原视频不会改动。'
  return '原视频不会改动，片段会另存到新建文件夹。'
})

function back(): void {
  void router.push('/')
}

// 按可展示结果的真假变化触发，避免状态克隆出新对象让同一结果重复弹窗。
watch(showableResult, (ready, wasReady) => {
  if (ready && !wasReady) resultDialog.value = true
})

async function pickOutput(): Promise<void> {
  try {
    await split.pickOutput()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function resetOutput(): Promise<void> {
  try {
    await split.setOutput(null)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onDrop(event: DragEvent): Promise<void> {
  dragging.value = false
  if (split.busy) return
  const dropped = Array.from(event.dataTransfer?.files ?? [])
  const paths: string[] = []
  for (const file of dropped) {
    const raw: unknown = Reflect.get(file, 'path')
    if (typeof raw === 'string' && raw !== '') paths.push(raw)
  }
  if (paths.length === 0) {
    MessagePlugin.info('请用上面的按钮选择视频或文件夹。')
    return
  }
  if (paths.length > 1) {
    MessagePlugin.info('一次只能拖入一个视频或一个文件夹。')
    return
  }
  try {
    await split.setInput(paths[0] ?? '')
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function cancelAll(): Promise<void> {
  try {
    await split.cancelAll()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

onMounted(() => {
  void split.ensureReady().catch((error: unknown) => {
    MessagePlugin.error(safeMessage(error))
  })
})

onUnmounted(() => {
  split.unlistenAll()
})
</script>

<style src="./split.css"></style>
<style scoped>
.split-page {
  height: 100%;
}
</style>
