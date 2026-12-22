import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  extractAudioArgs,
  extractOutputPath,
  isAlreadyThere,
  isAudioFile,
  isSilent,
  isSoundFile,
  isVideoFile,
  loudnessApplyArgs,
  loudnessFilter,
  loudnessMeasureArgs,
  parseLoudness,
  MIYIN_BATCH_FOLDER_PREFIX,
  soundOutputFor,
  soundOutputPath,
  separateDecodeArgs,
  separateEncodeArgs,
  separateOutputPaths,
  timestampedFolderName,
  denoiseChannels,
  denoiseDecodeArgs,
  denoiseEncodeArgs,
  denoiseSidecarArgs,
  keepsMusic,
  keepsVocals
} from './rules.ts'
import { parseProbe } from './probeParse.ts'
import { attemptPartPath, createDownloadLease } from '../../lib/downloadLease.ts'
import { fsConclusion, shouldFallbackLink } from '../../lib/fsPolicy.ts'
import { copyOutput, writeOutput } from '../../lib/fsUtil.ts'
import { CanceledError, conclusionText } from '../../lib/util.ts'

function inOrder(haystack: string[], needles: string[], label: string): void {
  let from = 0
  for (const needle of needles) {
    const index = haystack.indexOf(needle, from)
    assert.notEqual(index, -1, `${label} 缺少 ${needle}（从 ${from} 起）：${haystack.join(' ')}`)
    from = index + 1
  }
}

test('文件类型识别不区分大小写', () => {
  assert.equal(isSoundFile('a.MP4'), true)
  assert.equal(isSoundFile('a.flac'), true)
  assert.equal(isSoundFile('a.png'), false)
  assert.equal(isVideoFile('/a/B.MP4'), true)
  assert.equal(isAudioFile('/a/b.Flac'), true)
  assert.equal(isVideoFile('/a/b.txt'), false)
})

test('输出格式矩阵：视频保常见容器，音频尽量原格式，高位深保留', () => {
  for (const ext of ['.mp4', '.mov', '.m4v']) {
    const output = soundOutputFor(`/a/片子${ext}`)
    assert.equal(output.extension, ext)
    assert.equal(output.video, true)
    inOrder(output.audioArgs, ['-c:a', 'aac'], ext)
  }
  assert.equal(soundOutputFor('/a/x.MKV').extension, '.mkv')
  assert.equal(soundOutputFor('/a/x.avi').extension, '.mkv')
  assert.equal(soundOutputFor('/a/x.wmv').video, true)
  assert.equal(soundOutputFor('/a/x.mp3').extension, '.mp3')
  assert.equal(soundOutputFor('/a/x.m4a').extension, '.m4a')
  assert.equal(soundOutputFor('/a/x.aac').extension, '.m4a')
  assert.equal(soundOutputFor('/a/x.opus').extension, '.opus')
  assert.equal(soundOutputFor('/a/x.wav').audioArgs.includes('pcm_s16le'), true)
  assert.equal(soundOutputFor('/a/x.wav', { bits: 24 }).audioArgs.includes('pcm_s24le'), true)
  assert.equal(soundOutputFor('/a/x.flac', { bits: 24 }).audioArgs.includes('s32'), true)
  assert.equal(soundOutputFor('/a/x.wma').extension, '.wav')
  assert.equal(soundOutputFor('/a/x.wav').video, false)
})

test('soundOutputPath：后缀、冲突序号、不盖掉源文件与含点号文件名', () => {
  const free = (): boolean => false
  assert.equal(
    soundOutputPath('/in/采访.mp4', '/out', { action: 'denoise', extension: '.mp4', taken: free }),
    join('/out', '采访_降噪.mp4')
  )
  assert.equal(
    soundOutputPath('/in/a.wav', '/out', {
      action: 'loudness',
      extension: '.wav',
      taken: (candidate) => candidate === join('/out', 'a_音量统一.wav')
    }),
    join('/out', 'a_音量统一_1.wav')
  )
  assert.equal(
    soundOutputPath('/out/a.wav', '/out', { action: 'extract', extension: '.wav', taken: free }),
    join('/out', 'a_1.wav'),
    '无后缀动作的成品路径等于源文件时也要让开'
  )
  assert.equal(
    soundOutputPath('/in/第1集.v1.2.采访.final.mp4', '/out', {
      action: 'loudness',
      extension: '.mp4',
      taken: free
    }),
    join('/out', '第1集.v1.2.采访.final_音量统一.mp4')
  )
})

test('extractOutputPath：同批撞名与源文件避让', () => {
  const taken = (candidate: string): boolean =>
    candidate === join('/out', '1.wav') || candidate === join('/out', '1 [1].wav')
  assert.equal(
    extractOutputPath('/in/1.mp4', '/out', { extension: '.wav', taken }),
    join('/out', '1 [2].wav')
  )
  assert.equal(
    extractOutputPath('/out/a.wav', '/out', { extension: '.wav', taken: () => false }),
    join('/out', 'a [1].wav')
  )
  assert.equal(
    extractOutputPath('/in/a.b.c.mp4', '/out', { extension: '.wav', taken: () => false }),
    join('/out', 'a.b.c.wav')
  )
})

test('提取音频参数与批量目录前缀', () => {
  const args = extractAudioArgs({ input: 'in.mp4', output: 'out.wav' })
  inOrder(args, ['-i', 'in.mp4', '-vn', '-sn', '-dn'], 'wav')
  inOrder(args, ['-af', 'aresample=async=1:first_pts=0'], 'wav')
  inOrder(args, ['-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', '-rf64', 'auto'], 'wav')
  assert.equal(args.at(-1), 'out.wav')

  const mp3 = extractAudioArgs({ input: 'in.mp4', output: 'out.mp3', format: 'mp3' })
  inOrder(mp3, ['-vn', '-af', 'aresample=async=1:first_pts=0', '-acodec', 'libmp3lame'], 'mp3')
  const flac = extractAudioArgs({ input: 'in.mp4', output: 'o.flac', format: 'flac', sourceBits: 24 })
  inOrder(flac, ['-c:a', 'flac', '-sample_fmt', 's32'], 'flac')
  const opus = extractAudioArgs({ input: 'in.mp4', output: 'o.opus', format: 'opus' })
  assert.equal(opus.filter((item) => item === '-af').length, 1)
  const af = opus[opus.indexOf('-af') + 1]
  assert.equal(af.startsWith('aresample=async=1:first_pts=0,aformat='), true)
  assert.equal(extractAudioArgs({ input: 'in.mp4', output: 'o.wav', format: 'wav' }).includes('pcm_s16le'), true)
  assert.equal(
    timestampedFolderName(MIYIN_BATCH_FOLDER_PREFIX, new Date(2026, 10, 29, 8, 5, 3)),
    '非丨觅音导出_20261129_080503'
  )
})

test('parseLoudness：读取日志 JSON、静音与坏输出', () => {
  const log = `
[Parsed_loudnorm_0 @ 0x600] 
{
\t"input_i" : "-27.61",
\t"input_tp" : "-9.04",
\t"input_lra" : "5.30",
\t"input_thresh" : "-38.10",
\t"output_i" : "-16.58",
\t"output_tp" : "-1.50",
\t"output_lra" : "4.40",
\t"output_thresh" : "-27.02",
\t"normalization_type" : "dynamic",
\t"target_offset" : "0.58"
}
`
  const stats = parseLoudness(log)
  assert.ok(stats)
  assert.deepEqual(
    [stats.integrated, stats.truePeak, stats.range, stats.threshold, stats.offset],
    [-27.61, -9.04, 5.3, -38.1, 0.58]
  )
  assert.equal(isSilent(stats), false)
  assert.equal(isAlreadyThere(stats), false)
  assert.equal(parseLoudness('没有结果'), null)
  assert.equal(parseLoudness('{ "input_i" : "abc" }'), null)
  assert.equal(parseLoudness('{ "input_i": "-16" }'), null)

  const silent = parseLoudness(log.replace('-27.61', '-inf').replace('-9.04', '-inf'))
  assert.ok(silent)
  assert.equal(isSilent(silent), true)
  assert.equal(isSilent({ integrated: -70, truePeak: -2, range: 5, threshold: -26, offset: 0 }), true)
})

test('alreadyThere 边界：响度半单位内且峰值不超标', () => {
  const base = { range: 5, threshold: -26, offset: 0 }
  assert.equal(isAlreadyThere({ ...base, integrated: -16.3, truePeak: -2 }), true)
  assert.equal(isAlreadyThere({ ...base, integrated: -16.3, truePeak: -0.2 }), false)
  assert.equal(isAlreadyThere({ ...base, integrated: -16.3, truePeak: -1.4 }), true, '峰值等于 -1.4 仍算达标')
  assert.equal(isAlreadyThere({ ...base, integrated: -16.3, truePeak: -1.3 }), false, '峰值 -1.3 超限')
  assert.equal(isAlreadyThere({ ...base, integrated: -15.6, truePeak: -2 }), true)
  assert.equal(isAlreadyThere({ ...base, integrated: -15.5, truePeak: -2 }), false, '差值正好 0.5 需要处理')
})

test('loudnessFilter 与 loudnessApplyArgs', () => {
  const stats = parseLoudness(`{ "input_i": "-27.61", "input_tp": "-9.04", "input_lra": "5.30", "input_thresh": "-38.10", "target_offset": "0.58" }`)
  assert.ok(stats)
  const filter = loudnessFilter(stats)
  assert.equal(filter.includes('measured_I=-27.61'), true)
  assert.equal(filter.includes('linear=true'), true)
  assert.equal(filter.includes('LRA=7.00'), true)
  const wide = { ...stats, range: 18.4 }
  assert.equal(loudnessFilter(wide).includes('LRA=18.40'), true)
  assert.equal(loudnessFilter({ ...stats, range: 99 }).includes('LRA=50.00'), true)

  const video = loudnessApplyArgs({
    input: '/in/a.mp4',
    output: '/out/a.mp4',
    stats,
    format: soundOutputFor('/in/a.mp4'),
    sampleRate: 44100
  })
  inOrder(video, ['-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy'], '视频')
  inOrder(video, ['-ar', '44100'], '视频')
  const audio = loudnessApplyArgs({
    input: '/in/a.opus',
    output: '/out/a.opus',
    stats,
    format: soundOutputFor('/in/a.opus'),
    sampleRate: 44100
  })
  assert.equal(audio.includes('-vn'), true)
  inOrder(audio, ['-ar', '48000'], 'OPUS 只有 48kHz')
  assert.equal(loudnessMeasureArgs('/in/a.mp4').at(-1), '-')
})

test('人声分离：解码、存回与成对命名', () => {
  inOrder(
    separateDecodeArgs({ input: '/in/a.mp4', output: '/tmp/a.f32' }),
    ['-ac', '2', '-ar', '44100', '-f', 'f32le'],
    '分离解码'
  )
  const encode = separateEncodeArgs({ pcm: '/tmp/v.f32', output: '/out/a_人声.wav' })
  inOrder(encode, ['-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', '/tmp/v.f32'], '分离编码')
  assert.equal(encode.includes('pcm_s16le'), true)

  const free = separateOutputPaths('/in/歌.mp3', '/out', { taken: () => false })
  assert.deepEqual(free, {
    vocals: join('/out', '歌_人声.wav'),
    music: join('/out', '歌_伴奏.wav'),
    videoVocals: null,
    videoMusic: null
  })
  const clash = separateOutputPaths('/in/歌.mp3', '/out', {
    taken: (candidate) => candidate === join('/out', '歌_伴奏.wav')
  })
  assert.deepEqual(clash, {
    vocals: join('/out', '歌_1_人声.wav'),
    music: join('/out', '歌_1_伴奏.wav'),
    videoVocals: null,
    videoMusic: null
  })
  const self = separateOutputPaths('/out/歌_人声_人声.wav', '/out', { taken: () => false })
  assert.equal(self.vocals, join('/out', '歌_人声_人声_人声.wav'))

  const onlyMusicTaken = (candidate: string): boolean => candidate === join('/out', '歌_伴奏.wav')
  assert.equal(
    separateOutputPaths('/in/歌.mp3', '/out', { taken: onlyMusicTaken, mode: 'vocals' }).vocals,
    join('/out', '歌_人声.wav')
  )
  assert.equal(
    separateOutputPaths('/in/歌.mp3', '/out', { taken: onlyMusicTaken, mode: 'music' }).music,
    join('/out', '歌_1_伴奏.wav')
  )
  assert.equal(keepsVocals('vocals'), true)
  assert.equal(keepsMusic('vocals'), false)
  assert.equal(keepsVocals('both') && keepsMusic('both'), true)
})

test('降噪：声道选择与解码编码参数', () => {
  assert.equal(denoiseChannels(1), 1)
  assert.equal(denoiseChannels(2), 2)
  assert.equal(denoiseChannels(6), 2)
  assert.equal(denoiseChannels(null), 2)
  assert.equal(denoiseChannels(undefined), 2)

  const decode = denoiseDecodeArgs({ input: '/in/a.mp4', output: '/tmp/a.f32', channels: 2 })
  inOrder(decode, ['-ac', '2', '-ar', '48000', '-f', 'f32le'], '降噪解码')
  const video = denoiseEncodeArgs({
    source: '/in/a.mov',
    pcm: '/tmp/o.f32',
    output: '/out/a.mov',
    channels: 2,
    format: soundOutputFor('/in/a.mov')
  })
  inOrder(
    video,
    ['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '/tmp/o.f32', '-i', '/in/a.mov'],
    '降噪视频编码'
  )
  inOrder(video, ['-map', '1:v:0', '-map', '0:a:0', '-c:v', 'copy'], '降噪视频映射')
  const audio = denoiseEncodeArgs({
    source: '/in/a.wav',
    pcm: '/tmp/o.f32',
    output: '/out/a.wav',
    channels: 1,
    format: soundOutputFor('/in/a.wav')
  })
  assert.equal(audio.filter((item) => item === '-i').length, 1)
})


test('降噪子命令参数：子命令与参数顺序对齐 sidecar', () => {
  const argv = denoiseSidecarArgs({
    input: '/tmp/in.f32',
    model: '/models/denoise/dpdfnet.onnx',
    output: '/tmp/out.f32',
    threads: 4,
    channels: 1
  })
  assert.deepEqual(argv, [
    'denoise',
    '/tmp/in.f32',
    '/models/denoise/dpdfnet.onnx',
    '/tmp/out.f32',
    '4',
    '1'
  ])
  assert.equal(argv.length, 6)
  // main.rs 去掉程序路径与 denoise 子命令后，denoise.rs 收到 5 个参数，声道在第 5 个（索引 4）
  const sidecarArgs = argv.slice(1)
  assert.equal(sidecarArgs.length, 5)
  assert.equal(sidecarArgs[4], '1')
  assert.equal(denoiseSidecarArgs({
    input: 'i',
    model: 'm',
    output: 'o',
    threads: 2,
    channels: 2
  })[5], '2')
})

test('媒体探测解析：时长、音频流、声道、采样率与位数', () => {
  const stereo = [
    'Input #0, mov,mp4,m4a,3gp,3g2,mj2, from x.mp4:',
    '  Duration: 00:01:02.50, start: 0.000000, bitrate: 1200 kb/s',
    '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s'
  ].join('\n')
  const parsed = parseProbe(stereo)
  assert.deepEqual(parsed, {
    durationSeconds: 62.5,
    hasAudio: true,
    channels: 2,
    sampleRate: 48000,
    bits: null
  })

  const mono = 'Stream #0:0: Audio: pcm_s24le, 44100 Hz, mono, s32, 705 kb/s'
  const monoParsed = parseProbe(mono)
  assert.equal(monoParsed?.hasAudio, true)
  assert.equal(monoParsed?.durationSeconds, null)
  assert.equal(monoParsed?.channels, 1)
  assert.equal(monoParsed?.sampleRate, 44100)
  assert.equal(monoParsed?.bits, 24)

  const videoOnly = 'Input #0, matroska\n  Duration: 00:00:03.20, start: 0.000000\n  Stream #0:0: Video: h264'
  const videoParsed = parseProbe(videoOnly)
  assert.equal(videoParsed?.hasAudio, false)
  assert.equal(videoParsed?.durationSeconds, 3.2)
  assert.equal(videoParsed?.channels, null)

  assert.equal(parseProbe('no media info'), null)
})

test('错误结论映射：中文结论不露系统错误码、英文与路径', () => {
  const codes = [
    'EEXIST', 'ENOENT', 'EACCES', 'EPERM', 'EROFS', 'ENOSPC', 'EDQUOT',
    'EIO', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL', 'EXDEV', 'EMFILE', 'ENFILE', 'UNKNOWN'
  ]
  for (const code of codes) {
    const message = fsConclusion(code)
    assert.match(message, /[\u4e00-\u9fff]/, `${code} 应有中文结论`)
    assert.equal(message.includes(code), false, `${code} 不应露出错误码`)
    assert.equal(/[A-Za-z/]/.test(message), false, `${code} 不应露出英文或路径`)
  }
  for (const code of ['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL', 'EXDEV', 'EPERM']) {
    assert.equal(shouldFallbackLink(code), true, `${code} 应回退到独占复制`)
  }
  assert.equal(shouldFallbackLink('EEXIST'), false)
  assert.equal(shouldFallbackLink('ENOENT'), false)

  assert.equal(conclusionText(new Error('处理失败，请重试。')), '处理失败，请重试。')
  const systemError = Object.assign(new Error('ENOENT: no such file /tmp/a'), { code: 'ENOENT' })
  assert.equal(conclusionText(systemError), '处理失败，请重试。')
  assert.equal(conclusionText(new Error('Permission denied')), '处理失败，请重试。')
})

test('模型下载归属：取消回收自己的尝试，重下使用独立临时文件且不受旧任务影响', () => {
  const lease = createDownloadLease()
  const firstPart = attemptPartPath('/models/denoise/model.onnx', 'aaa111')
  const secondPart = attemptPartPath('/models/denoise/model.onnx', 'bbb222')
  assert.notEqual(firstPart, secondPart)
  assert.equal(firstPart, '/models/denoise/model.onnx.part-aaa111')

  const firstAbort = new AbortController()
  const first = lease.acquire('denoise', firstAbort, firstPart)
  assert.ok(first)
  assert.equal(lease.acquire('denoise', new AbortController(), secondPart), null)
  assert.equal(lease.owns(first), true)

  const canceled = lease.cancel('denoise')
  assert.equal(canceled, first)
  assert.equal(canceled?.partPath, firstPart)
  assert.equal(lease.owns(first), false)
  assert.equal(lease.current(), null)

  const secondAbort = new AbortController()
  const second = lease.acquire('denoise', secondAbort, secondPart)
  assert.ok(second)
  assert.equal(lease.owns(first), false)
  assert.equal(lease.owns(second), true)
  assert.equal(lease.release(first), false, '旧尝试不应释放新任务')
  assert.equal(lease.owns(second), true)
  assert.equal(lease.cancel('separate'), null, '取消不对应模型包不应影响当前任务')
  assert.equal(lease.owns(second), true)
  assert.equal(lease.release(second), true)
  assert.equal(lease.current(), null)
})

test('原子写入：成品落盘、冲突不覆盖、取消清理临时文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qingjian-fs-'))
  try {
    const finalPath = join(dir, '结果.wav')
    await writeOutput(finalPath, async (tempPath) => {
      await writeFile(tempPath, 'ok')
    })
    assert.equal(await readFile(finalPath, 'utf8'), 'ok')
    assert.deepEqual(await readdir(dir), ['结果.wav'])

    const conflict = writeOutput(finalPath, async (tempPath) => {
      await writeFile(tempPath, 'new')
    })
    await assert.rejects(conflict, /同名文件已存在/)
    assert.equal(await readFile(finalPath, 'utf8'), 'ok')
    assert.deepEqual(await readdir(dir), ['结果.wav'])

    const copied = join(dir, '副本.wav')
    await copyOutput(finalPath, copied)
    assert.equal(await readFile(copied, 'utf8'), 'ok')
    await assert.rejects(copyOutput(join(dir, '不存在.wav'), join(dir, '缺失.wav')), /找不到相关文件/)

    const controller = new AbortController()
    controller.abort()
    const canceled = join(dir, '取消.wav')
    await assert.rejects(
      writeOutput(
        canceled,
        async (tempPath) => {
          await writeFile(tempPath, 'half')
        },
        controller.signal
      ),
      (error: unknown) => error instanceof CanceledError
    )
    const entries = await readdir(dir)
    assert.equal(entries.includes('取消.wav'), false)
    assert.equal(entries.some((name) => name.startsWith('非剪写入中_')), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('原子写入：commit 完成后才取消会删掉成品并抛取消', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'qingjian-fs-'))
  try {
    const finalPath = join(dir, '提交后取消.wav')
    let checks = 0
    const controller = new AbortController()
    const delayed = new Proxy(controller.signal, {
      get(target, prop) {
        if (prop === 'aborted') {
          checks += 1
          return checks >= 2
        }
        return Reflect.get(target, prop, target)
      }
    })
    await assert.rejects(
      writeOutput(
        finalPath,
        async (tempPath) => {
          await writeFile(tempPath, 'done')
        },
        delayed
      ),
      (error: unknown) => error instanceof CanceledError
    )
    assert.equal(checks >= 2, true)
    assert.deepEqual(await readdir(dir), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
