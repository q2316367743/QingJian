<template>
  <section class="module-grid" aria-label="功能">
    <div v-for="group in HOME_MODULE_GROUPS" :key="group.id" class="module-group">
      <div class="group-head">
        <span class="group-name">{{ group.label }}</span>
        <span class="group-line" aria-hidden="true" />
      </div>
      <div class="tiles">
        <button
          v-for="module in group.modules"
          :key="module.id"
          type="button"
          :class="['tile', { active: active === module.id, soon: module.soon }]"
          :aria-pressed="active === module.id"
          :title="module.soon ? `${module.name} · 还在准备中` : `${module.name} · ${module.desc}`"
          @click="$emit('select', module.id)"
        >
          <span class="tile-top">
            <t-icon :name="module.icon" class="tile-icon" />
            <span v-if="module.soon" class="tile-tag">准备中</span>
          </span>
          <span class="tile-name">{{ module.name }}</span>
          <span class="tile-desc">{{ module.desc }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { HOME_MODULE_GROUPS, type HomeModuleId } from '../lib/modules'

defineProps<{ active?: HomeModuleId }>()
defineEmits<{ (event: 'select', id: HomeModuleId): void }>()
</script>

<style scoped>
.module-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.module-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 2px;
}

.group-name {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--fj-text-muted);
  white-space: nowrap;
}

.group-line {
  flex: 1;
  height: 1px;
  background: var(--fj-line);
}

.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  min-width: 0;
  padding: 8px 9px 9px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-lg);
  background: var(--fj-surface);
  color: var(--fj-text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    color var(--fj-dur-fast) var(--fj-ease-out),
    box-shadow var(--fj-dur-fast) var(--fj-ease-out);
}

.tile:hover {
  border-color: var(--fj-accent-border);
  background: var(--fj-accent-soft-surface);
}

.tile-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-height: 16px;
  margin-bottom: 2px;
}

.tile-icon {
  font-size: 16px;
  color: var(--fj-accent);
}

.tile-tag {
  padding: 0 4px;
  border-radius: 4px;
  background: var(--fj-fill);
  color: var(--fj-text-faint);
  font-size: 9px;
  line-height: 14px;
  white-space: nowrap;
}

.tile-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  line-height: 1.3;
}

.tile-desc {
  width: 100%;
  font-size: 10px;
  line-height: 1.4;
  color: var(--fj-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tile.soon .tile-icon {
  color: var(--fj-text-faint);
}

.tile.soon .tile-name {
  color: var(--fj-text-muted);
}

.tile.active,
.tile.active:hover {
  border-color: var(--fj-accent-solid);
  background: var(--fj-accent-solid);
  box-shadow: var(--fj-shadow-accent);
}

.tile.active .tile-icon,
.tile.active .tile-name {
  color: var(--fj-on-accent);
}

.tile.active .tile-desc {
  color: var(--fj-on-accent-muted);
}

.tile.active .tile-tag {
  background: var(--fj-on-accent);
  color: var(--fj-accent-solid);
}
</style>
