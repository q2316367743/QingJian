# 随包音频程序（sidecar）

`sidecar/` 是独立的 Rust 二进制工程，产出 `qingjian-separate`，打包进插件后由 core 通过
`ctx.shell.spawn('binaries/qingjian-separate', ...)` 启动。同一个程序承载四种推理：

- 无子命令时：人声分离（`sidecar/src/main.rs`，sherpa-onnx 源分离接口）。
- 第一个参数为 `denoise` 时：降噪子命令（`sidecar/src/denoise.rs`，sherpa-onnx 在线降噪 DPDFNet 模型）。
- 第一个参数为 `vad` 时：说话占比子命令（`sidecar/src/vad.rs`，sherpa-onnx silero VAD 接口），供整理
  判断口播 / 成片。
- 第一个参数为 `asr` 时：去口误识别子命令（`sidecar/src/asr.rs`，sherpa-onnx VAD + Paraformer 离线识别
  + 标点模型），详见下节与 [asr.md](asr.md)。

源码由 `src-dashou/sidecar.ts` 包装为 `SidecarRunner`：程序名常量 `SIDECAR_PROGRAM =
'binaries/qingjian-separate'`，启动失败时给用户的结论式文案 `SIDECAR_UNAVAILABLE = '音频组件不可用，
请重新安装轻剪。'`（真实错误写入 core 日志 `随包程序启动失败（<program>）：<原因>`）。

## 依赖与链接

- `Cargo.toml` 依赖 `sherpa-onnx-sys = "2.0.4"`（默认开启 `static` feature），无其他 crate 依赖；
  release profile 为 `opt-level = 3`、`lto = "thin"`、`strip = true`、`panic = "abort"`。
- 官方 Rust 绑定没有源分离模块：`main.rs` 手写源分离的 C ABI 声明，并 `extern crate sherpa_onnx_sys as _;`
  强制链接该 sys crate 的静态库；`denoise.rs` 直接使用 `sherpa_onnx_sys` 的在线降噪类型。
- `build.rs`（crate 自带）首次构建会从 GitHub Release 下载 `sherpa-onnx-v2.0.4-osx-arm64-static-lib.tar.bz2`
  解压并输出 link 指令；离线环境可预置 `SHERPA_ONNX_LIB_DIR` 或 `SHERPA_ONNX_ARCHIVE_DIR`。

## 命令行协议

### 人声分离（默认）

```text
qingjian-separate <input.f32> <model.onnx> <out_dir> <vocals|accompaniment|both> <threads>
```

- 参数个数必须为 5（不含程序名），否则 stderr 输出「参数不正确」，退出码 `2`。
- `mode` 必为 `vocals` / `accompaniment` / `both`，否则「分离模式不正确」；`threads` 解析为
  `1..32` 的整数，否则「线程数不正确」。
- 输入：44.1kHz、双声道、交错小端 `float32` PCM（`input.f32` 由 ffmpeg 解码得到）。
- 输出：`<out_dir>/vocals.f32`、`<out_dir>/accompaniment.f32`（按模式只写需要的那份），同样格式。
- 进度：stdout 每块输出一行 `PROGRESS <0.0000..1.0000>` 并 flush。
- 错误：stderr 写结论（中文），退出码 `1`（如「无法读取解码后的音频」「人声分离模型加载失败」
  「视频里没有可处理的声音」「无法保存分离结果」等）；成功退出码 `0`。

### 降噪（`denoise` 子命令）

```text
qingjian-separate denoise <in.f32> <model.onnx> <out.f32> <threads> [channels]
```

- 调用方（service）传入 `['denoise', in.f32, model.onnx, out.f32, threads, channels]`，即 `denoise`
  之后 5 个参数；`threads` 为 `clamp(availableParallelism() - 2, 2, 12)`，`channels` 为 1 或 2。
- `main.rs` 把 `&args[2..]` 交给 `denoise::run`：支持 4 个参数（省略 `channels`，默认 2，兼容旧调用）
  或 5 个参数；声道数读下标 4。
- 输入：48kHz、`channels` 声道、交错小端 `float32` PCM（ffmpeg 解码得到 `in.f32`）。
- 输出：同采样率、同长度、同声道数的 `float32` PCM（`out.f32`），由 ffmpeg 再编码回原容器格式。
- 进度：stdout 每读 1 秒（48000 帧）输出一行 `PROGRESS <0.0000..1.0000>` 并 flush。
- 退出码：参数个数不符 → stderr「参数不正确」；声道数不是 1/2 →「声道数不正确」；以上退出码 `2`。
  线程数不在 1..32 →「线程数不正确」，及其它运行失败（模型加载失败等）退出码 `1`；成功 `0`。
- 单测：`sidecar/src/denoise.rs` 的 `parse_channels` 覆盖默认 2 声道、显式 1/2 声道与非法值；
  `rules.test.ts` 覆盖 service 传给 sidecar 的参数顺序。

### 说话占比（`vad` 子命令）

```text
qingjian-separate vad <in.pcm> <model.onnx>
```

- 调用方（整理扫描 `scanner.ts`）传 `['vad', pcm, model]`，即 `vad` 之后 2 个参数；`main.rs` 把
  `&args[2..]` 交给 `vad::run`。参数个数不符时 stderr 输出「参数不正确」，退出码 `2`。
- 输入：16kHz、单声道、16-bit 小端 PCM（由整理扫描用 ffmpeg 抽前 90 秒得到）；模型为
  `vad/silero_vad.onnx`（643,854 字节，一次性下载并校验，见 `model.md`）。
- 输出：stdout 按行协议输出 `LOG SPEECH <0..1>`（6 位小数）；`SidecarTool` 去掉 `LOG ` 前缀后以
  `SPEECH <ratio>` 交给 `onLog`，整理扫描解析为说话占比。空输入（0 采样）输出 `LOG SPEECH 0.000000`。
- 退出码：参数不符 `2`；读取 PCM 失败 / 模型路径或创建失败等为 `1`（stderr 结论如「无法读取解码后的
  音频」「识别组件路径不正确」「识别组件暂时用不了」「识别组件加载失败」）；成功 `0`。
- 单测：`sidecar/src/vad.rs` 的 4 项覆盖空音频比例、比例截断、s16le 采样读取与参数个数检查。

### 去口误识别（`asr` 子命令）

```text
qingjian-separate asr <pcm> <model.onnx> <tokens.txt> <punct_model.onnx>
                       <punct_tokens.json> <silero_vad.onnx> <out.json>
```

- 调用方（`features/filter/asr.ts`）传 `['asr', pcm, ...paths 5 项, out]`，共 7 个参数；个数不符时 stderr
  「参数不正确」，退出码 `2`。输入为 16kHz 单声道 16-bit little-endian PCM。
- 流程：silero VAD 找语音段（30 秒分块）→ 合并短间隔 / 合并 ≤12s / 补边 0.1s / 长段在中间三分之一最安静
  50ms 处递归切到 ≤12s → Paraformer 离线识别（greedy、`provider=cpu`、线程数 `clamp(available-1,1,4)`）
  取 `tokens` + `timestamps` → 相邻间隔 ≤0.6s 且总字数 ≤150 时合并并用标点模型加标点（标点失败可省略）。
- 进度：stdout `PROGRESS <0..1>`（VAD 0–10%，识别 10–100%）。成功把 JSON 写到 `<out.json>`：
  `{"lines":[{"text":"整段带标点文本","words":[{"start":0.1,"end":0.35,"text":"字"}]}]}`，退出码 `0`；
  失败写中文结论到 stderr，退出码 `1`。`@@` 延续 token 会拼回同一词，词尾夹取到
  `max(start, min(next_start, start+0.6))`。
- 单测：`sidecar/src/asr.rs` 7 项覆盖 s16le→f32、语音分组/长段拆分、上下文补边、识别 JSON 解析、延续
  token 拼词与词尾夹取、输出 JSON 转义。

## stdout 行协议与 `SidecarTool`

core 侧 `src-dashou/lib/sidecarTool.ts` 的 `SidecarTool` 负责启动程序并收集事件：

- 监听宿主 `shell:stdout` / `shell:stderr` / `shell:exit`。宿主给 core 起进程时事件里的 `runId`
  为空串，所以一律按 `pid` 匹配；`spawn` 返回 pid 之前到达的事件先缓存（最多 64 条，超出丢弃最旧），
  pid 确定后回放。
- stdout 行协议：`PROGRESS <0..1>` → 回调 `onProgress`（截断到 0..1）；`LOG <文本>` → 回调
  `onLog`（去首尾空白）；其它行忽略。人声分离与降噪输出 `PROGRESS`，`vad` 输出 `LOG SPEECH <ratio>`，
  `SidecarTool` 交给 `onLog` 的文本为 `SPEECH <ratio>`。
- stderr：逐行追加到本次运行记录，按 UTF-8 字节上限 8 KB 保留尾部；超出时从开头裁掉并跳过残缺的
  多字节字符，保证不因中文字符超过字节上限或截断半个字符（供失败时写日志诊断）。
- 退出：resolve 为 `ToolOutcome { code, signal, stderr, aborted }`（`code` / `signal` 非数字时为
  `null`）。
- 取消：`signal` abort 时标记 `aborted` 并 `ctx.shell.kill(pid, { force: true })`；`killAll()` 用于
  退出时结束全部在跑进程。
- 启动失败：记录 error 日志并抛 `unavailableMessage`（人声分离、降噪与说话占比共用「音频组件不可用，
  请重新安装轻剪。」）。
- `sidecar.ts` 的 `SidecarRunner.run(args, { signal, onProgress, onLog?, onSpawn? })` 是对
  `SidecarTool.run(SIDECAR_PROGRAM, args, ...)` 的具名包装，`killAll()` 直接转发。

## FFI 结构体与函数（人声分离，sherpa-onnx 2.0.4 C API）

```c
SherpaOnnxOfflineSourceSeparationSpleeterModelConfig { const char *vocals; const char *accompaniment; }
SherpaOnnxOfflineSourceSeparationUvrModelConfig      { const char *model; }
SherpaOnnxOfflineSourceSeparationModelConfig {
  spleeter; uvr; int32_t num_threads; int32_t debug; const char *provider;
}
SherpaOnnxOfflineSourceSeparationConfig { model; }
```

- 创建时 `spleeter.vocals/accompaniment` 传空串、`uvr.model` 传模型路径、`provider = "cpu"`、`debug = 0`。
- 调用 `SherpaOnnxCreateOfflineSourceSeparation` 后查询 `GetOutputSampleRate`（须为 44100）与
  `GetNumberOfStems`（须 ≥ 2）。
- 每块：`SherpaOnnxOfflineSourceSeparationProcess(engine, channels, 2, len, 44100)`，
  返回 `SherpaOnnxSourceSeparationOutput { stems, num_stems, sample_rate }`；
  `stems[0]` 为 vocals、`stems[1]` 为 accompaniment，每个 stem 有 `samples[c]`、`num_channels`、`n`。
- RAII guard 负责销毁 engine 与 output。

## 人声分离分块算法

常量：

| 名称 | 值 | 含义 |
|---|---|---|
| `SAMPLE_RATE` | 44100 | 输入输出采样率 |
| `CALL` | `247 * 1024 = 252_928` | 每次交给模型的采样数 |
| `CONTEXT` | 4096 | 块前后额外上下文（结果丢弃） |
| `KEEP` | `CALL - 2 * CONTEXT = 244_736` | 每块真正保留的采样数（约 5.55 秒） |
| `FADE` | 1024 | 重叠区去接缝淡入淡出长度 |

循环 `pos` 从 0 开始，每次推进 `KEEP`：

1. `keep = min(total - pos, KEEP)`，`first = pos == 0`，`last = pos + keep >= total`，`len = keep + 2*CONTEXT`。
2. 读源区间 `[pos - CONTEXT, pos + keep + CONTEXT)`，越界部分补 0，存入左右声道缓冲。
3. 调 `Process` 得到人声 / 伴奏两条 stem。
4. 写入区间：`start = first ? 0 : -FADE`，`end = last ? keep : keep - FADE`；
   取 stem 的 `index = CONTEXT + t` 位置。
5. 非首块且 `t < FADE` 的重叠区：`i = t + FADE`，`w = i / (2*FADE)`，用上一块保存的 tail 值做
   `tail * (1 - w) + x * w` 渐变；每块结束后把 `[CONTEXT + keep - FADE, CONTEXT + keep + FADE)` 存作下一块的 tail。
6. 写文件并 flush，输出 `PROGRESS pos / total`。

`total` 为 `input.f32` 字节数除以 8（一帧左右各 4 字节）；`total == 0` 报「视频里没有可处理的声音」。

## 降噪算法（`sidecar/src/denoise.rs`）

对齐飞剪 `services/sound/denoiser.dart`：每个声道一个在线降噪器、1 秒一块、开头丢弃模型延迟、
结尾补推零采样并 flush，最后补写到与输入等长。

常量：

| 名称 | 值 | 含义 |
|---|---|---|
| `SAMPLE_RATE` | 48_000 | 输入输出采样率 |
| `CHUNK` | 48_000 | 每次喂给模型的帧数（1 秒） |
| `DELAY` | 1920 | 模型默认延迟（40ms），开头丢、结尾补推 |

- FFI（`sherpa_onnx_sys` 类型绑定）：
  - `OnlineSpeechDenoiserConfig { model: OfflineSpeechDenoiserModelConfig }`，其中
    `OfflineSpeechDenoiserModelConfig` 的 `gtcrn` 传空串、`dpdfnet.model` 传模型路径、
    `dpdfnet.attenuation_limit_db = 0.0`、`voxlock` 三个路径均为空串、`num_threads = threads`、
    `debug = 0`、`provider = "cpu"`；`voxlock` 为占位字段。
  - 每个声道调 `SherpaOnnxCreateOnlineSpeechDenoiser`，创建后校验
    `SherpaOnnxOnlineSpeechDenoiserGetSampleRate` 为 48000（否则报「降噪模型的采样率不是 48000（<rate>）」）。
  - 逐块调 `SherpaOnnxOnlineSpeechDenoiserRun(denoiser, samples, len, 48000)` 取
    `DenoisedAudio { samples, n, sample_rate }`；收尾先喂 1920 个零再调
    `SherpaOnnxOnlineSpeechDenoiserFlush`。
  - RAII guard 负责销毁每个降噪器与返回的音频缓冲。
- 每声道状态：`pending: VecDeque<f32>` 待写队列，`skip` 初始为 `DELAY`。收到模型输出后先丢掉开头
  `skip` 个采样，其余入 `pending`。
- 主循环：按 `frames = min(CHUNK, total_frames - read_frames)` 读交错块，拆成每声道单声道后喂模型；
  每块之后从各声道 `pending` 取公共可用帧数（`min len`）重新交错写入输出，进度 `read_frames / total_frames`。
- 收尾：各声道 `finish()`（补 1920 零 + flush），再按 `total_frames - written` 把剩余帧写出（缺位
  视为静音），确保输出与输入帧数一致。
- `frame_bytes = 4 * channels`，`total_frames = total_bytes / frame_bytes == 0` →「音频里没有可处理的声音」。
- 错误文案示例：「模型路径不正确」「推理配置不正确」「降噪模型加载失败」「降噪模型没有返回结果」
  「降噪结果为空」「降噪模型收尾失败」「无法读取解码后的音频」「无法保存降噪结果」。

## 说话占比算法（`sidecar/src/vad.rs`）

对齐飞剪 `features/tidy/tidy_scanner.dart` 的 `_speechRatio`，直接使用 `sherpa_onnx_sys` 的
`SileroVadModelConfig`、`VadModelConfig` 与 `VoiceActivityDetector`：

- 配置：`silero_vad.model` 为模型路径、`threshold = 0.5`、`min_silence_duration = 0.25`、
  `min_speech_duration = 0.25`、`window_size = 512`、`max_speech_duration = 30.0`；
  `sample_rate = 16000`、`num_threads = 1`、`provider = "cpu"`、`debug = 0`；
  `SherpaOnnxCreateVoiceActivityDetector(&config, 120.0)` 缓冲区 120 秒。
- 读取 `in.pcm` 后按 2 字节 little-endian `i16` 转为 `f32`（除以 32768）；按 512 采样窗口循环
  `SherpaOnnxVoiceActivityDetectorAcceptWaveform`，每块后反复取 `Front` 段统计 `(*segment).n` 并
  `Pop`；末尾 `Flush` 后再 drain 一次。
- 比例 `speech_samples / total_samples`，截断到 0..1；`total_samples == 0` 返回 0。RAII guard 负责
  销毁 detector。

## 构建与放置

```bash
pnpm build:sidecar
```

等价于在工程根运行：

```bash
cargo build --release --manifest-path sidecar/Cargo.toml --locked
mkdir -p src-dashou/binaries
cp sidecar/target/release/qingjian-separate src-dashou/binaries/qingjian-separate-macos-arm64
```

打包脚本按平台区分（原 `pnpm plugin:build` 已移除）：macOS 执行 `pnpm plugin:build:mac`，会先跑
`pnpm build:sidecars`（Rust sidecar + 运镜 Swift）再打包；Windows 执行 `pnpm plugin:build:win`，会先跑
`pnpm build:sidecars:win`（Rust `x86_64-pc-windows-msvc` + 运镜 C++17，须在 Windows 上构建）再打
`windows-x64` 包。

- 只依赖本机 `cargo` 与 Apple 工具链；本机是 `aarch64-apple-darwin`，产出直接是 arm64。人声分离、
  降噪、说话占比与去口误识别在同一个二进制内（`mod denoise; mod vad; mod asr;`），无需额外产物或
  `externalBin` 条目。
- 修改 Rust 后需执行 `cargo test --release` 验证，并用 `pnpm build:sidecar` 重新产出二进制再复制
  （`cargo test --release` 不会重写 `target/release/qingjian-separate`）；当前 `cargo test --release`
  14 项全过（`asr` 7 + `denoise` 3 + `vad` 4），release 二进制约 20,042,768 字节，SHA-256
  `3b79b56d564e4aba5637b15184559d3e067b51b08113a335c6f5ee0218225b5a`，与
  `src-dashou/binaries/qingjian-separate-macos-arm64` 一致。
- 开发版（`pnpm plugin:dev` / 开发者工具）解析 `<base>-<platform>-<arch>` 变体；打包时 CLI 按
  `--target` 选择变体并重命名为 base。
- 首次编译时间长且需要 GitHub Release 下载静态库；请确保网络可访问，或提前准备 `SHERPA_ONNX_LIB_DIR`。
- 改完 Rust 代码需重新复制产物；产物目录在 `.gitignore`，不提交。

## 多平台扩展

在 `src-dashou/binaries/` 放入对应变体即可：

- macOS Intel：`qingjian-separate-macos-x64`（需 `rustup target add x86_64-apple-darwin` 并在对应机器上构建）
- Windows x64：`qingjian-separate-windows-x64.exe`（需 MSVC 工具链）
- Linux x64/arm64：`qingjian-separate-linux-x64` / `qingjian-separate-linux-arm64`

同时更新 `plugin.json` 的 `platforms`、`build` 与 `bundle.externalBin` 说明，并分别执行
`pnpm plugin:build:mac`（`--target macos-arm64`）/ `pnpm plugin:build:win`（`--target windows-x64`）；
Windows 两个随包程序（`qingjian-separate-windows-x64.exe`、`yunjing-windows-x64.exe`）当前由
`build:sidecars:win` 在 Windows 上构建，其他目标需先手动构建对应变体再执行
`pnpm exec dashou-plugin build --target <platform>-<arch>`。

## 调试提示

- 单独跑 sidecar：先用 ffmpeg 手动生成 `input.f32`（人声分离 44.1kHz 双声道；降噪 48kHz 对应声道数）
  或 16kHz 单声道 s16le `input.pcm`，再执行二进制查看退出码、stderr 与 stdout 进度；降噪加 `denoise`
  子命令，说话占比加 `vad <in.pcm> <model.onnx>` 子命令，去口误加 `asr <pcm> <model.onnx> <tokens.txt>
  <punct_model.onnx> <punct_tokens.json> <silero_vad.onnx> <out.json>` 子命令。
- 出现「音频组件不可用，请重新安装轻剪。」：确认变体文件存在且有执行位；开发版 vs 安装版的文件名规则不同。
- 出现模型加载失败：确认人声分离模型是带 metadata 的 66,762,795 字节版本、降噪模型是 10,493,337 或
  10,596,848 字节版本且 SHA-256 匹配。
