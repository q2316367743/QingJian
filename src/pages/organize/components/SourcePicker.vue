<template>
  <section v-if="!org.hasSource" class="og-source fj-drop" aria-label="选择文件夹">
    <span class="source-icon"><t-icon name="folder-open" /></span>
    <strong class="source-title">选一个装了素材的文件夹</strong>
    <p class="source-desc">轻剪会按上传时间分成几批，找出重复和相似的素材，再按类型起名放进「整理」文件夹。</p>
    <div class="source-actions">
      <t-button theme="primary" :loading="picking" :disabled="org.scanning" @click="pick">
        <template #icon><t-icon name="folder-open" /></template>
        选择文件夹
      </t-button>
      <t-button
        v-if="org.lastRootName !== ''"
        variant="outline"
        :disabled="org.scanning || picking"
        @click="scanLast"
      >
        查看上一次：{{ org.lastRootName }}
      </t-button>
    </div>
  </section>

  <section v-else class="og-current fj-card" aria-label="当前文件夹">
    <span class="current-icon"><t-icon name="folder" /></span>
    <div class="current-meta">
      <strong class="current-name" :title="org.sourceName">{{ org.sourceName || '当前文件夹' }}</strong>
      <span class="current-sub">{{ org.scanning ? '正在查看…' : '整理时会在里面新建「整理」文件夹' }}</span>
    </div>
    <div class="current-actions">
      <t-button
        size="small"
        variant="outline"
        :disabled="org.scanning || picking"
        @click="rescan"
      >
        {{ org.scanning ? '正在查看' : '重新查看' }}
      </t-button>
      <t-button
        size="small"
        variant="text"
        :disabled="org.scanning || picking"
        @click="pick"
      >
        {{ picking ? '正在选择' : '换文件夹' }}
      </t-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import { useOrganizeStore } from '../../../stores/organize'
import { safeMessage } from '../lib'

const org = useOrganizeStore()
const picking = ref(false)

async function pick(): Promise<void> {
  if (picking.value || org.scanning) return
  picking.value = true
  try {
    const picked = await org.pickSource()
    if (picked.canceled) return
    await org.scan()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  } finally {
    picking.value = false
  }
}

async function scanLast(): Promise<void> {
  try {
    await org.scanLast()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}

async function rescan(): Promise<void> {
  try {
    await org.scan()
  } catch (error) {
    MessagePlugin.error(safeMessage(error))
  }
}
</script>

<style scoped>
.og-source {
  min-height: 250px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 30px 20px;
  text-align: center;
}

.source-icon {
  width: 46px;
  height: 46px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--fj-accent-soft-hover);
  color: var(--fj-accent);
  font-size: 22px;
}

.source-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--fj-text-strong);
}

.source-desc {
  margin: 0;
  max-width: 330px;
  font-size: 11px;
  line-height: 1.65;
  color: var(--fj-text-faint);
}

.source-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 4px;
}

.og-current {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
}

.current-icon {
  width: 32px;
  height: 32px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: var(--fj-radius-md);
  background: var(--fj-accent-soft-hover);
  color: var(--fj-accent);
  font-size: 17px;
}

.current-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.current-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--fj-text-strong);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.current-sub {
  font-size: 11px;
  color: var(--fj-text-faint);
}

.current-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
}

@media (max-width: 440px) {
  .og-current {
    flex-wrap: wrap;
  }

  .current-actions {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
