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
            class="fj-card motion-camera"
            :class="{ dragging, busy: pageBusy }"
            aria-label="运镜取景器"
            @dragover.prevent="onDragOver"
            @dragleave="onDragLeave"
            @drop.prevent="onDrop"
          >
            <div class="motion-bar">
              <button type="button" class="motion-bar-btn" :disabled="pageBusy" @click="chooseFiles">
                <AppIcon name="image" />
                <span>选择截图或录屏</span>
              </button>
              <SelectChip
                :text="`节奏 ${state.curve}`"
                title="镜头动起来的节奏"
                :items="curveItems"
                :active="state.curve"
                :disabled="pageBusy"
                menu-placement="below"
                menu-align="right"
                @select="selectCurve"
              />
            </div>

            <div
              class="motion-viewer-wrap"
              :class="`look-${state.look}`"
              @wheel="onViewerWheel"
              @pointerenter="stageHover = true"
              @pointerleave="stageHover = false"
            >
              <ViewerStage
                :view="view"
                :editable="editableFocus"
                :busy="pageBusy"
                :load-frame="loadFrame"
                @focus="toggleFocus"
                @amp-step="stepAmp"
              />
              <ViewerOverlay
                :active="view !== null"
                :analyzing="state.analyzing"
                :preparing="preparing"
                :view-error="viewError"
                :hint="focusHint"
              />
              <AmpMeter
                class="motion-amp-overlay"
                :value="state.amp"
                :dark="state.look === '深色'"
                :lit="stageHover || dragging"
                :disabled="pageBusy"
                @change="setAmp"
              />
              <span v-if="styleFlash > 0" :key="styleFlash" class="motion-style-flash">
                {{ state.style }}
              </span>
              <div v-if="running" class="motion-shoot-tag">● 正在出片 {{ runPercent }}%</div>
              <div v-if="dragging" class="motion-drop-mask">
                <AppIcon name="upload" />
                <strong>松开放进取景器</strong>
              </div>
            </div>

            <StyleDial :value="state.style" :disabled="pageBusy" @change="setStyle" />

            <StyleBar
              :look="state.look"
              :busy="pageBusy"
              :running="running"
              :progress="state.progress"
              :can-shoot="canShoot"
              :active-file-name="activeFileName"
              :output-name="state.outputName"
              @update:look="setLook"
              @shoot="shoot"
              @stop="stop"
              @clear="clearFiles"
              @place="onPlace"
            />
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
import { ref } from 'vue'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import SelectChip from './components/SelectChip.vue'
import AmpMeter from './components/AmpMeter.vue'
import ViewerStage from './components/ViewerStage.vue'
import ViewerOverlay from './components/ViewerOverlay.vue'
import StyleDial from './components/StyleDial.vue'
import StyleBar from './components/StyleBar.vue'
import MotionResult from './components/MotionResult.vue'
import { useMotionPage } from './useMotionPage'

const {
  dragging,
  styleFlash,
  state,
  view,
  viewError,
  result,
  running,
  pageBusy,
  booted,
  headerProgress,
  runPercent,
  canShoot,
  preparing,
  resultReady,
  unavailableText,
  activeFileName,
  editableFocus,
  noticeText,
  focusHint,
  curveItems,
  back,
  chooseFiles,
  clearFiles,
  onDragOver,
  onDragLeave,
  onDrop,
  setStyle,
  setAmp,
  setLook,
  selectCurve,
  stepStyle,
  stepAmp,
  toggleFocus,
  shoot,
  stop,
  onPlace,
  reveal,
  open,
  loadFrame
} = useMotionPage()

const stageHover = ref(false)
let lastWheel = 0

function onViewerWheel(event: WheelEvent): void {
  if (pageBusy.value) return
  const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX
  if (delta === 0) return
  event.preventDefault()
  const now = Date.now()
  if (now - lastWheel < 160) return
  lastWheel = now
  stepStyle(delta > 0 ? 1 : -1)
}
</script>

<style src="./motion.css"></style>
