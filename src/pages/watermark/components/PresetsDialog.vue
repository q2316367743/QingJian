<template>
  <t-dialog
    :visible="visible"
    header="样式预设"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="wm-presets">
      <p class="wm-dialog-sub">只存样式，水印文字和图片不跟着存。</p>
      <div class="wm-preset-list" aria-label="已存的预设">
        <p v-if="presets.length === 0" class="wm-preset-empty">
          还没有预设，先调好样式再存一套。
        </p>
        <div v-for="item in presets" :key="item.name" class="wm-preset-row">
          <button
            type="button"
            class="wm-preset-main"
            :class="{ current: isCurrent(item.name) }"
            :disabled="disabled"
            :aria-label="`用上预设 ${item.name}`"
            @click="apply(item.name)"
          >
            <AppIcon :name="isCurrent(item.name) ? 'check' : 'layers'" />
            <span class="wm-preset-name" :title="item.name">{{ item.name }}</span>
          </button>
          <button
            type="button"
            class="wm-icon-btn"
            :disabled="disabled"
            :aria-label="`删掉预设 ${item.name}`"
            title="删掉这套预设"
            @click="remove(item.name)"
          >
            <AppIcon name="delete" />
          </button>
        </div>
      </div>
      <div class="wm-preset-save">
        <span class="wm-label">存成预设</span>
        <div class="wm-preset-input-row">
          <t-input
            v-model="nameText"
            :maxlength="K_WATERMARK_PRESET_NAME_LIMIT"
            placeholder="起个名字，比如“右下角白字”"
            :disabled="disabled"
            @enter="save"
          />
          <t-button size="small" theme="primary" :disabled="!canSave" @click="save">
            存下来
          </t-button>
        </div>
        <p v-if="hintText !== ''" class="wm-note">{{ hintText }}</p>
      </div>
    </div>
    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">关闭</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useWatermarkStore } from '../../../stores/watermark'
import AppIcon from '../../../components/common/AppIcon.vue'
import { safeMessage, stylesEqual } from '../lib'
import {
  K_WATERMARK_PRESET_LIMIT,
  K_WATERMARK_PRESET_NAME_LIMIT,
  watermarkPresetName
} from '../../../../src-dashou/contracts/watermark'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()

const store = useWatermarkStore()
const nameText = ref('')
const presets = computed(() => store.state.presets)
const disabled = computed(() => store.state.running)
const cleanName = computed(() => watermarkPresetName(nameText.value))
const existing = computed(() => presets.value.some((item) => item.name === cleanName.value))
const full = computed(() => presets.value.length >= K_WATERMARK_PRESET_LIMIT)
const canSave = computed(
  () => !disabled.value && cleanName.value !== '' && (!full.value || existing.value)
)
const hintText = computed(() => {
  if (cleanName.value === '') return ''
  if (existing.value) return '已经有一套叫这个名字的，会换成现在的样式'
  if (full.value) return `预设最多存 ${K_WATERMARK_PRESET_LIMIT} 套，先删掉不用的`
  return ''
})

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) nameText.value = ''
  }
)

function isCurrent(name: string): boolean {
  const preset = presets.value.find((item) => item.name === name)
  return preset !== undefined && stylesEqual(preset.style, store.state.style)
}

async function apply(name: string): Promise<void> {
  if (disabled.value) return
  try {
    await store.applyPreset(name)
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function remove(name: string): Promise<void> {
  if (disabled.value) return
  try {
    await store.deletePreset(name)
    MessagePlugin.info(`已删掉预设“${name}”`)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function save(): Promise<void> {
  if (!canSave.value) return
  const name = cleanName.value
  const replacing = existing.value
  try {
    await store.savePreset(name)
    nameText.value = ''
    MessagePlugin.success(replacing ? `已换成预设“${name}”` : `已存成预设“${name}”`)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
