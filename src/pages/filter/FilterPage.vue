<template>
  <div class="page filter-page">
    <WindowHeader
      title="过滤"
      :back="true"
      :show-progress="true"
      :progress="filter.headerProgress"
      :busy="filter.headerBusy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="fl-content">
        <ModuleIntro module="filter" />
        <FileBar />

        <div v-if="banner" class="fj-card-flat fl-banner" :class="{ error: banner.error }">
          <div class="fl-banner-row">
            <div class="fl-banner-text">
              <strong>{{ banner.title }}</strong>
              <span>{{ banner.message }}</span>
            </div>
            <t-button
              v-if="banner.jobId !== ''"
              size="small"
              variant="outline"
              @click="cancelJob(banner.jobId)"
            >
              取消
            </t-button>
          </div>
          <t-progress
            v-if="banner.busy"
            :percentage="percentOf(banner.progress)"
            :label="false"
            theme="line"
            size="small"
            status="active"
          />
        </div>

        <ModeCards />
        <RetakePanel />
        <PatchPanel v-if="filter.selected && filter.selected.usable" />
        <ResultList />
      </div>
    </div>

    <footer class="fl-footer">
      <span class="fl-footer-note">{{ footerNote }}</span>
      <div class="fl-footer-actions">
        <t-button v-if="filter.busy" variant="outline" @click="cancelAll">取消</t-button>
        <t-button
          class="fl-start"
          theme="primary"
          :disabled="!canRun || filter.busy"
          @click="runDialog = true"
        >
          开始过滤{{ eligibleCount > 0 ? `（${eligibleCount}）` : '' }}
        </t-button>
      </div>
    </footer>

    <RunDialog v-model:visible="runDialog" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import FileBar from './components/FileBar.vue'
import ModeCards from './components/ModeCards.vue'
import RetakePanel from './components/RetakePanel.vue'
import PatchPanel from './components/PatchPanel.vue'
import ResultList from './components/ResultList.vue'
import RunDialog from './components/RunDialog.vue'
import { useFilterStore } from '../../stores/filter'
import { filterModeOption, type FilterJob } from '../../../src-dashou/contracts/filter'
import { percentOf } from '../../lib/format'
import { safeMessage, stopPreview } from './lib'

const router = useRouter()
const filter = useFilterStore()
const runDialog = ref(false)

const usableItems = computed(() => filter.items.filter((item) => item.usable && !item.silent))

const eligibleItems = computed(() =>
  usableItems.value.filter((item) => {
    if (item.patches.length > 0) return true
    if (item.noPauses) return false
    if (item.estimates[filter.mode].worth) return true
    return filter.dropRetakes && filter.asrReady && item.retakes.length > 0
  })
)
const eligibleCount = computed(() => eligibleItems.value.length)
const canRun = computed(() => eligibleItems.value.length > 0)

const banner = computed<{
  title: string
  message: string
  progress: number
  jobId: string
  busy: boolean
  error: boolean
} | null>(() => {
  const active = filter.jobs.find(
    (job) =>
      (job.kind === 'scan' || job.kind === 'run') &&
      (job.status === 'pending' || job.status === 'running')
  )
  if (active !== undefined) {
    return {
      title: active.kind === 'scan' ? '正在看文件' : '正在过滤',
      message: active.message || '请稍等…',
      progress: active.progress,
      jobId: active.id,
      busy: true,
      error: false
    }
  }
  const failed = lastOfKind('scan') ?? lastOfKind('run')
  if (failed !== null && failed.status === 'failed') {
    return {
      title: failed.kind === 'scan' ? '看文件没有成功' : '过滤没有成功',
      message: failed.message || '请稍后再试。',
      progress: 0,
      jobId: '',
      busy: false,
      error: true
    }
  }
  return null
})

function lastOfKind(kind: FilterJob['kind']): FilterJob | null {
  for (let index = filter.jobs.length - 1; index >= 0; index -= 1) {
    const job = filter.jobs[index]
    if (job !== undefined && job.kind === kind) return job
  }
  return null
}

const footerNote = computed(() => {
  if (filter.items.length === 0) return '先添加要过滤的视频或音频。'
  if (filter.busy) return '正在处理，需要停下来的话点取消。'
  if (!canRun.value) {
    return '这些文件分不出停顿或几乎没停顿，可以先添加补录，或换个文件再试。'
  }
  const mode = filterModeOption(filter.mode).label
  const retake = filter.dropRetakes && filter.asrReady && usableItems.value.some((item) => !item.noPauses && item.retakes.length > 0)
  const patch = usableItems.value.some((item) => item.patches.length > 0)
  const notes = `${retake ? '，并去掉口误' : ''}${patch ? '，补录也会一起应用' : ''}`
  return `将按「${mode}」过滤${notes}；原文件不会改动${filter.items.length > 1 ? '，结果放进新建文件夹' : ''}。`
})

function back(): void {
  void router.push('/')
}

async function cancelJob(id: string): Promise<void> {
  try {
    await filter.cancelJob(id)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function cancelAll(): Promise<void> {
  try {
    await filter.cancelAll()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

onMounted(() => {
  void filter.ensureReady().catch((error: unknown) => {
    MessagePlugin.error(safeMessage(error))
  })
})

onUnmounted(() => {
  stopPreview()
  filter.unlistenAll()
})
</script>

<style src="./filter.css"></style>
<style scoped>
.filter-page {
  height: 100%;
}

.fl-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-top: 1px solid var(--fj-line);
  background: var(--fj-surface);
}

.fl-footer-note {
  flex: 1;
  min-width: 0;
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-faint);
}

.fl-footer-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
}

.fl-start {
  min-width: 116px;
  border-radius: var(--fj-radius-md);
}
</style>
