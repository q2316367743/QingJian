<template>
  <section class="review-card review-detail" aria-label="审片细节">
    <div class="review-detail-head">
      <t-button
        v-if="canBack"
        size="small"
        variant="text"
        shape="circle"
        title="返回"
        @click="emit('back')"
      >
        <template #icon><AppIcon name="chevron-left" /></template>
      </t-button>
      <span class="review-row-icon">
        <AppIcon :name="iconName" />
      </span>
      <div class="review-detail-title">
        <strong :title="item.name">{{ item.name }}</strong>
        <span>{{ meta }}</span>
      </div>
    </div>

    <div v-if="single && busy" class="review-bar" aria-hidden="true">
      <span class="review-bar-fill" :style="{ width: `${Math.round(progress * 100)}%` }" />
    </div>

    <div v-if="checking" class="review-loading">
      <span class="review-spinner" aria-hidden="true" />
      <span>在查声音和画面…</span>
    </div>
    <div v-else-if="item.error !== ''" class="review-card review-card-look">
      <span>{{ item.error }}</span>
    </div>
    <template v-else>
      <div v-if="fixed" class="review-card review-card-ok review-strong">
        ✓ 已修好 {{ item.fixedCount }} 处 → {{ item.outputName || '修好的文件' }}
      </div>
      <div v-if="item.fixStage === 'failed'" class="review-card review-card-danger">
        {{ fixErrorText }}
      </div>

      <template v-if="fixes.length > 0">
        <p class="review-section review-section-fix">能一键修 · {{ fixes.length }}</p>
        <div class="review-group">
          <button
            v-for="issue in fixes"
            :key="issue.kind"
            type="button"
            class="review-fixrow"
            :class="{ off: !isOn(issue.kind) }"
            :disabled="!editable"
            @click="emit('toggle', item.id, issue.kind)"
          >
            <span class="review-check" :class="{ on: isOn(issue.kind) }">
              <AppIcon v-if="isOn(issue.kind)" name="check" />
            </span>
            <span class="review-fixrow-text">
              <strong>{{ issue.title }}</strong>
              <span>{{ fixDetail(issue) }}</span>
            </span>
          </button>
        </div>
      </template>

      <template v-if="showLooks">
        <p class="review-section review-section-look">
          要你看看{{ looks.length > 0 ? ` · ${looks.length}` : '' }}
        </p>
        <div v-if="nonWordLooks.length > 0" class="review-group review-group-look">
          <div v-for="issue in nonWordLooks" :key="issue.kind" class="review-lookrow">
            <strong>{{ issue.title }}</strong>
            <span>{{ issue.detail }}</span>
          </div>
        </div>
        <ReviewWordsCard
          v-for="issue in wordLooks"
          :key="issue.kind"
          :issue="issue"
          :can-ignore="!busy"
          @ignore="emit('ignore', $event)"
        />
        <div v-if="item.stage === 'listening'" class="review-card review-listening">
          <span v-if="listeningText.spin" class="review-spinner" aria-hidden="true" />
          <span>{{ listeningText.text }}</span>
        </div>
        <ReviewModelCard v-if="item.words === 'noModel'" :busy="busy" @action="emit('modelAction')" />
      </template>

      <div v-if="reviewed && item.unchecked.length > 0" class="review-card review-card-look">
        <span>{{ reviewCheckNames(item.unchecked) }}没查成，不知道有没有问题，发之前自己看一眼</span>
      </div>
      <div v-if="item.words === 'failed'" class="review-card">
        <span>口播没听成，这条的敏感说法没查</span>
      </div>
      <p v-if="reviewed && passedText !== ''" class="review-passed">{{ passedText }}</p>
      <p v-for="issue in infos" :key="issue.kind" class="review-info">
        {{ issue.title }}：{{ issue.detail }}
      </p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import ReviewModelCard from './ReviewModelCard.vue'
import ReviewWordsCard from './ReviewWordsCard.vue'
import {
  currentIssues,
  plainText,
  reviewCheckNames,
  reviewItemProgress,
  reviewMeta,
  reviewPassedText
} from '../lib'
import type {
  ReviewIssue,
  ReviewItemView,
  ReviewKind,
  ReviewPhase
} from '../../../../src-dashou/contracts/review'

const props = defineProps<{
  item: ReviewItemView
  phase: ReviewPhase
  busy: boolean
  canBack: boolean
  single: boolean
}>()
const emit = defineEmits<{
  (event: 'back'): void
  (event: 'toggle', id: string, kind: ReviewKind): void
  (event: 'ignore', word: string): void
  (event: 'modelAction'): void
}>()

const fixed = computed(() => props.item.fixStage === 'done')
const issues = computed(() => currentIssues(props.item))
const fixes = computed(() =>
  (fixed.value ? issues.value : props.item.issues).filter((issue) => issue.level === 'fix')
)
const looks = computed(() => issues.value.filter((issue) => issue.level === 'look'))
const nonWordLooks = computed(() => looks.value.filter((issue) => issue.kind !== 'words'))
const wordLooks = computed(() => looks.value.filter((issue) => issue.kind === 'words'))
const infos = computed(() => issues.value.filter((issue) => issue.level === 'info'))
const checking = computed(() => props.item.stage === 'waiting' || props.item.stage === 'checking')
const reviewed = computed(() => props.item.stage === 'done' || props.item.stage === 'failed')
const editable = computed(
  () =>
    !fixed.value &&
    (props.phase === 'reviewed' || props.phase === 'reviewing') &&
    !props.busy
)
const meta = computed(() => reviewMeta(props.item))
const passedText = computed(() => reviewPassedText(props.item))
const fixErrorText = computed(() => plainText(props.item.fixError, '没修成'))
const showLooks = computed(
  () => looks.value.length > 0 || props.item.words === 'noModel' || props.item.stage === 'listening'
)
const progress = computed(() =>
  reviewItemProgress(props.item, props.phase === 'fixing')
)
const listeningText = computed(() => {
  if (props.item.progress > 0) {
    return {
      text: `在听口播，找敏感说法 … ${Math.round(props.item.progress * 100)}%`,
      spin: true
    }
  }
  return { text: '等着听口播…', spin: false }
})
const iconName = computed(() => {
  const media = props.item.media
  if (media === null) return 'file'
  return media.hasVideo ? 'video' : 'audio'
})

function isOn(kind: ReviewKind): boolean {
  return !props.item.off.includes(kind)
}

function fixDetail(issue: ReviewIssue): string {
  return issue.action === null ? issue.detail : `${issue.detail} → ${issue.action}`
}
</script>
