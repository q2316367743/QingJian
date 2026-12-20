<template>
  <div class="page wm-page">
    <WindowHeader
      title="水印"
      :back="true"
      :show-progress="true"
      :progress="headerProgress"
      :busy="pageBusy"
      @back="back"
    />
    <div class="page-scroll">
      <div class="wm-content">
        <ModuleIntro module="watermark" />
        <section
          class="fj-card wm-drop"
          :class="{ dragging, busy: pageBusy }"
          @dragover.prevent="onDragOver"
          @dragleave="onDragLeave"
          @drop.prevent="onDrop"
        >
          <template v-if="scanning">
            <div class="wm-scan">
              <div class="wm-scan-head">
                <span class="wm-spinner" />
                <span class="wm-scan-text">{{ scanLabel }}</span>
                <span class="wm-scan-count">{{ store.state.scanDone }}/{{ store.state.scanTotal }}</span>
              </div>
              <t-progress
                :percentage="scanPercent"
                :label="false"
                theme="line"
                size="small"
                status="active"
              />
            </div>
          </template>
          <div v-else-if="files.length === 0" class="wm-drop-empty">
            <span class="wm-drop-icon"><AppIcon name="upload" /></span>
            <div class="wm-drop-text">
              <strong>拖入视频文件或文件夹</strong>
              <span>支持主流视频格式</span>
            </div>
            <div class="wm-drop-actions">
              <t-button
                size="small"
                theme="primary"
                :disabled="pageBusy"
                @click="chooseKind('files')"
              >
                选择视频
              </t-button>
              <t-button
                size="small"
                variant="outline"
                :disabled="pageBusy"
                @click="chooseKind('folder')"
              >
                选择文件夹
              </t-button>
            </div>
          </div>
          <template v-else>
            <div class="wm-drop-bar">
              <span class="wm-drop-hint">
                <AppIcon name="video" />
                <span>拖入视频可重新选择</span>
              </span>
              <div class="wm-drop-actions">
                <t-button
                  size="small"
                  variant="outline"
                  :disabled="pageBusy"
                  @click="chooseKind('files')"
                >
                  选择视频
                </t-button>
                <t-button
                  size="small"
                  variant="outline"
                  :disabled="pageBusy"
                  @click="chooseKind('folder')"
                >
                  选择文件夹
                </t-button>
              </div>
            </div>
            <FileList :files="files" />
          </template>
          <p v-if="showNotice" class="wm-notice" role="status">
            <AppIcon name="info-circle" />
            <span>{{ scanNotice }}</span>
          </p>
        </section>

        <section class="fj-card wm-input-card" aria-label="水印内容">
          <div class="wm-input-row">
            <span class="wm-input-label">{{ imageMode ? '水印图片:' : '水印文字:' }}</span>
            <template v-if="imageMode">
              <div class="wm-image-chip">
                <AppIcon name="image" />
                <span class="wm-image-name" :title="store.state.imageName">
                  {{ store.state.imageName || '已选图片' }}
                </span>
                <button
                  type="button"
                  class="wm-chip-close"
                  :disabled="pageBusy"
                  aria-label="不用图片，改回文字"
                  title="不用图片，改回文字"
                  @click="switchMode('text')"
                >
                  <AppIcon name="close" />
                </button>
              </div>
              <t-button size="small" variant="outline" :disabled="pageBusy" @click="pickImage">
                换图
              </t-button>
            </template>
            <template v-else>
              <t-input
                v-model="textValue"
                class="wm-text-input"
                placeholder="输入水印文字"
                clearable
                :disabled="pageBusy"
                aria-label="水印文字"
                @enter="start"
              />
              <t-button
                size="small"
                variant="outline"
                :disabled="pageBusy"
                @click="onImageAction"
              >
                {{ imageButtonLabel }}
              </t-button>
            </template>
          </div>
        </section>

        <PreviewStage />

        <StylePanel @open-presets="presetsOpen = true" />

        <section class="fj-card wm-place" aria-label="保存位置">
          <div class="wm-place-main">
            <AppIcon name="folder-open" />
            <div class="wm-place-text">
              <strong>保存位置</strong>
              <span>{{ exportText }}</span>
            </div>
          </div>
          <div class="wm-place-actions">
            <t-button size="small" variant="outline" :disabled="pageBusy" @click="pickExport">
              {{ hasExport ? '更换位置' : '选择位置' }}
            </t-button>
            <t-button v-if="hasExport" size="small" variant="text" :disabled="pageBusy" @click="resetExport">
              改回默认
            </t-button>
          </div>
        </section>

        <section class="fj-card wm-actions" aria-label="执行">
          <div class="wm-actions-row">
            <div class="wm-actions-text">
              <strong>{{ summaryTitle }}</strong>
              <span>{{ summarySub }}</span>
            </div>
            <div class="wm-actions-buttons">
              <t-button v-if="resultReady" size="small" variant="outline" @click="resultOpen = true">
                查看结果
              </t-button>
              <t-button
                v-if="!running"
                size="small"
                variant="outline"
                :disabled="pageBusy || files.length === 0"
                @click="clearList"
              >
                清空列表
              </t-button>
              <t-button v-if="running" size="small" variant="outline" @click="stop">
                停止处理
              </t-button>
              <t-button
                v-else
                size="small"
                theme="primary"
                :loading="preparing"
                :disabled="!canRun"
                @click="start"
              >
                开始执行
              </t-button>
            </div>
          </div>
          <div v-if="running" class="wm-actions-progress">
            <t-progress
              :percentage="runPercent"
              :label="false"
              theme="line"
              size="small"
              status="active"
            />
          </div>
        </section>
      </div>
    </div>
    <PresetsDialog v-model:visible="presetsOpen" />
    <ResultDialog v-model:visible="resultOpen" />
  </div>
</template>

<script setup lang="ts">
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import FileList from './components/FileList.vue'
import PreviewStage from './components/PreviewStage.vue'
import StylePanel from './components/StylePanel.vue'
import PresetsDialog from './components/PresetsDialog.vue'
import ResultDialog from './components/ResultDialog.vue'
import { useWatermarkPage } from './useWatermarkPage'

const {
  store,
  dragging,
  presetsOpen,
  resultOpen,
  preparing,
  files,
  scanning,
  running,
  imageMode,
  pageBusy,
  headerProgress,
  scanPercent,
  scanLabel,
  showNotice,
  scanNotice,
  exportText,
  hasExport,
  canRun,
  runPercent,
  resultReady,
  imageButtonLabel,
  textValue,
  summaryTitle,
  summarySub,
  back,
  chooseKind,
  clearList,
  onDragOver,
  onDragLeave,
  onDrop,
  pickImage,
  onImageAction,
  switchMode,
  pickExport,
  resetExport,
  start,
  stop
} = useWatermarkPage()
</script>

<style src="./watermark.css"></style>
