import type {
  FrameBootstrap,
  FrameCollectResult,
  FrameModeInput,
  FrameModelInput,
  FramePathsInput,
  FramePickInput,
  FrameRunInput,
  FrameSaveFrameInput,
  FrameSetOutputInput
} from '../../contracts/frame.ts'
import type { FrameService } from './service.ts'

/** 加壳 core API 转调；Center 只装配窗口/服务，方法集中在 ipc.ts，避免撑大 center.ts。 */
export function frameCenter(service: FrameService) {
  return {
    frameBootstrap(): FrameBootstrap {
      return service.bootstrap()
    },
    framePick(input: FramePickInput): Promise<FrameCollectResult> {
      return service.pick(input)
    },
    frameCollectPaths(input: FramePathsInput): Promise<FrameCollectResult> {
      return service.collectPaths(input)
    },
    frameSetModel(input: FrameModelInput): Promise<void> {
      return service.setModel(input)
    },
    frameSetMode(input: FrameModeInput): void {
      service.setMode(input)
    },
    frameSaveFrame(input: FrameSaveFrameInput): Promise<void> {
      return service.saveFrame(input)
    },
    framePickOutput(): Promise<string | null> {
      return service.pickOutput()
    },
    frameSetOutput(input: FrameSetOutputInput): Promise<void> {
      return service.setOutput(input)
    },
    frameRun(input: FrameRunInput): Promise<void> {
      return service.run(input)
    },
    frameCancel(): void {
      service.cancel()
    },
    frameClearResult(): void {
      service.clearResult()
    },
    frameRevealPath(path: string): Promise<void> {
      return service.revealPath(path)
    }
  }
}

export type FrameCenter = ReturnType<typeof frameCenter>
