import { definePluginApi, type PluginContext } from '@dashou/core'
import { Center } from './center'
import type {
  ConvertFinishInput,
  ConvertReadChunkInput,
  ConvertStartInput,
  ConvertWritePageInput,
  ConvertWritePdfInput
} from './contracts/convert.ts'
import type {
  CompleteFfmpegInput,
  FfmpegProgressInput,
  ModelPackId,
  StartJobsInput
} from './types'

let center: Center | null = null

function getCenter(): Center {
  if (center === null) throw new Error('轻剪还没有准备好，请稍后再试。')
  return center
}

const plugin = definePluginApi({
  async onReady(ctx: PluginContext) {
    center = new Center(ctx)
    await center.init()
    ctx.log('轻剪已启动', 'info')
  },

  async onBeforeQuit() {
    await center?.shutdown()
  },

  onError(error: unknown, ctx: PluginContext) {
    ctx.log(`运行出错：${error instanceof Error ? error.message : String(error)}`, 'error')
  },

  api: {
    bootstrap: async () => getCenter().bootstrap(),
    pickVideos: async (_ctx, kind: 'files' | 'folder') =>
      getCenter().pickVideos(kind === 'folder' ? 'folder' : 'files'),
    startJobs: async (_ctx, input: StartJobsInput) => getCenter().startJobs(input),
    cancelJob: async (_ctx, id: string) => {
      getCenter().cancelJob(id)
    },
    cancelAll: async () => {
      getCenter().cancelAll()
    },
    clearFinished: async () => {
      getCenter().clearFinished()
    },
    revealPath: async (_ctx, path: string) => getCenter().revealPath(path),
    downloadModel: async (_ctx, pack: ModelPackId) => getCenter().downloadModel(pack),
    cancelDownloadModel: async (_ctx, pack: ModelPackId) => getCenter().cancelDownloadModel(pack),
    reportFfmpegProgress: async (_ctx, input: FfmpegProgressInput) => {
      getCenter().reportFfmpegProgress(input)
    },
    completeFfmpeg: async (_ctx, input: CompleteFfmpegInput) => {
      getCenter().completeFfmpeg(input)
    },
    convertBootstrap: async () => getCenter().convertBootstrap(),
    convertProbeCapabilities: async () => getCenter().probeCapabilities(),
    convertPick: async (_ctx, kind: 'files' | 'folder') =>
      getCenter().pickConvert(kind === 'folder' ? 'folder' : 'files'),
    convertPickOutput: async () => getCenter().pickConvertOutput(),
    convertStart: async (_ctx, input: ConvertStartInput) => getCenter().convertStart(input),
    convertCancelJob: async (_ctx, id: string) => {
      getCenter().convertCancelJob(id)
    },
    convertCancelAll: async () => {
      getCenter().convertCancelAll()
    },
    convertClearFinished: async () => {
      getCenter().convertClearFinished()
    },
    convertRevealPath: async (_ctx, path: string) => getCenter().convertRevealPath(path),
    convertReadSource: async (_ctx, path: string) => getCenter().convertReadSource(path),
    convertReadChunk: async (_ctx, input: ConvertReadChunkInput) =>
      getCenter().convertReadChunk(input),
    convertWritePage: async (_ctx, input: ConvertWritePageInput) =>
      getCenter().convertWritePage(input),
    convertWritePdf: async (_ctx, input: ConvertWritePdfInput) =>
      getCenter().convertWritePdf(input),
    convertPrepareImage: async (_ctx, input: { jobId: string; path: string }) =>
      getCenter().convertPrepareImage(input),
    convertFinishJob: async (_ctx, input: ConvertFinishInput) =>
      getCenter().convertFinishJob(input)
  }
})

export default plugin
export type Api = typeof plugin.api
