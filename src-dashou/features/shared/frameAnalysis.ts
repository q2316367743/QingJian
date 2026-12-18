import type { ShotSensitivity } from '../../contracts/split.ts'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { ShotDetector, shotDetectFps, shotFrameSize } from './shotDetector.ts'
import { streamFrames } from './frameStream.ts'

/**
 * 共享镜头分析：按小图尺寸与检测帧率分块取画面帧，逐帧喂给 ShotDetector，
 * 返回切点时间（秒）供分割（及后续混剪）使用。
 */

export interface ShotAnalysisOptions {
  bridge: FfmpegBridge
  input: string
  width: number
  height: number
  /** 源视频帧率字符串（如 `30000/1001` 或 `25`） */
  frameRate: string | null
  duration: number
  startOffset?: number
  sensitivity?: ShotSensitivity
  workDir: string
  signal: AbortSignal
  onProgress?: (percent: number) => void
}

export interface ShotAnalysisResult {
  sceneTimes: number[]
  frameWidth: number
  frameHeight: number
  fps: number
}

export async function analyzeShotFrames(options: ShotAnalysisOptions): Promise<ShotAnalysisResult> {
  const [frameWidth, frameHeight] = shotFrameSize(options.width, options.height)
  const fps = shotDetectFps(options.frameRate)
  const detector = new ShotDetector({
    width: frameWidth,
    height: frameHeight,
    fps,
    sensitivity: options.sensitivity
  })
  await streamFrames({
    bridge: options.bridge,
    input: options.input,
    width: frameWidth,
    height: frameHeight,
    fps,
    frameBytes: frameWidth * frameHeight * 3,
    duration: options.duration,
    startOffset: options.startOffset,
    workDir: options.workDir,
    signal: options.signal,
    onFrame: (frame) => detector.addFrame(frame),
    onProgress: options.onProgress
  })
  return {
    sceneTimes: detector.finish(),
    frameWidth,
    frameHeight,
    fps
  }
}
