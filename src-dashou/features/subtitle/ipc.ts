import type {
  SubtitleBootstrap,
  SubtitlePathsInput,
  SubtitlePickResult,
  SubtitleScriptInput,
  SubtitleScriptPickResult,
  SubtitleSetOptionsInput,
  SubtitleSetOutputInput
} from '../../contracts/subtitle.ts'
import type { SubtitleService } from './service.ts'

/** 字幕 core API 转调；Center 负责装配服务，字幕方法集中在这里，避免撑大 center.ts。 */
export function subtitleCenter(subtitle: SubtitleService) {
  return {
    subtitleBootstrap(): SubtitleBootstrap {
      return subtitle.bootstrap()
    },
    subtitlePick(): Promise<SubtitlePickResult> {
      return subtitle.pick()
    },
    subtitleCollectPaths(input: SubtitlePathsInput): Promise<SubtitlePickResult> {
      return subtitle.collectPaths(input)
    },
    subtitleClearFile(): void {
      subtitle.clearFile()
    },
    subtitlePickScript(): Promise<SubtitleScriptPickResult> {
      return subtitle.pickScript()
    },
    subtitleClearScript(): void {
      subtitle.clearScript()
    },
    subtitleSetScript(input: SubtitleScriptInput): void {
      subtitle.setScript(input)
    },
    subtitleSetOptions(input: SubtitleSetOptionsInput): Promise<void> {
      return subtitle.setOptions(input)
    },
    subtitlePickOutput(): Promise<string | null> {
      return subtitle.pickOutput()
    },
    subtitleSetOutput(input: SubtitleSetOutputInput): Promise<void> {
      return subtitle.setOutput(input)
    },
    subtitleRun(): Promise<void> {
      return subtitle.run()
    },
    subtitleCancel(): void {
      subtitle.cancel()
    },
    subtitleClearResult(): void {
      subtitle.clearResult()
    },
    subtitleRevealPath(path: string): Promise<void> {
      return subtitle.revealPath(path)
    }
  }
}

export type SubtitleCenter = ReturnType<typeof subtitleCenter>
