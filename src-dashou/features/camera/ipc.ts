import type {
  CameraAnalyzeInput,
  CameraBootstrap,
  CameraChooseInput,
  CameraDropInput,
  CameraPathsInput,
  CameraPickInput,
  CameraPickResult,
  CameraPreviewInput,
  CameraSetOutputInput
} from '../../contracts/camera.ts'
import type { CameraService } from './service.ts'

/** 机位 core API 转调；Center 负责装配服务，机位方法集中在这里，避免撑大 center.ts。 */
export function cameraCenter(camera: CameraService) {
  return {
    cameraBootstrap(): CameraBootstrap {
      return camera.bootstrap()
    },
    cameraPick(input: CameraPickInput): Promise<CameraPickResult> {
      return camera.pick(input)
    },
    cameraCollectPaths(input: CameraPathsInput): Promise<CameraPickResult> {
      return camera.collectPaths(input)
    },
    cameraAnalyze(input: CameraAnalyzeInput): Promise<void> {
      return camera.analyze(input)
    },
    cameraChoose(input: CameraChooseInput): Promise<void> {
      return camera.choose(input)
    },
    cameraDrop(input: CameraDropInput): Promise<void> {
      return camera.drop(input)
    },
    cameraPreview(input: CameraPreviewInput): Promise<boolean> {
      return camera.preview(input)
    },
    cameraPickOutput(): Promise<string | null> {
      return camera.pickOutput()
    },
    cameraSetOutput(input: CameraSetOutputInput): Promise<void> {
      return camera.setOutput(input)
    },
    cameraRun(): Promise<void> {
      return camera.run()
    },
    cameraCancel(): void {
      camera.cancel()
    },
    cameraClearResult(): void {
      camera.clearResult()
    },
    cameraRevealPath(path: string): Promise<void> {
      return camera.revealPath(path)
    },
    cameraOpenCheck(): Promise<void> {
      return camera.openCheck()
    }
  }
}

export type CameraCenter = ReturnType<typeof cameraCenter>
