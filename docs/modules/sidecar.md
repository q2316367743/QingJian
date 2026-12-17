# 随包分离程序（sidecar）

`sidecar/` 是独立的 Rust 二进制工程，产出 `qingjian-separate`，打包进插件后由 core 通过
`ctx.shell.spawn('binaries/qingjian-separate', ...)` 启动。

## 依赖与链接

- `Cargo.toml` 依赖 `sherpa-onnx-sys = "2.0.4"`（默认开启 `static` feature），无其他 crate 依赖。
- 官方 Rust 绑定没有源分离模块，`sidecar/src/main.rs` 手写 C ABI 声明，并 `extern crate sherpa_onnx_sys as _;`
  强制链接该 sys crate 的静态库。
- `build.rs`（crate 自带）首次构建会从 GitHub Release 下载 `sherpa-onnx-v2.0.4-osx-arm64-static-lib.tar.bz2`
  解压并输出 link 指令；离线环境可预置 `SHERPA_ONNX_LIB_DIR` 或 `SHERPA_ONNX_ARCHIVE_DIR`。

## 命令行协议

```text
qingjian-separate <input.f32> <model.onnx> <out_dir> <vocals|accompaniment|both> <threads>
```

- 输入：44.1kHz、双声道、交错小端 `float32` PCM（`input.f32` 由 ffmpeg 解码得到）。
- 输出：`<out_dir>/vocals.f32`、`<out_dir>/accompaniment.f32`（按模式只写需要的那份），同样格式。
- 进度：stdout 每块输出一行 `PROGRESS <0.0000..1.0000>` 并 flush。
- 错误：stderr 写结论（中文），退出码 `1`；参数个数不对退出码 `2`。
- 状态码：正常 `0`。

## FFI 结构体与函数（sherpa-onnx 2.0.4 C API）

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

## 分块推理算法（对齐非剪 separator.dart）

常量：

| 名称 | 值 | 含义 |
|---|---|---|
| `SAMPLE_RATE` | 44100 | 输入输出采样率 |
| `CALL` | `247 * 1024 = 252_928` | 每次交给模型的采样数 |
| `CONTEXT` | 4096 | 块前后额外上下文（结果丢弃） |
| `KEEP` | `CALL - 2 * CONTEXT = 252_816` | 每块真正保留的采样数（约 5.73 秒） |
| `FADE` | 1024 | 重叠区去接缝淡入淡出长度 |

循环 `pos` 从 0 开始，每次推进 `KEEP`：

1. `keep = min(total - pos, KEEP)`，`first = pos == 0`，`last = pos + keep >= total`，`len = keep + 2*CONTEXT`。
2. 读源区间 `[pos - CONTEXT, pos + keep + CONTEXT)`，越界部分补 0，存入左右声道缓冲。
3. 调 `Process` 得到人声 / 伴奏两条 stem。
4. 写入区间：`start = first ? 0 : -FADE`，`end = last ? keep : keep - FADE`；
   取 stem 的 `index = CONTEXT + t` 位置。
5. 非首块且 `t < FADE` 的重叠区：`i = t + FADE`，`w = i / (2*FADE)`，用上一块保存的 tail 值做
   `tail * (1 - w) + x * w` 渐变；每块结束后把 `[CONTEXT + keep - FADE, CONTEXT + keep + FADE)` 存作下一块的 tail。
6. 非末块写完后 flush，输出 `PROGRESS pos / total`。

`total` 为 `input.f32` 字节数除以 8（一帧左右各 4 字节）；`total == 0` 报「视频里没有可处理的声音」。

## 构建与放置

```bash
cd sidecar
cargo build --release
mkdir -p ../src-dashou/binaries
cp target/release/qingjian-separate ../src-dashou/binaries/qingjian-separate-macos-arm64
```

- 只依赖本机 `cargo` 与 Apple 工具链；本机是 `aarch64-apple-darwin`，产出直接是 arm64。
- 开发版（`pnpm plugin:dev` / 开发者工具）解析 `<base>-<platform>-<arch>` 变体；打包时 CLI 按
  `--target` 选择变体并重命名为 base。
- 首次编译时间长且需要 GitHub Release 下载静态库；请确保网络可访问，或提前准备 `SHERPA_ONNX_LIB_DIR`。
- 改完 Rust 代码需重新复制产物；产物目录在 `.gitignore`，不提交。

## 多平台扩展

在 `src-dashou/binaries/` 放入对应变体即可：

- macOS Intel：`qingjian-separate-macos-x64`（需 `rustup target add x86_64-apple-darwin` 并在对应 arme 上构建）
- Windows x64：`qingjian-separate-windows-x64.exe`（需 MSVC 工具链）
- Linux x64/arm64：`qingjian-separate-linux-x64` / `qingjian-separate-linux-arm64`

同时更新 `plugin.json` 的 `platforms`、`build` 与 `bundle.externalBin` 说明，并分别执行
`pnpm plugin:build --target <platform>-<arch>`。

## 调试提示

- 单独跑 sidecar：先用 ffmpeg 手动生成 `input.f32`，再执行二进制查看退出码、stderr 与 stdout 进度。
- 出现「分离组件不可用」：确认变体文件存在且有执行位；开发版 vs 安装版的文件名规则不同。
- 出现模型加载失败：确认模型是带 metadata 的 66,762,795 字节版本且 SHA-256 匹配。
