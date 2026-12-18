import type { ModelPackId } from './types'

export interface BareFile {
  size: number
  sha256: string
  metadata: Array<[string, string]>
}

export interface ModelFileDef {
  /** 模型目录下的相对路径 */
  path: string
  /** 可接受的「文件大小 → SHA-256」 */
  sizes: Record<number, string>
  urls: string[]
  bare?: BareFile
}

export interface PackDef {
  id: ModelPackId
  title: string
  files: ModelFileDef[]
  legacy?: { path: string; file: ModelFileDef }
  total: number
}

/** ONNX 文件元数据（metadata_props）条目字节：字段 14、长度、键、值；每项须短于 128 字节。 */
export function onnxMetadata(entries: Array<[string, string]>): Uint8Array {
  const out: number[] = []
  const encoder = new TextEncoder()
  for (const [key, value] of entries) {
    const k = Array.from(encoder.encode(key))
    const v = Array.from(encoder.encode(value))
    const body = [0x0a, k.length, ...k, 0x12, v.length, ...v]
    if (k.length > 127 || v.length > 127 || body.length > 127) {
      throw new Error(`说明信息太长：${key}`)
    }
    out.push(0x72, body.length, ...body)
  }
  return Uint8Array.from(out)
}

export const DPDFNET: ModelFileDef = {
  path: 'denoise/dpdfnet2_48khz_hr.onnx',
  sizes: {
    10493337: '7f0575a5cec0ba4ffd8f8bd657e06d007e4ccdd955d76faab922b9d3291dc14b',
    10596848: '0b399f8a58dc4d70d8cd97541f5c39869406145193b957d00a03b66070944928'
  },
  urls: [
    'https://hf-mirror.com/Ceva-IP/DPDFNet/resolve/main/onnx/dpdfnet2_48khz_hr.onnx',
    'https://huggingface.co/Ceva-IP/DPDFNet/resolve/main/onnx/dpdfnet2_48khz_hr.onnx',
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/dpdfnet2_48khz_hr.onnx'
  ]
}

/** 整理判断口播 / 成片用的 silero VAD（约 630 KB，与飞剪随包版本字节一致）。 */
export const SILERO_VAD: ModelFileDef = {
  path: 'vad/silero_vad.onnx',
  sizes: {
    643854: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'
  },
  urls: [
    'https://gh-proxy.com/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    'https://ghproxy.net/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx'
  ]
}

/**
 * sherpa-onnx 用的 UVR Voc_FT 末尾多了 305 字节说明信息；官方原版没有，下载到原版时
 * 补上 `onnxMetadata` 后与转好的版本字节一致（大小与 SHA-256 都相同）。
 */
export const VOC_FT: ModelFileDef = {
  path: 'separate/UVR-MDX-NET-Voc_FT.onnx',
  sizes: {
    66762795: 'e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d95a00fad4'
  },
  bare: {
    size: 66762490,
    sha256: '534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111',
    metadata: [
      ['model_type', 'UVR'],
      ['model_name', 'UVR-MDX-NET-Voc_FT'],
      ['sample_rate', '44100'],
      ['comment', 'This model is downloaded from https://github.com/TRvlvr/model_repo/releases'],
      ['n_fft', '6144'],
      ['center', '1'],
      ['window_type', 'hann'],
      ['win_length', '6144'],
      ['hop_length', '1024'],
      ['dim_t', '256'],
      ['dim_f', '3072'],
      ['dim_c', '4'],
      ['stems', '2']
    ]
  },
  urls: [
    'https://modelscope.cn/models/k2-fsa/sherpa-onnx-models/resolve/master/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
    'https://hf-mirror.com/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx',
    'https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx',
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/UVR-MDX-NET-Voc_FT.onnx',
    'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx'
  ]
}

const HF_PARAFORMER = 'csukuangfj/sherpa-onnx-paraformer-zh-2023-09-14/resolve/main'
const MS_PARAFORMER = [
  'https://modelscope.cn/models/HZZSCIENCE/sherpa-onnx-paraformer-zh-2023-09-14/resolve/master',
  'https://modelscope.cn/models/xnnehang/sherpa-onnx-paraformer-zh-2023-09-14/resolve/master'
]
const MS_PUNCT_INT8 = [
  'https://modelscope.cn/models/xuvisa/sherpa-onnx-punct-ct-transformer-zh-en-vocab272727/resolve/master'
]
const MS_PUNCT =
  'https://modelscope.cn/models/csukuangfj/sherpa-onnx-punct-ct-transformer-zh-en-vocab272727-2024-04-12/resolve/master'

const PARA_MODEL: ModelFileDef = {
  path: 'paraformer/model.int8.onnx',
  sizes: { 243371218: 'f36a0433bcf096bd6d6f11b80a3ac8bed110bdca632fe0d731df8d1a84475945' },
  urls: [
    ...MS_PARAFORMER.map((mirror) => `${mirror}/model.int8.onnx`),
    `https://hf-mirror.com/${HF_PARAFORMER}/model.int8.onnx`,
    `https://huggingface.co/${HF_PARAFORMER}/model.int8.onnx`
  ]
}

const PARA_TOKENS: ModelFileDef = {
  path: 'paraformer/tokens.txt',
  sizes: { 75756: '59aba8873a2ed1e122c25fee421e25f283b63290efbde85c1f01a853d83cb6e6' },
  urls: [
    ...MS_PARAFORMER.map((mirror) => `${mirror}/tokens.txt`),
    `https://hf-mirror.com/${HF_PARAFORMER}/tokens.txt`,
    `https://huggingface.co/${HF_PARAFORMER}/tokens.txt`
  ]
}

const PUNCT_MODEL: ModelFileDef = {
  path: 'punct/model.onnx',
  sizes: {
    75519198: '65a3fb9f5ad7bfb96bf69e0dc4481df97f6ee60513c1d94ce981ba6effd524b1',
    294372519: 'e93593a6dbd69a07f8734ef269dbe861a379755f8d1c8354719432116f2c44bd'
  },
  urls: [
    ...MS_PUNCT_INT8.map((mirror) => `${mirror}/model.int8.onnx`),
    `${MS_PUNCT}/model.onnx`
  ]
}

const PUNCT_TOKENS: ModelFileDef = {
  path: 'punct/tokens.json',
  sizes: { 4207480: 'c960ab87bccea4aa15cf49a59f71973c2c330b46668048cd8da253749ec71ee3' },
  urls: [...MS_PUNCT_INT8.map((mirror) => `${mirror}/tokens.json`), `${MS_PUNCT}/tokens.json`]
}

const ASR_VAD: ModelFileDef = {
  ...SILERO_VAD,
  path: 'vad/silero_vad.onnx'
}

function sumPrefered(files: readonly ModelFileDef[]): number {
  return files.reduce((sum, file) => sum + Number(Object.keys(file.sizes)[0] ?? 0), 0)
}

export const MODEL_DEFS: Record<'separate' | 'denoise' | 'vad' | 'asr', PackDef> = {
  separate: { id: 'separate', title: '人声分离模型', files: [VOC_FT], total: sumPrefered([VOC_FT]) },
  denoise: { id: 'denoise', title: '降噪模型', files: [DPDFNET], total: sumPrefered([DPDFNET]) },
  vad: { id: 'vad', title: '识别组件', files: [SILERO_VAD], total: sumPrefered([SILERO_VAD]) },
  asr: {
    id: 'asr',
    title: '去口误组件',
    files: [PARA_MODEL, PARA_TOKENS, PUNCT_MODEL, PUNCT_TOKENS, ASR_VAD],
    total: sumPrefered([PARA_MODEL, PARA_TOKENS, PUNCT_MODEL, PUNCT_TOKENS, ASR_VAD])
  }
}

export const ASR_PATHS = {
  model: 0,
  tokens: 1,
  punctModel: 2,
  punctTokens: 3,
  vad: 4
} as const
