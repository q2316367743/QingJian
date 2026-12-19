import type {
  SubtitleOptions,
  SubtitleResult,
  SubtitleScriptView,
  SubtitleState
} from '../../contracts/subtitle.ts'

export interface SubtitleViewSource {
  filePath: string
  fileName: string
  fileSize: number
  script: SubtitleScriptView | null
  options: SubtitleOptions
  outputName: string
  running: boolean
  progress: number
  message: string
  result: SubtitleResult | null
}

function cloneResult(result: SubtitleResult | null): SubtitleResult | null {
  if (result === null) return null
  return {
    ...result,
    aiFixes: result.aiFixes.map((item) => ({ ...item }))
  }
}

/** 把服务内部状态转成发给窗口的快照，复制对象避免窗口拿到内部引用。 */
export function subtitleStateView(source: SubtitleViewSource): SubtitleState {
  return {
    file: source.filePath === '' ? null : { name: source.fileName, size: source.fileSize },
    script: source.script === null ? null : { name: source.script.name, text: source.script.text },
    options: { aiProofread: source.options.aiProofread, words: source.options.words },
    outputName: source.outputName,
    running: source.running,
    progress: source.progress,
    message: source.message,
    result: cloneResult(source.result)
  }
}
