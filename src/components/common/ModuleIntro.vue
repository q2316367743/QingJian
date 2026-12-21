<template>
  <p class="module-intro">{{ text }}</p>
</template>

<script setup lang="ts">
import { computed } from 'vue'

type ModuleIntroId =
  | 'organize'
  | 'convert'
  | 'sound'
  | 'filter'
  | 'split'
  | 'quick'
  | 'merge'
  | 'mix'
  | 'camera'
  | 'watermark'
  | 'subtitle'
  | 'frame'
  | 'motion'
  | 'review'

const INTRO: Record<ModuleIntroId, string> = {
  organize: '按类型起名归档并找出重复。',
  convert: '改尺寸、换格式、压图片、处理 PDF。',
  sound: '提取音频、统一音量、降噪、人声分离。',
  filter: '剪掉说话的停顿，也能去口误和补录。',
  split: '按镜头或时长把视频切成多段。',
  quick: '在时间线上把视频切开，删掉不要的段落，剩下的拼成一条。',
  merge: '把多个视频按顺序首尾相接拼成一个。',
  mix: '把素材拼成一批成片。',
  camera: '按声音把同一场的多路画面和录音对齐到同一条时间线。',
  watermark: '给画面加文字或图片标志，可调整大小、位置和显示节奏。',
  subtitle: '把视频或音频里的说话转成带时间的字幕和纯文案，还能按口播稿和常用词改错字。',
  frame: '把图片或视频装进手机外框展示，支持单张、批量与多张图片或多段视频拼贴。',
  motion: '把截图或录屏做成带镜头运动的视频，样式、幅度和外观可调，透明底能叠在别的画面上。',
  review: '在发出去前把声音、开头结尾画面、文件信息和口播敏感说法查一遍，能修的问题一键修好。'
}

const props = defineProps<{ module: ModuleIntroId }>()

const text = computed(() => INTRO[props.module])
</script>

<style scoped>
.module-intro {
  margin: 0;
  padding: 7px 10px;
  border-left: 2px solid var(--fj-accent-border);
  border-radius: 0 var(--fj-radius-sm) var(--fj-radius-sm) 0;
  background: var(--fj-accent-soft);
  color: var(--fj-text-muted);
  font-size: 11px;
  line-height: 1.55;
}
</style>
