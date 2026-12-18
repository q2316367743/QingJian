import type {
  WatermarkBootstrap,
  WatermarkImageData,
  WatermarkImagePickResult,
  WatermarkModeInput,
  WatermarkOverlayInput,
  WatermarkPathsInput,
  WatermarkPickInput,
  WatermarkPickResult,
  WatermarkPresetNameInput,
  WatermarkPreview,
  WatermarkPreviewInput,
  WatermarkRunInput,
  WatermarkSetOutputInput,
  WatermarkSetStyleInput,
  WatermarkTextInput
} from '../../contracts/watermark.ts'
import type { WatermarkService } from './service.ts'

/** 水印 core API 转调；Center 负责装配服务，水印方法集中在这里，避免撑大 center.ts。 */
export function watermarkCenter(watermark: WatermarkService) {
  return {
    watermarkBootstrap(): WatermarkBootstrap {
      return watermark.bootstrap()
    },
    watermarkPick(input: WatermarkPickInput): Promise<WatermarkPickResult> {
      return watermark.pick(input)
    },
    watermarkCollectPaths(input: WatermarkPathsInput): Promise<WatermarkPickResult> {
      return watermark.collectPaths(input)
    },
    watermarkClearFiles(): void {
      watermark.clearFiles()
    },
    watermarkSetMode(input: WatermarkModeInput): void {
      watermark.setMode(input)
    },
    watermarkSetText(input: WatermarkTextInput): void {
      watermark.setText(input)
    },
    watermarkSetStyle(input: WatermarkSetStyleInput): Promise<void> {
      return watermark.setStyle(input)
    },
    watermarkSavePreset(input: WatermarkPresetNameInput): Promise<void> {
      return watermark.savePreset(input)
    },
    watermarkApplyPreset(input: WatermarkPresetNameInput): Promise<void> {
      return watermark.applyPreset(input)
    },
    watermarkDeletePreset(input: WatermarkPresetNameInput): Promise<void> {
      return watermark.deletePreset(input)
    },
    watermarkPickImage(): Promise<WatermarkImagePickResult> {
      return watermark.pickImage()
    },
    watermarkImage(): Promise<WatermarkImageData | null> {
      return watermark.image()
    },
    watermarkPutOverlay(input: WatermarkOverlayInput): Promise<void> {
      return watermark.putOverlay(input)
    },
    watermarkPreview(input: WatermarkPreviewInput): Promise<WatermarkPreview> {
      return watermark.preview(input)
    },
    watermarkPickOutput(): Promise<string | null> {
      return watermark.pickOutput()
    },
    watermarkSetOutput(input: WatermarkSetOutputInput): Promise<void> {
      return watermark.setOutput(input)
    },
    watermarkRun(input: WatermarkRunInput): Promise<void> {
      return watermark.run(input)
    },
    watermarkCancel(): void {
      watermark.cancel()
    },
    watermarkClearResult(): void {
      watermark.clearResult()
    },
    watermarkRevealPath(path: string): Promise<void> {
      return watermark.revealPath(path)
    }
  }
}

export type WatermarkCenter = ReturnType<typeof watermarkCenter>
