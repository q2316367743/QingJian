<template>
  <header class="window-header drag-region">
    <div class="header-left no-drag">
      <t-button
        v-if="back"
        class="back-btn"
        size="small"
        variant="text"
        shape="circle"
        title="返回"
        @click="$emit('back')"
      >
        <template #icon><t-icon name="arrow-left" /></template>
      </t-button>
      <slot name="left">
        <template v-if="back">
          <span v-if="title" class="page-title">{{ title }}</span>
        </template>
        <template v-else>
          <div v-if="!title" class="brand" aria-label="轻剪">
            <span class="brand-word">轻</span>
            <span class="brand-line" aria-hidden="true" />
            <span class="brand-word">剪</span>
          </div>
          <span v-if="title" class="page-title">{{ title }}</span>
        </template>
      </slot>
    </div>

    <div class="header-center">
      <slot name="center">
        <div
          v-if="showProgress"
          class="progress-track"
          :class="{ busy: shining }"
          role="progressbar"
          aria-label="总进度"
          :aria-valuenow="percent"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <span class="progress-fill" :style="{ width: `${percent}%` }" />
          <span class="progress-text">{{ percent }}%</span>
          <span class="progress-text progress-text-on" :style="{ clipPath: `inset(0 ${100 - percent}% 0 0)` }">
            {{ percent }}%
          </span>
        </div>
      </slot>
    </div>

    <div class="header-right no-drag">
      <t-button
        size="small"
        variant="text"
        shape="circle"
        :title="pinned ? '取消置顶' : '窗口置顶'"
        :theme="pinned ? 'primary' : 'default'"
        :aria-pressed="pinned"
        @click="togglePinned"
      >
        <template #icon><t-icon :name="pinned ? 'pin-filled' : 'pin'" /></template>
      </t-button>
      <slot name="right" />
    </div>
  </header>
</template>

<script lang="ts">
import { ref } from 'vue'
import { hasInternals } from '@dashou/api'
import { getCurrentWindow } from '@dashou/api/window'

/** 置顶属于窗口而非单个页面，状态放模块级，路由切换重建标题栏时不会丢 */
const pinned = ref(false)

async function syncPinned(): Promise<void> {
  if (!hasInternals()) return
  try {
    pinned.value = await getCurrentWindow().isAlwaysOnTop()
  } catch {
    // 读不到时保持当前状态
  }
}

function togglePinned(): void {
  const next = !pinned.value
  pinned.value = next
  if (!hasInternals()) return
  void getCurrentWindow()
    .setAlwaysOnTop(next)
    .catch(() => {
      pinned.value = !next
    })
}
</script>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { percentOf } from '../../lib/format'

onMounted(() => {
  void syncPinned()
})

const props = withDefaults(
  defineProps<{
    title?: string
    back?: boolean
    showProgress?: boolean
    progress?: number
    busy?: boolean
  }>(),
  { title: '', back: false, showProgress: false, progress: 0, busy: false }
)

defineEmits<{ (event: 'back'): void }>()

const percent = computed(() => percentOf(props.progress))

/** 流光只在处理中且进度在 (0, 100) 时显示，到 100% 停止（对齐 feijian） */
const shining = computed(() => props.busy && percent.value > 0 && percent.value < 100)
</script>

<style scoped>
.window-header {
  height: var(--fj-header-h);
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 12px 0 78px;
  background: var(--fj-window);
  position: relative;
  z-index: 5;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 0 1 auto;
  position: relative;
  z-index: 1;
}

.brand {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  flex: none;
  user-select: none;
}

.brand-word {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 1px;
  color: var(--fj-accent);
}

.brand-line {
  width: 2px;
  height: 13px;
  border-radius: 1px;
  background: var(--fj-accent);
  transform: rotate(10deg);
}

.page-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 绝对居中于整个窗口，不随左右内容宽度偏移 */
.header-center {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 220px;
  max-width: calc(100% - 300px);
  display: flex;
  justify-content: center;
  pointer-events: none;
  -webkit-app-region: drag;
}

.progress-track {
  position: relative;
  width: 100%;
  max-width: 220px;
  height: 22px;
  border-radius: var(--fj-radius-sm);
  background: var(--fj-button);
  overflow: hidden;
  -webkit-app-region: drag;
}

.progress-fill {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: var(--fj-radius-sm);
  background: var(--fj-accent-solid);
  transition: width 200ms var(--fj-ease-out);
}

.progress-fill::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(105deg, transparent 20%, var(--fj-shine) 50%, transparent 80%);
  transform: translateX(-100%);
  opacity: 0;
}

.progress-track.busy .progress-fill::after {
  opacity: 1;
  animation: progress-shine 1.7s linear infinite;
}

@keyframes progress-shine {
  to {
    transform: translateX(100%);
  }
}

.progress-text {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  color: var(--fj-text);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.progress-text-on {
  color: var(--fj-on-accent);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
  position: relative;
  z-index: 1;
}

.back-btn {
  margin-left: -4px;
  flex: none;
}

@media (prefers-reduced-motion: reduce) {
  .progress-fill {
    transition: none;
  }

  .progress-track.busy .progress-fill::after {
    animation: none;
    opacity: 0;
  }
}
</style>
