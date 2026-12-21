<template>
  <div class="page home-page">
    <WindowHeader>
      <template #right>
        <t-button size="small" variant="text" shape="circle" title="设置" @click="router.push('/settings')">
          <template #icon><t-icon name="setting" /></template>
        </t-button>
      </template>
    </WindowHeader>

    <div class="page-scroll">
      <div class="home-content">
        <ModuleGrid @select="openModule" />
        <TaskList :tasks="tasks" @open="openModule" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import WindowHeader from '../../components/shell/WindowHeader.vue'
import ModuleGrid from './components/ModuleGrid.vue'
import TaskList from './components/TaskList.vue'
import { useTaskFeed } from './composables/useTaskFeed'
import { HOME_MODULES, type HomeModuleId } from './lib/modules'

const router = useRouter()
const { tasks } = useTaskFeed()

function openModule(id: HomeModuleId): void {
  void router.push(HOME_MODULES[id].route)
}
</script>

<style scoped>
.home-content {
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
