<template>
  <section class="review-card review-list" aria-label="审片列表">
    <div class="review-list-head">
      <strong class="review-list-title">{{ head.title }}</strong>
      <span class="review-list-sub" :title="head.sub">{{ head.sub }}</span>
      <t-button size="small" variant="text" :disabled="busy" @click="emit('choose')">
        选择文件
      </t-button>
    </div>
    <div v-if="progress !== null" class="review-bar" aria-hidden="true">
      <span class="review-bar-fill" :style="{ width: `${Math.round(progress * 100)}%` }" />
    </div>
    <div class="review-rows">
      <ReviewResultCard
        v-for="item in state.items"
        :key="item.id"
        :item="item"
        @open="emit('open', $event)"
      />
      <ReviewModelCard
        v-if="missingModel && state.phase === 'reviewed'"
        :busy="busy"
        @action="emit('modelAction')"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import ReviewResultCard from './ReviewResultCard.vue'
import ReviewModelCard from './ReviewModelCard.vue'
import type { ReviewState } from '../../../../src-dashou/contracts/review'

defineProps<{
  state: ReviewState
  head: { title: string; sub: string }
  progress: number | null
  missingModel: boolean
  busy: boolean
}>()
const emit = defineEmits<{
  (event: 'open', id: string): void
  (event: 'choose'): void
  (event: 'modelAction'): void
}>()
</script>
