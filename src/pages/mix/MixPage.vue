<template>
  <div class="page mix-page">
    <WindowHeader
      title="混剪"
      :back="true"
      :show-progress="true"
      :progress="mix.headerProgress"
      :busy="mix.headerBusy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="mx-content">
        <ModuleIntro module="mix" />
        <SourcePanel
          @pick-source="onPickSource"
          @pick-export="onPickExport"
          @reset-export="onResetExport"
        />
        <MixProgress />

        <section class="fj-card-flat mx-actions" aria-label="开始混剪">
          <div class="mx-actions-row">
            <div class="mx-actions-text">
              <strong>{{ summaryTitle }}</strong>
              <span>{{ summaryText }}</span>
            </div>
            <div class="mx-actions-buttons">
              <t-button variant="outline" :disabled="!canOpenParams" @click="paramsOpen = true">
                合成参数
              </t-button>
              <t-button
                v-if="showableResult && activeJob === null"
                variant="outline"
                @click="resultDialog = true"
              >
                查看结果
              </t-button>
              <t-button v-if="activeJob !== null" variant="outline" @click="cancelAll">
                停止{{ activeJob.phase === 'analyze' ? '分析' : '混剪' }}
              </t-button>
              <t-button
                v-else
                theme="primary"
                :disabled="!canStart"
                :loading="starting"
                @click="start"
              >
                开始混剪
              </t-button>
            </div>
          </div>
        </section>

        <p class="mx-hint">原视频不会改动，成片会另存到新建的文件夹。</p>
      </div>
    </div>

    <ParamsDialog v-model:visible="paramsOpen" />
    <MixResultDialog v-model:visible="resultDialog" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import SourcePanel from './components/SourcePanel.vue'
import MixProgress from './components/MixProgress.vue'
import ParamsDialog from './components/ParamsDialog.vue'
import MixResultDialog from './components/MixResultDialog.vue'
import { useMixStore } from '../../stores/mix'
import {
  MIX_FILLS,
  MIX_ORDERS,
  mixModeOption,
  mixPaceOption,
  mixTargetInputError
} from '../../../src-dashou/contracts/mix'
import { safeMessage } from './lib'

const router = useRouter()
const mix = useMixStore()
const paramsOpen = ref(false)
const resultDialog = ref(false)
const starting = ref(false)

const activeJob = computed(() => mix.activeJob)
const showableResult = computed(() => mix.result !== null && !mix.result.canceled)

const canStart = computed(
  () =>
    mix.source !== '' &&
    mix.clips.length > 0 &&
    !mix.scanning &&
    activeJob.value === null &&
    mixTargetInputError(mix.targetText) === null
)

const canOpenParams = computed(() => activeJob.value === null && !mix.running)

const optionSummary = computed(() => {
  const value = mix.options
  const fill = MIX_FILLS.find((item) => item.id === value.fill)?.label ?? ''
  const voice = value.mute ? '静音导出' : '保留原声'
  if (value.mode === 'smart') {
    const pace = mixPaceOption(value.pace)
    const waste = value.skipWaste ? '跳过废片段' : '使用全部画面'
    return `穿插 · ${pace.label} · ${waste} · ${fill} · ${voice}`
  }
  const order = MIX_ORDERS.find((item) => item.id === value.order)?.label ?? ''
  return `首尾相接 · ${order} · ${fill} · ${voice}`
})

const summaryTitle = computed(() => {
  if (activeJob.value !== null) {
    return activeJob.value.phase === 'analyze' ? '正在分析镜头' : '正在生成成片'
  }
  if (mix.scanning) return '正在读取素材'
  const mode = mixModeOption(mix.options.mode)
  return `当前方式：${mode.label}`
})

const summaryText = computed(() => {
  const job = activeJob.value
  if (job !== null) return job.message || '请稍等…'
  if (mix.scanning) {
    return mix.scanTotal > 0
      ? `已读取 ${mix.scanDone}/${mix.scanTotal}，读完就能开始。`
      : '正在读取素材，请稍等…'
  }
  return optionSummary.value
})

function back(): void {
  void router.push('/')
}

watch(showableResult, (ready, wasReady) => {
  if (ready && !wasReady) resultDialog.value = true
})

async function onPickSource(): Promise<void> {
  try {
    await mix.pickSource()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onPickExport(): Promise<void> {
  try {
    await mix.pickExport()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function onResetExport(): Promise<void> {
  try {
    await mix.resetExport()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function cancelAll(): Promise<void> {
  try {
    await mix.cancelAll()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function start(): Promise<void> {
  const message = mixTargetInputError(mix.targetText)
  if (message !== null) {
    MessagePlugin.info(message)
    return
  }
  starting.value = true
  try {
    await mix.run(Number(mix.targetText.trim()))
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    starting.value = false
  }
}

onMounted(() => {
  void mix.ensureReady().catch((error: unknown) => {
    MessagePlugin.error(safeMessage(error))
  })
})

onUnmounted(() => {
  mix.unlistenAll()
})
</script>

<style src="./mix.css"></style>
<style scoped>
.mix-page {
  height: 100%;
}
</style>
