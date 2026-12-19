<template>
  <t-dialog
    :visible="visible"
    header="压缩组合图片？"
    placement="center"
    :close-on-overlay-click="true"
    @update:visible="onVisible"
  >
    <p class="frm-dialog-text">
      压缩到 2MB 以内，方便直接发微信、贴文档；不压缩保留原始清晰度。
    </p>
    <template #footer>
      <t-button variant="outline" autofocus @click="decide(false)">不压缩</t-button>
      <t-button theme="primary" @click="decide(true)">压缩</t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
defineProps<{ visible: boolean }>()
const emit = defineEmits<{
  'update:visible': [value: boolean]
  choose: [compress: boolean]
}>()

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

function decide(compress: boolean): void {
  emit('choose', compress)
}
</script>
