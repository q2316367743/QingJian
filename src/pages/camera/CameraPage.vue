<template>
  <div class="page camera-page">
    <WindowHeader
      title="机位"
      :back="true"
      :show-progress="true"
      :progress="camera.headerProgress"
      :busy="camera.busy"
      @back="back"
    >
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="camera-content">
        <ModuleIntro module="camera" />
        <div
          class="fj-card cm-drop"
          :class="{ dragging, picked: scan !== null }"
          @dragover.prevent="dragging = true"
          @dragleave="dragging = false"
          @drop.prevent="onDrop"
        >
          <span class="cm-drop-icon"><t-icon :name="scan === null ? 'upload' : 'camera'" /></span>
          <div class="cm-drop-text">
            <strong>{{ dropTitle }}</strong>
            <span>{{ dropSub }}</span>
          </div>
          <div class="cm-drop-actions">
            <t-button size="small" variant="outline" :disabled="camera.busy" @click="chooseKind('files')">
              选择文件
            </t-button>
            <t-button size="small" variant="outline" :disabled="camera.busy" @click="chooseKind('folder')">
              选择文件夹
            </t-button>
          </div>
        </div>

        <section v-if="camera.analyzing" class="fj-card-flat cm-progress" aria-label="对齐进度">
          <div class="cm-progress-row">
            <strong>{{ stageTitle }}</strong>
            <span>{{ camera.analyzeText || '请稍等…' }}</span>
          </div>
          <t-progress
            :percentage="camera.analyzeProgress"
            :label="false"
            theme="line"
            size="small"
            status="active"
          />
        </section>
        <div v-else-if="notice !== ''" class="fj-card-flat cm-banner error">
          <strong>这批文件没能对齐</strong>
          <span>{{ notice }}</span>
        </div>
        <div v-else-if="stopped" class="fj-card-flat cm-banner">
          <strong>已停止对齐</strong>
          <span>这次生成的文件已经清理，可以重新开始。</span>
        </div>

        <LaneList v-if="scan !== null" :scan="scan" :busy="camera.busy" @select="openSync" />

        <section v-if="hasNotes" class="fj-card-flat cm-notes" aria-label="没有对齐的文件">
          <p v-for="(note, index) in shownNotes" :key="`${note.name}-${index}`" class="cm-note">
            <span class="cm-note-name" :title="note.name">{{ note.name }}</span>
            <span class="cm-note-reason">{{ note.reason }}</span>
          </p>
          <p v-if="moreNotes > 0" class="cm-note-more">还有 {{ moreNotes }} 个文件没对上</p>
        </section>

        <section class="fj-card-flat cm-export" aria-label="保存位置">
          <span class="cm-export-icon"><t-icon name="folder-open" /></span>
          <div class="cm-export-text">
            <strong>保存位置</strong>
            <span>{{ exportText }}</span>
          </div>
          <div class="cm-export-actions">
            <t-button size="small" variant="text" :disabled="camera.busy" @click="pickExport">
              {{ camera.exportDir === '' ? '选择文件夹' : '更换' }}
            </t-button>
            <t-button
              v-if="camera.exportDir !== ''"
              size="small"
              variant="text"
              :disabled="camera.busy"
              @click="resetExport"
            >
              改回默认
            </t-button>
          </div>
        </section>

        <section class="fj-card-flat cm-actions" aria-label="出对齐好的文件">
          <div class="cm-actions-row">
            <div class="cm-actions-text">
              <strong>{{ summaryTitle }}</strong>
              <span>{{ summaryText }}</span>
            </div>
            <div class="cm-actions-buttons">
              <t-button
                v-if="camera.result !== null && !camera.running"
                size="small"
                variant="outline"
                @click="resultOpen = true"
              >
                查看结果
              </t-button>
              <t-button v-if="camera.running" variant="outline" @click="stop">停止</t-button>
              <t-button v-else theme="primary" :disabled="!canRun" :loading="starting" @click="start">
                出对齐好的文件
              </t-button>
            </div>
          </div>
          <t-progress
            v-if="camera.running"
            :percentage="Math.round(camera.progress * 100)"
            :label="false"
            theme="line"
            size="small"
            status="active"
          />
        </section>

        <p class="cm-hint">原视频不会被改动，对齐好的文件会另存到新建的文件夹。</p>
      </div>
    </div>

    <SyncSheet v-model:visible="sheetOpen" :piece="syncPiece" />
    <ResultOverlay v-model:visible="resultOpen" />
  </div>
</template>

<script setup lang="ts">
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import LaneList from './components/LaneList.vue'
import SyncSheet from './components/SyncSheet.vue'
import ResultOverlay from './components/ResultOverlay.vue'
import { useCameraPage } from './useCameraPage'

const {
  router,
  camera,
  dragging,
  starting,
  sheetOpen,
  syncPiece,
  resultOpen,
  scan,
  stopped,
  notice,
  dropTitle,
  dropSub,
  hasNotes,
  shownNotes,
  moreNotes,
  canRun,
  exportText,
  stageTitle,
  summaryTitle,
  summaryText,
  back,
  chooseKind,
  onDrop,
  openSync,
  pickExport,
  resetExport,
  start,
  stop
} = useCameraPage()
</script>

<style src="./camera.css"></style>
<style scoped>
.camera-page {
  height: 100%;
}
</style>
