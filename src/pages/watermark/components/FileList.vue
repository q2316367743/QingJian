<template>
  <div class="wm-files">
    <div class="wm-files-head">
      <span>已选择 {{ files.length }} 个文件</span>
      <span class="wm-files-total">总大小：{{ formatSize(total) }}</span>
    </div>
    <div class="wm-files-scroll" role="list" aria-label="已选择的视频">
      <div v-for="file in files" :key="file.id" class="wm-file-row" role="listitem">
        <span class="wm-file-name" :title="file.name">{{ file.name }}</span>
        <span class="wm-file-size">{{ formatSize(file.size) }}</span>
        <span class="wm-file-time">{{ formatDuration(file.duration) }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { WatermarkFileView } from '../../../../src-dashou/contracts/watermark'
import { formatDuration, formatSize } from '../lib'

const props = defineProps<{ files: WatermarkFileView[] }>()
const total = computed(() => props.files.reduce((sum, file) => sum + file.size, 0))
</script>
