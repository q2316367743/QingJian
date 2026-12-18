<template>
  <t-dialog
    :visible="visible"
    header="预估与执行"
    placement="center"
    :close-on-overlay-click="false"
    @update:visible="onVisible"
  >
    <div class="fl-run">
      <div class="fl-run-headline">
        <strong>{{ patchOnly ? '只换补录，不剪停顿' : `按「${modeLabel}」过滤` }}</strong>
        <span>{{ headText }}</span>
      </div>

      <div v-if="summary.before > 0" class="fl-run-stats">
        <div class="fl-run-stat">
          <span>原来</span>
          <strong>{{ formatDuration(summary.before) }}</strong>
        </div>
        <t-icon name="arrow-right" class="fl-run-arrow" />
        <div class="fl-run-stat highlight">
          <span>{{ patchOnly ? '补录后' : '预计' }}</span>
          <strong>{{ patchOnly ? '看补录范围' : formatDuration(summary.after) }}</strong>
        </div>
      </div>

      <p class="fl-run-note">{{ summary.note }}</p>
      <p v-if="!patchOnly && filter.dropRetakes && retakeCount > 0" class="fl-run-note">
        还会去掉找到的 {{ retakeCount }} 处口误，实际时长可能再短一些。
      </p>

      <div v-if="patchFiles > 0" class="fl-run-option">
        <div>
          <strong>只换补录</strong>
          <span>不剪停顿，其余文件也不动。</span>
        </div>
        <t-switch v-model="patchOnly" />
      </div>

      <p class="fl-run-note">原文件不会改动；结果会另存一份，多个文件会放进新建文件夹。</p>
    </div>

    <template #footer>
      <t-button variant="outline" @click="onVisible(false)">再想想</t-button>
      <t-button theme="primary" :loading="filter.running" :disabled="!canRun" @click="start">
        开始过滤{{ summary.runCount > 0 ? `（${summary.runCount}）` : '' }}
      </t-button>
    </template>
  </t-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { filterModeOption, type FilterItemView } from '../../../../src-dashou/contracts/filter'
import { useFilterStore } from '../../../stores/filter'
import { formatDuration, safeMessage } from '../lib'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const filter = useFilterStore()
const patchOnly = ref(false)

watch(
  () => props.visible,
  (value) => {
    if (value) patchOnly.value = false
  }
)

const modeLabel = computed(() => filterModeOption(filter.mode).label)
const usableItems = computed(() => filter.items.filter((item) => item.usable && !item.silent))
const patchFiles = computed(() => usableItems.value.filter((item) => item.patches.length > 0).length)
const retakeCount = computed(() =>
  usableItems.value.reduce(
    (sum, item) => (item.noPauses ? sum : item.retakes.length > 0 ? sum + item.retakes.length : sum),
    0
  )
)

function takenItems(): FilterItemView[] {
  return usableItems.value.filter((item) => item.patches.length > 0 || (filter.mode !== null && !item.noPauses))
}

const summary = computed(() => {
  if (patchOnly.value) {
    const taken = usableItems.value.filter((item) => item.patches.length > 0)
    const before = taken.reduce((sum, item) => sum + item.duration, 0)
    return {
      before,
      after: before,
      runCount: taken.length,
      note: `只换 ${taken.length} 个文件的补录，其余文件不动。`
    }
  }
  const items = takenItems()
  const before = items.reduce((sum, item) => sum + item.duration, 0)
  let after = 0
  let changed = 0
  for (const item of items) {
    const estimate = item.estimates[filter.mode]
    const worth =
      item.patches.length > 0 ||
      (!item.noPauses && (estimate.worth || (filter.dropRetakes && item.retakes.length > 0)))
    if (worth) changed += 1
    after += !item.noPauses && estimate.worth ? estimate.seconds : item.duration
  }
  const skipped = filter.items.length - items.length
  const skippedNote = skipped > 0 ? `，${skipped} 个不处理` : ''
  return {
    before,
    after: Math.min(before, after),
    runCount: items.length,
    note: `共 ${items.length} 个文件，预计 ${changed} 个会缩短${skippedNote}。`
  }
})

const headText = computed(() => {
  if (patchOnly.value) return '只把补录加进去，原话和停顿都不动。'
  const retake = filter.dropRetakes && retakeCount.value > 0 ? '，并去掉找到的口误' : ''
  const patch = patchFiles.value > 0 ? '，同时换入补录' : ''
  return `按「${modeLabel.value}」剪掉停顿${retake}${patch}。`
})

const canRun = computed(() => !filter.busy && summary.value.runCount > 0)

function onVisible(value: boolean): void {
  emit('update:visible', value)
}

async function start(): Promise<void> {
  if (!canRun.value) return
  try {
    if (patchOnly.value) await filter.run({ mode: null, dropRetakes: false })
    else await filter.run({ mode: filter.mode, dropRetakes: filter.dropRetakes })
    onVisible(false)
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.fl-run {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.fl-run-headline {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.fl-run-headline strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-run-headline span {
  font-size: 11px;
  line-height: 1.5;
  color: var(--fj-text-muted);
}

.fl-run-stats {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-fill);
}

.fl-run-stat {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fl-run-stat span {
  font-size: 10px;
  color: var(--fj-text-faint);
}

.fl-run-stat strong {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-run-stat.highlight strong {
  color: var(--fj-accent);
}

.fl-run-arrow {
  flex: none;
  color: var(--fj-text-faint);
  font-size: 14px;
}

.fl-run-note {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--fj-text-muted);
}

.fl-run-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
}

.fl-run-option > div {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.fl-run-option strong {
  font-size: 11px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.fl-run-option span {
  font-size: 10px;
  color: var(--fj-text-faint);
}
</style>
