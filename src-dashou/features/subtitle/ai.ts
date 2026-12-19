import type { PluginContext } from '@dashou/core'
import { canceledError } from '../../lib/util.ts'
import type { ProofreadChat, ProofreadMessage } from '../asr/proofread.ts'

interface SubtitleAiChatOptions {
  messages: ProofreadMessage[]
}

interface SubtitleAiChatResult {
  text?: unknown
}

interface SubtitleAiHolder {
  ai?: {
    chat?: (options: SubtitleAiChatOptions) => Promise<SubtitleAiChatResult>
  }
}

export interface SubtitleProofreader {
  chat: ProofreadChat
}

/** 宿主没有提供 AI 能力时返回 null，调用方按“校对没做成”降级，不伪造结果。 */
export function subtitleProofreaderOf(ctx: PluginContext): SubtitleProofreader | null {
  const holder: SubtitleAiHolder = ctx
  const ai = holder.ai
  if (ai === undefined || typeof ai.chat !== 'function') return null
  const chatCall = ai.chat
  return {
    chat: async (messages, signal) => {
      if (signal?.aborted) throw canceledError()
      const result = await chatCall.call(ai, {
        messages: messages.map((message) => ({ role: message.role, content: message.content }))
      })
      if (signal?.aborted) throw canceledError()
      return typeof result?.text === 'string' ? result.text : ''
    }
  }
}
