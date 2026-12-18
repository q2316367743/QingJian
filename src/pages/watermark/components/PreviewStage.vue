<template>
  <section class="wm-preview" aria-label="水印预览">
    <div class="wm-preview-head">
      <span class="wm-preview-file" :title="fileLabel">{{ fileLabel }}</span>
      <div v-if="files.length > 1" class="wm-preview-nav">
        <button
          type="button"
          class="wm-icon-btn"
          :disabled="locked"
          aria-label="上一个视频"
          title="上一个视频"
          @click="go(-1)"
        >
          <AppIcon name="chevron-left" />
        </button>
        <button
          type="button"
          class="wm-icon-btn"
          :disabled="locked"
          aria-label="下一个视频"
          title="下一个视频"
          @click="go(1)"
        >
          <AppIcon name="chevron-right" />
        </button>
      </div>
    </div>
    <div ref="boxEl" class="wm-stage">
      <canvas ref="canvasEl" class="wm-canvas" role="img" :aria-label="canvasLabel" />
      <div v-if="!hasFile && !loading && !errorText" class="wm-stage-tip">
        选好视频后，这里能预览水印效果
      </div>
      <div v-if="loading" class="wm-stage-tip wm-stage-loading" role="status">
        <span class="wm-spinner" />
        <span>正在准备这一帧…</span>
      </div>
      <div v-else-if="errorText" class="wm-stage-tip wm-stage-error" role="alert">
        <AppIcon name="info-circle" />
        <span>{{ errorText }}</span>
      </div>
      <div v-else-if="hasFile && content === null" class="wm-stage-pill">
        <AppIcon name="edit" />
        <span>给水印填上文字，或选一张图片</span>
      </div>
    </div>
    <div class="wm-preview-actions">
      <t-button
        size="small"
        variant="outline"
        :disabled="!hasFile || locked"
        @click="toggleActual"
      >
        {{ actual ? '看全图' : '看原大小' }}
      </t-button>
      <span class="wm-preview-spacer" />
      <t-button size="small" variant="outline" :disabled="locked || isDefault" @click="resetStyle">
        恢复默认
      </t-button>
      <t-button size="small" variant="outline" :disabled="!hasFile || locked" @click="newFrame">
        换一帧
      </t-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import AppIcon from '../../../components/common/AppIcon.vue'
import { useWatermarkPreview } from '../useWatermarkPreview'

const {
  boxEl,
  canvasEl,
  actual,
  loading,
  errorText,
  files,
  hasFile,
  fileLabel,
  canvasLabel,
  content,
  isDefault,
  locked,
  newFrame,
  toggleActual,
  go,
  resetStyle
} = useWatermarkPreview()

defineExpose({ boxEl, canvasEl })
</script>
