import type { PluginContext } from '@dashou/core'
import {
  MOTION_AMPS,
  MOTION_CURVES,
  MOTION_DEFAULT_AMP,
  MOTION_DEFAULT_CURVE,
  MOTION_DEFAULT_LOOK,
  MOTION_DEFAULT_STYLE,
  MOTION_LOOKS,
  MOTION_STYLES
} from '../../contracts/motion.ts'
import { motionPickOption, type MotionOptionSet } from './rules.ts'
import { errorText } from '../../lib/util.ts'

const KEYS = {
  style: 'motion.style',
  amp: 'motion.amp',
  curve: 'motion.curve',
  look: 'motion.look'
} as const

/** 读写运镜记忆（样式 / 幅度 / 节奏 / 底色）；写操作排队，避免连续切换时旧值后写。 */
export class MotionSettings {
  private write: Promise<void> = Promise.resolve()

  constructor(private readonly ctx: PluginContext) {}

  async load(): Promise<MotionOptionSet> {
    const read = async (key: string): Promise<unknown> => {
      try {
        return await this.ctx.store.get<unknown>(key)
      } catch (error) {
        this.ctx.log(`读取运镜设置失败：${errorText(error)}`, 'error')
        return undefined
      }
    }
    const [style, amp, curve, look] = await Promise.all([
      read(KEYS.style),
      read(KEYS.amp),
      read(KEYS.curve),
      read(KEYS.look)
    ])
    return {
      style: motionPickOption(style, MOTION_STYLES, MOTION_DEFAULT_STYLE),
      amp: motionPickOption(amp, MOTION_AMPS, MOTION_DEFAULT_AMP),
      curve: motionPickOption(curve, MOTION_CURVES, MOTION_DEFAULT_CURVE),
      look: motionPickOption(look, MOTION_LOOKS, MOTION_DEFAULT_LOOK)
    }
  }

  save(options: MotionOptionSet): Promise<void> {
    this.write = this.write
      .then(async () => {
        await this.ctx.store.set(KEYS.style, options.style)
        await this.ctx.store.set(KEYS.amp, options.amp)
        await this.ctx.store.set(KEYS.curve, options.curve)
        await this.ctx.store.set(KEYS.look, options.look)
      })
      .catch((error) => this.ctx.log(`保存运镜设置失败：${errorText(error)}`, 'error'))
    return this.write
  }

  async flush(): Promise<void> {
    await this.write.catch(() => undefined)
  }
}
