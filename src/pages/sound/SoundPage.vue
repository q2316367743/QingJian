<template>
  <div class="page sound-page">
    <WindowHeader
      title="密音 · 人声分离"
      :back="true"
      :show-progress="true"
      :progress="app.overallProgress / 100"
      :busy="app.hasRunning"
      @back="back"
    >
      <template #right>
        <t-button variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="sound-content">
        <SoundMenu />
        <ModePicker />
        <ModelBar />
        <JobList />
      </div>
    </div>

    <footer class="sound-footer">
      <span class="footer-note">结果保存在原视频所在文件夹</span>
      <div class="footer-actions">
        <t-button v-if="app.hasRunning" variant="outline" @click="cancelAll">取消全部</t-button>
        <t-button
          class="start-btn"
          theme="primary"
          :disabled="work.count === 0"
          :loading="starting"
          @click="start"
        >
          <template #icon><t-icon name="microphone" /></template>
          开始分离{{ work.count > 0 ? `（${work.count}）` : '' }}
        </t-button>
      </div>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { MessagePlugin } from 'tdesign-vue-next'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModelBar from '../../components/common/ModelBar.vue'
import SoundMenu from './components/SoundMenu.vue'
import ModePicker from './components/ModePicker.vue'
import JobList from './components/JobList.vue'
import { useAppStore } from '../../stores/app'
import { useWorkStore } from '../../stores/work'
import { messageOf } from '../../lib/format'

const router = useRouter()
const app = useAppStore()
const work = useWorkStore()
const starting = ref(false)

function back(): void {
  void router.push('/')
}

async function start(): Promise<void> {
  if (work.count === 0) {
    MessagePlugin.info('先添加要处理的视频。')
    return
  }
  if (!app.model.ready) {
    MessagePlugin.warning('先下载人声分离模型。')
    return
  }
  starting.value = true
  try {
    const result = await app.startJobs({
      files: work.files.map((file) => file.path),
      mode: work.mode
    })
    if (!result.modelReady) {
      MessagePlugin.warning('先下载人声分离模型。')
      return
    }
    if (result.jobIds.length === 0) {
      MessagePlugin.info('没有可以处理的视频。')
      return
    }
    work.clearFiles()
    MessagePlugin.success('已加入处理队列。')
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  } finally {
    starting.value = false
  }
}

async function cancelAll(): Promise<void> {
  try {
    await app.cancelAll()
  } catch (error) {
    MessagePlugin.error(messageOf(error))
  }
}
</script>

<style scoped>
.sound-content {
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sound-footer {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-top: 1px solid var(--fj-line);
  background: var(--fj-window);
}

.footer-note {
  font-size: 11px;
  color: var(--fj-text-faint);
  line-height: 1.4;
}

.footer-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
}

.start-btn {
  height: 36px;
  border-radius: var(--fj-radius-md);
  font-size: 13px;
}
</style>
