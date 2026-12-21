<template>
  <div class="frm-picker">
    <div class="frm-brands" role="group" aria-label="品牌">
      <button
        v-for="brand in brands"
        :key="brand"
        type="button"
        :class="['frm-brand-btn', { active: brand === current.spec.brand }]"
        :aria-pressed="brand === current.spec.brand"
        :disabled="disabled"
        @click="chooseBrand(brand)"
      >
        {{ brand }}
      </button>
    </div>
    <div class="frm-models" role="group" aria-label="机型">
      <button
        v-for="spec in brandSpecs"
        :key="spec.id"
        type="button"
        :class="['frm-model-btn', { active: spec.id === current.spec.id }]"
        :aria-pressed="spec.id === current.spec.id"
        :disabled="disabled"
        @click="chooseSpec(spec.id)"
      >
        {{ spec.label }}
      </button>
    </div>
    <div class="frm-finish-row">
      <div class="frm-finishes" role="group" aria-label="配色">
        <button
          v-for="finish in current.spec.finishes"
          :key="finish.name"
          type="button"
          :class="['frm-finish-btn', { active: finish.name === current.finish.name }]"
          :aria-pressed="finish.name === current.finish.name"
          :aria-label="`配色 ${finish.name}`"
          :title="finish.name"
          :disabled="disabled"
          @click="chooseFinish(finish)"
        >
          <span class="frm-finish-dot" :style="{ background: argbToCss(finish.metal) }" />
        </button>
      </div>
      <span class="frm-finish-current">{{ current.finish.name }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  PhoneModel,
  argbToCss,
  phoneBrands,
  phoneSpecs,
  type PhoneFinish
} from '../lib/phoneSpec'

const props = defineProps<{ modelKey: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelKey': [value: string] }>()

const current = computed(() => PhoneModel.parse(props.modelKey))
const brands = phoneBrands
const brandSpecs = computed(() =>
  phoneSpecs.filter((spec) => spec.brand === current.value.spec.brand)
)

function chooseBrand(brand: string): void {
  if (props.disabled === true || brand === current.value.spec.brand) return
  const first = phoneSpecs.find((spec) => spec.brand === brand)
  if (first) emit('update:modelKey', new PhoneModel(first).key)
}

function chooseSpec(id: string): void {
  if (props.disabled === true || id === current.value.spec.id) return
  const spec = phoneSpecs.find((item) => item.id === id)
  if (spec) emit('update:modelKey', new PhoneModel(spec).key)
}

function chooseFinish(finish: PhoneFinish): void {
  if (props.disabled === true || finish.name === current.value.finish.name) return
  emit('update:modelKey', new PhoneModel(current.value.spec, finish).key)
}
</script>
