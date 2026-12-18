import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { CanceledError, conclusionText, errorText } from '../../lib/util.ts'
import type { FfmpegCapabilities } from '../convert/capabilities.ts'
import type { WatermarkRunPlan } from './prepare.ts'
import type { WatermarkResult } from '../../contracts/watermark.ts'
import { runWatermark } from './run.ts'

export interface ExecuteWatermarkOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  capabilities: FfmpegCapabilities
  plan: WatermarkRunPlan
  tempDir: string
  signal: AbortSignal
  onState: (progress: number, message: string) => void
}

export interface WatermarkRunOutcome {
  result: WatermarkResult | null
  progress: number
  message: string
}

/** 执行一批水印渲染并把结果/失败收成服务状态需要的结论。 */
export async function executeWatermarkRun(
  options: ExecuteWatermarkOptions
): Promise<WatermarkRunOutcome> {
  const { ctx, plan, signal } = options
  try {
    const result = await runWatermark({
      ctx,
      bridge: options.bridge,
      capabilities: options.capabilities,
      files: plan.files,
      mode: plan.mode,
      text: plan.text,
      style: plan.style,
      imagePath: plan.imagePath,
      imageWidth: plan.imageWidth,
      imageHeight: plan.imageHeight,
      exportRoot: plan.exportRoot,
      tempDir: options.tempDir,
      now: new Date(),
      signal,
      onState: options.onState,
      onLog: (message) => ctx.log(message, 'error')
    })
    const progress = result.outputs.length > 0 ? 1 : 0
    const message =
      result.outputs.length > 0
        ? result.errors.length > 0
          ? `有 ${result.errors.length} 个没出来`
          : result.single
            ? '水印加好了'
            : '水印都加好了'
        : result.errors[0]?.message ?? ''
    return { result, progress, message }
  } catch (error) {
    if (error instanceof CanceledError || signal.aborted) {
      return { result: null, progress: 0, message: '已停止' }
    }
    ctx.log(`水印任务失败：${errorText(error)}`, 'error')
    return {
      result: null,
      progress: 0,
      message: conclusionText(error, '加水印没有成功，请稍后再试。')
    }
  }
}
