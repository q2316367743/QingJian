/**
 * 字幕模块的共享契约：窗口与 core 共用的状态、选项、结果与调用类型。
 */

export const SUBTITLE_EVENT = 'qj:subtitle'

export interface SubtitleOptions {
  /** 识别完后用用户配置的 AI 模型找一遍错字 */
  aiProofread: boolean
  /** 常用词纠正表原文：一行一条“错写法=正确写法” */
  words: string
}

export function defaultSubtitleOptions(): SubtitleOptions {
  return { aiProofread: false, words: '' }
}

export function subtitleOptionsFromJson(raw: unknown): SubtitleOptions {
  const fallback = defaultSubtitleOptions()
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fallback
  const record: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw)) record[key] = value
  return {
    aiProofread: record.aiProofread === true,
    words: typeof record.words === 'string' ? record.words : fallback.words
  }
}

export interface SubtitleFileView {
  name: string
  size: number
}

export interface SubtitleScriptView {
  /** 从文件导入时是文件名；直接粘贴的是空串 */
  name: string
  text: string
}

export interface SubtitleAiFixView {
  line: number
  time: number
  from: string
  to: string
  why: string
  before: string
  after: string
}

export interface SubtitleResult {
  folder: string
  folderName: string
  srtPath: string
  srtName: string
  txtPath: string
  txtName: string
  text: string
  title: string
  wordFixes: number
  scriptFixes: number
  scriptMismatch: boolean
  fixesPath: string
  fixesName: string
  aiFixes: SubtitleAiFixView[]
  aiError: string
  totalFixes: number
}

export interface SubtitleState {
  file: SubtitleFileView | null
  script: SubtitleScriptView | null
  options: SubtitleOptions
  /** 单独选的保存位置名；空串表示默认桌面 */
  outputName: string
  running: boolean
  progress: number
  message: string
  result: SubtitleResult | null
}

export interface SubtitleBootstrap {
  state: SubtitleState
}

export interface SubtitlePickResult {
  canceled: boolean
  skipped: number
}

export interface SubtitlePathsInput {
  paths: string[]
}

export interface SubtitleScriptInput {
  name?: string
  text: string
}

export interface SubtitleScriptPickResult {
  canceled: boolean
}

export interface SubtitleSetOptionsInput {
  aiProofread?: boolean
  words?: string
}

export interface SubtitleSetOutputInput {
  path: string | null
}
