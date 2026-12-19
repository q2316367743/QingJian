<template>
  <section class="module-grid" aria-label="功能">
    <div v-for="group in GROUPS" :key="group.id" class="module-group">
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
interface ModuleDef {
  id: string
  name: string
  desc: string
  icon: string
  soon: boolean
}

interface ModuleGroup {
  id: string
  label: string
  modules: ModuleDef[]
}

/**
 * 分组与顺序对齐 feijian：剪 / 包装 / 文件，每组四个；当前开放「整理」「转换」「密音」「过滤」「分割」「混剪」「机位」「水印」与「字幕」。
 * 轻剪保留现有产品名「密音」（对应 feijian 的「觅音」），其余名称与一句说明按轻剪语境微调。
 */
const GROUPS: ModuleGroup[] = [
  {
    id: 'cut',
    label: '剪',
    modules: [
      { id: 'split', name: '分割', desc: '按镜头或时长切段', icon: 'cut', soon: false },
      { id: 'mix', name: '混剪', desc: '素材拼成一批成片', icon: 'swap', soon: false },
      { id: 'filter', name: '过滤', desc: '去掉说话的停顿', icon: 'filter', soon: false },
      { id: 'camera', name: '机位', desc: '按声音对齐多机位', icon: 'camera', soon: false }
    ]
  },
  {
    id: 'wrap',
    label: '包装',
    modules: [
      { id: 'subtitle', name: '字幕', desc: '音视频转成字幕', icon: 'subtitle', soon: false },
      { id: 'watermark', name: '水印', desc: '画面加文字或标志', icon: 'image', soon: false },
      { id: 'frame', name: '加壳', desc: '装进手机外框展示', icon: 'frame', soon: true },
      { id: 'motion', name: '运镜', desc: '截图录屏动起来', icon: 'play', soon: true }
    ]
  },
  {
    id: 'file',
    label: '文件',
    modules: [
      { id: 'organize', name: '整理', desc: '按类型起名归档', icon: 'folder', soon: false },
      { id: 'convert', name: '转换', desc: '换格式、压体积、处理 PDF', icon: 'refresh', soon: false },
      { id: 'sound', name: '密音', desc: '提取音频、统一音量、降噪、分离', icon: 'microphone', soon: false },
      { id: 'review', name: '审片', desc: '发出去前先查一遍', icon: 'play-circle', soon: true }
    ]
  }
]

withDefaults(defineProps<{ active?: string }>(), { active: '' })
defineEmits<{ (event: 'select', id: string): void }>()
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
