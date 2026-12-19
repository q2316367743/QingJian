<template>
  <div class="review-card review-card-look">
    <strong class="review-words-title">{{ issue.title }}</strong>
    <div class="review-words-hit">
      <div v-for="(hit, index) in issue.hits" :key="`${hit.at}-${index}`" class="review-hit">
        <span class="review-hit-time">{{ reviewClock(hit.at) }}</span>
        <span class="review-quote">
          「<template v-if="quote(hit).match === ''">{{ quote(hit).before }}</template>
          <template v-else>{{ quote(hit).before }}<mark>{{ quote(hit).match }}</mark>{{ quote(hit).after }}</template>」
          <span class="review-quote-label">　{{ quote(hit).label }}</span>
        </span>
        <button
          v-if="canIgnore"
          type="button"
          class="review-hit-ignore"
          :title="`“${hit.word}”不算敏感词，以后不再报`"
          @click="emit('ignore', hit.word)"
        >
          不算
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reviewClock, reviewQuote } from '../lib'
import type { ReviewIssue, ReviewWordHit } from '../../../../src-dashou/contracts/review'

defineProps<{ issue: ReviewIssue; canIgnore: boolean }>()
const emit = defineEmits<{ (event: 'ignore', word: string): void }>()

function quote(hit: ReviewWordHit): ReturnType<typeof reviewQuote> {
  return reviewQuote(hit)
}
</script>
