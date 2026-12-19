<template>
  <section class="fj-card sub-options" aria-label="识别选项">
    <div class="sub-option-block">
      <div class="sub-option-head">
        <div class="sub-option-title">
          <strong>口播稿</strong>
          <span>有稿就对稿改错字，说的和稿子不一样的地方不动。</span>
        </div>
        <div class="sub-option-actions">
          <t-button size="small" variant="outline" :disabled="disabled" @click="importScript">
            导入稿子
          </t-button>
          <t-button
            v-if="hasScript"
            size="small"
            variant="text"
            :disabled="disabled"
            @click="removeScript"
          >
            移除
          </t-button>
        </div>
      </div>
      <t-textarea
        v-model="scriptText"
        class="sub-textarea"
        :autosize="{ minRows: 2, maxRows: 5 }"
        placeholder="把口播稿粘在这里，或点“导入稿子”选 txt / md / srt（可选）"
        :disabled="disabled"
        aria-label="口播稿"
      />
      <p v-if="scriptName !== ''" class="sub-option-hint">
        <AppIcon name="file-text" />
        <span class="sub-option-file" :title="scriptName">{{ scriptName }}</span>
      </p>
    </div>
    <div class="sub-option-divider" aria-hidden="true" />
    <div class="sub-option-block">
      <div class="sub-option-head">
        <div class="sub-option-title">
          <strong>常用词纠正</strong>
          <span>一行一条，写成“识别错的写法=对的写法”；只写一个词表示常说的词。</span>
        </div>
      </div>
      <t-textarea
        v-model="wordsText"
        class="sub-textarea"
        :autosize="{ minRows: 2, maxRows: 5 }"
        placeholder="比如：店脑板=电脑版；也可以单独写一个常说的词"
        :disabled="disabled"
        aria-label="常用词纠正"
      />
    </div>
    <div class="sub-option-divider" aria-hidden="true" />
    <div class="sub-option-block">
      <div class="sub-option-head">
        <div class="sub-option-title">
          <strong>智能校对</strong>
          <span>识别完再找一遍错字；开启后会把字幕文字和常用词发给你在搭手里配置的 AI 模型，不发送声音和画面。</span>
        </div>
        <t-switch v-model="aiProxy" :disabled="disabled" aria-label="智能校对" />
      </div>
      <p class="sub-option-hint">没配置模型或调用失败时，字幕仍会按识别结果导出。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useSubtitleStore } from '../../../stores/subtitle'
import AppIcon from '../../../components/common/AppIcon.vue'
import { safeMessage } from '../lib'

defineProps<{ disabled: boolean }>()
const store = useSubtitleStore()

const hasScript = computed(() => store.state.script !== null)
const scriptName = computed(() => store.state.script?.name ?? '')
const scriptText = computed({
  get: () => store.state.script?.text ?? '',
  set: (value: string) => store.setScriptText(value)
})
const wordsText = computed({
  get: () => store.state.options.words,
  set: (value: string) => store.setWords(value)
})
const aiProxy = computed({
  get: () => store.state.options.aiProofread,
  set: (value: boolean) => {
    void store.setAiProofread(value).catch((error) => MessagePlugin.error(safeMessage(error)))
  }
})

async function importScript(): Promise<void> {
  try {
    const picked = await store.pickScript()
    if (!picked.canceled) MessagePlugin.success('口播稿已导入。')
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function removeScript(): Promise<void> {
  try {
    await store.clearScript()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
