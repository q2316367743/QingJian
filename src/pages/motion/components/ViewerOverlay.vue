<template>
  <div class="motion-overlay">
    <div class="motion-overlay-center">
      <div v-if="!active" class="motion-status">
        <template v-if="analyzing !== null">
          <span class="motion-status-line">
            <span class="motion-spinner" aria-hidden="true" />
            <strong>正在看录屏… {{ percentOf(analyzing) }}%</strong>
          </span>
          <span class="motion-status-bar" aria-hidden="true">
            <span :style="{ width: `${percentOf(analyzing)}%` }" />
          </span>
        </template>
        <template v-else-if="preparing">
          <span class="motion-status-line">
            <span class="motion-spinner" aria-hidden="true" />
            <strong>正在准备画面…</strong>
          </span>
        </template>
        <template v-else-if="errorText !== ''">
          <span class="motion-status-line">
            <AppIcon name="info-circle" class="motion-status-icon" />
            <strong>{{ errorText }}</strong>
          </span>
          <span class="motion-status-sub">换一张截图或一段录屏再试试。</span>
        </template>
        <template v-else>
          <AppIcon name="upload" class="motion-status-upload" />
          <strong>拖入截图或录屏</strong>
          <span class="motion-status-sub">也可以用上面的按钮选择文件</span>
        </template>
      </div>

      <div v-else-if="errorText !== ''" class="motion-status">
        <span class="motion-status-line">
          <AppIcon name="info-circle" class="motion-status-icon" />
          <strong>{{ errorText }}</strong>
        </span>
      </div>

      <div v-else-if="analyzing !== null || preparing" class="motion-status">
        <span class="motion-status-line">
          <span class="motion-spinner" aria-hidden="true" />
          <strong>{{ analyzing !== null ? `正在看录屏… ${percentOf(analyzing)}%` : '正在准备画面…' }}</strong>
        </span>
      </div>
    </div>

    <span v-if="active && hint !== '' && errorText === ''" class="motion-viewer-hint">{{ hint }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import { percentOf } from '../../../lib/format'
import { plainText } from '../lib'

const props = defineProps<{
  active: boolean
  analyzing: number | null
  preparing: boolean
  viewError: string
  hint: string
}>()

const errorText = computed(() => plainText(props.viewError, ''))
</script>
