import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { PluginContext } from '@dashou/core'
import type { FfmpegBridge } from '../../ffmpeg.ts'
import type { ModelManager } from '../../model.ts'
import type { ReviewState } from '../../contracts/review.ts'
import { ReviewService } from './service.ts'

const PROBE_LOG = [
  "Input #0, wav, from 'a.wav':",
  '  Duration: 00:00:10.00, start: 0.000000, bitrate: 128 kb/s',
  '  Stream #0:0: Audio: mp3, 16000 Hz, mono, s16, 128 kb/s'
].join('\n')

const SOUND_LOG = [
  '[Parsed_ebur128_0 @ 0x2] Summary:',
  '  Integrated loudness:',
  '    I:         -16.0 LUFS',
  '  Loudness range:',
  '    LRA:         5.0 LU',
  '  True peak:',
  '    Peak:       -1.5 dBFS'
].join('\n')

const ASR_PATHS = {
  model: '/models/asr/model.onnx',
  tokens: '/models/asr/tokens.txt',
  punctModel: '/models/asr/punct.onnx',
  punctTokens: '/models/asr/punct.txt',
  vad: '/models/asr/vad.onnx'
}

interface TestEnv {
  service: ReviewService
  dir: string
  emitted: ReviewState[]
  files: { a: string; b: string }
  cleanup: () => Promise<void>
}

function makeBridge(): FfmpegBridge {
  const bridge = {
    run: async (args: string[]) => {
      if (args.length === 3 && args[1] === '-i') return { code: 0, logs: PROBE_LOG }
      if (args.some((arg) => arg.includes('ebur128'))) return { code: 0, logs: SOUND_LOG }
      if (args.includes('s16le')) return { code: 0, logs: '' }
      return { code: 0, logs: '' }
    }
  }
  return bridge as unknown as FfmpegBridge
}

async function createEnv(options: { asrReady?: boolean; spawnFails?: boolean } = {}): Promise<TestEnv> {
  const dir = await mkdtemp(join(tmpdir(), 'qingjian-review-service-'))
  const files = {
    a: join(dir, 'a.wav'),
    b: join(dir, 'b.wav')
  }
  await writeFile(files.a, 'audio')
  await writeFile(files.b, 'audio')
  const stored = new Map<string, unknown>()
  const rawCtx = {
    paths: { temp: join(dir, 'temp'), data: join(dir, 'data') },
    store: {
      get: async (key: string) => stored.get(key),
      set: async (key: string, value: unknown) => {
        stored.set(key, value)
      }
    },
    log: () => undefined,
    event: { listen: () => () => undefined },
    dialog: { open: async () => [] },
    shell: {
      spawn: async () => {
        if (options.spawnFails === true) throw new Error('无法启动随包程序')
        return 1
      },
      kill: async () => true
    }
  }
  const ctx = rawCtx as unknown as PluginContext
  const model = {
    asrPaths: () => (options.asrReady === true ? ASR_PATHS : null)
  } as unknown as ModelManager
  const emitted: ReviewState[] = []
  const service = new ReviewService(ctx, makeBridge(), model, (state) => emitted.push(state))
  await service.init()
  const cleanup = async (): Promise<void> => {
    await service.shutdown()
    await rm(dir, { recursive: true, force: true })
  }
  return { service, dir, emitted, files, cleanup }
}

async function waitIdle(service: ReviewService): Promise<void> {
  for (let i = 0; i < 400; i += 1) {
    if (!service.state().running) return
    await new Promise<void>((resolveWait) => setTimeout(resolveWait, 5))
  }
  throw new Error('审片任务没有结束')
}

test('服务重审：run() 换上新的条目并正常推进', async () => {
  const env = await createEnv()
  try {
    const collected = await env.service.collectPaths({ paths: [env.files.a] })
    assert.equal(collected.added, 1)
    await waitIdle(env.service)
    const before = env.service.state()
    assert.equal(before.phase, 'reviewed')
    assert.equal(before.items[0].stage, 'done')
    const oldId = before.items[0].id

    const pending = env.service.run()
    const during = env.service.state()
    assert.equal(during.phase, 'reviewing')
    assert.equal(during.items.length, 1)
    assert.notEqual(during.items[0].id, oldId)
    await pending
    await waitIdle(env.service)

    const after = env.service.state()
    assert.equal(after.phase, 'reviewed')
    assert.equal(after.items.length, 1)
    assert.equal(after.items[0].id, during.items[0].id)
    assert.equal(after.items[0].stage, 'done')
    assert.equal(after.items[0].words, 'noModel')
    assert.equal(env.emitted.at(-1)?.items[0]?.id, after.items[0].id)
  } finally {
    await env.cleanup()
  }
})

test('服务口播开关：关掉后收起口播没查，重新打开后补听', async () => {
  const env = await createEnv({ asrReady: false })
  try {
    await env.service.collectPaths({ paths: [env.files.a] })
    await waitIdle(env.service)
    assert.equal(env.service.state().items[0].words, 'noModel')
    assert.equal(env.service.state().items[0].wordsChecked, false)

    await env.service.setWords({ enabled: false })
    const off = env.service.state()
    assert.equal(off.wordsOn, false)
    assert.equal(off.items[0].words, 'none')
    assert.equal(off.items[0].wordsChecked, true)
    assert.equal(env.emitted.at(-1)?.items[0]?.words, 'none')

    await env.service.listenAgain()
    assert.equal(env.service.state().items[0].words, 'none')

    await env.service.setWords({ enabled: true })
    await waitIdle(env.service)
    const again = env.service.state()
    assert.equal(again.wordsOn, true)
    assert.equal(again.items[0].words, 'noModel')
  } finally {
    await env.cleanup()
  }
})

test('服务清空：清掉当前条目回到空态，保留口播设置并能审下一批', async () => {
  const env = await createEnv()
  try {
    await env.service.collectPaths({ paths: [env.files.a] })
    await waitIdle(env.service)
    await env.service.setWords({ enabled: false, ignored: ['最'] })

    env.service.clear()
    const cleared = env.service.state()
    assert.equal(cleared.phase, 'idle')
    assert.equal(cleared.running, false)
    assert.equal(cleared.progress, 0)
    assert.equal(cleared.message, '')
    assert.deepEqual(cleared.items, [])
    assert.equal(cleared.wordsOn, false)
    assert.deepEqual(cleared.ignored, ['最'])
    assert.equal(env.emitted.at(-1)?.phase, 'idle')
    assert.equal(env.emitted.at(-1)?.items.length, 0)

    const next = await env.service.collectPaths({ paths: [env.files.b] })
    assert.equal(next.added, 1)
    await waitIdle(env.service)
    assert.equal(env.service.state().phase, 'reviewed')
    assert.equal(env.service.state().items[0].name, 'b.wav')
  } finally {
    await env.cleanup()
  }
})

test('服务口播开关：关掉后收起口播没听成', async () => {
  const env = await createEnv({ asrReady: true, spawnFails: true })
  try {
    await env.service.collectPaths({ paths: [env.files.a] })
    await waitIdle(env.service)
    const done = env.service.state()
    assert.equal(done.items[0].words, 'failed')
    assert.equal(done.items[0].wordsChecked, false)

    await env.service.setWords({ enabled: false })
    const off = env.service.state()
    assert.equal(off.items[0].words, 'none')
    assert.equal(off.items[0].wordsChecked, true)
  } finally {
    await env.cleanup()
  }
})
