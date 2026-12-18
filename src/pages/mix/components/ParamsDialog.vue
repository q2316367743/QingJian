<template>
  <t-dialog
    :visible="visible"
    header="合成参数"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="mx-form">
      <div class="mx-option">
        <div class="mx-option-text">
          <strong>混剪方式</strong>
          <span>{{ modeHint }}</span>
        </div>
        <div class="mx-seg" role="group" aria-label="混剪方式">
          <button
            v-for="item in MIX_MODES"
            :key="item.id"
            type="button"
            class="mx-seg-item"
            :class="{ active: draft.mode === item.id }"
            :aria-pressed="draft.mode === item.id"
            @click="draft.mode = item.id"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <template v-if="draft.mode === 'smart'">
        <div class="mx-option">
          <div class="mx-option-text">
            <strong>节奏</strong>
            <span>{{ paceHint }}</span>
          </div>
          <div class="mx-seg" role="group" aria-label="节奏">
            <button
              v-for="item in MIX_PACES"
              :key="item.id"
              type="button"
              class="mx-seg-item"
              :class="{ active: draft.pace === item.id }"
              :aria-pressed="draft.pace === item.id"
              @click="draft.pace = item.id"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <div class="mx-option">
          <div class="mx-option-text">
            <strong>跳过废片段</strong>
            <span>{{ draft.skipWaste ? '黑场和定格不动的画面不用' : '黑场和定格画面也会用上' }}</span>
          </div>
          <t-switch v-model="draft.skipWaste" />
        </div>
      </template>
      <template v-else>
        <div class="mx-option">
          <div class="mx-option-text">
            <strong>合成顺序</strong>
            <span>{{ orderHint }}</span>
          </div>
          <div class="mx-seg" role="group" aria-label="合成顺序">
            <button
              v-for="item in MIX_ORDERS"
              :key="item.id"
              type="button"
              class="mx-seg-item"
              :class="{ active: draft.order === item.id }"
              :aria-pressed="draft.order === item.id"
              @click="draft.order = item.id"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <p class="mx-form-note">不看镜头，素材里的每一秒都会用上。</p>
      </template>

      <div class="mx-option">
        <div class="mx-option-text">
          <strong>画面填充</strong>
          <span>{{ fillHint }}</span>
        </div>
        <div class="mx-seg" role="group" aria-label="画面填充">
          <button
            v-for="item in MIX_FILLS"
            :key="item.id"
            type="button"
            class="mx-seg-item"
            :class="{ active: draft.fill === item.id }"
            :aria-pressed="draft.fill === item.id"
            @click="draft.fill = item.id"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <div class="mx-option">
        <div class="mx-option-text">
          <strong>静音导出</strong>
          <span>{{ draft.mute ? '去掉素材原声，方便后期配音' : '保留素材原声' }}</span>
        </div>
        <t-switch v-model="draft.mute" />
      </div>
    </div>

    <template #footer>
      <t-button variant="outline" :disabled="mix.running" @click="onVisible(false)">取消</t-button>
      <t-button theme="primary" :disabled="mix.running" @click="confirm">确定</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import {
  MIX_DEFAULT_OPTIONS,
  MIX_FILLS,
  MIX_MODES,
  MIX_ORDERS,
  MIX_PACES,
  mixModeOption,
  mixPaceOption,
  type MixOptions
} from '../../../../src-dashou/contracts/mix'
import { useMixStore } from '../../../stores/mix'
import { safeMessage } from '../lib'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const mix = useMixStore()

const draft = ref<MixOptions>({ ...MIX_DEFAULT_OPTIONS })

watch(
  () => props.visible,
  (value) => {
    if (value) draft.value = { ...mix.options }
  }
)

const modeHint = computed(() => mixModeOption(draft.value.mode).hint)
const paceHint = computed(() => mixPaceOption(draft.value.pace).hint)
const orderHint = computed(() => {
  const item = MIX_ORDERS.find((option) => option.id === draft.value.order)
  return item === undefined ? '' : item.hint
})
const fillHint = computed(() => {
  const item = MIX_FILLS.find((option) => option.id === draft.value.fill)
  return item === undefined ? '' : item.hint
})

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function confirm(): Promise<void> {
  try {
    await mix.updateOptions({ ...draft.value })
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
  onVisible(false)
}
</script>
