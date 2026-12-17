<template>
  <section class="module-grid" aria-label="功能">
    <div v-for="group in GROUPS" :key="group.id" class="module-row">
      <div class="group-label">
        <span class="group-name">{{ group.label }}</span>
        <span class="group-dash" aria-hidden="true" />
      </div>
      <div class="tiles">
        <button
          v-for="module in group.modules"
          :key="module.id"
          type="button"
          :class="['tile', { active: active === module.id, soon: module.soon }]"
          :aria-pressed="active === module.id"
          :title="module.soon ? '这个功能还在准备中' : module.name"
          @click="$emit('select', module.id)"
        >
          <t-icon :name="module.icon" class="tile-icon" />
          <span class="tile-name">{{ module.name }}</span>
          <span v-if="!module.soon" class="tile-dot" aria-hidden="true" />
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
interface ModuleDef {
  id: string
  name: string
  icon: string
  soon: boolean
}

interface ModuleGroup {
  id: string
  label: string
  modules: ModuleDef[]
}

const GROUPS: ModuleGroup[] = [
  {
    id: 'cut',
    label: '剪',
    modules: [
      { id: 'split', name: '分割', icon: 'cut', soon: true },
      { id: 'mix', name: '混剪', icon: 'swap', soon: true },
      { id: 'filter', name: '过滤', icon: 'filter', soon: true },
      { id: 'camera', name: '机位', icon: 'camera', soon: true }
    ]
  },
  {
    id: 'wrap',
    label: '包装',
    modules: [
      { id: 'subtitle', name: '字幕', icon: 'subtitle', soon: true },
      { id: 'watermark', name: '水印', icon: 'image', soon: true },
      { id: 'frame', name: '加壳', icon: 'frame', soon: true },
      { id: 'motion', name: '运镜', icon: 'play', soon: true }
    ]
  },
  {
    id: 'file',
    label: '文件',
    modules: [
      { id: 'organize', name: '整理', icon: 'folder', soon: true },
      { id: 'convert', name: '转换', icon: 'refresh', soon: true },
      { id: 'sound', name: '密音', icon: 'sound', soon: false },
      { id: 'review', name: '审片', icon: 'play-circle', soon: true }
    ]
  }
]

defineProps<{ active: string }>()
defineEmits<{ (event: 'select', id: string): void }>()
</script>

<style scoped>
.module-grid {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.module-row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
}

.group-label {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.group-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-secondary);
  white-space: nowrap;
}

.group-dash {
  flex: 1;
  height: 1px;
  background: var(--hairline-strong);
}

.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.tile {
  position: relative;
  height: 76px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border: 1px solid var(--hairline);
  border-radius: var(--radius-lg);
  background: var(--glass-bg-soft);
  color: var(--text-secondary);
  font-family: inherit;
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.tile:hover {
  background: var(--glass-bg-hover);
  border-color: var(--hairline-strong);
  color: var(--text-primary);
  transform: translateY(-1px);
}

.tile.active {
  background: var(--td-brand-color);
  border-color: var(--td-brand-color);
  color: var(--on-brand);
  box-shadow: 0 6px 18px var(--td-brand-color-light);
}

.tile.active:hover {
  background: var(--td-brand-color-hover);
  border-color: var(--td-brand-color-hover);
  color: var(--on-brand);
}

.tile.soon:not(.active) {
  color: var(--text-tertiary);
}

.tile-icon {
  font-size: 22px;
}

.tile-name {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.4px;
}

.tile-dot {
  position: absolute;
  top: 9px;
  right: 9px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--td-brand-color);
}

.tile.active .tile-dot {
  background: var(--on-brand);
  box-shadow: 0 0 0 3px var(--on-brand-halo);
}
</style>
