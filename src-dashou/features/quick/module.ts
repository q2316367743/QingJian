import type { PluginContext, PluginRouteResponse } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import {
  QUICK_EVENT,
  type QuickBootstrap,
  type QuickState
} from '../../contracts/quick.ts'
import { quickCenter, type QuickCenter } from './ipc.ts'
import { QuickService } from './service.ts'

/** 快剪模块装配：Center 只保留 quick 字段与 init/bootstrap/shutdown，API 通过 quick.api 暴露。 */
export class QuickModule {
  readonly api: QuickCenter
  private readonly service: QuickService

  constructor(
    ctx: PluginContext,
    bridge: FfmpegBridge,
    capabilities: FfmpegCapabilities,
    emit: (name: string, payload: unknown) => void
  ) {
    this.service = new QuickService(ctx, bridge, capabilities, (state: QuickState) => {
      emit(QUICK_EVENT, state)
    })
    this.api = quickCenter(this.service)
  }

  init(): Promise<void> {
    return this.service.init()
  }

  bootstrap(): QuickBootstrap {
    return this.service.bootstrap()
  }

  previewRoute(): PluginRouteResponse {
    const file = this.service.previewRouteFile()
    if (file === null) return { status: 404, body: null }
    return { file }
  }

  shutdown(): Promise<void> {
    return this.service.shutdown()
  }
}
