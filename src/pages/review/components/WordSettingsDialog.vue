<template>
  <t-dialog
    :visible="open"
    header="口播敏感词"
    width="420px"
    :footer="false"
    :close-on-overlay-click="!busy"
    @close="emit('close')"
  >
    <div class="review-dialog-body">
      <div class="review-dialog-switch">
        <div class="review-dialog-switch-text">
          <strong>检查口播里的敏感说法</strong>
          <span>关掉后不再检查；开着时会先听口播，再用词表找出不合适的话。</span>
        </div>
        <t-switch v-model="enabled" :disabled="busy" />
      </div>
      <div class="review-dialog-words-head">
        <strong>以后不再报的词</strong>
        <span>点「不算」或在这里加进来的词，之后都不再提醒。</span>
      </div>
      <div class="review-dialog-add">
        <t-input v-model="draft" placeholder="输入不再报的词" :disabled="busy" @enter="addWord" />
        <t-button variant="outline" :disabled="busy || draft.trim() === ''" @click="addWord">
          添加
        </t-button>
      </div>
      <p v-if="words.length === 0" class="review-dialog-empty">还没有忽略的词。</p>
      <div v-else class="review-dialog-word-list">
        <span v-for="(word, index) in words" :key="word" class="review-word-tag">
          <span>{{ word }}</span>
          <button
            type="button"
            class="review-word-remove"
            :title="`移除「${word}」`"
            :disabled="busy"
            @click="removeWord(index)"
          >
            <AppIcon name="close" />
          </button>
        </span>
      </div>
    </div>
    <div class="review-dialog-foot">
      <t-button variant="outline" :disabled="busy" @click="emit('close')">取消</t-button>
      <t-button theme="primary" :disabled="busy" @click="emit('save', enabled, words)">保存</t-button>
    </div>
  </t-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'

const props = defineProps<{
  open: boolean
  wordsOn: boolean
  ignored: string[]
  busy: boolean
}>()
const emit = defineEmits<{
  (event: 'close'): void
  (event: 'save', enabled: boolean, ignored: string[]): void
}>()

const enabled = ref(true)
const words = ref<string[]>([])
const draft = ref('')

watch(
  () => props.open,
  (open) => {
    if (!open) return
    enabled.value = props.wordsOn
    words.value = [...props.ignored]
    draft.value = ''
  }
)

function addWord(): void {
  const word = draft.value.trim()
  if (word === '' || words.value.includes(word)) {
    draft.value = ''
    return
  }
  words.value = [...words.value, word]
  draft.value = ''
}

function removeWord(index: number): void {
  words.value = words.value.filter((_, at) => at !== index)
}
</script>
