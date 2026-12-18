import { existsSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import type { PluginContext } from '@dashou/core'
import { defaultWatermarkStyle } from '../../contracts/watermark.ts'
import {
  watermarkPresetsFromJson,
  watermarkStyleFromJson,
  watermarkStyleToJson,
  type WatermarkPreset,
  type WatermarkStyle
} from '../../contracts/watermark-style.ts'
import { errorText } from '../../lib/util.ts'
import { isWatermarkImage } from './rules.ts'

const STYLE_KEY = 'watermark.style'
const IMAGE_KEY = 'watermark.image'
const PRESETS_KEY = 'watermark.presets'

export interface LoadedWatermarkSettings {
  style: WatermarkStyle
  presets: WatermarkPreset[]
  imagePath: string
  imageName: string
  imageWidth: number
  imageHeight: number
}

function positiveInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0
}

/** 读写水印设置：上次的样式、预设和图片（路径 + 宽高元数据）；写操作排队，避免拖滑杆时旧值后写。 */
export class WatermarkSettings {
  private styleWrite: Promise<void> = Promise.resolve()
  private presetWrite: Promise<void> = Promise.resolve()

  constructor(private readonly ctx: PluginContext) {}

  async load(): Promise<LoadedWatermarkSettings> {
    let style = defaultWatermarkStyle()
    let presets: WatermarkPreset[] = []
    try {
      const raw = await this.ctx.store.get<unknown>(STYLE_KEY)
      if (raw !== undefined && raw !== null) style = watermarkStyleFromJson(raw)
      presets = watermarkPresetsFromJson(await this.ctx.store.get<unknown>(PRESETS_KEY))
    } catch (error) {
      this.ctx.log(`读取水印设置失败：${errorText(error)}`, 'error')
    }
    let imagePath = ''
    let imageName = ''
    let imageWidth = 0
    let imageHeight = 0
    try {
      const saved = await this.ctx.store.get<unknown>(IMAGE_KEY)
      let savedPath = ''
      let savedWidth = 0
      let savedHeight = 0
      if (typeof saved === 'string') {
        savedPath = saved.trim()
      } else if (typeof saved === 'object' && saved !== null) {
        const pathValue = Reflect.get(saved, 'path')
        if (typeof pathValue === 'string') savedPath = pathValue.trim()
        savedWidth = positiveInt(Reflect.get(saved, 'width'))
        savedHeight = positiveInt(Reflect.get(saved, 'height'))
      }
      if (savedPath !== '' && isWatermarkImage(savedPath) && existsSync(savedPath)) {
        imagePath = resolve(savedPath)
        imageName = basename(imagePath)
        if (savedWidth > 0 && savedHeight > 0) {
          imageWidth = savedWidth
          imageHeight = savedHeight
        }
      }
    } catch (error) {
      this.ctx.log(`读取水印图片失败：${errorText(error)}`, 'error')
    }
    return { style, presets, imagePath, imageName, imageWidth, imageHeight }
  }

  async saveStyle(style: WatermarkStyle): Promise<void> {
    const snapshot = watermarkStyleToJson({ ...style })
    this.styleWrite = this.styleWrite
      .then(() => this.ctx.store.set(STYLE_KEY, snapshot))
      .catch((error) => this.ctx.log(`保存水印样式失败：${errorText(error)}`, 'error'))
    await this.styleWrite
  }

  async savePresets(presets: readonly WatermarkPreset[]): Promise<void> {
    const snapshot = presets.map((item) => ({
      name: item.name,
      style: watermarkStyleToJson(item.style)
    }))
    this.presetWrite = this.presetWrite
      .then(() => this.ctx.store.set(PRESETS_KEY, snapshot))
      .catch((error) => this.ctx.log(`保存水印预设失败：${errorText(error)}`, 'error'))
    await this.presetWrite
  }

  async saveImage(path: string, width: number, height: number): Promise<void> {
    try {
      await this.ctx.store.set(IMAGE_KEY, { path, width, height })
    } catch (error) {
      this.ctx.log(`保存水印图片失败：${errorText(error)}`, 'error')
    }
  }

  async flush(): Promise<void> {
    await Promise.allSettled([this.styleWrite, this.presetWrite])
  }
}
