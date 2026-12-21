export type HomeModuleId =
  | 'split'
  | 'quick'
  | 'merge'
  | 'mix'
  | 'filter'
  | 'camera'
  | 'subtitle'
  | 'watermark'
  | 'frame'
  | 'motion'
  | 'organize'
  | 'convert'
  | 'sound'
  | 'review'

export interface HomeModule {
  id: HomeModuleId
  name: string
  desc: string
  icon: string
  route: string
  soon: boolean
}

export interface HomeModuleGroup {
  id: string
  label: string
  modules: HomeModule[]
}

/**
 * 分组与顺序对齐 feijian：剪 / 包装 / 文件；十四个模块全部开放（剪组含合并与快剪）。
 * 轻剪保留现有产品名「觅音」（对应 feijian 的「觅音」），其余名称与一句说明按轻剪语境微调。
 */
export const HOME_MODULES = {
  split: { id: 'split', name: '分割', desc: '按镜头或时长切段', icon: 'cut', route: '/split', soon: false },
  quick: { id: 'quick', name: '快剪', desc: '切开删段，拼成一条', icon: 'edit', route: '/quick', soon: false },
  merge: { id: 'merge', name: '合并', desc: '多个视频按顺序拼成一个', icon: 'layers', route: '/merge', soon: false },
  mix: { id: 'mix', name: '混剪', desc: '素材拼成一批成片', icon: 'swap', route: '/mix', soon: false },
  filter: { id: 'filter', name: '过滤', desc: '去掉说话的停顿', icon: 'filter', route: '/filter', soon: false },
  camera: { id: 'camera', name: '机位', desc: '按声音对齐多机位', icon: 'camera', route: '/camera', soon: false },
  subtitle: { id: 'subtitle', name: '字幕', desc: '音视频转成字幕', icon: 'subtitle', route: '/subtitle', soon: false },
  watermark: { id: 'watermark', name: '水印', desc: '画面加文字或标志', icon: 'image', route: '/watermark', soon: false },
  frame: { id: 'frame', name: '加壳', desc: '装进手机外框展示', icon: 'frame', route: '/frame', soon: false },
  motion: { id: 'motion', name: '运镜', desc: '截图录屏动起来', icon: 'play', route: '/motion', soon: false },
  organize: { id: 'organize', name: '整理', desc: '按类型起名归档', icon: 'folder', route: '/organize', soon: false },
  convert: { id: 'convert', name: '转换', desc: '换格式、压体积、处理 PDF', icon: 'refresh', route: '/convert', soon: false },
  sound: { id: 'sound', name: '觅音', desc: '提取音频、统一音量、降噪、分离', icon: 'microphone', route: '/sound', soon: false },
  review: { id: 'review', name: '审片', desc: '发出去前先查一遍', icon: 'play-circle', route: '/review', soon: false }
} satisfies Record<HomeModuleId, HomeModule>

export const HOME_MODULE_GROUPS: HomeModuleGroup[] = [
  {
    id: 'cut',
    label: '剪',
    modules: [HOME_MODULES.split, HOME_MODULES.quick, HOME_MODULES.merge, HOME_MODULES.mix, HOME_MODULES.filter, HOME_MODULES.camera]
  },
  {
    id: 'wrap',
    label: '包装',
    modules: [HOME_MODULES.subtitle, HOME_MODULES.watermark, HOME_MODULES.frame, HOME_MODULES.motion]
  },
  {
    id: 'file',
    label: '文件',
    modules: [HOME_MODULES.organize, HOME_MODULES.convert, HOME_MODULES.sound, HOME_MODULES.review]
  }
]
