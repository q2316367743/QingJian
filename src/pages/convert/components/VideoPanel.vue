<template>
  <section class="cv-panel">
    <div class="cv-segment" role="tablist" aria-label="视频处理方式">
      <button
        type="button"
        role="tab"
        :aria-selected="conv.videoTask === 'resize'"
        :class="{ active: conv.videoTask === 'resize' }"
        @click="conv.videoTask = 'resize'"
      >
        改尺寸
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="conv.videoTask === 'format'"
        :class="{ active: conv.videoTask === 'format' }"
        @click="conv.videoTask = 'format'"
      >
        转格式
      </button>
    </div>

    <template v-if="conv.videoTask === 'resize'">
      <div class="cv-head">
        <h3>目标尺寸</h3>
        <span>画面完整保留，不够的地方补黑边</span>
      </div>
      <div class="cv-grid cols-3" role="radiogroup" aria-label="目标尺寸">
        <button
          v-for="size in VIDEO_SIZES"
          :key="size.ratio"
          type="button"
          role="radio"
          :aria-checked="conv.videoRatio === size.ratio"
          :class="['cv-card', { active: conv.videoRatio === size.ratio }]"
          :title="`${size.ratio} · ${size.desc} · ${size.usage}`"
          @click="conv.videoRatio = size.ratio"
        >
          <span class="cv-card-head">
            <span class="cv-name">{{ size.ratio }}</span>
            <span class="cv-check"><t-icon v-if="conv.videoRatio === size.ratio" name="check" /></span>
          </span>
          <span class="cv-desc">{{ size.desc }}</span>
          <span class="cv-usage">{{ size.usage }}</span>
        </button>
      </div>
      <p class="cv-hint">横屏、竖屏、方形都能改；结果文件名后面会带目标比例。</p>
    </template>

    <template v-else>
      <div class="cv-head">
        <h3>目标格式</h3>
        <span>常用格式都在这里</span>
      </div>
      <div class="cv-grid cols-3" role="radiogroup" aria-label="目标格式">
        <button
          v-for="item in formats"
          :key="item.ext"
          type="button"
          role="radio"
          :aria-checked="conv.videoFormat === item.ext"
          :class="['cv-card', { active: conv.videoFormat === item.ext }]"
          :title="`${item.name} · ${item.desc} · ${item.usage}`"
          @click="conv.videoFormat = item.ext"
        >
          <span class="cv-card-head">
            <span class="cv-name">{{ item.name }}</span>
            <span class="cv-check"><t-icon v-if="conv.videoFormat === item.ext" name="check" /></span>
          </span>
          <span class="cv-desc">{{ item.desc }}</span>
          <span class="cv-usage">{{ item.usage }}</span>
        </button>
      </div>
      <template v-if="supportsCodec && codecs.length > 0">
        <div class="cv-head">
          <h3>视频编码</h3>
          <span>决定兼容性与文件大小</span>
        </div>
        <div class="cv-grid cols-2" role="radiogroup" aria-label="视频编码">
          <button
            v-for="item in codecs"
            :key="item.codec"
            type="button"
            role="radio"
            :aria-checked="conv.videoCodec === item.codec"
            :class="['cv-card', { active: conv.videoCodec === item.codec }]"
            :title="`${item.label} · ${item.desc} · ${item.usage}`"
            @click="conv.videoCodec = item.codec"
          >
            <span class="cv-card-head">
              <span class="cv-name">{{ item.label }}</span>
              <span class="cv-check"><t-icon v-if="conv.videoCodec === item.codec" name="check" /></span>
            </span>
            <span class="cv-desc">{{ item.desc }}</span>
            <span class="cv-usage">{{ item.usage }}</span>
          </button>
        </div>
      </template>
      <p class="cv-hint">{{ formatHint }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import {
  VIDEO_CODEC_OPTIONS,
  VIDEO_FORMAT_OPTIONS,
  VIDEO_SIZES,
  capabilitiesAllow,
  videoFormatSupportsCodec
} from '../../../../src-dashou/contracts/convert'
import { useAppStore } from '../../../stores/app'
import { useConvertStore } from '../../../stores/convert'

const app = useAppStore()
const conv = useConvertStore()

const formats = computed(() =>
  VIDEO_FORMAT_OPTIONS.filter((item) => capabilitiesAllow(app.convertCapabilities, item.needs))
)

const supportsCodec = computed(() => videoFormatSupportsCodec(conv.videoFormat))

const codecs = computed(() =>
  VIDEO_CODEC_OPTIONS.filter((item) => capabilitiesAllow(app.convertCapabilities, item.needs))
)

const formatHint = computed(() => {
  if (conv.videoFormat === '.gif') return '动图会自动压到 10MB 以内；还是太大时只保留前面一段。'
  if (supportsCodec.value) {
    const codec = codecs.value.find((item) => item.codec === conv.videoCodec)
    if (codec !== undefined) {
      return `将转成 ${conv.videoFormat.slice(1).toUpperCase()}（${codec.label}）；转换后名字和原文件对应，多个文件会放进新建文件夹。`
    }
  }
  return '转换后名字和原文件对应，多个文件会放进新建文件夹。'
})

watchEffect(() => {
  const list = formats.value
  if (list.length === 0) return
  if (list.some((item) => item.ext === conv.videoFormat)) return
  const first = list[0]
  if (first !== undefined) conv.videoFormat = first.ext
})

watchEffect(() => {
  if (!supportsCodec.value) return
  const list = codecs.value
  if (list.length === 0) return
  if (list.some((item) => item.codec === conv.videoCodec)) return
  const first = list[0]
  if (first !== undefined) conv.videoCodec = first.codec
})
</script>
