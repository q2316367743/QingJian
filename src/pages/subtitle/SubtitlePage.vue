<template>
  <div class="page sub-page">
    <WindowHeader
      title="字幕"
      :back="true"
      :show-progress="true"
      :progress="headerProgress"
      :busy="pageBusy"
      @back="back"
    />
    <div class="page-scroll">
      <div class="sub-content">
        <ModuleIntro module="subtitle" />
        <section
          class="fj-card sub-drop"
          :class="{ dragging, busy: pageBusy }"
          @dragover.prevent="onDragOver"
          @dragleave="onDragLeave"
          @drop.prevent="onDrop"
        >
          <div v-if="file !== null" class="sub-file">
            <span class="sub-file-icon"><AppIcon :name="sourceIcon" /></span>
            <div class="sub-file-text">
              <strong class="sub-file-name" :title="file.name">{{ file.name }}</strong>
              <span class="sub-file-meta">{{ formatBytes(file.size) }}</span>
            </div>
            <div class="sub-file-actions">
              <t-button size="small" variant="outline" :disabled="pageBusy" @click="pickFile">
                更换文件
              </t-button>
              <t-button size="small" variant="text" :disabled="pageBusy" @click="clearFile">
                移除
              </t-button>
            </div>
          </div>
          <div v-else class="sub-drop-empty">
            <span class="sub-drop-icon"><AppIcon name="subtitle" /></span>
            <div class="sub-drop-text">
              <strong>拖入视频或音频</strong>
              <span>支持常见视频和音频格式，一次识别一个；拖入口播稿也可以。</span>
            </div>
            <div class="sub-drop-actions">
              <t-button size="small" theme="primary" :disabled="pageBusy" @click="pickFile">
                选择文件
              </t-button>
            </div>
          </div>
        </section>

        <section v-if="!modelReady" class="fj-card sub-guide" aria-label="识别组件">
          <div class="sub-guide-head">
            <span class="sub-guide-icon"><AppIcon name="microphone" /></span>
            <div class="sub-guide-text">
              <strong>{{ modelDownloading ? '正在准备识别组件' : '还没有准备识别组件' }}</strong>
              <span>{{ modelDetail }}</span>
              <t-progress
                v-if="modelDownloading"
                class="sub-guide-progress"
                :percentage="modelPercent"
                :label="false"
                theme="line"
                size="small"
                status="active"
              />
            </div>
            <t-button v-if="modelDownloading" variant="outline" size="small" @click="cancelDownload">
              取消
            </t-button>
            <t-button v-else theme="primary" size="small" @click="downloadModel">
              {{ asr.error ? '重新准备' : '准备组件（约 310MB）' }}
            </t-button>
          </div>
        </section>

        <SubtitleOptions :disabled="pageBusy" />

        <section class="fj-card sub-place" aria-label="保存位置">
          <div class="sub-place-main">
            <AppIcon name="folder-open" />
            <div class="sub-place-text">
              <strong>保存位置</strong>
              <span>{{ exportText }}</span>
            </div>
          </div>
          <div class="sub-place-actions">
            <t-button size="small" variant="outline" :disabled="pageBusy" @click="pickOutput">
              {{ hasOutput ? '更换位置' : '选择位置' }}
            </t-button>
            <t-button v-if="hasOutput" size="small" variant="text" :disabled="pageBusy" @click="resetOutput">
              改回默认
            </t-button>
          </div>
        </section>

        <p v-if="noticeText !== ''" class="fj-card sub-notice" role="status">
          <AppIcon name="info-circle" />
          <span>{{ noticeText }}</span>
        </p>

        <section class="fj-card sub-actions" aria-label="执行">
          <div class="sub-actions-row">
            <div class="sub-actions-text">
              <strong>{{ summaryTitle }}</strong>
              <span>{{ summarySub }}</span>
            </div>
            <div class="sub-actions-buttons">
              <t-button v-if="running" size="small" variant="outline" @click="stop">
                停止识别
              </t-button>
              <t-button
                v-else
                size="small"
                theme="primary"
                :loading="starting"
                :disabled="!canRun"
                @click="start"
              >
                开始识别
              </t-button>
            </div>
          </div>
          <div v-if="running" class="sub-actions-progress">
            <t-progress
              :percentage="runPercent"
              :label="false"
              theme="line"
              size="small"
              status="active"
            />
          </div>
        </section>

        <ResultCard
          v-if="resultReady && result !== null"
          :result="result"
          @copy="copyResult"
          @reveal="reveal"
          @open-proofread="openProofread"
        />
      </div>
    </div>
    <ProofreadDialog v-model:visible="proofreadOpen" :fixes="fixes" />
  </div>
</template>

<script setup lang="ts">
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import SubtitleOptions from './components/SubtitleOptions.vue'
import ResultCard from './components/ResultCard.vue'
import ProofreadDialog from './components/ProofreadDialog.vue'
import { useSubtitlePage } from './useSubtitlePage'
import { formatBytes } from '../../lib/format'

const {
  dragging,
  proofreadOpen,
  starting,
  asr,
  modelReady,
  modelDownloading,
  modelPercent,
  modelDetail,
  file,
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
  summaryTitle,
  summarySub,
  sourceIcon,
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
} = useSubtitlePage()
</script>

<style src="./subtitle.css"></style>
