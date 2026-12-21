import type { RouteRecordRaw } from 'vue-router'

export const routes: RouteRecordRaw[] = [
  { path: '/', component: () => import('../pages/home/HomePage.vue') },
  { path: '/sound', component: () => import('../pages/sound/SoundPage.vue') },
  { path: '/convert', component: () => import('../pages/convert/ConvertPage.vue') },
  { path: '/organize', component: () => import('../pages/organize/OrganizePage.vue') },
  { path: '/filter', component: () => import('../pages/filter/FilterPage.vue') },
  { path: '/split', component: () => import('../pages/split/SplitPage.vue') },
  { path: '/quick', component: () => import('../pages/quick/QuickPage.vue') },
  { path: '/mix', component: () => import('../pages/mix/MixPage.vue') },
  { path: '/merge', component: () => import('../pages/merge/MergePage.vue') },
  { path: '/camera', component: () => import('../pages/camera/CameraPage.vue') },
  { path: '/watermark', component: () => import('../pages/watermark/WatermarkPage.vue') },
  { path: '/subtitle', component: () => import('../pages/subtitle/SubtitlePage.vue') },
  { path: '/frame', component: () => import('../pages/frame/FramePage.vue') },
  { path: '/motion', component: () => import('../pages/motion/MotionPage.vue') },
  { path: '/review', component: () => import('../pages/review/ReviewPage.vue') },
  { path: '/settings', component: () => import('../pages/settings/SettingsPage.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' }
]
