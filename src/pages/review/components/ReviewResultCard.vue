<template>
  <button
    type="button"
    class="review-row"
    :class="{ clickable: tappable }"
    :disabled="!tappable"
    @click="onTap"
  >
    <span class="review-row-icon">
      <AppIcon :name="iconName" />
    </span>
    <span class="review-row-main">
      <strong class="review-row-name" :title="item.name">{{ item.name }}</strong>
      <span class="review-row-status" :class="status.tone">
        <span v-if="status.spin" class="review-spinner" aria-hidden="true" />
        <span class="review-row-status-text">{{ status.text }}</span>
      </span>
    </span>
    <span v-if="chips.length > 0" class="review-row-chips">
      <span v-for="chip in chips" :key="chip.text" class="review-chip" :class="`tone-${chip.tone}`">
        {{ chip.text }}
      </span>
    </span>
    <AppIcon v-if="tappable" name="chevron-right" class="review-row-arrow" />
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import { reviewRowStatus, reviewVerdicts } from '../lib'
import type { ReviewItemView } from '../../../../src-dashou/contracts/review'

const props = defineProps<{ item: ReviewItemView }>()
const emit = defineEmits<{ (event: 'open', id: string): void }>()

const tappable = computed(
  () =>
    props.item.stage !== 'waiting' &&
    props.item.stage !== 'checking' &&
    props.item.error === ''
)
const status = computed(() => reviewRowStatus(props.item))
const chips = computed(() => reviewVerdicts(props.item))
const iconName = computed(() => {
  const media = props.item.media
  if (media === null) return 'file'
  return media.hasVideo ? 'video' : 'audio'
})

function onTap(): void {
  if (tappable.value) emit('open', props.item.id)
}
</script>
