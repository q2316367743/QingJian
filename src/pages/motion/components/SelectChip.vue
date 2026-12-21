<template>
  <div ref="rootEl" class="motion-select" :class="[`placement-${menuPlacement}`, `align-${menuAlign}`]">
    <button
      type="button"
      class="motion-select-trigger"
      :disabled="disabled"
      :title="title ?? text"
      :aria-expanded="open"
      aria-haspopup="menu"
      @click="toggle"
    >
      <AppIcon v-if="icon !== undefined && icon !== ''" :name="icon" />
      <span class="motion-select-text">{{ text }}</span>
      <AppIcon name="chevron-down" class="motion-select-caret" />
    </button>
    <div v-if="open" class="motion-select-menu" role="menu" @click.stop>
      <button
        v-for="item in items"
        :key="item.value"
        type="button"
        role="menuitemradio"
        :aria-checked="item.value === active"
        :class="['motion-select-item', { active: item.value === active }]"
        @click="choose(item.value)"
      >
        <span class="motion-select-check" aria-hidden="true">
          <AppIcon v-if="item.value === active" name="check" />
        </span>
        <AppIcon v-if="item.icon !== undefined && item.icon !== ''" :name="item.icon" class="motion-select-item-icon" />
        <span class="motion-select-item-label">{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from '../../../components/common/AppIcon.vue'

interface SelectChipItem {
  value: string
  label: string
  icon?: string
}

const props = withDefaults(
  defineProps<{
    text: string
    icon?: string
    title?: string
    items: readonly SelectChipItem[]
    active: string
    disabled?: boolean
    menuPlacement?: 'below' | 'above'
    menuAlign?: 'left' | 'right'
  }>(),
  {
    icon: '',
    title: '',
    disabled: false,
    menuPlacement: 'below',
    menuAlign: 'left'
  }
)

const emit = defineEmits<{
  (event: 'select', value: string): void
}>()

const rootEl = ref<HTMLElement | null>(null)
const open = ref(false)

function toggle(): void {
  if (props.disabled) return
  open.value = !open.value
}

function close(): void {
  open.value = false
}

function choose(value: string): void {
  open.value = false
  emit('select', value)
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!open.value) return
  const root = rootEl.value
  const target = event.target
  if (root !== null && target instanceof Node && root.contains(target)) return
  close()
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeyDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeyDown)
})
</script>
