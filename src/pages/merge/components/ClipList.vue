<template>
  <section v-if="clips.length === 0" class="fj-drop mg-empty">
    <span class="mg-empty-icon"><t-icon name="layers" /></span>
    <strong>把视频拖进来</strong>
    <p>选多个视频，按顺序首尾相接拼成一个视频，原视频不会改动。</p>
    <t-button theme="primary" :disabled="busy" @click="choose">
      {{ adding ? '正在添加…' : '选择视频' }}
    </t-button>
    <p v-if="adding" class="mg-empty-progress">{{ addText }}</p>
    <p v-else-if="addNotice !== ''" class="mg-empty-notice">{{ addNotice }}</p>
  </section>

  <section v-else class="fj-card mg-list-card" aria-label="待合并视频">
    <div class="mg-list-head">
      <div class="mg-list-title">
        <strong>待合并视频</strong>
        <span>{{ summary }}</span>
      </div>
      <div class="mg-list-actions">
        <t-button size="small" variant="outline" :disabled="busy" @click="choose">
          添加视频
        </t-button>
        <t-button size="small" variant="text" :disabled="busy" @click="clearAll">清空</t-button>
      </div>
    </div>

    <p v-if="adding" class="mg-notice">{{ addText }}</p>
    <p v-else-if="addNotice !== ''" class="mg-notice">{{ addNotice }}</p>

    <p class="mg-list-hint">按住左侧图标拖动调整顺序，从上到下依次拼接。</p>

    <ul ref="listEl" class="mg-clips">
      <li v-for="(clip, index) in clips" :key="clip.path" class="mg-clip">
        <span class="mg-clip-handle" title="拖动调整顺序"><t-icon name="more" /></span>
        <span class="mg-clip-index">{{ index + 1 }}</span>
        <div class="mg-clip-meta">
          <strong :title="clip.name">{{ clip.name }}</strong>
          <span>{{ formatDuration(clip.duration) }}</span>
        </div>
        <t-button
          size="small"
          variant="text"
          shape="circle"
          title="移除"
          :disabled="busy"
          @click="removeClip(clip.path)"
        >
          <template #icon><t-icon name="close" /></template>
        </t-button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Sortable from 'sortablejs'
import { MessagePlugin } from 'tdesign-vue-next'
import { useMergeStore } from '../../../stores/merge'
import { formatDuration, safeMessage } from '../lib'

const store = useMergeStore()

const clips = computed(() => store.clips)
const busy = computed(() => store.busy)
const adding = computed(() => store.adding)
const addNotice = computed(() => store.addNotice)

const summary = computed(
  () => `共 ${clips.value.length} 个 · 总时长 ${formatDuration(store.totalSeconds)}`
)

const addText = computed(() => {
  if (!adding.value) return ''
  return store.addTotal > 0
    ? `正在读取视频信息 ${store.addDone}/${store.addTotal}`
    : '正在读取视频信息…'
})

const listEl = ref<HTMLElement | null>(null)
let sortable: Sortable | null = null

async function handleEnd(event: Sortable.SortableEvent): Promise<void> {
  const { from, item, oldIndex, newIndex } = event
  if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return
  // Sortable 已挪动 DOM，先还原到原位，再交给数据驱动重排
  from.removeChild(item)
  from.insertBefore(item, Array.from(from.children)[oldIndex] ?? null)
  const paths = clips.value.map((clip) => clip.path)
  const [moved] = paths.splice(oldIndex, 1)
  if (moved === undefined) return
  paths.splice(newIndex, 0, moved)
  try {
    await store.reorder(paths)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

function createSortable(el: HTMLElement): Sortable {
  return Sortable.create(el, {
    handle: '.mg-clip-handle',
    draggable: '.mg-clip',
    animation: 150,
    ghostClass: 'mg-clip-ghost',
    chosenClass: 'mg-clip-chosen',
    disabled: busy.value,
    onEnd: (event) => {
      void handleEnd(event)
    }
  })
}

watch(
  listEl,
  (el) => {
    sortable?.destroy()
    sortable = null
    if (el !== null) sortable = createSortable(el)
  },
  { flush: 'post' }
)

watch(busy, (value) => {
  sortable?.option('disabled', value)
})

onBeforeUnmount(() => {
  sortable?.destroy()
  sortable = null
})

async function choose(): Promise<void> {
  try {
    await store.pick()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function removeClip(path: string): Promise<void> {
  try {
    await store.remove(path)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function clearAll(): Promise<void> {
  try {
    await store.clear()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>
