<template>
  <t-dialog
    :visible="open"
    header="修好再审一遍"
    width="420px"
    :footer="false"
    :close-on-overlay-click="!busy"
    @close="emit('close')"
  >
    <div class="review-dialog-body">
      <p class="review-dialog-hint">
        每一条会另存为「原名_审过」的新文件，原视频不动；{{ placeText }}
      </p>
      <p v-if="groups.length === 0" class="review-dialog-empty">现在没有勾选要修的地方。</p>
      <div v-for="group in groups" :key="group.item.id" class="review-dialog-group">
        <strong class="review-dialog-name" :title="group.item.name">{{ group.item.name }}</strong>
        <button
          v-for="issue in group.issues"
          :key="issue.kind"
          type="button"
          class="review-fixrow"
          :class="{ off: !isOn(group.item, issue.kind) }"
          :disabled="busy"
          @click="emit('toggle', group.item.id, issue.kind)"
        >
          <span class="review-check" :class="{ on: isOn(group.item, issue.kind) }">
            <AppIcon v-if="isOn(group.item, issue.kind)" name="check" />
          </span>
          <span class="review-fixrow-text">
            <strong>{{ issue.title }}</strong>
            <span>{{ issue.action === null ? issue.detail : `${issue.detail} → ${issue.action}` }}</span>
          </span>
        </button>
      </div>
      <p class="review-dialog-note">修好后会把勾上的问题一起处理，并再查一遍确认。</p>
    </div>
    <div class="review-dialog-foot">
      <t-button variant="outline" :disabled="busy" @click="emit('close')">先不修</t-button>
      <t-button theme="primary" :disabled="busy || totalChosen === 0" @click="emit('confirm')">
        开始修好 {{ totalChosen }} 处
      </t-button>
    </div>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import type { ReviewItemView, ReviewKind, ReviewState } from '../../../../src-dashou/contracts/review'

const props = defineProps<{ open: boolean; state: ReviewState; busy: boolean }>()
const emit = defineEmits<{
  (event: 'close'): void
  (event: 'confirm'): void
  (event: 'toggle', id: string, kind: ReviewKind): void
}>()

const groups = computed(() =>
  props.state.items
    .map((item) => ({
      item,
      issues: item.issues.filter((issue) => issue.level === 'fix')
    }))
    .filter((group) => group.issues.length > 0)
)
const totalChosen = computed(() =>
  props.state.items.reduce((sum, item) => sum + item.chosenKinds.length, 0)
)
const placeText = computed(() =>
  props.state.outputName === '' ? '默认存到桌面' : `存进「${props.state.outputName}」`
)

function isOn(item: ReviewItemView, kind: ReviewKind): boolean {
  return !item.off.includes(kind)
}
</script>
