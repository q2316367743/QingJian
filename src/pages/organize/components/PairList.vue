<template>
  <section class="og-section" aria-label="相似的素材">
    <div class="og-section-head">
      <h3>很像的素材（{{ pairs.length }}）</h3>
      <span>选要留的那份</span>
    </div>
    <div class="pair-list">
      <article v-for="pair in pairs" :key="pair.key" class="pair-card fj-card-flat">
        <strong class="pair-why">{{ pair.why || '这两份很像，选一份留下' }}</strong>
        <div class="pair-options" role="radiogroup" :aria-label="pair.why || '很像的素材'">
          <button
            type="button"
            role="radio"
            :aria-checked="pair.keepPath === pair.aPath"
            :class="['pair-option', { active: pair.keepPath === pair.aPath }]"
            :disabled="disabled"
            @click="keep(pair.key, pair.aPath)"
          >
            <span class="radio-dot"><t-icon v-if="pair.keepPath === pair.aPath" name="check" /></span>
            <span class="option-name" :title="pair.aName">{{ pair.aName }}</span>
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="pair.keepPath === pair.bPath"
            :class="['pair-option', { active: pair.keepPath === pair.bPath }]"
            :disabled="disabled"
            @click="keep(pair.key, pair.bPath)"
          >
            <span class="radio-dot"><t-icon v-if="pair.keepPath === pair.bPath" name="check" /></span>
            <span class="option-name" :title="pair.bName">{{ pair.bName }}</span>
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="pair.keepPath === null"
            :class="['pair-option', { active: pair.keepPath === null }]"
            :disabled="disabled"
            @click="keep(pair.key, null)"
          >
            <span class="radio-dot"><t-icon v-if="pair.keepPath === null" name="check" /></span>
            <span class="option-name">两个都留</span>
          </button>
        </div>
        <p class="pair-hint">{{ hintOf(pair) }}</p>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { OrganizePlanPair } from '../../../../src-dashou/contracts/organize'

withDefaults(
  defineProps<{ pairs: OrganizePlanPair[]; disabled?: boolean }>(),
  { disabled: false }
)

const emit = defineEmits<{
  (event: 'keep', key: string, keepPath: string | null): void
}>()

function dropNameOf(pair: OrganizePlanPair): string {
  if (pair.keepPath === pair.aPath) return pair.bName
  if (pair.keepPath === pair.bPath) return pair.aName
  return ''
}

function hintOf(pair: OrganizePlanPair): string {
  if (pair.keepPath === null) return '两份都保留。'
  return `「${dropNameOf(pair)}」会放进待删，不会直接删掉。`
}

function keep(key: string, keepPath: string | null): void {
  emit('keep', key, keepPath)
}
</script>

<style scoped>
.pair-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pair-card {
  padding: 10px 11px;
  gap: 7px;
}

.pair-why {
  font-size: 12px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.pair-options {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pair-option {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid var(--fj-line);
  border-radius: var(--fj-radius-md);
  background: var(--fj-button);
  color: var(--fj-text-muted);
  font-family: inherit;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  transition:
    background var(--fj-dur-fast) var(--fj-ease-out),
    border-color var(--fj-dur-fast) var(--fj-ease-out),
    color var(--fj-dur-fast) var(--fj-ease-out);
}

.pair-option:hover:not(:disabled) {
  background: var(--fj-button-hover);
  color: var(--fj-text-strong);
}

.pair-option:disabled {
  cursor: default;
  opacity: 0.7;
}

.pair-option.active {
  border-color: var(--fj-accent);
  background: var(--fj-accent-soft-surface);
  color: var(--fj-accent);
  font-weight: 600;
}

.radio-dot {
  width: 14px;
  height: 14px;
  flex: none;
  display: grid;
  place-items: center;
  border: 1px solid var(--fj-separator);
  border-radius: 50%;
  font-size: 9px;
  color: transparent;
}

.pair-option.active .radio-dot {
  border-color: var(--fj-accent-solid);
  background: var(--fj-accent-solid);
  color: var(--fj-on-accent);
}

.option-name {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pair-hint {
  margin: 0;
  font-size: 10px;
  line-height: 1.45;
  color: var(--fj-text-faint);
}
</style>
