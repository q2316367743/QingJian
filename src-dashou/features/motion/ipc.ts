import type {
  MotionBootstrap,
  MotionCollectResult,
  MotionFocusInput,
  MotionFrameData,
  MotionFrameInput,
  MotionOptionsInput,
  MotionPathsInput,
  MotionSetOutputInput,
  MotionViewResult
} from '../../contracts/motion.ts'
import type { MotionService } from './service.ts'

/** 运镜 core API 转调；Center 只装配窗口/服务，方法集中在 ipc.ts，避免撑大 center.ts。 */
export function motionCenter(service: MotionService) {
  return {
    motionBootstrap(): MotionBootstrap {
      return service.bootstrap()
    },
    motionPick(): Promise<MotionCollectResult> {
      return service.pick()
    },
    motionCollectPaths(input: MotionPathsInput): Promise<MotionCollectResult> {
      return service.collectPaths(input)
    },
    motionClearFiles(): Promise<void> {
      return service.clearFiles()
    },
    motionSetOptions(input: MotionOptionsInput): Promise<MotionViewResult> {
      return service.setOptions(input)
    },
    motionToggleFocus(input: MotionFocusInput): Promise<MotionViewResult> {
      return service.toggleFocus(input)
    },
    motionFrame(input: MotionFrameInput): Promise<MotionFrameData | null> {
      return service.frame(input)
    },
    motionPickOutput(): Promise<string | null> {
      return service.pickOutput()
    },
    motionSetOutput(input: MotionSetOutputInput): Promise<void> {
      return service.setOutput(input)
    },
    motionRun(): Promise<void> {
      return service.run()
    },
    motionCancel(): void {
      service.cancel()
    },
    motionClearResult(): void {
      service.clearResult()
    },
    motionOpenPath(path: string): Promise<void> {
      return service.openPath(path)
    },
    motionRevealPath(path: string): Promise<void> {
      return service.revealPath(path)
    }
  }
}

export type MotionCenter = ReturnType<typeof motionCenter>
