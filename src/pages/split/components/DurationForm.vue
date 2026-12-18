<template>
  <t-dialog
    :visible="visible"
    header="按时长分割"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="sp-form">
      <p class="sp-form-lead">在设定的时长区间内随机切分</p>

      <label class="sp-form-label" for="sp-duration-min">分割时长区间（秒）</label>
      <div class="sp-range">
        <t-input
          id="sp-duration-min"
          v-model="minText"
          placeholder="最短"
          size="small"
          inputmode="numeric"
          autocomplete="off"
        />
        <span class="sp-range-dash">—</span>
        <t-input
          v-model="maxText"
          placeholder="最长"
          size="small"
          inputmode="numeric"
          autocomplete="off"
        />
      </div>

      <div class="sp-option">
        <div class="sp-option-text">
          <strong>随机变速</strong>
          <span>{{ randomSpeed ? SPEED_HINT : '关闭时按原速度生成' }}</span>
        </div>
        <t-switch v-model="randomSpeed" />
      </div>

      <p v-if="error !== ''" class="sp-form-error">{{ error }}</p>
      <p class="sp-form-note">原视频不会改动，片段会另存到新建文件夹。</p>
    </div>

    <template #footer>
      <t-button variant="outline" :disabled="split.busy" @click="onVisible(false)">取消</t-button>
      <t-button theme="primary" :loading="split.busy" @click="submit">开始分割</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { splitDurationInputError } from '../../../../src-dashou/contracts/split'
import { useSplitStore } from '../../../stores/split'
import { SPEED_HINT, safeMessage } from '../lib'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const split = useSplitStore()

const minText = ref('')
const maxText = ref('')
const randomSpeed = ref(false)
const error = ref('')

watch(
  () => props.visible,
  (value) => {
    if (!value) return
    minText.value = ''
    maxText.value = ''
    randomSpeed.value = false
    error.value = ''
  }
)

watch([minText, maxText], () => {
  if (error.value !== '') error.value = ''
})

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function submit(): Promise<void> {
  const message = splitDurationInputError(minText.value, maxText.value)
  if (message !== null) {
    error.value = message
    return
  }
  error.value = ''
  try {
    await split.run({
      mode: 'duration',
      minSeconds: Number(minText.value.trim()),
      maxSeconds: Number(maxText.value.trim()),
      randomSpeed: randomSpeed.value
    })
    onVisible(false)
  } catch (err) {
    MessagePlugin.error(safeMessage(err))
  }
}
</script>
