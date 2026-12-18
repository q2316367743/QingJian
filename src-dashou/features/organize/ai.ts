import type { PluginContext } from '@dashou/core'
import { errorText } from '../../lib/util.ts'

export interface OrganizeAiMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface OrganizeAiChatOptions {
  messages: OrganizeAiMessage[]
}

export interface OrganizeAiChatResult {
  text?: unknown
}

interface OrganizeAiHolder {
  ai?: {
    models?: () => Promise<unknown>
    chat?: (options: OrganizeAiChatOptions) => Promise<OrganizeAiChatResult>
  }
}

export interface OrganizeAi {
  models?: () => Promise<unknown>
  chat: (options: OrganizeAiChatOptions) => Promise<OrganizeAiChatResult>
}

/** 宿主没有提供 AI 能力时返回 null，调用方退化为普通方案按钮，不伪造结果。 */
export function organizeAiOf(ctx: PluginContext): OrganizeAi | null {
  // 宿主不一定声明 AI 能力，这里按运行时能力探测，不伪造实现。
  const holder = ctx as OrganizeAiHolder
  const ai = holder.ai
  if (ai === undefined || typeof ai.chat !== 'function') return null
  const chat = ai.chat
  const models = typeof ai.models === 'function' ? ai.models : undefined
  return {
    models: models === undefined ? undefined : () => models.call(ai),
    chat: (options) => chat.call(ai, options)
  }
}

export async function detectOrganizeAi(
  ctx: PluginContext,
  warn: (message: string) => void
): Promise<boolean> {
  const ai = organizeAiOf(ctx)
  if (ai === null) return false
  if (ai.models === undefined) return true
  try {
    await ai.models()
    return true
  } catch (error) {
    warn(`整理：智能复核不可用（${errorText(error)}）`)
    return false
  }
}
