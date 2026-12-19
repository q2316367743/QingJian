import type { PluginContext } from '@dashou/core'
import { errorText } from '../../lib/util.ts'

const IGNORED_KEY = 'review.ignored'
const WORDS_ON_KEY = 'review.wordsOn'

export interface ReviewSettingsData {
  ignored: Set<string>
  wordsOn: boolean
}

/** 读写审片记忆（忽略词、口播敏感词总开关）；写操作排队，避免连续修改时旧值后写。 */
export class ReviewSettings {
  private write: Promise<void> = Promise.resolve()
  private readonly ctx: PluginContext

  constructor(ctx: PluginContext) {
    this.ctx = ctx
  }

  async load(): Promise<ReviewSettingsData> {
    const ignored = new Set<string>()
    let wordsOn = true
    try {
      const stored = await this.ctx.store.get<unknown>(IGNORED_KEY)
      const text = Array.isArray(stored) ? stored.join('\n') : typeof stored === 'string' ? stored : ''
      for (const raw of text.split(/\r?\n/)) {
        const word = raw.trim()
        if (word !== '') ignored.add(word)
      }
    } catch (error) {
      this.ctx.log(`读取审片忽略词失败：${errorText(error)}`, 'error')
    }
    try {
      const stored = await this.ctx.store.get<unknown>(WORDS_ON_KEY)
      if (stored === false || stored === 'false' || stored === 0 || stored === '0') wordsOn = false
    } catch (error) {
      this.ctx.log(`读取审片设置失败：${errorText(error)}`, 'error')
    }
    return { ignored, wordsOn }
  }

  saveIgnored(ignored: ReadonlySet<string>): Promise<void> {
    const text = [...ignored].join('\n')
    this.write = this.write
      .then(async () => {
        await this.ctx.store.set(IGNORED_KEY, text)
      })
      .catch((error) => this.ctx.log(`保存审片忽略词失败：${errorText(error)}`, 'error'))
    return this.write
  }

  saveWordsOn(enabled: boolean): Promise<void> {
    this.write = this.write
      .then(async () => {
        await this.ctx.store.set(WORDS_ON_KEY, enabled ? 'true' : 'false')
      })
      .catch((error) => this.ctx.log(`保存审片设置失败：${errorText(error)}`, 'error'))
    return this.write
  }

  async flush(): Promise<void> {
    await this.write.catch(() => undefined)
  }
}
