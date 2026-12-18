<template>
  <section class="fj-card-flat cm-timeline" aria-label="对齐时间线">
    <div class="cm-timeline-head">
      <div class="cm-timeline-summary">
        <strong>对齐时间线</strong>
        <span>共 {{ formatTime(scan.totalSeconds) }} · 对齐 {{ scan.placedCount }} 个文件</span>
      </div>
      <span v-if="scan.unsureCount > 0" class="cm-unsure-tag">有 {{ scan.unsureCount }} 处拿不准</span>
    </div>

    <div class="cm-ticks" aria-hidden="true">
      <span>0:00</span>
      <span>{{ formatTime(scan.totalSeconds) }}</span>
    </div>

    <div class="cm-lanes">
      <div v-for="(lane, laneIndex) in scan.lanes" :key="`${lane.name}-${laneIndex}`" class="cm-lane">
        <div class="cm-lane-name" :title="lane.name">
          <t-icon :name="lane.video ? 'video' : 'audio'" />
          <span>{{ lane.name }}</span>
        </div>
        <div class="cm-lane-track">
          <template v-for="piece in lane.pieces" :key="piece.item">
            <button
              v-if="piece.unsure"
              type="button"
              class="cm-piece unsure"
              :class="{ audio: !piece.video }"
              :style="pieceStyle(piece)"
              :disabled="busy"
              :title="pieceTitle(piece)"
              :aria-label="`${piece.name}，拿不准位置，点一下确认`"
              @click="$emit('select', piece)"
            >
              <span class="cm-piece-name">{{ piece.name }}</span>
              <span class="cm-piece-mark" aria-hidden="true">?</span>
            </button>
            <div
              v-else
              class="cm-piece"
              :class="{ audio: !piece.video }"
              :style="pieceStyle(piece)"
              :title="pieceTitle(piece)"
            >
              <span class="cm-piece-name">{{ piece.name }}</span>
            </div>
          </template>
        </div>
      </div>
      <p v-if="scan.lanes.length === 0" class="cm-lanes-empty">
        还没有对上的文件，看看上面的提示再换一批试试。
      </p>
    </div>

    <p class="cm-timeline-hint">黄色边框的片段拿不准位置，点一下可以试听或改选。</p>
  </section>
</template>

<script setup lang="ts">
import type { CameraPieceView, CameraScanView } from '../../../../src-dashou/contracts/camera'
import { formatTime } from '../lib'

const props = defineProps<{
  scan: CameraScanView
  busy: boolean
}>()

defineEmits<{
  (event: 'select', piece: CameraPieceView): void
}>()

function pieceStyle(piece: CameraPieceView): Record<string, string> {
  const total = Math.max(props.scan.totalSeconds, 0.001)
  const rawLeft = (piece.start / total) * 100
  const left = Math.min(100, Math.max(0, rawLeft))
  const rawWidth = ((piece.end - piece.start) / total) * 100
  const width = Math.min(100 - left, Math.max(1.5, rawWidth))
  return { left: `${left}%`, width: `${Math.max(width, 1.5)}%` }
}

function pieceTitle(piece: CameraPieceView): string {
  const base = `${piece.name} · 时间线 ${formatTime(piece.start)} 开始`
  return piece.unsure ? `${base} · 点一下确认位置` : base
}
</script>
