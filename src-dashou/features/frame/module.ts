import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { FRAME_EVENT, type FrameBootstrap, type FrameState } from '../../contracts/frame.ts'
import { frameCenter, type FrameCenter } from './ipc.ts'
import { FrameService } from './service.ts'

/** 加壳模块装配：Center 只保留 frame 字段与 init/bootstrap/shutdown，API 通过 frame.api 暴露。 */
export class FrameModule {
  readonly api: FrameCenter
  private readonly service: FrameService

  constructor(
    ctx: PluginContext,
    bridge: FfmpegBridge,
    emit: (name: string, payload: unknown) => void
  ) {
    this.service = new FrameService(ctx, bridge, (state: FrameState) => {
      emit(FRAME_EVENT, state)
    })
    this.api = frameCenter(this.service)
  }

  init(): Promise<void> {
    return this.service.init()
  }

  bootstrap(): FrameBootstrap {
    return this.service.bootstrap()
  }

  shutdown(): Promise<void> {
    return this.service.shutdown()
  }
}
