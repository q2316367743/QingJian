<template>
  <section class="fj-card sub-result" aria-label="字幕结果">
    <div class="sub-result-head">
      <span class="sub-result-icon"><AppIcon name="check" /></span>
      <div class="sub-result-title">
        <strong>{{ titleText }}</strong>
        <span class="sub-result-folder" :title="result.folderName">{{ result.folderName }}</span>
      </div>
      <t-button size="small" theme="primary" @click="$emit('copy')">复制文案</t-button>
    </div>

    <div class="sub-result-files" aria-label="生成的文件">
      <div class="sub-result-row">
        <AppIcon name="subtitle" />
        <span class="sub-result-name" :title="result.srtName">{{ result.srtName }}</span>
        <span class="sub-result-tag">字幕</span>
        <t-button size="small" variant="text" @click="$emit('reveal', result.srtPath)">
          在访达显示
        </t-button>
      </div>
      <div class="sub-result-row">
        <AppIcon name="file-text" />
        <span class="sub-result-name" :title="result.txtName">{{ result.txtName }}</span>
        <span class="sub-result-tag">文案</span>
        <t-button size="small" variant="text" @click="$emit('reveal', result.txtPath)">
          在访达显示
        </t-button>
      </div>
      <div v-if="result.fixesName !== ''" class="sub-result-row">
        <AppIcon name="edit" />
        <span class="sub-result-name" :title="result.fixesName">{{ result.fixesName }}</span>
        <span class="sub-result-tag">校对记录</span>
        <t-button size="small" variant="text" @click="$emit('reveal', result.fixesPath)">
          在访达显示
        </t-button>
      </div>
    </div>

    <div v-if="hasNotes" class="sub-result-notes">
      <p v-if="result.scriptMismatch" class="sub-note">
        <AppIcon name="info-circle" />
        <span>口播稿和视频里说的对不上，字幕按识别结果导出了。</span>
      </p>
      <p v-if="result.aiError !== ''" class="sub-note">
        <AppIcon name="info-circle" />
        <span>{{ result.aiError }}</span>
      </p>
      <p v-if="result.aiFixes.length > 0" class="sub-note sub-note-row">
        <span>智能校对改了 {{ result.aiFixes.length }} 处错字。</span>
        <t-button size="small" variant="text" @click="$emit('open-proofread')">查看智能校对改动</t-button>
      </p>
      <p v-if="ruleFixes > 0" class="sub-note">
        <AppIcon name="info-circle" />
        <span>按常用词和口播稿改了 {{ ruleFixes }} 处。</span>
      </p>
    </div>

    <div class="sub-result-foot">
      <t-button size="small" variant="outline" @click="$emit('reveal', result.folder)">
        <template #icon><t-icon name="folder-open" /></template>
        打开文件夹
      </t-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'
import type { SubtitleResult } from '../../../../src-dashou/contracts/subtitle'

const props = defineProps<{ result: SubtitleResult }>()
defineEmits<{
  copy: []
  reveal: [path: string]
  'open-proofread': []
}>()

const titleText = computed(() =>
  props.result.totalFixes > 0
    ? `处理完成，改了 ${props.result.totalFixes} 处错字`
    : '处理完成'
)
const ruleFixes = computed(() => props.result.wordFixes + props.result.scriptFixes)
const hasNotes = computed(
  () =>
    props.result.scriptMismatch ||
    props.result.aiError !== '' ||
    props.result.aiFixes.length > 0 ||
    ruleFixes.value > 0
)
</script>
