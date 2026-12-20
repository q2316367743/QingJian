<template>
  <div class="page frm-page">
    <WindowHeader
      title="加壳"
      :back="true"
      :show-progress="true"
      :progress="headerProgress"
      :busy="pageBusy"
      @back="back"
    />
    <div class="page-scroll">
      <div class="frm-content">
        <ModuleIntro module="frame" />
        <section
          class="fj-card frm-stage"
          :class="{ dragging, busy: pageBusy }"
          aria-label="手机外框预览"
          @dragover.prevent="onDragOver"
          @dragleave="onDragLeave"
          @drop.prevent="onDrop"
        >
          <div class="frm-stage-head">
            <ModeSwitch
              :mode="store.state.mode"
              :disabled="pageBusy"
              @update:mode="setMode"
            />
            <span class="frm-stage-model">{{ modelLabel }}</span>
          </div>
          <div class="frm-stage-canvas-wrap">
            <canvas
              ref="previewCanvas"
              class="frm-stage-canvas"
              role="img"
              :aria-label="`${modelLabel} 外框预览`"
            />
          </div>
          <div class="frm-stage-foot">
            <div v-if="preparing || running" class="frm-pill">
              <span class="frm-spinner" aria-hidden="true" />
              <span class="frm-pill-text">{{ stageText }}</span>
              <button v-if="running" type="button" class="frm-pill-btn" @click="stop">
                停止
              </button>
            </div>
            <button
              v-else-if="store.canRedo"
              type="button"
              class="frm-pill frm-pill-action"
              @click="redo"
            >
              <AppIcon name="refresh" />
              <span>按这个再出一张</span>
            </button>
            <p v-else class="frm-hint">
              <AppIcon name="upload" />
              <span>{{ idleHint }}</span>
            </p>
            <div v-if="running" class="frm-stage-progress" aria-hidden="true">
              <t-progress
                :percentage="runPercent"
                :label="false"
                theme="line"
                size="small"
                status="active"
              />
            </div>
          </div>
          <div v-if="dragging" class="frm-drop-mask">
            <AppIcon name="upload" />
            <strong>松开就加壳</strong>
          </div>
        </section>

        <section class="fj-card frm-pick-card" aria-label="选择机型和素材">
          <div class="frm-pick-head">
            <strong>手机外框</strong>
            <span>选好机型和配色，再拖入图片或视频</span>
          </div>
          <ModelPicker
            :model-key="store.state.modelKey"
            :disabled="pageBusy"
            @update:modelKey="setModel"
          />
          <div class="frm-pick-actions">
            <t-button
              size="small"
              theme="primary"
              :disabled="pageBusy"
              @click="chooseKind('images')"
            >
              选择图片
            </t-button>
            <t-button
              size="small"
              variant="outline"
              :disabled="pageBusy"
              @click="chooseKind('videos')"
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
        </section>

        <section class="fj-card frm-place" aria-label="保存位置">
          <div class="frm-place-main">
            <AppIcon name="folder-open" />
            <div class="frm-place-text">
              <strong>保存位置</strong>
              <span>{{ exportText }}</span>
            </div>
          </div>
          <div class="frm-place-actions">
            <t-button size="small" variant="outline" :disabled="pageBusy" @click="pickOutput">
              {{ hasOutput ? '更换位置' : '选择位置' }}
            </t-button>
            <t-button
              v-if="hasOutput"
              size="small"
              variant="text"
              :disabled="pageBusy"
              @click="resetOutput"
            >
              改回默认
            </t-button>
          </div>
        </section>

        <p v-if="noticeText !== ''" class="fj-card frm-notice" role="status">
          <AppIcon name="info-circle" />
          <span>{{ noticeText }}</span>
        </p>

        <ResultList
          v-if="resultReady && result !== null"
          :result="result"
          @reveal="reveal"
        />
      </div>
    </div>
    <CollageDialog
      :visible="compressOpen"
      @update:visible="onCompressVisible"
      @choose="onCompressChoice"
    />
  </div>
</template>

<script setup lang="ts">
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import ModeSwitch from './components/ModeSwitch.vue'
import ModelPicker from './components/ModelPicker.vue'
import CollageDialog from './components/CollageDialog.vue'
import ResultList from './components/ResultList.vue'
import { useFramePage } from './useFramePage'

const {
  store,
  dragging,
  compressOpen,
  previewCanvas,
  running,
  preparing,
  pageBusy,
  headerProgress,
  runPercent,
  result,
  resultReady,
  exportText,
  hasOutput,
  modelLabel,
  noticeText,
  stageText,
  idleHint,
  back,
  chooseKind,
  onDragOver,
  onDragLeave,
  onDrop,
  redo,
  onCompressChoice,
  onCompressVisible,
  setModel,
  setMode,
  pickOutput,
  resetOutput,
  stop,
  reveal
} = useFramePage()

defineExpose({ previewCanvas })
</script>

<style src="./frame.css"></style>
