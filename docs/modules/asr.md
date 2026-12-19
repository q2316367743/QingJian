# 去口误识别（ASR）

过滤页的「去口误」先在本机把声音转成带逐字时间的口播稿，再由 `findRetakes` / `dropRetakes` 找出并剪掉
说错重来的前一遍；字幕页也用同一个模型包与 sidecar 把本地音视频的说话转成字幕（详见 [subtitle.md](subtitle.md)）。
全部在本机完成，不上传声音；模型按需下载到插件私有数据目录 `models/asr-v1/`。
当前状态：模型清单/下载校验骨架、随包 sidecar 的 `asr` 子命令与纯逻辑单测已完成；**尚未真实下载
模型文件，也未实机运行识别推理**（见文末「未验证项」）。

## 模型包 `asr`（界面在过滤页叫「去口误组件」，字幕页叫「识别组件」）

在 `ModelManager` 的 `MODEL_PACK_IDS` 中加入 `asr`，`MODEL_DEFS.asr` 含 5 个文件（`model-defs.ts`）：

| 文件 | 大小（首选） | SHA-256 | 镜像顺序（依次重试） |
|---|---|---|---|
| `paraformer/model.int8.onnx` | `243_371_218` | `f36a0433bcf096bd6d6f11b80a3ac8bed110bdca632fe0d731df8d1a84475945` | modelscope `HZZSCIENCE`、modelscope `xnnehang`、hf-mirror、huggingface（`csukuangfj/sherpa-onnx-paraformer-zh-2023-09-14`） |
| `paraformer/tokens.txt` | `75_756` | `59aba8873a2ed1e122c25fee421e25f283b63290efbde85c1f01a853d83cb6e6` | 同上四个前缀 |
| `punct/model.onnx` | `75_519_198`（int8；也接受 `294_372_519`） | `65a3fb9f5ad7bfb96bf69e0dc4481df97f6ee60513c1d94ce981ba6effd524b1`（备用 `e93593a6dbd69a07f8734ef269dbe861a379755f8d1c8354719432116f2c44bd`） | modelscope `xuvisa/sherpa-onnx-punct-ct-transformer-zh-en-vocab272727` 的 `model.int8.onnx`；modelscope `csukuangfj/...-2024-04-12` 的 `model.onnx` |
| `punct/tokens.json` | `4_207_480` | `c960ab87bccea4aa15cf49a59f71973c2c330b46668048cd8da253749ec71ee3` | modelscope `xuvisa` 的 `tokens.json`、`csukuangfj` 的 `tokens.json` |
| `vad/silero_vad.onnx` | `643_854` | `9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6` | 复用 `SILERO_VAD` 三镜像（gh-proxy、ghproxy.net、GitHub Release） |

- 首选大小合计 `323_817_506` 字节（UI 文案「约 310MB」）；逐文件校验大小 + SHA-256，任一文件无效即
  状态未就绪，`startDownload('asr')` 依次补下缺失/无效文件，复用 `lib/downloadLease.ts` 的单一下载
  归属与 `.part-<随机>` 临时文件，取消不误删新尝试；事件仍为 `qj:model`（`packId: 'asr'`）。
- `asrPaths()`：5 个 `activePaths` 全有效才返回 `AsrPaths { model, tokens, punctModel, punctTokens, vad }`，
  否则 `null`（`service.ts` 见到未就绪直接提示，不阻断三模式）。
- 镜像 URL 此前仅用 `curl -sI` 核对过可达（未下载实文件，也未逐字节核对下载结果）；按约定避开 429/
  不可达地址。
- 界面：`ModelBar pack="asr"` 与过滤页 `RetakePanel` 显示「去口误组件」「约 310 MB」、下载进度/取消/
  重新准备；字幕页按用途显示「识别组件」，未就绪时页面显示引导与下载按钮、「开始识别」不可用，不开始识别；
  过滤页模型未就绪时去口误开关不可开启，三模式与补录照常可用。

## 随包 sidecar：`asr` 子命令

`sidecar/src/asr.rs`，启动入口在 `main.rs` 检测第一个参数 `asr` 后交给 `asr::run(&args[2..])`：

```text
qingjian-separate asr <pcm> <model.onnx> <tokens.txt> <punct_model.onnx>
                       <punct_tokens.json> <silero_vad.onnx> <out.json>
```

- 参数个数必须为 7，否则 stderr「参数不正确」、退出码 2；输入是 ffmpeg 抽出的 16kHz 单声道 16-bit
  little-endian PCM（`filterAsrAudioArgs`）。
- 进度：stdout 按行 `PROGRESS <0..1>`（VAD 阶段占 0–10%，识别阶段按已处理语音采样占 10–100%）。
- 成功：结果写成 `<out.json>`：`{"lines":[{"text":"加了标点的整段","words":[{"start":0.1,"end":0.35,"text":"字"}]}]}`；
  困难/空结果也写出合法空清单。失败：中文结论写 stderr，退出码 1。
- 流程对齐飞剪 `services/asr/local_asr.dart`：
  1. `create_vad` 建 silero VAD（threshold 0.5、min_silence 0.15s、min_speech 0.25s、窗口 512、缓冲
     120s），30 秒一块喂入，drain 记录 `(start, end)` 采样区间，末尾 flush 再取。
  2. `group_speech`：相邻间隔 ≤0.6s 且合并后 ≤12s 的段合一组；`padded_range` 每段左右补最多 0.1s
     上下文（不超过与邻段间隔的一半）；`split_long` 对 >12s 的长段在中间三分之一最安静 50ms 处递归
     切开（≤12s）。
  3. `create_recognizer` 建离线 Paraformer（16kHz、80 维 fbank、greedy_search、线程数
     `clamp(available-1, 1, 4)`、`provider=cpu`），逐片识别，读取结果 JSON 的 `text`/`tokens`/`timestamps`，
     tokens 与 timestamps 等长时换算成带时间 Token，空文本跳过。
  4. `join_segments`：相邻 Raw 段间隔 ≤0.6s 且合计 ≤150 字时连成一段，调标点模型（`create_punctuation`，
     可选，失败不影响识别）加标点。
  5. `words_of_segment`：`@@` 延续 token 拼入当前词，词尾取 `max(start, min(next_start, start+0.6))`，
     `output_json` 写 JSON（字符串正确转义）。
- 共享 ASR 客户端 `src-dashou/features/shared/asrClient.ts`：`AsrPaths`、`parseAsrTranscript`（兼容
  `start/end/text` 与飞剪 `s/e/t` 简写）、`extractAsrPcm`（用宿主 ffmpeg 抽 16k 单声道 s16le PCM）与
  `runAsrSidecar`（调 sidecar `asr`，失败给中文结论）；音频参数在 `features/shared/asrArgs.ts` 的
  `asrAudioArgs`（`-map 0:a:0` 取第一音轨，保留原时间轴），过滤沿用 `filterAsrAudioArgs`。
- core `src-dashou/features/filter/asr.ts`：`listenFilterFile` 薄包装共享客户端，抽 PCM、调 sidecar（进度映射到 0.95）、
  读结果 JSON → `parseTranscript` → `findRetakes`；失败/取消抛出中文结论由服务降级。
- 字幕 core `src-dashou/features/subtitle/prepare.ts` / `run.ts` 复用同一客户端抽 PCM 与调 sidecar（进度映射到
  30–85%），再把转写结果交给 `features/asr/` 下的纯规则（数字规范化、常用词、口播稿对齐、断句、可选 AI 校对与 SRT/TXT 导出）；详见 [subtitle.md](subtitle.md)。

## 构建与单测

- `sidecar/` 构建依赖 `sherpa-onnx-sys = "2.0.4"` 的静态库（首次编译按 `build.rs` 从 GitHub Release
  下载）；重新构建后需同步复制到 `src-dashou/binaries/qingjian-separate-macos-arm64`（`.gitignore`
  忽略，不提交）。
- 字幕规则新增 27 项 `node --test` 单测（`features/asr/rules.test.ts`、`align.test.ts`、`proofread.test.ts`
  与 `features/subtitle/export.test.ts`、`files.test.ts`），覆盖数字规范化、常用词、断句（长度约束与禁用行首 / 行尾字）、
  转写与字幕行、口播稿对齐、AI 校对解析 / 校验 / 批量 / 记录（含模型名为空）、SRT/TXT 导出与取消清理、口播稿严格
  UTF-8 读取与非 UTF-8 / 空稿结论、拖入归类与音频扩展名一致。
- `cargo test --release` 当前 14 项全部通过：`asr.rs` 7 项（PCM 转换、语音分组、补边、长段切分、识别
  JSON 解析、延续 token 拼词与词尾夹取、输出 JSON 转义）+ `denoise`/`vad` 7 项。
- 当前 release 二进制约 20,042,768 字节，SHA-256 `3b79b56d564e4aba5637b15184559d3e067b51b08113a335c6f5ee0218225b5a`，
  与 `src-dashou/binaries/qingjian-separate-macos-arm64` 一致。

## 未验证项与降级

- 未下载 5 个 ASR 模型文件，未在真机执行 sherpa-onnx Paraformer/标点推理，因此真实识别准确率、
  耗时、内存与输出 JSON 字段名均等待实机验证；下载校验流程仅有既有单元测试与镜像可达性核对。
- 模型未就绪：去口误开关不可启用，过滤页引导准备组件，三模式去停顿与补录完全可用；字幕页「开始识别」
  不可用，模型就绪后才能开始识别。
- 字幕识别与 AI 校对的真实运行时（ffmpeg 探无音轨 / 多音轨、模型下载与实际推理、宿主 `ctx.ai.chat`、
  剪贴板写入权限）同样尚未真机验证，降级与未验证项见 [subtitle.md](subtitle.md)。
- 模型就绪但 ASR 失败/取消：`filterListen` 的 job 置失败文案「去口误暂时用不了，已跳过这一遍，仍可
  正常过滤。」并标记文件已听；`filterRun` 不会因口误失败而中止，按当前停顿与补录继续出片。
