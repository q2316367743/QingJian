import { basename, extname, join } from 'node:path'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { SidecarRunner } from '../../sidecar.ts'
import type { AsrPaths } from '../shared/asrClient.ts'
import type {
  SubtitleAiFixView,
  SubtitleOptions,
  SubtitleResult,
  SubtitleScriptView
} from '../../contracts/subtitle.ts'
import { CanceledError, canceledError, errorText } from '../../lib/util.ts'
import type { ScriptFix } from '../asr/align.ts'
import { kScriptMinCoverage } from '../asr/align.ts'
import { aiProofread, applyProofread, proofreadRecord } from '../asr/proofread.ts'
import { asrSegmentsFromFile, subtitleLinesFromTranscript, transcriptFromAsr } from '../asr/transcript.ts'
import { parseWordTable } from '../asr/wordTable.ts'
import { runAsrSidecar } from '../shared/asrClient.ts'
import { subtitleProofreaderOf } from './ai.ts'
import { writeSubtitleExport } from './export.ts'
import type { SubtitleAudio } from './prepare.ts'

export interface ExecuteSubtitleRunOptions {
  ctx: PluginContext
  bridge: FfmpegBridge
  sidecar: SidecarRunner
  paths: AsrPaths
  input: string
  audio: SubtitleAudio
  script: SubtitleScriptView | null
  options: SubtitleOptions
  workDir: string
  exportRoot: string
  signal: AbortSignal
  onProgress: (progress: number, message: string) => void
}

export interface SubtitleRunOutcome {
  result: SubtitleResult
  scriptUsed: boolean
}

const ASR_START = 30
const AI_END = 85
const ASR_FAILED = '识别没有成功，请再试一次。'
const AI_FAILED = '智能校对没做成，字幕已按识别结果导出。'

function sourceTitle(input: string): string {
  const base = basename(input)
  const ext = extname(base)
  return ext === '' ? base : base.slice(0, -ext.length)
}

/** 识别 → 规则整理 → 可选 AI 校对 → 写字幕文件；进度按识别 30–85、写文件 85–100 推进。 */
export async function executeSubtitleRun(options: ExecuteSubtitleRunOptions): Promise<SubtitleRunOutcome> {
  const { ctx, sidecar, paths, input, audio, script, options: opts, workDir, exportRoot, signal } = options
  const scriptText = script !== null && script.text.trim() !== '' ? script.text : null
  const aiOn = opts.aiProofread === true
  const asrEnd = aiOn ? ASR_START + (AI_END - ASR_START) * 0.7 : AI_END
  const transcriptFile = await runAsrSidecar({
    sidecar,
    paths,
    pcm: audio.pcm,
    out: join(workDir, 'transcript.json'),
    signal,
    failureMessage: ASR_FAILED,
    onProgress: (value) => {
      options.onProgress(ASR_START + (asrEnd - ASR_START) * value, '正在识别声音…')
    }
  })
  if (signal.aborted) throw canceledError()
  options.onProgress(asrEnd, aiOn ? '正在智能校对…' : '正在整理字幕…')

  const table = parseWordTable(opts.words)
  let wordFixList: ScriptFix[] = []
  let scriptFixList: ScriptFix[] = []
  let scriptMismatch = false
  const transcript = transcriptFromAsr(asrSegmentsFromFile(transcriptFile.lines), {
    duration: audio.duration,
    script: scriptText,
    corrections: table.corrections,
    onCorrected: (fixes) => {
      wordFixList = fixes
    },
    onAligned: (alignment) => {
      scriptMismatch = alignment.coverage < kScriptMinCoverage
      scriptFixList = scriptMismatch ? [] : alignment.fixes
    }
  })
  if (transcript.lines.length === 0) throw new Error('没有识别到说话声。')

  let finalTranscript = transcript
  let aiFixes: SubtitleAiFixView[] = []
  let aiError = ''
  if (aiOn) {
    const proofreader = subtitleProofreaderOf(ctx)
    if (proofreader === null) {
      aiError = AI_FAILED
    } else {
      try {
        const fixes = await aiProofread(transcript, proofreader.chat, {
          script: scriptText,
          terms: table.terms,
          signal,
          onProgress: (done, total) => {
            const ratio = total > 0 ? done / total : 1
            options.onProgress(asrEnd + (AI_END - asrEnd) * ratio, '正在智能校对…')
          }
        })
        const applied = applyProofread(transcript, fixes, { script: scriptText })
        finalTranscript = applied.transcript
        aiFixes = applied.applied.map((item) => ({
          line: item.line,
          time: item.time,
          from: item.from,
          to: item.to,
          why: item.why,
          before: item.before,
          after: item.after
        }))
      } catch (error) {
        if (signal.aborted || error instanceof CanceledError) throw canceledError()
        ctx.log(`字幕智能校对失败：${errorText(error)}`, 'error')
        aiError = AI_FAILED
      }
    }
  }
  if (signal.aborted) throw canceledError()
  options.onProgress(AI_END, '正在生成字幕文件…')

  const lines = subtitleLinesFromTranscript(finalTranscript)
  if (lines.length === 0) throw new Error('没有识别到说话声。')
  const record = proofreadRecord({
    wordFixes: wordFixList,
    scriptFixes: scriptFixList,
    scriptName: script?.name ?? null,
    aiFixes,
    aiModel: null
  })
  const exported = await writeSubtitleExport({
    exportRoot,
    sourceName: sourceTitle(input),
    lines,
    record,
    signal
  })
  return {
    result: {
      folder: exported.folder,
      folderName: exported.folderName,
      srtPath: exported.srtPath,
      srtName: exported.srtName,
      txtPath: exported.txtPath,
      txtName: exported.txtName,
      text: exported.text,
      title: exported.title,
      wordFixes: wordFixList.length,
      scriptFixes: scriptFixList.length,
      scriptMismatch,
      fixesPath: exported.fixesPath,
      fixesName: exported.fixesName,
      aiFixes,
      aiError,
      totalFixes: wordFixList.length + scriptFixList.length + aiFixes.length
    },
    scriptUsed: scriptText !== null
  }
}
