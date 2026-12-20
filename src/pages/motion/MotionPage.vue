<template>
  <div class="page motion-page">
    <WindowHeader
      title="运镜"
      :back="true"
      :show-progress="true"
      :progress="headerProgress"
      :busy="pageBusy"
      @back="back"
    />
    <div class="page-scroll">
      <div class="motion-content">
        <ModuleIntro module="motion" />
        <section v-if="!booted" class="fj-card motion-unavailable" role="status">
          <span class="motion-spinner" aria-hidden="true" />
          <div class="motion-unavailable-text">
            <strong>正在准备运镜…</strong>
          </div>
        </section>
        <section v-else-if="unavailableText !== ''" class="fj-card motion-unavailable" role="status">
          <AppIcon name="info-circle" />
          <div class="motion-unavailable-text">
            <strong>运镜现在用不了</strong>
            <span>{{ unavailableText }}</span>
          </div>
        </section>

        <template v-else>
          <section
            class="fj-card motion-stage"
            :class="{ dragging, busy: pageBusy }"
            aria-label="运镜取景器"
            @dragover.prevent="onDragOver"
            @dragleave="onDragLeave"
            @drop.prevent="onDrop"
          >
            <div class="motion-stage-head">
              <div class="motion-stage-title">
                <strong>取景器</strong>
                <span v-if="activeFileName !== ''" class="motion-stage-file" :title="activeFileName">
                  {{ activeFileName }}
                </span>
              </div>
              <div class="motion-stage-actions">
                <t-button
                  size="small"
                  theme="primary"
                  :disabled="pageBusy"
                  @click="chooseFiles"
                >
                  选择截图或录屏
                </t-button>
                <t-button
                  v-if="state.files.length > 0"
                  size="small"
                  variant="text"
                  :disabled="pageBusy"
                  @click="clearFiles"
                >
                  清空
                </t-button>
              </div>
            </div>

            <ViewerStage
              :view="view"
              :look="state.look"
              :editable="editableFocus"
              :busy="pageBusy"
              :analyzing="state.analyzing"
              :view-error="viewError"
              :load-frame="loadFrame"
              @focus="toggleFocus"
            />

            <div v-if="stageText !== ''" class="motion-stage-foot">
              <span class="motion-pill">
                <span class="motion-spinner" aria-hidden="true" />
                <span>{{ stageText }}</span>
              </span>
              <div v-if="running" class="motion-stage-progress" aria-hidden="true">
                <t-progress
                  :percentage="runPercent"
                  :label="false"
                  theme="line"
                  size="small"
                  status="active"
                />
              </div>
            </div>
            <p v-else-if="focusHint !== ''" class="motion-stage-hint">
              <AppIcon name="info-circle" />
              <span>{{ focusHint }}</span>
            </p>

            <div v-if="dragging" class="motion-drop-mask">
              <AppIcon name="upload" />
              <strong>松开就载入</strong>
            </div>
          </section>

          <StyleBar
            :style-name="state.style"
            :amp="state.amp"
            :curve="state.curve"
            :look="state.look"
            :has-preview="hasPreview"
            :busy="pageBusy"
            :running="running"
            :progress="state.progress"
            :disabled="pageBusy && !running"
            @update:style="setStyle"
            @update:amp="setAmp"
            @update:curve="setCurve"
            @update:look="setLook"
            @shoot="shoot"
            @stop="stop"
          />

          <section class="fj-card motion-place" aria-label="保存位置">
            <div class="motion-place-main">
              <AppIcon name="folder-open" />
              <div class="motion-place-text">
                <strong>保存位置</strong>
                <span>{{ outputText }}</span>
              </div>
            </div>
            <div class="motion-place-actions">
              <t-button
                size="small"
                variant="outline"
                :disabled="pageBusy"
                @click="pickOutput"
              >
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

          <p v-if="noticeText !== ''" class="fj-card motion-notice" role="status">
            <AppIcon name="info-circle" />
            <span>{{ noticeText }}</span>
          </p>

          <MotionResult
            v-if="resultReady && result !== null"
            :result="result"
            :message="state.message"
            @reveal="reveal"
            @open="open"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import ViewerStage from './components/ViewerStage.vue'
import StyleBar from './components/StyleBar.vue'
import MotionResult from './components/MotionResult.vue'
import { useMotionPage } from './useMotionPage'

const {
  dragging,
  state,
  view,
  viewError,
  result,
  running,
  pageBusy,
  booted,
  headerProgress,
  runPercent,
  hasPreview,
  resultReady,
  hasOutput,
  outputText,
  unavailableText,
  activeFileName,
  editableFocus,
  stageText,
  noticeText,
  focusHint,
  back,
  chooseFiles,
  clearFiles,
  onDragOver,
  onDragLeave,
  onDrop,
  setStyle,
  setAmp,
  setCurve,
  setLook,
  toggleFocus,
  shoot,
  stop,
  pickOutput,
  resetOutput,
  reveal,
  open,
  loadFrame
} = useMotionPage()
</script>

<style src="./motion.css"></style>
