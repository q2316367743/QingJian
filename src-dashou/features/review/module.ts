import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { ModelManager } from '../../model.ts'
import { REVIEW_EVENT, type ReviewBootstrap, type ReviewState } from '../../contracts/review.ts'
import { reviewCenter, type ReviewCenter } from './ipc.ts'
import { ReviewService } from './service.ts'

/** 审片模块装配：Center 只保留 review 字段与 init/bootstrap/shutdown，API 通过 review.api 暴露。 */
export class ReviewModule {
  readonly api: ReviewCenter
  private readonly service: ReviewService

  constructor(
    ctx: PluginContext,
    bridge: FfmpegBridge,
    model: ModelManager,
    emit: (name: string, payload: unknown) => void
  ) {
    this.service = new ReviewService(ctx, bridge, model, (state: ReviewState) => {
      emit(REVIEW_EVENT, state)
    })
    this.api = reviewCenter(this.service)
  }

  init(): Promise<void> {
    return this.service.init()
  }

  bootstrap(): ReviewBootstrap {
    return this.service.bootstrap()
  }

  shutdown(): Promise<void> {
    return this.service.shutdown()
  }
}
