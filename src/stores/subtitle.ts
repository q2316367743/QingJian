import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { listen as listenEvent, type UnlistenFn } from '@dashou/api'
import { api } from '../lib/backend'
import {
  SUBTITLE_EVENT,
  defaultSubtitleOptions,
  subtitleOptionsFromJson,
  type SubtitleAiFixView,
  type SubtitleBootstrap,
  type SubtitleFileView,
  type SubtitlePickResult,
  type SubtitleResult,
  type SubtitleScriptPickResult,
  type SubtitleScriptView,
  type SubtitleSetOptionsInput,
  type SubtitleState
} from '../../src-dashou/contracts/subtitle'

const SCRIPT_DELAY_MS = 160
const WORDS_DELAY_MS = 240

function emptyState(): SubtitleState {
  return {
    file: null,
    script: null,
    options: defaultSubtitleOptions(),
    outputName: '',
    running: false,
    progress: 0,
    message: '',
    result: null
  }
}

function textOr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeFile(value: SubtitleFileView | null): SubtitleFileView | null {
  if (!value || typeof value !== 'object') return null
  return { name: textOr(value.name), size: numberOr(value.size, 0) }
}

function normalizeScript(value: SubtitleScriptView | null): SubtitleScriptView | null {
  if (!value || typeof value !== 'object') return null
  const text = textOr(value.text)
  if (text.trim() === '') return null
  return { name: textOr(value.name), text }
}

function normalizeFix(value: SubtitleAiFixView): SubtitleAiFixView {
  return {
    line: numberOr(value.line, 0),
    time: numberOr(value.time, 0),
    from: textOr(value.from),
    to: textOr(value.to),
    why: textOr(value.why),
    before: textOr(value.before),
    after: textOr(value.after)
  }
}

function normalizeResult(value: SubtitleResult | null): SubtitleResult | null {
  if (!value || typeof value !== 'object') return null
  return {
    folder: textOr(value.folder),
    folderName: textOr(value.folderName),
    srtPath: textOr(value.srtPath),
    srtName: textOr(value.srtName),
    txtPath: textOr(value.txtPath),
    txtName: textOr(value.txtName),
    text: textOr(value.text),
    title: textOr(value.title),
    wordFixes: numberOr(value.wordFixes, 0),
    scriptFixes: numberOr(value.scriptFixes, 0),
    scriptMismatch: value.scriptMismatch === true,
    fixesPath: textOr(value.fixesPath),
    fixesName: textOr(value.fixesName),
    aiFixes: Array.isArray(value.aiFixes) ? value.aiFixes.map(normalizeFix) : [],
    aiError: textOr(value.aiError),
    totalFixes: numberOr(value.totalFixes, 0)
  }
}

/** 字幕页状态桥：同步 core 的文件、口播稿、选项、进度与结果，并合并输入中的本地草稿。 */
export const useSubtitleStore = defineStore('subtitle', () => {
  const state = ref<SubtitleState>(emptyState())
  let subscribed = false
  let unlisten: UnlistenFn | null = null
  let bootPromise: Promise<void> | null = null

  let pendingScript: SubtitleScriptView | null | undefined = undefined
  let scriptTimer: ReturnType<typeof setTimeout> | null = null
  let scriptWrite: Promise<void> = Promise.resolve()
  let pendingWords: string | null = null
  let wordsTimer: ReturnType<typeof setTimeout> | null = null
  let pendingAi: boolean | null = null
  let optionWrite: Promise<void> = Promise.resolve()

  const file = computed(() => state.value.file)
  const script = computed(() => state.value.script)
  const options = computed(() => state.value.options)
  const outputName = computed(() => state.value.outputName)
  const running = computed(() => state.value.running)
  const progress = computed(() => state.value.progress)
  const message = computed(() => state.value.message)
  const result = computed(() => state.value.result)
  const headerProgress = computed(() =>
    state.value.running ? Math.max(0, Math.min(1, state.value.progress / 100)) : 0
  )

  function applyState(next: SubtitleState): void {
    if (!next || typeof next !== 'object') return
    const nextOptions = subtitleOptionsFromJson(next.options)
    const localScript = pendingScript !== undefined ? pendingScript : normalizeScript(next.script)
    state.value = {
      file: normalizeFile(next.file),
      script: localScript,
      options: {
        aiProofread: pendingAi !== null ? pendingAi : nextOptions.aiProofread,
        words: pendingWords !== null ? pendingWords : nextOptions.words
      },
      outputName: textOr(next.outputName),
      running: next.running === true,
      progress: numberOr(next.progress, 0),
      message: textOr(next.message),
      result: normalizeResult(next.result)
    }
  }

  async function subscribe(): Promise<void> {
    if (subscribed) return
    subscribed = true
    try {
      unlisten = await listenEvent<SubtitleState>(SUBTITLE_EVENT, (event) =>
        applyState(event.payload)
      )
    } catch (error) {
      subscribed = false
      unlisten = null
      throw error
    }
  }

  async function ensureReady(): Promise<void> {
    await subscribe().catch(() => undefined)
    if (bootPromise !== null) return bootPromise
    bootPromise = (async () => {
      try {
        const data: SubtitleBootstrap = await api.subtitleBootstrap()
        applyState(data.state)
      } finally {
        bootPromise = null
      }
    })()
    return bootPromise
  }

  async function pick(): Promise<SubtitlePickResult> {
    await ensureReady()
    return api.subtitlePick()
  }

  async function collect(paths: string[]): Promise<SubtitlePickResult> {
    await ensureReady()
    await sendScript()
    return api.subtitleCollectPaths({ paths })
  }

  async function clearFile(): Promise<void> {
    await ensureReady()
    await api.subtitleClearFile()
    state.value = { ...state.value, file: null, result: null, progress: 0, message: '' }
  }

  async function pickScript(): Promise<SubtitleScriptPickResult> {
    await ensureReady()
    await sendScript()
    return api.subtitlePickScript()
  }

  async function clearScript(): Promise<void> {
    await ensureReady()
    if (scriptTimer !== null) {
      clearTimeout(scriptTimer)
      scriptTimer = null
    }
    pendingScript = undefined
    const next = scriptWrite.then(() => api.subtitleClearScript())
    scriptWrite = next.catch(() => undefined)
    await next
    state.value = { ...state.value, script: null }
  }

  function setScriptText(text: string): void {
    const name = state.value.script?.name ?? ''
    if (text.trim() === '') {
      state.value = { ...state.value, script: null }
      pendingScript = null
    } else {
      const nextScript: SubtitleScriptView = { name, text }
      state.value = { ...state.value, script: nextScript }
      pendingScript = nextScript
    }
    if (scriptTimer !== null) clearTimeout(scriptTimer)
    scriptTimer = setTimeout(() => {
      scriptTimer = null
      void sendScript().catch(() => undefined)
    }, SCRIPT_DELAY_MS)
  }

  async function sendScript(): Promise<void> {
    if (scriptTimer !== null) {
      clearTimeout(scriptTimer)
      scriptTimer = null
    }
    if (pendingScript === undefined) {
      await scriptWrite
      return
    }
    const value = pendingScript
    pendingScript = undefined
    const payload = value === null ? { name: '', text: '' } : { name: value.name, text: value.text }
    const next = scriptWrite.then(() => api.subtitleSetScript(payload))
    scriptWrite = next.catch(() => undefined)
    await next
  }

  function setWords(value: string): void {
    state.value = { ...state.value, options: { ...state.value.options, words: value } }
    pendingWords = value
    if (wordsTimer !== null) clearTimeout(wordsTimer)
    wordsTimer = setTimeout(() => {
      wordsTimer = null
      void sendWords().catch(() => undefined)
    }, WORDS_DELAY_MS)
  }

  function queueOptionWrite(input: SubtitleSetOptionsInput): Promise<void> {
    const next = optionWrite.then(() => api.subtitleSetOptions(input))
    optionWrite = next.catch(() => undefined)
    return next
  }

  async function sendWords(): Promise<void> {
    if (wordsTimer !== null) {
      clearTimeout(wordsTimer)
      wordsTimer = null
    }
    const value = pendingWords
    if (value === null) return
    pendingWords = null
    await queueOptionWrite({ words: value })
  }

  async function setAiProofread(value: boolean): Promise<void> {
    pendingAi = value
    state.value = { ...state.value, options: { ...state.value.options, aiProofread: value } }
    try {
      await queueOptionWrite({ aiProofread: value })
    } finally {
      if (pendingAi === value) pendingAi = null
    }
  }

  async function flushPending(): Promise<void> {
    await sendScript()
    await sendWords()
    await optionWrite
  }

  async function pickOutput(): Promise<string | null> {
    await ensureReady()
    return api.subtitlePickOutput()
  }

  async function setOutput(path: string | null): Promise<void> {
    await ensureReady()
    await api.subtitleSetOutput({ path })
  }

  async function run(): Promise<void> {
    await ensureReady()
    await api.subtitleRun()
  }

  async function cancel(): Promise<void> {
    await api.subtitleCancel()
  }

  async function clearResult(): Promise<void> {
    await api.subtitleClearResult()
    state.value = { ...state.value, result: null, progress: 0, message: '' }
  }

  async function reveal(path: string): Promise<void> {
    await api.subtitleRevealPath(path)
  }

  function unlistenAll(): void {
    if (scriptTimer !== null) {
      clearTimeout(scriptTimer)
      scriptTimer = null
    }
    if (wordsTimer !== null) {
      clearTimeout(wordsTimer)
      wordsTimer = null
    }
    unlisten?.()
    unlisten = null
    subscribed = false
  }

  return {
    state,
    file,
    script,
    options,
    outputName,
    running,
    progress,
    message,
    result,
    headerProgress,
    ensureReady,
    pick,
    collect,
    clearFile,
    pickScript,
    clearScript,
    setScriptText,
    sendScript,
    setWords,
    sendWords,
    setAiProofread,
    flushPending,
    pickOutput,
    setOutput,
    run,
    cancel,
    clearResult,
    reveal,
    unlistenAll
  }
})
