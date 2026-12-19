import type { PluginContext } from '@dashou/core'
import { subtitleOptionsFromJson, type SubtitleOptions } from '../../contracts/subtitle.ts'
import { errorText } from '../../lib/util.ts'

const OPTIONS_KEY = 'subtitle.options'

/** 读写字幕选项：常用词纠正表与智能校对开关；写操作排队，避免连续输入时旧值后写。 */
export class SubtitleSettings {
  private write: Promise<void> = Promise.resolve()

  constructor(private readonly ctx: PluginContext) {}

  async load(): Promise<SubtitleOptions> {
    try {
      const raw = await this.ctx.store.get<unknown>(OPTIONS_KEY)
      return subtitleOptionsFromJson(raw)
    } catch (error) {
      this.ctx.log(`读取字幕设置失败：${errorText(error)}`, 'error')
      return subtitleOptionsFromJson(null)
    }
  }

  async save(options: SubtitleOptions): Promise<void> {
    const snapshot: SubtitleOptions = { ...options }
    this.write = this.write
      .then(() => this.ctx.store.set(OPTIONS_KEY, snapshot))
      .catch((error) => this.ctx.log(`保存字幕设置失败：${errorText(error)}`, 'error'))
    await this.write
  }

  async flush(): Promise<void> {
    await this.write.catch(() => undefined)
  }
}
