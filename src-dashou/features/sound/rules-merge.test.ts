import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { separateMergeArgs, separateOutputPaths } from './rules.ts'

function inOrder(haystack: readonly string[], needles: readonly string[], label: string): void {
  let cursor = 0
  for (const needle of needles) {
    const found = haystack.indexOf(needle, cursor)
    assert.notEqual(found, -1, `${label} 缺少参数 ${needle}`)
    cursor = found + 1
  }
}

test('自动合成视频：按模式规划成片并与音频同组防重命名', () => {
  const withMusicVideo = separateOutputPaths('/in/片.mp4', '/out', {
    taken: (candidate) => candidate === join('/out', '片_伴奏.mp4'),
    mode: 'music',
    videoExtension: '.mp4'
  })
  assert.deepEqual(withMusicVideo, {
    vocals: join('/out', '片_1_人声.wav'),
    music: join('/out', '片_1_伴奏.wav'),
    videoVocals: null,
    videoMusic: join('/out', '片_1_伴奏.mp4')
  })
  const withVocalsVideo = separateOutputPaths('/in/片.mp4', '/out', {
    taken: (candidate) => candidate === join('/out', '片_人声.mp4'),
    mode: 'vocals',
    videoExtension: '.mp4'
  })
  assert.deepEqual(withVocalsVideo, {
    vocals: join('/out', '片_1_人声.wav'),
    music: join('/out', '片_1_伴奏.wav'),
    videoVocals: join('/out', '片_1_人声.mp4'),
    videoMusic: null
  })
  const withBoth = separateOutputPaths('/in/片.avi', '/out', {
    taken: (candidate) => candidate === join('/out', '片_伴奏.mkv'),
    mode: 'both',
    videoExtension: '.mkv'
  })
  assert.deepEqual(withBoth, {
    vocals: join('/out', '片_1_人声.wav'),
    music: join('/out', '片_1_伴奏.wav'),
    videoVocals: join('/out', '片_1_人声.mkv'),
    videoMusic: join('/out', '片_1_伴奏.mkv')
  })
  const bothFree = separateOutputPaths('/in/片.avi', '/out', {
    taken: () => false,
    mode: 'both',
    videoExtension: '.mkv'
  })
  assert.deepEqual(bothFree, {
    vocals: join('/out', '片_人声.wav'),
    music: join('/out', '片_伴奏.wav'),
    videoVocals: join('/out', '片_人声.mkv'),
    videoMusic: join('/out', '片_伴奏.mkv')
  })
})

test('自动合成视频：人声与配乐共用合成参数并按容器策略输出', () => {
  const mergeVocals = separateMergeArgs({
    source: '/in/片.mp4',
    audio: '/out/片_人声.wav',
    output: '/out/片_人声.mp4'
  })
  inOrder(
    mergeVocals,
    [
      '-i',
      '/in/片.mp4',
      '-i',
      '/out/片_人声.wav',
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-movflags',
      '+faststart',
      '/out/片_人声.mp4'
    ],
    '人声合成视频'
  )
  const mergeMusic = separateMergeArgs({
    source: '/in/片.mp4',
    audio: '/out/片_伴奏.wav',
    output: '/out/片_伴奏.mp4'
  })
  inOrder(
    mergeMusic,
    ['-i', '/out/片_伴奏.wav', '-map', '1:a:0', '-c:v', 'copy', '/out/片_伴奏.mp4'],
    '配乐合成视频'
  )
  const mergeMkv = separateMergeArgs({
    source: '/in/片.avi',
    audio: '/out/片_人声.wav',
    output: '/out/片_人声.mkv'
  })
  assert.equal(mergeMkv.includes('-movflags'), false)
})
