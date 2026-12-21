import { computed, onBeforeUnmount, onMounted, shallowRef, type ComputedRef, type ShallowRef } from 'vue'
import { listen, type UnlistenFn } from '@dashou/api'
import { api } from '../../../lib/backend'
import { useAppStore } from '../../../stores/app'
import { ORGANIZE_EVENT, type OrganizeState } from '../../../../src-dashou/contracts/organize'
import { FILTER_EVENT, type FilterState } from '../../../../src-dashou/contracts/filter'
import { SPLIT_EVENT, type SplitState } from '../../../../src-dashou/contracts/split'
import { MIX_EVENT, type MixState } from '../../../../src-dashou/contracts/mix'
import { MERGE_EVENT, type MergeState } from '../../../../src-dashou/contracts/merge'
import { QUICK_EVENT, type QuickState } from '../../../../src-dashou/contracts/quick'
import { CAMERA_EVENT, type CameraState } from '../../../../src-dashou/contracts/camera'
import { WATERMARK_EVENT, type WatermarkState } from '../../../../src-dashou/contracts/watermark'
import { SUBTITLE_EVENT, type SubtitleState } from '../../../../src-dashou/contracts/subtitle'
import { FRAME_EVENT, type FrameState } from '../../../../src-dashou/contracts/frame'
import { MOTION_EVENT, type MotionState } from '../../../../src-dashou/contracts/motion'
import { REVIEW_EVENT, type ReviewState } from '../../../../src-dashou/contracts/review'
import {
  convertTasks,
  filterTasks,
  mergeTasks,
  mixTasks,
  quickTasks,
  organizeTasks,
  soundTasks,
  splitTasks,
  type HomeTask
} from '../lib/tasks'
import {
  cameraTasks,
  frameTasks,
  motionTasks,
  reviewTasks,
  subtitleTasks,
  watermarkTasks
} from '../lib/resultTasks'

/**
 * 首页任务汇总：密音与转换复用 app store 的队列状态；
 * 其余模块只订阅各自状态事件并拉一次 bootstrap，不实例化各模块 store（避免触发它们的初始化副作用）。
 */
export function useTaskFeed(): { tasks: ComputedRef<HomeTask[]> } {
  const app = useAppStore()
  const organize = shallowRef<OrganizeState | null>(null)
  const filter = shallowRef<FilterState | null>(null)
  const split = shallowRef<SplitState | null>(null)
  const mix = shallowRef<MixState | null>(null)
  const merge = shallowRef<MergeState | null>(null)
  const quick = shallowRef<QuickState | null>(null)
  const camera = shallowRef<CameraState | null>(null)
  const watermark = shallowRef<WatermarkState | null>(null)
  const subtitle = shallowRef<SubtitleState | null>(null)
  const frame = shallowRef<FrameState | null>(null)
  const motion = shallowRef<MotionState | null>(null)
  const review = shallowRef<ReviewState | null>(null)
  const cleanups: Array<() => void> = []

  function attach<T>(target: ShallowRef<T | null>, event: string, load: () => Promise<T>): void {
    let active = true
    let gotEvent = false
    let off: UnlistenFn | null = null
    cleanups.push(() => {
      active = false
      if (off) off()
      off = null
    })
    void listen<T>(event, (envelope) => {
      if (!active) return
      gotEvent = true
      target.value = envelope.payload
    })
      .then((fn) => {
        if (!active) {
          fn()
          return
        }
        off = fn
      })
      .catch(() => undefined)
    void load()
      .then((value) => {
        if (active && !gotEvent) target.value = value
      })
      .catch(() => undefined)
  }

  onMounted(() => {
    attach(organize, ORGANIZE_EVENT, async () => (await api.organizeBootstrap()).state)
    attach(filter, FILTER_EVENT, async () => (await api.filterBootstrap()).state)
    attach(split, SPLIT_EVENT, async () => (await api.splitBootstrap()).state)
    attach(mix, MIX_EVENT, async () => (await api.mixBootstrap()).state)
    attach(merge, MERGE_EVENT, async () => (await api.mergeBootstrap()).state)
    attach(quick, QUICK_EVENT, async () => (await api.quickBootstrap()).state)
    attach(camera, CAMERA_EVENT, async () => (await api.cameraBootstrap()).state)
    attach(watermark, WATERMARK_EVENT, async () => (await api.watermarkBootstrap()).state)
    attach(subtitle, SUBTITLE_EVENT, async () => (await api.subtitleBootstrap()).state)
    attach(frame, FRAME_EVENT, async () => (await api.frameBootstrap()).state)
    attach(motion, MOTION_EVENT, async () => (await api.motionBootstrap()).state)
    attach(review, REVIEW_EVENT, async () => (await api.reviewBootstrap()).state)
  })

  onBeforeUnmount(() => {
    for (const cleanup of cleanups.splice(0)) cleanup()
  })

  const tasks = computed<HomeTask[]>(() => {
    const active: HomeTask[] = []
    const finished: HomeTask[] = []
    const collect = (list: HomeTask[]): void => {
      for (const task of list) {
        if (task.status === 'running' || task.status === 'pending') active.push(task)
        else finished.push(task)
      }
    }
    collect(soundTasks(app.jobs))
    collect(convertTasks(app.convertJobs))
    if (organize.value) collect(organizeTasks(organize.value))
    if (filter.value) collect(filterTasks(filter.value))
    if (split.value) collect(splitTasks(split.value))
    if (mix.value) collect(mixTasks(mix.value))
    if (merge.value) collect(mergeTasks(merge.value))
    if (quick.value) collect(quickTasks(quick.value))
    if (camera.value) collect(cameraTasks(camera.value))
    if (watermark.value) collect(watermarkTasks(watermark.value))
    if (subtitle.value) collect(subtitleTasks(subtitle.value))
    if (frame.value) collect(frameTasks(frame.value))
    if (motion.value) collect(motionTasks(motion.value))
    if (review.value) collect(reviewTasks(review.value))
    finished.reverse()
    return [...active, ...finished]
  })

  return { tasks }
}
