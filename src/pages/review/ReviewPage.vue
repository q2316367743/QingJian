<template>
  <div class="page review-page">
    <WindowHeader
      title="审片"
      :back="true"
      :show-progress="true"
      :progress="headerProgress"
      :busy="busy"
      @back="back"
    >
      <template #right>
        <t-button
          size="small"
          variant="text"
          shape="circle"
          title="敏感词设置"
          :disabled="busy"
          @click="openWords"
        >
          <template #icon><AppIcon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div
        class="review-content"
        @dragover.prevent="onDragOver"
        @dragleave="onDragLeave"
        @drop.prevent="onDrop"
      >
        <ModuleIntro module="review" />
        <section v-if="!booted" class="fj-card review-loading-card" role="status">
          <span class="review-spinner" aria-hidden="true" />
          <span>正在准备审片…</span>
        </section>

        <template v-else>
          <section v-if="items.length === 0" class="fj-drop review-empty">
            <span class="review-empty-icon"><AppIcon name="play-circle" /></span>
            <strong>把视频或音频拖进来</strong>
            <p>发出去前先查一遍：声音、开头结尾画面、文件信息和口播里的敏感说法，能修的一键修好。</p>
            <t-button theme="primary" :disabled="busy" @click="chooseFiles">
              选择视频或音频
            </t-button>
          </section>

          <template v-else>
            <ReviewListView
              v-if="showList"
              :state="state"
              :head="listHead"
              :progress="listProgress"
              :missing-model="missingModel"
              :busy="busy"
              @open="openItem"
              @choose="chooseFiles"
              @model-action="modelAction"
            />
            <ReviewDetail
              v-else-if="detailItem !== null"
              :item="detailItem"
              :phase="state.phase"
              :busy="busy"
              :can-back="items.length > 1"
              :single="items.length === 1"
              @back="closeDetail"
              @toggle="toggleIssue"
              @ignore="ignoreWord"
              @model-action="modelAction"
            />

            <section class="review-card review-footer" aria-label="保存与执行">
              <div class="review-place">
                <span class="review-place-icon"><AppIcon name="folder-open" /></span>
                <div class="review-place-text">
                  <strong>保存位置</strong>
                  <span>{{ outputText }}</span>
                </div>
                <div class="review-place-actions">
                  <t-button size="small" variant="outline" :disabled="busy" @click="pickOutput">
                    {{ state.outputName === '' ? '选择位置' : '更换位置' }}
                  </t-button>
                  <t-button
                    v-if="state.outputName !== ''"
                    size="small"
                    variant="text"
                    :disabled="busy"
                    @click="resetOutput"
                  >
                    改回默认
                  </t-button>
                </div>
              </div>
              <div class="review-actions">
                <t-button v-if="canStop" variant="text" @click="stop">停止</t-button>
                <template v-else-if="state.phase === 'reviewed'">
                  <t-button v-if="fixCount > 0" theme="primary" @click="openFix">
                    修好 {{ fixCount }} 处
                  </t-button>
                  <t-button v-else-if="fixable > 0" variant="outline" disabled>一处都没勾</t-button>
                  <t-button
                    variant="outline"
                    title="清空当前审片"
                    :disabled="busy"
                    @click="clearReview"
                  >
                    清空
                  </t-button>
                </template>
                <template v-else-if="state.phase === 'fixed'">
                  <t-button variant="outline" @click="reveal()">在文件夹中显示</t-button>
                  <t-button
                    variant="outline"
                    title="清空当前审片"
                    :disabled="busy"
                    @click="clearReview"
                  >
                    清空
                  </t-button>
                </template>
              </div>
            </section>
          </template>
        </template>

        <div v-if="dragging" class="review-drop-mask">
          <AppIcon name="upload" />
          <strong>松开就开始审</strong>
        </div>
      </div>
    </div>

    <FixDialog
      :open="fixOpen"
      :state="state"
      :busy="busy"
      @close="closeFix"
      @confirm="confirmFix"
      @toggle="toggleIssue"
    />
    <WordSettingsDialog
      :open="wordsOpen"
      :words-on="state.wordsOn"
      :ignored="state.ignored"
      :busy="busy"
      @close="closeWords"
      @save="saveWords"
    />
  </div>
</template>

<script setup lang="ts">
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleIntro from '../../components/common/ModuleIntro.vue'
import AppIcon from '../../components/common/AppIcon.vue'
import ReviewListView from './components/ReviewListView.vue'
import ReviewDetail from './components/ReviewDetail.vue'
import FixDialog from './components/FixDialog.vue'
import WordSettingsDialog from './components/WordSettingsDialog.vue'
import { useReviewPage } from './useReviewPage'

const {
  state,
  items,
  booted,
  busy,
  headerProgress,
  detailItem,
  showList,
  listHead,
  listProgress,
  fixCount,
  fixable,
  missingModel,
  outputText,
  canStop,
  fixOpen,
  wordsOpen,
  dragging,
  back,
  openItem,
  closeDetail,
  chooseFiles,
  onDragOver,
  onDragLeave,
  onDrop,
  toggleIssue,
  ignoreWord,
  openFix,
  closeFix,
  confirmFix,
  openWords,
  saveWords,
  closeWords,
  stop,
  clearReview,
  pickOutput,
  resetOutput,
  reveal,
  modelAction
} = useReviewPage()
</script>

<style src="./review.css"></style>
