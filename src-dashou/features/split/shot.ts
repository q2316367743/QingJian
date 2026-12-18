/**
 * 分割镜头检测入口：检测器与画面尺寸 / 检测帧率规则位于共享层，
 * 这里保留具名重导出，供分割规则、测试与后续调用方引用。
 */
export {
  SHOT_SENSITIVITY_CONFIG,
  ShotDetector,
  shotDetectFps,
  shotFrameSize
} from '../shared/shotDetector.ts'
export type { ShotDetectorOptions, ShotSensitivityConfig } from '../shared/shotDetector.ts'
