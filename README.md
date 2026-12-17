# 轻剪

把视频里的人声和环境音分开，处理剪映前后以及模板类剪辑里的音频工作。搭手插件版，Vue 3 + Vite 7 +
TypeScript + TDesign Vue Next + Pinia + Vue Router，推理由随包 Rust sidecar + sherpa-onnx 完成。

当前是 **v1.0.0（密音 · 人声分离）**：首页提供「剪 / 包装 / 文件」模块网格，打开「密音」进入人声分离；
其余密音工具（提取音频 / 音量统一 / 降噪）和其它模块均为占位，点击提示「还在准备中」。

界面按 feijian 的视觉语言重做：浅灰窗口底、白色圆角卡片、紫色主色与顶部进度条，主窗口
520×590（最小 480×520），标题栏隐藏、左上角留给红绿灯；三组网格的分组与顺序对齐 feijian
（「密音」对应 feijian 的「觅音」，保留轻剪现有产品名与搜索关键词）。

## 已实现

- 首页：模块网格（剪 / 包装 / 文件三组，各四个：分割 / 混剪 / 过滤 / 机位、字幕 / 水印 / 加壳 / 运镜、
  整理 / 转换 / 密音 / 审片，每项带一句说明）、添加视频卡片、导出位置说明、视频列表（移除与清空）。
- **密音 · 人声分离**：
  - 三种输出可选：只保留人声、只保留环境音、两份都导出。
  - 支持单个 / 多个视频，也支持选择整个文件夹（递归 3 层，最多 500 个，跳过隐藏文件与不支持的扩展名）。
  - 顺序批量队列：逐个解码 → 分离 → 编码，实时进度、取消单个、取消全部、清空已完成。
  - 输出到原视频所在文件夹：`原名_人声.wav` / `原名_环境音.wav`，重名自动加 `_1`、`_2`；不覆盖源文件。
  - 取消当前任务会保留已完成的结果；失败任务给出结论提示，错误细节写入 core 日志。
  - 完成后可直接「在文件夹中显示」。
- 人声分离模型：首次使用时下载（约 64 MB），多镜像自动重试，按大小与 SHA-256 严格校验，支持取消。
- 主题：浅色 / 深色 / 跟随宿主，挂载前写入 TDesign `theme-mode`、业务 `data-theme` 与 `.dark`；
  业务配色统一走 `src/styles/tokens.css` 的 `--fj-*` 变量（深色在
  `html[theme-mode='dark'][data-theme='dark']` 覆盖，紫色分 `--fj-accent` 强调文字与
  `--fj-accent-solid` 实心紫底），并把品牌色、底色、文本、描边、圆角与状态色映射到 TDesign token。
- 设置页：外观三选、模型状态与下载管理、关于与版本。

## 输出格式与限制

- 音频固定 WAV 16-bit、44.1kHz、双声道；「环境音」对应模型输出的伴奏（含配乐与现场背景声，不是降噪结果）。
- 首版只打包 `macos-arm64`（`--target macos-arm64`）；其他平台可参照 `docs/modules/sidecar.md` 追加变体。
- 模型与 sidecar 均不随仓库提交；模型运行时下载，sidecar 需本地构建后放入 `src-dashou/binaries/`。

## 进入方式

- 搭手搜索「轻剪」「人声分离」「密音」「去人声」「伴奏」等关键词打开主窗口。
- 首页点「密音」tile 或「下一步 · 人声分离」进入人声分离页；右上角可进设置。

## 开发

```bash
pnpm install
pnpm typecheck
pnpm plugin:dev
```

浏览器 mock 验证（core 的 Node 照常执行，但 sidecar 在 mock 下按变体文件解析）：

```bash
pnpm exec dashou-plugin dev --mock
```

默认地址 `http://localhost:5227`。

### 构建 sidecar 并放到工程里

```bash
cd sidecar
cargo build --release
cp target/release/qingjian-separate ../src-dashou/binaries/qingjian-separate-macos-arm64
```

首次构建由 `sherpa-onnx-sys` 自动下载 2.0.4 静态库（约百 MB，网络不好时可预置
`SHERPA_ONNX_LIB_DIR` / `SHERPA_ONNX_ARCHIVE_DIR`）。`src-dashou/binaries/qingjian-separate-*`
在 `.gitignore` 中，不提交。

开发流程：

1. 终端常驻 `pnpm plugin:dev`。
2. 搭手 → 插件管理 → 开发者工具 → 添加项目，选 `src-dashou/`。
3. 改 core / `plugin.json` 后手动「重新加载」，UI 走 HMR。

### 打包

```bash
pnpm plugin:build --target macos-arm64
```

产物在 `src-dashou/dashou-dist/com.dashou.qingjian-<version>-macos-arm64.dsp`（以及解包目录）；
CLI 会选中 `binaries/qingjian-separate-macos-arm64`，重命名为 `binaries/qingjian-separate` 并补执行位。

## 文档

见 [docs/README.md](docs/README.md)。

## 许可证

AGPL-3.0。
