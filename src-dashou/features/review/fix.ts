import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import { canceledError } from '../../lib/util.ts'
import { writeOutput } from '../../lib/fsUtil.ts'
import type { ReviewFix } from './rules-fix.ts'

const OPTION_PROBLEM =
  /Option .* not found|Unrecognized option|Failed to set value.*filter_complex|filter_complex.*(?:not found|Invalid)/i
const INLINE_LIMIT = 8000
const FIX_FAILURE = '没修成，请再试一次。'

export interface RunReviewFixOptions {
  bridge: FfmpegBridge
  fix: ReviewFix
  outputPath: string
  tempDir: string
  index: number
  signal: AbortSignal
  onProgress: (value: number) => void
  log?: (message: string) => void
}

function scriptAttempts(fix: ReviewFix, tempOutput: string, scriptPath: string, text: string): string[][] {
  const primary = fix.args(tempOutput, { script: scriptPath })
  const marker = primary.indexOf('-/filter_complex')
  if (marker < 0) return [primary]
  const old = primary.slice()
  old[marker] = '-filter_complex_script'
  const attempts = [primary, old]
  if (text.length <= INLINE_LIMIT) {
    const inline = primary.slice()
    inline.splice(marker, 2, '-filter_complex', text)
    attempts.push(inline)
  }
  return attempts
}

function failureText(log: string): string {
  const lines = log
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const last = lines.length > 0 ? lines[lines.length - 1] : ''
  const clean = /[\u3400-\u9fff]/.test(last) && !/[A-Za-z]{4,}/.test(last) && !/[\\/]/.test(last)
  return clean ? `没修成：${last}` : FIX_FAILURE
}

/** 按勾选问题合成一次 FFmpeg 出成品并落到计划路径；取消或失败不留下半成品。 */
export async function runReviewFix(options: RunReviewFixOptions): Promise<string> {
  const { bridge, fix, outputPath, tempDir, index, signal, onProgress, log } = options
  const text = fix.filterScript()
  let scriptPath: string | null = null
  if (text !== null) {
    scriptPath = join(tempDir, `fix_${index}.txt`)
    await writeFile(scriptPath, text, 'utf8')
  }
  let lastLog = ''
  const out = await writeOutput(
    outputPath,
    async (tempPath) => {
      const attempts =
        text === null || scriptPath === null
          ? [fix.args(tempPath)]
          : scriptAttempts(fix, tempPath, scriptPath, text)
      let result = { code: -1, logs: '' }
      for (const args of attempts) {
        result = await bridge.run(args, signal, {
          durationSeconds: fix.duration > 0 ? fix.duration : undefined,
          maxLogBytes: 64 * 1024,
          onProgress
        })
        if (signal.aborted) throw canceledError()
        if (result.code === 0 || !OPTION_PROBLEM.test(result.logs)) break
      }
      lastLog = result.logs
      if (result.code !== 0) throw new Error(failureText(result.logs))
      const info = await stat(tempPath).catch(() => null)
      if (info === null || !info.isFile() || info.size < 1024) throw new Error(FIX_FAILURE)
      onProgress(1)
    },
    signal
  )
  if (lastLog !== '' && log !== undefined) {
    const tail = lastLog.trim().split(/\r?\n/).slice(-3).join('\n')
    log(`审片修正 ffmpeg 日志（${index}）：${tail}`)
  }
  return out
}
