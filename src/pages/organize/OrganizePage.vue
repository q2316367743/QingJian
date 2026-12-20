<template>
  <div class="page organize-page">
    <WindowHeader
      title="整理"
      :back="true"
      :show-progress="true"
      :progress="org.headerProgress"
      :busy="org.headerBusy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="og-content">
        <ModuleIntro module="organize" />
        <SourcePicker />
        <VadNotice v-if="org.hasSource && !org.vadReady" />

        <template v-if="org.hasSource">
          <ScanStatus v-if="org.scanning || org.state.scanError !== ''" />

          <template v-if="org.plan">
            <PlanCard
              :plan="org.plan"
              :ai-available="org.state.aiAvailable"
              :busy="org.updating || org.opening"
              :executing="moveRunning"
              :can-back="org.batches.length > 1 || org.result !== null"
              @folder="onFolder"
              @review="onReview"
              @execute="onExecute"
              @back="onBack"
            />
            <PlanFiles
              :kept="org.plan.kept"
              :duplicates="org.plan.duplicates"
              :disabled="editingDisabled"
              @kind="onKind"
              @title="onTitle"
            />
            <PairList
              v-if="org.plan.pairs.length > 0"
              :pairs="org.plan.pairs"
              :disabled="editingDisabled"
              @keep="onKeep"
            />
            <p class="og-hint">
              确认后会把文件移进「整理」文件夹，原文件不会删除；重复的文件放在「待删」，之后可以自己处理。
            </p>
          </template>

          <template v-else>
            <ResultList v-if="org.result" :result="org.result" @reveal="reveal" />
            <BatchList
              v-if="org.batches.length > 0 && !org.scanning && org.state.scanError === ''"
              :batches="org.batches"
              :heading="org.result ? '还有这些批次可以整理' : '找到这些批次'"
              :disabled="org.opening || org.scanning || moveRunning"
              @select="onSelectBatch"
            />
            <div
              v-else-if="org.batches.length === 0 && !org.result && !org.scanning && org.state.scanError === ''"
              class="empty-state og-empty"
            >
              <t-icon name="folder-open" />
              <strong>没有找到散放的素材</strong>
              <p>把要整理的视频、照片和录音放在文件夹这一层，或者换一个文件夹试试。</p>
            </div>
          </template>
        </template>
      </div>
    </div>

    <t-dialog
      v-model:visible="aiDialog"
      header="确认使用智能复核？"
      placement="center"
    >
      <p class="dialog-text">
        智能复核会把文件名和分类交给已配置的 AI 服务，用来调整文件夹名、备注、分类和相似配对，不会改动要留哪份。
      </p>
      <template #footer>
        <t-button variant="outline" @click="aiDialog = false">先不用</t-button>
        <t-button theme="primary" @click="confirmReview">开始复核</t-button>
      </template>
    </t-dialog>

    <t-dialog
      v-model:visible="moveDialog"
      header="确认整理这些文件？"
      placement="center"
    >
      <p class="dialog-text">
        会把 {{ keptCount }} 个文件移进「{{ org.sourceName }}」里的「整理 / {{ org.plan?.folder || '…' }}」；{{
          org.plan && org.plan.duplicates.length > 0
            ? `重复的 ${org.plan.duplicates.length} 个文件放进「待删」，`
            : ''
        }}原文件不会删除。
      </p>
      <template #footer>
        <t-button variant="outline" @click="moveDialog = false">再想想</t-button>
        <t-button theme="primary" @click="confirmExecute">确认整理</t-button>
      </template>
    </t-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import SourcePicker from './components/SourcePicker.vue'
import ScanStatus from './components/ScanStatus.vue'
import VadNotice from './components/VadNotice.vue'
import BatchList from './components/BatchList.vue'
import PlanCard from './components/PlanCard.vue'
import PlanFiles from './components/PlanFiles.vue'
import PairList from './components/PairList.vue'
import ResultList from './components/ResultList.vue'
import { useOrganizeStore } from '../../stores/organize'
import { safeMessage } from './lib'
import type { TidyKind } from '../../../src-dashou/contracts/organize'

const router = useRouter()
const org = useOrganizeStore()
const aiDialog = ref(false)
const moveDialog = ref(false)
const execMove = ref(false)
const moveRunning = computed(() => execMove.value || org.moveJob !== null)

const editingDisabled = computed(
  () => org.plan?.review === 'running' || moveRunning.value || org.updating
)
const keptCount = computed(() => (org.plan ? org.plan.kept.length : 0))

function back(): void {
  void router.push('/')
}

async function onSelectBatch(batchId: string): Promise<void> {
  try {
    await org.openPlan(batchId)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

function onBack(): void {
  if (org.updating || moveRunning.value || org.plan?.review === 'running') return
  org.closePlan()
}

async function onFolder(folder: string): Promise<void> {
  try {
    await org.updatePlan({ folder })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onKind(path: string, kind: TidyKind): Promise<void> {
  try {
    await org.updatePlan({ kindFixes: { [path]: kind } })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onTitle(path: string, title: string): Promise<void> {
  try {
    await org.updatePlan({ titleOverrides: { [path]: title } })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onKeep(key: string, keepPath: string | null): Promise<void> {
  try {
    await org.updatePlan({ pairKeeps: { [key]: keepPath } })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

function onReview(): void {
  if (!org.state.aiAvailable || org.plan?.review === 'running') return
  if (org.aiConsented) {
    void startReview()
    return
  }
  aiDialog.value = true
}

function confirmReview(): void {
  aiDialog.value = false
  org.rememberAiConsent()
  void startReview()
}

async function startReview(): Promise<void> {
  try {
    const view = await org.review()
    if (view.review === 'done') MessagePlugin.success('智能复核完成，方案已更新。')
    else if (view.review === 'failed' && view.reviewMessage) MessagePlugin.info(view.reviewMessage)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

function onExecute(): void {
  if (org.plan === null || org.plan.review === 'running' || moveRunning.value) return
  moveDialog.value = true
}

function confirmExecute(): void {
  moveDialog.value = false
  void startExecute()
}

async function startExecute(): Promise<void> {
  if (org.plan === null || moveRunning.value) return
  execMove.value = true
  try {
    const result = await org.execute()
    if (result.canceled) {
      MessagePlugin.info('已取消整理，移动过的文件还在整理文件夹里。')
    } else if (result.failed.length > 0 && result.moved.length === 0) {
      MessagePlugin.warning('没有文件移动成功，请看下面的原因。')
    } else if (result.failed.length > 0) {
      MessagePlugin.warning(`已整理 ${result.moved.length} 个文件，有 ${result.failed.length} 个没能移动。`)
    } else {
      MessagePlugin.success(`已整理 ${result.moved.length} 个文件。`)
    }
  } catch (error) {
    const message = safeMessage(error)
    if (message.includes('取消')) MessagePlugin.info(message)
    else MessagePlugin.error(message)
  } finally {
    execMove.value = false
  }
}

async function reveal(path: string): Promise<void> {
  try {
    await org.reveal(path)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

onMounted(() => {
  void org.ensureReady().catch((error: unknown) => {
    MessagePlugin.error(safeMessage(error))
  })
})
</script>

<style src="./organize.css"></style>

<style scoped>
.og-empty {
  min-height: 150px;
  padding: 12px;
}

.dialog-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--fj-text-muted);
}
</style>
