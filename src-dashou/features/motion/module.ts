import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { MOTION_EVENT, type MotionBootstrap, type MotionState } from '../../contracts/motion.ts'
import { motionCenter, type MotionCenter } from './ipc.ts'
import { MotionService } from './service.ts'

/** 运镜模块装配：Center 只保留 motion 字段与 init/bootstrap/shutdown，API 通过 motion.api 暴露。 */
export class MotionModule {
  readonly api: MotionCenter
  private readonly service: MotionService

  constructor(
    ctx: PluginContext,
    bridge: FfmpegBridge,
    emit: (name: string, payload: unknown) => void
  ) {
    this.service = new MotionService(ctx, bridge, (state: MotionState) => {
      emit(MOTION_EVENT, state)
    })
    this.api = motionCenter(this.service)
  }

  init(): Promise<void> {
    return this.service.init()
  }

  bootstrap(): MotionBootstrap {
    return this.service.bootstrap()
  }

  shutdown(): Promise<void> {
    return this.service.shutdown()
  }
}
