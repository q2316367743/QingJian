import type { PluginContext } from '@dashou/core'
import { PhoneModel } from '../../contracts/frame-phone.ts'
import { errorText } from '../../lib/util.ts'

const PHONE_KEY = 'protect.phone'

/** 读写加壳记忆的手机壳（protect.phone）；写操作排队，避免连续切换时旧值后写。 */
export class FrameSettings {
  private write: Promise<void> = Promise.resolve()

  constructor(private readonly ctx: PluginContext) {}

  async load(): Promise<PhoneModel> {
    try {
      const raw = await this.ctx.store.get<unknown>(PHONE_KEY)
      return PhoneModel.parse(raw)
    } catch (error) {
      this.ctx.log(`读取加壳设置失败：${errorText(error)}`, 'error')
      return PhoneModel.standard()
    }
  }

  async save(model: PhoneModel): Promise<void> {
    const key = model.key
    this.write = this.write
      .then(() => this.ctx.store.set(PHONE_KEY, key))
      .catch((error) => this.ctx.log(`保存加壳设置失败：${errorText(error)}`, 'error'))
    await this.write
  }

  async flush(): Promise<void> {
    await this.write.catch(() => undefined)
  }
}
