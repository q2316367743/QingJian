# 轻剪 × 飞剪 功能对齐与实施规划

> 状态：需求分析阶段产出，只做分析与规划，未改业务代码。
> 依据：飞剪源码 `/Users/esion/Documents/workspace/remote/feijian`（`packages/core`、`packages/engine`、`packages/online`、`native/yunjing`、`app/lib/src/features` 与 `services`）、轻剪现有工程 `/Users/esion/Documents/workspace/dashou-plugin/QingJian`、宿主能力文档 `/Users/esion/Documents/workspace/app/da-shou-plugin-ext`。
> 飞剪文件路径一律相对飞剪仓库根，轻剪文件路径相对 `QingJian/`。

## 0. 结论与前提

轻剪 v1.0.0 已有「密音 · 人声分离」（UVR 模型 + Rust sidecar），首页另有 11 个「准备中」格子。要把 12 个模块全部做到与飞剪可用级对齐，绝大部分是**纯规则移植 + ffmpeg 编排**，没有无法逾越的宿主限制；真正的能力缺口只有 3 处，另有 2 处需要改飞剪原有做法：

| 缺口/改造点 | 影响模块 | 结论 |
|---|---|---|
| 宿主无麦克风/录音 API | 密音「录音」、过滤「补录」的录音采集 | 不做采集；过滤补录可降级为「导入已录 WAV」，密音录音从范围删去 |
| 无 yt-dlp / 视频链接解析 | 字幕「粘贴链接下载/提取」 | v1 只做本地视频/音频提取；链接功能不提供 |
| 无 PDF 原生库 | 转换 · PDF | 走窗口内 `pdfjs-dist` 渲染 + `pdf-lib` 合并/拆页/图片合成 PDF，不走 sidecar |
| 窗口 ffmpeg 只有事件（无 stdout 数据通道、无 ffprobe） | 分割/混剪的流式镜头分析、整理缩略帧、审片探测、机位 | ffmpeg 把原始数据**写到临时文件**，core 用 Node fs 读取；「探测」用 `ffmpeg -i` 的 stderr 解析，封装 `probe()` |
| 运镜二进制内部起 ffmpeg | 运镜 | 宿主 ffmpeg 路径拿不到，需把 `Encoder.swift` 改为 AVAssetWriter 输出，或经确认拿到 ffmpeg 路径 |

宿主能力核对结论（已读权限参考与宿主限制文档）：

- core 有完整 Node（`node:fs` 可直接用），`ctx.shell.spawn` 可启动随包二进制；窗口 ACL 只约束窗口侧。
- 窗口 ffmpeg：`plugin:ffmpeg|run {args,cwd}` 启动、`plugin:ffmpeg|kill` 停止；事件 `ffmpeg:progress`（含 `time`、`progress`）、`ffmpeg:log`、`ffmpeg:exit`。当前 `hostFfmpeg.ts` 忽略 `progress.time`，且只按退出码收尾，**需要扩展为「带时长→算进度」「非零退出码也返回日志」**。
- `bundle.externalBin` 支持多个条目（随包二进制命名规则 `<base>-<platform>-<arch>` 变体，打包时改回 base）；当前只配置 `macos-arm64`，新 sidecar 也只做该目标。
- 宿主自带 sharp、`ctx.ai.chat`、`ctx.translate`、`ctx.ocr`、`ctx.http.fetch`（core 也可用 Node `fetch` 流式下载，现状已用）。
- 窗口在 `plugin://` 沙箱内，无 Node、不能读本地路径字节；**所有文件读写都在 core**，窗口只拿数据 URL/文本/进度。
- 窗口 `dialog.open({directory:true})` 可让用户选目录（无需 fs scope 给 core 用），写文件就在 core 用 Node fs；默认输出到源文件同目录，冲突按飞剪规则加序号。

## 1. 总览：12 模块对照表

| 模块（首页 id / 路由） | 飞剪功能 | 飞剪关键源码 | 轻剪现状 | 预计新增 / 改动 | 难度 | 主要风险 |
|---|---|---|---|---|---|---|
| 密音 `sound` `/sound` | 提取音频 / 音量统一 / 降噪 / 人声分离（录音另列缺口） | `packages/core/lib/src/miyin/{miyin,sound,take}.dart`、`app/lib/src/features/miyin/*`、`services/sound/*` | 已有人声分离（UVR）；四张卡只落了一张 | 扩展 `features/sound/`；多动作队列；多文件模型下载；sidecar 加降噪子命令 | 中 | 降噪模型/新 sidecar 实机音质与耗时 |
| 转换 `convert` `/convert` | 视频改尺寸/转格式/GIF、音频转格式、图片格式/压缩/ICO/合成 PDF、PDF 转图/拆页/合并 | `core/lib/src/convert/convert.dart`、`gaihua/gaihua.dart`、`features/convert/*`、`features/gaihua/gaihua_controller.dart`、`engine/lib/src/pdf_tool.dart` | 无 | 新页 `pages/convert/`；core `features/convert/`；PDF 用窗口 pdf.js/pdf-lib；GIF 两遍调色盘按 10MB 逐档试 | 高 | PNG/WebP/AVIF 编码在宿主 ffmpeg 的可用性；PDF 大文件内存 |
| 整理 `organize` `/organize` | 扫描下载/桌面（轻剪改为用户选目录），按内容/相似批出方案，AI 复核，移动到分类文件夹、重复移入「待删」 | `core/lib/src/tidy/tidy.dart`、`features/tidy/{tidy_scanner,tidy_controller,tidy_page}.dart` | 无 | 新页；core 扫描器（探帧、指纹、VAD 说话占比、批方案、移动）；`ctx.ai.chat` 复核 | 高 | 自动改文件目录风险，必须「先方案后执行」；缩略帧/扫描速度 |
| 过滤 `filter` `/filter` | 去停顿三模式（稳健/精炼/紧凑）；去口误（ASR 找重说）；补录（录/导入替换） | `core/lib/src/filter/{filter,retake,patch}.dart`、`features/filter/*`、`features/record/*` | 无 | 新页；core 分析 PCM→`detectVoiceSegments`→ffmpeg 滤镜图；`retake` 需 ASR sidecar | 高 | 超大 `filter_complex`（脚本文件参数兼容 ffmpeg 版本）；补录采集不可做 |
| 分割 `split` `/split` | 按时长（随机时长）/ 按镜头（灵敏度三档、流式防误切）/ 随机变速；无损快切 | `core/lib/src/split/{split,shot_detect,lossless}.dart`、`features/split/*`、`engine/lib/src/keyframes.dart` | 无 | 新页；core 规则 + 分块原始帧读入做 `ShotDetector`；ffmpeg 滤镜出片段 | 中高 | 原始帧文件体积与分块；无损快切需关键帧扫描（v1 可关） |
| 混剪 `mix` `/mix` | 穿插（智能切片，跳黑帧/静帧）与首尾相接两模式，节奏/顺序/填充/静音 | `core/lib/src/montage/{montage,smart_montage}.dart`、`features/montage/montage_controller.dart` | 无 | 新页；复用分割的帧流分析（镜头切点 + 废片检测）与规则 | 高 | 分析阶段耗时；滤镜图体积 |
| 机位 `camera` `/camera` | 同场多机位/录音按声音起伏对齐，输出每机一条对齐视频 + 对齐检查拼屏，拿不准处人工试听 | `core/lib/src/tongbu/{tongbu,tongbu_math}.dart`、`features/tongbu/*` | 无 | 新页；core TS 移植 FFT/包络/匹配/布局 + ffmpeg 解码与合成；`对齐检查` 画字依赖字体 | 高 | 算法移植准确性；拼屏滤镜段数多；字体资源 |
| 水印 `watermark` `/watermark` | 文字/图片水印：颜色、边缘、透明度、大小、倾斜、位置、平铺密度、随机每 5 秒浮现 2 秒、预设 | `core/lib/src/watermark/watermark.dart`、`features/watermark/*` | 无 | 新页 + 样式面板；core 规则；窗口 Canvas 生成文字/图片叠加 PNG 与预览；ffmpeg overlay | 中 | 宿主 ffmpeg 无 drawtext 时的等义实现（改叠 PNG 已规避）；HDR 细节 |
| 字幕 `subtitle` `/subtitle` | 本机识别（Paraformer+标点+VAD）、口播稿对稿、AI 校对、导出 SRT/TXT、链接下载（缺口） | `core/lib/src/asr/*`、`core/lib/src/subtitle/*`、`services/asr/*`、`features/subtitle/*`、`packages/online/*` | 无 | 新页；新增 ASR Rust sidecar；多文件模型下载（约 308MB）；规则全移植 | 高 | 模型体积/下载链路；sherpa-onnx C API 绑定工作量 |
| 加壳 `frame` `/frame` | 手机型号边框（17 款机型配色）套图片/视频，透明视频或 ProRes，多图拼贴、2–4 视频拼贴 | `core/lib/src/protect/phone_spec.dart`、`protect.dart`、`features/protect/{protect_controller,protect_page,phone_frame_painter}.dart` | 无 | 新页；窗口 Canvas 画壳 PNG（复用机型几何）；core 规则 + ffmpeg 圆角/合成/透明编码探测 | 高 | 透明视频编码探测（hevc_videotoolbox / prores_ks）；机型数据量大 |
| 运镜 `motion` `/motion` | 录屏/截图自动做镜头运动（平推、侧滑、聚光、放大镜、分层浮起、甩镜、跳切等），焦点可点选，透明背景 | `native/yunjing/Sources/yunjing/*.swift`、`features/yunjing/yunjing_controller.dart` | 无 | 新 sidecar（Swift 移植微调，改用 AVAssetWriter 或确认 ffmpeg 路径）；多轮预览 JSON 渲染 | 很高 | 唯一需要原生图形/解码能力且需改飞剪代码的模块；建议放最后 |
| 审片 `review` `/review` | 响度/峰值/停顿/开头废片/结尾黑屏静帧/平台水印/低画质/低帧率/敏感词检查，一键勾选修正另存 | `core/lib/src/review/review.dart`、`features/review/*` | 无 | 新页；core 探测（stderr 解析）+ reviewSoundArgs/reviewPictureArgs 跑 ffmpeg 读日志 + 规则；ASR 口播敏感词可选 | 中高 | 日志解析稳定；探测缺 ffprobe 的字段完整度；敏感词与画面解析 |

实施顺序见第 4 节，已按依赖微调：ASR/VAD sidecar 提前到过滤之前建设，字幕页排后。

## 2. 各模块方案

各节统一写法：**飞剪行为/默认值 → 源码 → 输入输出 → 轻剪落地 → 对齐验收**。文中函数名照飞剪原名，插件侧移植后同名文件里保持注释可追溯即可。

通用约定（12 个模块都适用）：

- **规则与执行分离**：可测规则放 `src-dashou/features/<domain>/rules.ts`（纯函数、无 I/O、随机源可注入），ffmpeg/sidecar/文件编排放 `service.ts`；规则与飞剪 `packages/core` 原函数一一对应，命名同原名或 `camelCase` 直译，差异写进注释。
- **临时文件**：统一在 `ctx.paths.temp/qingjian-<domain>-<jobId>/` 下，任务结束（成功/失败/取消/退出）一律清理；需要跨步骤保留的放 `ctx.paths.data/<domain>/`。
- **输出落盘**：先写 `非剪写入中_<目标名>` 或 `.part` 再原子改名（沿用飞剪 `writingPrefix` 思路，整理扫描也忽略该前缀）；默认不覆盖源文件、不覆盖已有文件，冲突按飞剪规则加 `_1`/` 2`。
- **UI 与状态**：窗口只调 core API、监听 `qj:<domain>` 事件；任务列表/进度/错误用第 3.4 节公共组件；所有失败文案为结论式（RL-08），不出现 ffmpeg、编码器、参数、模型文件名。
- **探测前提**：凡依赖新 ffmpeg 能力（滤镜/编码器/选项写法）的模块，先在阶段 0 的 spike 中确认，模块设计里已写出对应降级分支；mock 环境不覆盖 ffmpeg，实机验收不能省。

### 2.1 密音（`sound`，路由 `/sound`）

**行为与默认值**（`miyin/sound.dart`、`miyin/miyin.dart`）
- 四个动作：提取音频（视频声音存 WAV，剪辑/配音用）、音量统一、降噪、人声分离。人声分离现有实现保留，选项对齐为 `只要人声 / 只要配乐 / 两份都要`，输出 `原名_人声.wav` / `原名_伴奏.wav`，重名成对加序号；轻剪现状标签「环境音」改为「配乐」以对齐。
- 提取音频：`-y -i in -vn -sn -dn -af aresample=async=1:first_pts=0 -acodec pcm_s16le -ar 44100 -ac 2 -rf64 auto out.wav`；批量文件夹前缀 `非丨觅音导出`。
- 音量统一：目标 `-16 LUFS`、峰值 `-1.5 dB`；先 `loudnorm=...print_format=json -f null -` 量（`parseLoudness` 读末尾 JSON），静音判 `integrated` 非有限或 < -69；已达标（`|integrated+16|<0.5` 且峰值 ≤ -1.4）则只转存不重压；否则按 `loudnessFilter` 线性归一（LRA clamp 7..50，两位小数）；视频用 `-map 0:v:0 -map 0:a:0 -c:v copy` 只换音轨；音频 `-vn -sn -dn`。
- 降噪：解码 48k → 降噪模型（`models/sound-v1/denoise/dpdfnet2_48khz_hr.onnx`，10.49MB/10.60MB 两种镜像尺寸）→ 编码；视频时 `-map 1:v:0 -map 0:a:0 -c:v copy`。
- 输出容器规则（`soundOutputFor`）：视频 mp4/m4v/mov 保容器（AAC 256k + faststart），其余视频 `.mkv`；音频按原格式选编码（flac、mp3 320k、m4a 256k、ogg vorbis 320k、opus 128k、其余 WAV）；后缀 `_音量统一` / `_降噪`，冲突或等于源加 `_1`（上限 1000）。
- **不做的部分**：`miyin/take.dart` 与 `features/record/` 的录音/补录采集依赖麦克风，宿主无 API，密音不提供「录一段」。

**轻剪落地**
- core：新建 `src-dashou/features/sound/rules.ts`（纯函数：参数拼装、输出路径、响度 JSON 解析与达标判定，移植自 `miyin.dart`+`sound.dart`），`service.ts` 扩展现有 `jobs.ts` 状态机加入 `action: 'extract' | 'loudness' | 'denoise' | 'separate'`，进度分段沿用现有节流事件；`ModelManager` 改为清单式（`models: [{id,path,size,sha256,mirrors}]`），兼容现有 UVR 模型路径，新增降噪模型；`SidecarRunner` 调 Rust sidecar 新子命令 `denoise <in.f32> <model.onnx> <out.f32> <threads>`（`sidecar/` 用 sherpa-onnx 的降噪 API，需核对当前 `sherpa-onnx-sys` 版本是否导出）。
- ffmpeg 桥：音量统一需要读 stderr JSON → 依赖第 3 节的「返回 `{code, logs}`」改造；测量与施加两次调用是一段任务内两步，第 1 步失败即任务失败并给结论式文案（如「量不出音量，文件可能已损坏」）。
- 窗口：`pages/sound/` 的 `SoundMenu` 改为四张动作卡（+ 人声分离二级页），`ModePicker` 仅人声分离使用；模型条 `ModelBar` 支持显示「降噪模型」「人声分离模型」两种未就绪状态，点击下载复用现有下载进度。
- 权限：无新增窗口权限。

**验收**
- 规则单测：`parseLoudness` 对静音/坏输出返回 `null` 思路与 `silent`；`alreadyThere` 边界（−15.5、峰值 −1.4/ −1.3）；`soundOutputPath` 冲突、等于源、含点号文件名；容器/编码矩阵。
- mock：`pnpm typecheck` 通过；动作切换、列表状态（pending→running→done/failed/canceled）、取消与清空。
- 实机（macOS arm64）：① 视频提取 WAV 可播放、44.1k 立体声；② 音量统一后测响度 −16±0.5 LUFS、峰值 ≤ −1.4；③ 已达标文件不重复压缩（媒体流信息不变）；④ 降噪模型未下载时点开始给出下载引导，不入队；⑤ 人声分离回归与 v1 一致；⑥ 取消/退出进程清理。

### 2.2 转换（`convert`，路由 `/convert`）

**行为与默认值**（`convert/convert.dart`、`gaihua/gaihua.dart`、`features/convert/*`、`gaihua_controller.dart`）
- 单页按拖入文件类型分组（文件最多的类型为默认分组）：视频（改尺寸、转格式、GIF）、音频（转格式）、图片（转格式、压缩、ICO、合成 PDF）、PDF（转 JPG/PNG、拆成单页、合并成一个）。
- 视频改尺寸（原「改画」）：预设尺寸 `16:9 1920×1080`、`9:16 1080×1920`、`1:1 1080×1080`（常用）及 `4:3 1440×1080`、`3:4 1080×1440`、`21:9 2560×1080`；`resizeArgs` 等比缩小居中黑边，H.264 crf 20 preset slow、yuv420p、保留全部音轨、先还原非方形像素（`scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1`），`_mapAll = -map 0:V:0 -map 0:a? -sn -dn`；输出 `名_9x16.mp4`（冒号换 x）；批量进 `非丨尺寸_YYYYMMDD_HHMMSS` 文件夹。
- 视频转格式：`.mp4 .mkv .mov .avi .flv .wmv` 常用，`.gif` 需压到 10MB 以内：两遍调色盘（`gifPaletteArgs`/`gifArgs`），按档试，全不达标再按时长截短，保底提示最小尝试结果；输出 `名.ext` 冲突加 `_1`，批量文件夹 `非丨格式_时间`；WebM 走 VP9。
- 音频转格式：`AudioFormat` mp3 320k / aac 320k / m4a 256k / flac / wav / alac（`.m4a -f ipod`）/ ogg 320k / opus 128k（vbr，compression_level 10）；`-map_metadata 0`；输出 `名 (原格式_ext).ext`，同扩展名 alac 用 `名 (ALAC).m4a`；批量文件夹 `非丨觅音导出`。
- 图片：支持 `.jpg .jpeg .png .webp .heic .heif .avif .bmp .tif .tiff`；动作 转格式（jpg/png/webp/avif/ico）、压小（长边 2560，高/均衡两档：jpeg `q:v 3/6`、webp `quality 90/80`、avif `crf 24/32`）、ICO（边长按长边取 `[16,32,48,64,128,256]` 中不超过长边者）、合成 PDF；`imageArgs` 按 displayP3→bt709、缩边、删附带的 side data（`sidedata=mode=delete`）、HEIC/AVIF tile 网格、透明转白底、ICO 多尺寸 pad/split 生成单条 `-filter_complex`，输出 `-frames:v 1`；批量文件夹 `非丨图片_YYYYMMDD_HHMMSS`，压缩版加 `_压缩`。
- PDF：转 JPG/PNG（200 DPI，长边不超 2560；`pdfPageSuffix` `_第03页`，单页不加）、拆成单页、合并成一个；批量文件夹 `非丨PDF_YYYYMMDD_HHMMSS`；图片合成 PDF 时页面尺寸按长边 842 点等比，带透明合成到白底。

**轻剪落地**
- core：`features/convert/rules.ts` 移植 `convert.dart` + `gaihua.dart` 的参数/路径/命名/分组规则（含 GIF 档位常量与 `isWithinGifSizeLimit`、`gifDurationCap` 需从 `gaihua.dart` 后半补读后移植）；`service.ts` 用通用任务队列（见第 3 节）执行 ffmpeg，输出目录默认源目录或用户选择；编码能力探测：首次进入转换页时在 core 跑 `ffmpeg -hide_banner -encoders` 的日志解析，缓存可用编码器/滤镜（libwebp、libaom-av1、libx264、mjpeg、png、gif），界面隐藏不可用项（如宿主 ffmpeg 缺 libaom-av1 则不给 AVIF 输出，文案不露技术词）。
- PDF：不占 core 原生依赖。窗口内按需动态加载 `pdfjs-dist`（仅 PDF 转图时）和 `pdf-lib`（合并、拆页、图片合成 PDF）：
   1. 窗口向 core 要 PDF 字节（新 API `convertReadSource(path)` 返回 `ArrayBuffer`/base64；大文件分块接口 `convertReadChunk(path, offset, len)`，25MB 以上分块）；
   2. 窗口渲染每页到 canvas → `toBlob('image/jpeg', q)`/PNG，把页字节经 `convertWritePage(jobId, pageBytes)` 交给 core 写临时文件；core 用 ffmpeg 压到长边 2560 并落盘到目标；
   3. 图片合成 PDF / 合并 / 拆页由 `pdf-lib` 在窗口完成生成，交 core 写盘；带密码的 PDF 检测 `PasswordException`，文案「这个 PDF 有密码，先去密码再试」；
   4. CSP 允许 `worker-src blob:`，pdf.js worker 走 blob URL。
- 窗口：`pages/convert/`（`ConvertPage.vue`、`KindTabs.vue`、`VideoPanel.vue`、`AudioPanel.vue`、`ImagePanel.vue`、`PdfPanel.vue`、`OutputPlace.vue`）；按钮只写结论式短语；结果区显示成功数/失败文件名与原因；GIF 显示「已自动压缩到 10MB 内」/截短提示。
- 权限：窗口无新增宿主权限（纯 JS 库 + core API）。

**验收**
- 规则单测：`imageTargetFormat`、`icoSizesFor`、`imageCompressFormat`、`imageArgs` 关键片段、GIF 档位选择、输出路径冲突；`convertKindOf`/分组；音频命名。
- 实机：jpg/png/webp/avif/ico 各输出一例并用宿主能打开的应用确认；透明 PNG→JPG 白底；HEIC 输入（可用 `~/Pictures` 样例或自制）；视频改尺寸横竖各一例核对分辨率与比例；视频→GIF 输出 <10MB（用 30 秒 1080p 验证截短兜底）；音频八种格式互转抽查 3 种；PDF 转图（10 页内、每页一张、命名 `_第03页`）、拆页、合并、图片合成 PDF、带密码 PDF 应用提示；分块读取 100MB PDF 不崩。
- mock：类型检查与页面状态流（分析→队列→完成/部分失败/全失败）。

### 2.3 整理（`organize`，路由 `/organize`）

**行为与默认值**（`tidy/tidy.dart`、`features/tidy/*`）
- 分类 `TidyKind`：口播/成片/录屏/截图/实拍/照片/图片/素材/录音；判定 `tidyKindOf`：音频→录音；照片里命名为截屏/截图/Screenshot 或（无相机信息、属 16 种手机屏幕分辨率、png/jpg/jpeg）→截图，有相机→照片，否则图片；视频里 ScreenRecording/录屏 或（屏幕尺寸且无相机）→录屏；说话占比 ≥0.5 且无相机且 mp4 且 ≥60s →成片；说话≥0.5→口播；有相机→实拍；否则素材。
- 扫描：忽略 `.` 开头、`~`、`非剪写入中_`、`.download/.crdownload/.part/.partial/.tmp`；逐文件取 3 个时间点 17×16 灰度帧（视频 `min(0.3,d/3)`、`d/2`、`d-0.5`；照片单帧）+ 90 秒 16k 单声道 PCM 算说话占比（silero VAD）；`tidyPrint` 得 256 位指纹，`tidyAlikeDistance=34`、时长接近 `max(1.5, 0.12*max)`。
- 分批：`tidyBatchGap=1h`，按根目录分组、按加入时间切批、最近批在前；`tidyDefaultFolder` `MM-DD 段`；`tidyTitle` 去 IMG/DSC/VID/截屏/长哈希等垃圾名，最多 24 字；序号按类型各自 `01` 起，命名 `类型 01 标题.ext`。
- 方案 `tidyPlan`：先和别处已有文件比内容（same→重复），批内非副本优先、最早到达保留，其余重复进「待删」；剩余 ≥2 做两两相似配对（候选按距离升序、不重叠），每对给 keep 建议；可选 AI 复核 `tidyReviewPrompt`（只发文字摘要：文件名/时长/大小/类型/配对），回 `{folder, notes, pairs, kinds}`，只改文件夹名、备注、补配对与分类，**不改 keep**。
- 移动：`tidyMoves` 保留 `dest/<分类文件夹>/…` 与 `dest/待删/…`，重名大小写不敏感加 ` 2`；「整理」文件夹放在源根目录下。
- 飞剪默认看「下载、桌面」并监听新文件；轻剪**不做全盘监控**：打开页让用户选择/拖入源目录（可记住上次目录），不做后台监听。

**轻剪落地**
- 窗口：`pages/organize/`（选目录区、批次列表、方案卡：分类文件夹名与备注、文件清单可改分类/标题、重复与相似配对、确认移动按钮、结果与「在访达中显示」）；AI 复核按钮需用户确认后把文本摘要发给 `ctx.ai.chat`（窗口 `ai:allow-chat` 权限或 core 的 `ctx.ai.chat` 皆可，推荐 core 调用并做失败降级：AI 失败仍可用原方案，文案「智能复核没成功，先用这版方案」式结论）。
- core：`features/organize/rules.ts` 全量移植 `tidy.dart`（纯函数可测）；`scanner.ts` 负责列目录、经 ffmpeg 桥取帧/PCM 写临时文件、读回 Buffer（指纹计算）、调 VAD sidecar 算占比、缓存扫描结果（按 路径+大小+mtime）；`service.ts` 生成方案（“其他处”内容去重需要把所选目录内已有文件一起比）、执行移动（`rename`，跨卷 `EXDEV` 时 `copyFile+unlink`，仅在用户确认后）。
- 依赖：VAD sidecar（630KB 模型，可与 ASR sidecar 共用进程，见 2.9/第 3 节）；无 VAD 时降级：说话占比为空，口播/成片判定退化到规则（名字/相机/分辨率/时长），界面不报错但标注「分成口播和成片需要先准备好识别组件」引导下载。
- 安全：**只移动，不删除**；重复移到 `待删`；执行前方案可见可改；移动过程中失败逐项记录、不中断已成功的。

**验收**
- 规则单测：`tidyKindOf` 各分支、`tidyTitle`、`tidyDayPart`、`tidyBatches` 1 小时切批、`tidyPlan` 重复/相似/序号命名（含大小写重名）、`parseTidyAdvice` 容错、`tidyMoves` 碰撞。
- 实机：准备乱七八糟 30+ 文件目录（含视频/HEIC/截图/录音/重复副本/相似截屏）扫描 → 方案分类正确、时间耗时可接受（≤20 文件/分钟级）；确认后文件到位、重名不覆盖；再次扫描无新批次；AI 复核开关失败不阻断；跨卷移动（U 盘）可用。
- mock：页面空态（未选目录）、扫描进度、方案展示、移动结果。

### 2.4 过滤（`filter`，路由 `/filter`）

**行为与默认值**（`filter/filter.dart`、`retake.dart`、`patch.dart`、`features/filter/*`）
- 三模式常量：稳健（静音线 −29dB、minSilence 0.80s、头 0.06/尾 0.14 留白、gapKeep 0.02、fade 8ms）；精炼（−32、0.25、0.04/0.12、0.01、6ms）；紧凑（−29、0.15、0.03/0.08、0.005、4ms）。分析：44.1kHz 单声道（双声道按能量平均防反相）RMS 20ms 窗/8ms 步；`FilterLevels` 用 95/5 百分位算语音/环境；阈值随语音电平自适应 `silenceDb + clamp(speechDb+16, -30, 10)`；断点吸附 40ms 网格最安静帧、最小段 0.1s、最短保留 0.03s；`estimateFilteredDuration` 预估剪完时长（几乎没停顿的灰掉）。默认记住上次模式（`filter.mode`，首见用稳健）。
- 输出：`名_稳健.mp4 / 名_精炼.mp4 / 名_紧凑.mp4`，冲突 `_1`；视频保持 mp4/mov/mkv/m4v 容器否则转 mp4（H.264 crf 20 veryfast + AAC 192k 44.1k，走 `-/filter_complex` 脚本 + `-map [vout] -map [aout]`，mp4/mov/m4v 加 faststart）；音频按格式编码（wav/flac/mp3 -q:a 2/ogg -q:a 5/opus 128k/wma 192k/默认 aac 192k），扩展名保留白名单否则 m4a；批量进 `非丨过滤导出_时间` 保留子目录；`isFilterOutput` 跳过已过滤产物。
- 去口误（默认关，开关记忆 `filter.dropRetakes`）：ASR 逐字稿 + `findRetakes`（宽松拼音；停顿处 run≥3、否则 run≥7；共享 LCS 占比 ≥0.72 或（≥0.5 且 run≥4 且长度≥8）；非停顿 ≥0.8；score 排序取不重叠）+ `dropRetakes` 按 RMS 最静处切缝（`max(prev+0.08,start-0.25)..start+0.04`，残片 0.12s 并入）。
- 补录：`PatchSpan` 用 `CutPiece = SourcePiece | PatchPiece`；可替换某句或两句之间插一句；`patchCut`/`insertCut` 生成 `patchedPieces`；补录音频 48k 单声道 16 位；`buildPatchedFilterComplex` 原片重采样 48k、`[1:patch:a:0]` pan、替换段画面 trim 变速、插入段末帧冻结 `tpad`；`evenGainDb` 目标 −16 clamp ±24；输出 `名_已补录.mp4`（有补录时切换模式一并生效）；多文件时保留「只换补录」不剪停顿。
- 值得剪判定：剪掉 <0.5s 或（<1% 且 <3s）不建议，但口误/补录一定执行；分不出停顿的记录为「分不出停顿」，只显示补录入口。

**轻剪落地**
- 窗口：`pages/filter/`（拖入文件/目录列表、三模式大卡（显示剪后时长与减少量）、去口误开关、补录区、预估与执行、批量结果；弹窗组件拆分 `ModeCards.vue`、`RetakePanel.vue`、`PatchPanel.vue`、`PatchLinesDialog.vue`）；补录录音采集不可做：v1 只支持「选择已有录音 WAV」并试听前 3 秒/原片上下文（3s）；文案「补录」入口保留但引导选文件，**不写**「录一段」。是否完全隐藏录音相关入口记入待确认（默认可选 WAV）。
- core：`features/filter/rules.ts` 移植 `filter.dart`/`retake.dart`/`patch.dart` 纯计算（RMS、变点、滤镜图字符串构建、补录片段计算）；`service.ts`：① ffmpeg 抽 16-bit 44.1k 双声道 PCM 到临时文件（`filterDetectAudioArgs` 改输出到文件）→ Node 读 Buffer 变频段；② 去口误调用 ASR sidecar；③ 构建 filter 脚本：先按 ffmpeg 版本选 `-/filter_complex <file>`（FFmpeg≥7）或 `-filter_complex_script <file>`，若都不支持则降级为行内 `-filter_complex`（超长时拒绝并提示分段处理）；版本探测同转换页的编码器探测一次缓存；④ 调 ffmpeg 输出，读进度。
- 依赖：ASR sidecar（`retake`）+ 剪映无；无 ASR 模型时去口误开关显示「要先下载识别模型（约 300MB）」，不阻断三模式去停顿。
- 权限：窗口无新增；core 读写临时文件用 Node fs。

**验收**
- 规则单测：三模式 `detectVoiceSegments` 构造合成 PCM（正弦+静音）验证段数/边界吸附；`buildFilterComplex` 字符串含 split/atrim/setpts/afade/tpad/concat 且段数与时长一致；`estimateFilteredDuration` 与实剪误差 ≤0.2s；`findRetakes` 合成逐字稿用例（口误重说、停顿重说、间隔太远不应删）；`patchedPieces` 替换/插入/删除边界。
- 实机：一段 2 分钟口播（含长停顿、开头尾静音、一次重说）三种模式输出；视频剪后音画同步、无明显爆音（fade 生效）；去口误真找出重说并剪掉；音频文件过滤命名与容器正确；几乎没停顿的视频三模式灰显只留补录与说明；取消任务后无残留临时文件；导入一段 WAV 补录替换后成片该句被替换且响度接近。
- mock：状态流与开关记忆（store）。

### 2.5 分割（`split`，路由 `/split`）

**行为与默认值**（`split/{split,shot_detect,lossless}.dart`、`features/split/*`）
- 模式：按时长（用户填最短/最长，必填正整数、最小 ≤ 最大；`randomDurations` 随机、缺省建议 `smartIntervals`：≤30s→5s，≤60→10s，≤180→15s，≤600→20s，>600→30s；子模式是区间片段）；按镜头（灵敏度 低/中/高：`ShotSensitivity` low 4.0/20/0.55/0.40、medium 3.0/15/0.45/0.32、high 2.2/10/0.35/0.25，默认 medium 并记住；`kShotMinGap=1.5` 秒合并；最小镜头策略同飞剪）。
- 输出：`非丨按时长分割_YYYYMMDDHHMMSS/` 或 `非丨按镜头分割_…/`，片段 `名_part3.mp4` / `名_shot3.mp4`；重编码走 `subclipArgs`（`-ss` 预卷 3s，帧精确 trim+setpts，even 裁切，`atempo` 随 `randomSpeed` 0.95–1.05 随机；`h264EncodeArgs`：x264 veryfast/crf 按 VideoRate 封顶 / hevc crf+2 / videoToolbox `-q:v`；macOS 硬件候选 `videoToolbox`，失败 CPU 回退并记录「N 段硬件编码失败，改用 CPU」）；音频 AAC 128k 或 `-an`；mp4 faststart。
- 镜头流式检测 `shot_detect.dart`：解码小图（长边 64、偶数，fps 抽到 ≤30 且 >120/≤0 →30），`ShotDetector`：HSV 统计 content=(Δh+Δs+Δv)/(3px)、12+灰+8+16 直方图、16×9 缩略图，硬切（content≥阈值且相对前后 2 帧均值比 ≥自适应阈值或直方图≥cut）、闪光过滤（前后 8 帧相似不切）、叠化（0.5s 滑窗，两侧稳定、中心峰值）、最小间隔 0.5s。
- 随机变速 `randomSpeed` 默认关；无损快切：非随机变速且 `h264` 且能读关键帧时用 `randomKeyframeSegments`（后缀 DP 容差 `clamp(0.3*min,0.5,2.0)`）+ `copySubclipArgs`（`-ss start+0.001 -frames:v n -t dur -map 0:v:0 [-map 0:a:0] -c:v copy -c:a aac -b:a 192k -avoid_negative_ts make_zero -movflags +faststart`），失败返回 null 则重编码。
- 对话框约定：按时长校验提示、按镜头说明与灵敏度、随机变速副标题「速度在 0.95x ~ 1.05x 之间随机」、关闭时「无损快切，不重新编码」；结果对话框：片段数、保存位置、编码说明、失败列表、最多 4 条提示、打开文件夹。导入类型：文件夹 / 单个视频。

**轻剪落地**
- 窗口：`pages/split/`（`SplitPage.vue`、`DurationForm.vue`、`ShotForm.vue`、`SplitResultDialog.vue`、`SegmentList.vue`）；进度按「当前文件分析/已出片段数/总片段数」展示。
- core：`features/split/rules.ts` 移植 `split.dart`；`shot.ts` 移植 `shot_detect.dart`（纯 TS 对 raw RGB24 帧逐帧喂）；`service.ts` 编排：
   - 按时长：片段直接由规则算出，无需分析帧；
   - 按镜头：用 ffmpeg 对每个源视频**分块**输出 `scale=64:-2`、fps 归一、`-pix_fmt rgb24 -f rawvideo` 到临时文件（如每块 30–60 秒，按目标 fps 与尺寸估算块长使单块 ≤8MB；块间用 `-ss` 精确定位），core 读入 Buffer 逐帧切给 `ShotDetector`，累积切点，块完成删文件；进度由块完成度估算；
   - 输出：`subclipArgs` 每段一次 ffmpeg 调用（并发 1，长任务事件推进度）；硬件编码失败用 `encoderTestArgs` 思路先探测（`ffmpeg -c:v h264_videotoolbox` 短测），不可用直接 CPU。
- 无损快切：需要关键帧时间表，飞剪靠 ffprobe/KeyframeReader。轻剪 v1 **默认关闭无损**（文案不承诺「无损快切」，改为「重新编码」）。增强方案：对 h264 文件用 ffmpeg `-skip_frame nokey -i in -vf showinfo -f null -` 从日志提取 `pts_time`（需桥的日志上限提高或分段执行），再启用 `randomKeyframeSegments`；列为 P2，不影响验收主线。
- 依赖：无新模型/新 sidecar。`ctx.shell` 不需要。

**验收**
- 规则单测：`randomDurations`（和单调、上下界）、`randomSpeed`、`segmentBaseName` 编号/冲突、`shotSegments` 合并近切点、`ShotDetector` 用合成帧序列验证：硬切（突变画面）命中、闪光（单帧亮→黑→原图）不切、叠化（渐变 15 帧）切在中点、静止画面不切。
- 实机：10 秒测试片按时长 2–4s 随机分割出 ≥3 段，逐段时长与首尾画面对得上、音画同步；按镜头（含插帧硬切+叠化+闪光样片）三段灵敏度切点数随灵敏度增加；随机变速开时时长近似不变；编码失败回退（强制指定不可用编码器测试一次）；超长视频（≥30 分钟）按镜头分块内存平稳、无临时文件残留；取消即停。
- mock：表单校验四类错误文案、进度与结果对话框。

### 2.6 混剪（`mix`，路由 `/mix`）

**行为与默认值**（`montage/montage.dart`、`smart_montage.dart`、`features/montage/montage_controller.dart`）
- 两种方式：穿插（5.13 起默认 `MontageMode.smart`）与首尾相接 `classic`。首尾相接参数：节奏 `MontagePace` 快 1.0–2.0 / 适中 2.0–4.0（默认）/ 舒缓 4.0–7.0；顺序 `sequence` / `random`（默认乱序）；是否跳过废片段（智能模式默认 `skipWaste=true`）；填充 `blur` 模糊背景（默认）/ `black` 黑边；静音导出默认 `mute=false`。
- 目标时长 `kMontageMinTarget=1.0` 秒；`montageCount` 估算成片条数；素材选择 `selectMontageFiles`：目录+一级子目录，跳过 `.` 开头与非视频，自然排序；分辨率取总时长最长素材尺寸并偶数化（缺省 1080×1920）；输出 `合成结果_YYYYMMDD_HHMMSS/` 下 `montage_1.mp4…`。
- 穿插：对每个素材先镜头检测得 `shotsFromCuts` 切点，`WasteDetector` 得废片段（黑帧 luma≤16、亮帧>48 占比≤0.003、变化帧 Δluma>4 占比≤0.002 连续 ≥3s 视仍帧；黑段 ≥0.3s），`usableRanges` 扣除，`planSmartMontage(sources, target,{pace,random,maxCount})` 按节奏区间切片（`kMontageMinPiece=0.8`、`kMontageShotInset=0.1`、尾片并入，尽量不连用同一素材，剩余时长加权抽签，未用完片段回池）；目标总时长 = 条数 ×（上限节奏值或中值？以控制器传入为准，移植时按 `smart_montage.dart` 原公式照搬）。
- 渲染 `montageArgs`：按帧数向下分配（总帧数=target×30）、`trim/setpts/fps/scale/setsar/format=yuv420p`、`_fit`（同比例 0.01 容差直接 scale，否则 contain 黑边或模糊填充 `split→scale bw×bh,crop,gblur sigma=6,eq brightness=-0.06→scale w:h`）、`tpad clone 2s` + `trim=end_frame`、`atrim/aresample 44100/pan stereo/apad/atrim=end_sample`、无音轨补 `anullsrc`、`concat n:v=1:a=1`、`h264EncodeArgs(encoder, crf:18, rate)`、`-an` 或 AAC 128k、faststart。
- 对话框：合成参数（方式/节奏/跳过废片段/顺序/画面填充/静音）、素材目录与导出目录、开始/停止分析、开始/停止混剪、结果（共 N 条、保存位置、方式、跳过 N 个素材、编码、已取消）。

**轻剪落地**
- 窗口：`pages/mix/`（`MixPage.vue`、`SourcePanel.vue`、`ParamsDialog.vue`、`MixResultDialog.vue`、`MixProgress.vue`）；素材目录与导出目录都通过选目录按钮（也支持从首页直接带目录进入）。
- core：`features/mix/rules.ts` 移植 `montage.dart` + `smart_montage.dart`（含 `planSmartMontage`、`WasteDetector`、`_fit`、`montageArgs`）；`service.ts` 复用分割模块的帧流管线（镜头检测+废片检测：对每素材分块取小图 rgb24 流，按 30fps 喂 `ShotDetector`，同时取较低 fps 缩略图（如 2–4fps）喂 `WasteDetector`——飞剪中废片检测读取方式见 `smart_montage.dart`/`montage_controller.dart`，移植时按原帧率需求确定抽帧率）；渲染阶段用 `montageArgs` 分条执行，每条一个任务事件进度；`encoderTestArgs` 同分割。
- 风险控制：单条成片滤镜图含素材多、段数多时同样受 `-/filter_complex` 版本影响，处理同过滤；素材很多时先做上限（如单条最多 60 片段，超出拆多条，按飞剪 `maxCount` 逻辑）。

**验收**
- 规则单测：`selectMontageFiles`（跳过隐藏/排序/一级子目录）、`montageResolution` 偶数化与缺省、`montageFileName`、`WasteDetector` 用合成亮度序列验证黑段/亮段/静止判定阈值、`subtractRanges`、`planSmartMontage` 总时长误差 ≤1 片段、不连续重复素材（除非只剩一个）、`montageArgs` 总帧数与时间分配相加误差为 0。
- 实机：3 个 10s 片段各两种方式各出 1–3 条成片；穿插成片总长接近目标、跳过片区未出现；填充模糊与黑边各一例；静音导出无音轨；无音轨素材混剪不失败；30 个素材扫描分析进度正常、可中途停止；结果目录与命名正确。
- mock：参数对话框默认值（穿插/适中/跳过/乱序/模糊/不静音）与状态切换。

### 2.7 机位（`camera`，路由 `/camera`）

**行为与默认值**（`tongbu/tongbu.dart`、`tongbu_math.dart`、`features/tongbu/*`）
- 输入同一场的多路视频/录音或文件夹；有声音的文件 <2 报「对不了：有声音的文件不到两个，没法按声音对齐」。设备归组 `syncDevice`：目录、QuickTime/Android metadata 机型、文件名前缀+尺寸；重叠 >0.5s 拆行 `syncLanes`（未命名「机位 A/录音」）。
- 算法（纯计算，可 1:1 TS）：每路解码 8k 单声道 s16（`syncDecodeArgs`）→ `SyncEnvelope`（512 Hann 窗、每格 80 采样=10ms 即 100 格/秒、24 对数频带 300–3400Hz、log(1+sum*50) 谱通量正部减 ±25 帧均值）→ 两两 `syncMatch`（FFT NCC，最小重叠 300 格=3s，score=r√k，`rs[best]<0.2` 或 z<8 判无，最像 ≥1.5× 第二像为确定，否则若第二像也 ≥1.5× 第三像则返回 two choices `alternative`）→ 精细 `_refine`/`syncRefine`（±0.06s GCC-PHAT，头尾两次，重叠 >8s 估算时钟比，|b−1|≤0.002 才拉伸）→ `syncPlace` 布局（最连通组选最长视频为参考，骨架双头 ≥20s 且无疑边按分贪心，短片段后挂并按 votes 0.1s 聚合，拿不准给多处，录音时钟与视频最长重叠 ≥12s 再量后重挂；录音 `SyncMemoryAudio` 同样匹配）。
- 输出：`非丨机位导出_YYYYMMDD_HHMMSS/<lane 名>.mp4`（重名去重、避开 `对齐检查.mp4`）+ `对齐检查.mp4`（拼屏，每格标设备名与「没在录」、底部时间码，竖/横测 tile 360×640 / 640×360，≥xstack 或单格）。渲染：`syncSegments`（按帧），`syncVideoLaneFilter`（空段黑屏+anullsrc，片段 setpts/fps/scale decrease/pad black/setsar/format yuv420p/tpad clone/trim=end_frame；音频 aresample 48000、`_tempo`=setrate+aresample、aformat、apad、atrim=end_sample；concat n:v=1:a=1）、`syncAudioLaneFilter`、`syncCheckFilter`（drawtext 名称、fade、xstack、底部 pad 时间码）。
- 交互：拿不准的段黄框标注，点开试听弹层（`syncPreviewArgs`：画面 + 另一台声音，scale≤1280、AAC 192k、shortest），点一处即采用；底部存放位置与「出对齐好的文件」；读不了/没对上红字。

**轻剪落地**
- 窗口：`pages/camera/`（`CameraPage.vue`、`LaneList.vue`、`SyncSheet.vue`（拿不准段与试听弹层）、`ResultOverlay.vue`）；试听生成 mp4 后由 core 读文件转数据 URL？视频体积大不宜 base64；方案：core 把试听写到临时 mp4，通过 `opener.openPath` 在系统播放器打开，或窗口用 `convertFileSrc` 指向临时文件？——窗口无法直接读任意路径，`@dashou/api` 提供 `convertFileSrc`（沙箱可控协议）仅限已授权/插件目录？见待确认项；最小可用方案：试听用 core 生成音频 WAV（short）→ 窗口取字节转 blob URL 播放音频；画面部分显示当前片段缩略帧（core 返回 JPEG 字节）即可，或直接系统播放器打开试听 mp4。默认选「系统播放器打开试听 mp4」最简单可靠（用 `opener.openPath`，core 有 opener 权限），窗口内对话只负责选择「用第 1 处/第 2 处/都不对」。
- core：`features/camera/{rules.ts,math.ts,service.ts}`：math 移植 `tongbu_math.ts`（FFT 预计算 twiddle、缓存 `SyncSpectra`）；rules 移植布局/滤镜图/命名；service 编排：ffmpeg 解码 PCM 到临时文件（一次一路，进度按解码文件数）、读 Buffer→Float32、两两匹配与布局（纯同步计算，放 `setImmediate`/分片避免卡事件循环，进度事件推送阶段）、试听、渲染每 lane 与检查视频、输出。
- 字体：`drawtext` 需要字体文件（中文名）。方案：随插件 `resources/fonts/` 放一份 OFL 中文子集字体（约 1–3MB）并 `fontfile` 指向它；若宿主 ffmpeg 无 drawtext 滤镜，拼接检测时降级为不画字（仅拼屏与时间码也省略，结果仍可用），检测到无 drawtext 时界面不承诺名字标注。需要在打包时确认 `resources/` 目录随 `.dsp` 打包并被随包程序/ffmpeg 子进程可读路径解析（核心需拿到插件根路径：`ctx.plugin.info()` 可能含路径，或 `ctx.paths` 查插件安装目录；列为待核实项）。
- 权限：`opener:allow-open-path`（窗口或 core）；core 现有 opener 只有 reveal，需加 `opener:allow-open-path`（core 走 ctx.opener.openPath）。

**验收**
- 数学/规则单测：`syncFft` 与朴素 DFT 对照误差 <1e-9；`SyncEnvelope` 对已知节奏信号两路（加噪、不同音色）匹配偏移误差 ≤0.01s；`syncMatch` 合成曲线精确偏移命中、两处相似返回 `alternative`、噪声返回 null；`syncGccPhat` 亚采样偏移；`syncPlace` 合成图（4 路）选参考正确、拿不准 votes 聚合；`syncOutputNames` 非法字符替换/去重；`syncVideoLaneFilter` 片段数与总帧数字符级抽查。
- 实机：3 路同场（可用两台手机同时录 + 一段录音，起录时间错开 5–15 秒）对齐，导出文件起止对齐误差目测 ≤1 帧内（对照拍手画面/声音）、对齐检查拼屏口型一致；仅 1 个有声文件报错文案；文件名含 `/ :` 被替换；拿不准段（同一句话重复）出现黄框且试听可选；取消中断渲染无残留。
- mock：页面状态（拖入→逐文件分析进度→拿不准确认→渲染→结果覆盖层）。

### 2.8 水印（`watermark`，路由 `/watermark`）

**行为与默认值**（`watermark/watermark.dart`、`features/watermark/{watermark_page,watermark_style_panel,watermark_controller,watermark_renderer}.dart`）
- 支持视频（mp4 avi mov mkv wmv flv webm m4v mpeg mpg 3gp rmvb ts mts m2ts）与水印图片 png/jpg/jpeg/webp；文字或图片二选一（切图片时保留文字配置）。
- 样式 `WatermarkStyle` 默认：颜色 `#FFFFFF`、边缘阴影（无/描边/阴影）、不透明度 0.5（0.1–1）、大小 1（0.5–2.5）、倾角 21°（−45..45）、加粗否、位置「随机」（随机/固定/平铺）且固定默认右下、平铺密度「适中」（疏 5.0 / 适中 3.0 / 密 1.6 格距系数）、不常显否、浮现 2s（1–60）隐去 3s（1–120），周期 5s；文字大小 `watermarkFontSize` 面积约 1/150、汉字宽 1 其它 0.55、行高 1.25、clamp 12–120：400；图片水印面积约画面 1/60×scale（平铺×0.6），长边不超短边 90%/45%。
- 位置：固定九宫格边距 `min(W,H)*0.04`（恰好贴边处 clip）；随机：每周期用周期序号哈希出 0..1 在两个方向独立，x 在中间 50% 区间并在画面内 clamp（`watermarkOverlayFilter` 的表达式 `st/ld/sin/floor/mod`）。
- 滤镜链：底图偶数化 scale+setsar（HDR 先转 SDR，10bit 跟踪）；overlay 支持定时 `enable='lt(mod(t,cycle),show)'`、rotate+scale2ref 平铺；视频编码 `h264EncodeArgs(encoder, crf:20, rate)`；音频可拷贝（mp4/mov 族且容器允许）否则 AAC 192k；输出扩展名保留 mp4/mov/mkv 否则 mp4。
- 命名：单文件 `名_水印_YYYYMMDD_HHMMSS.ext`；批量 `水印视频_YYYYMMDD_HHMMSS/名_水印.ext`（冲突 `_1`）。
- 预设：最多 12 套、名称最多 12 字、只存样式不存文字图；`copyWith/toJson/fromJson` 容错、`looksSameAs` 去重。
- 预览：`kWatermarkPreviewLongSide=1280` 抽一帧（随机或「换一帧」）实时套样式；「看原大小/看全图」缩放。

**轻剪落地**
- 关键决策：宿主 ffmpeg 是否带 `drawtext`/字体能力未知。**文字水印不依赖 drawtext**：窗口（或 core 的 sharp SVG）把文字按飞剪排版（字号公式、行高、加粗、描边/阴影）渲染成透明 PNG（Canvas 2D 用 PingFang SC 系统字体；导出 PNG 字节→core 缓存临时文件），最终渲染与预览共用这张 PNG；图片水印直接用用户图。overlay 滤镜做旋转（`rotate` 带透明边）、opacity（`colorchannelmixer`/`format=rgba,colorchannelmixer=aa=…` 或 `geq` 替代，优先 `fade` 不行；FFmpeg 中可用 `lut`/`colorchannelmixer` 调 alpha）、平铺（scale2ref + tile 或用多个 overlay；飞剪用单 overlay+表达式，PNG 叠加同样可用）、随机位移动画表达式不变。**文字水印的 PNG 需按「未旋转尺寸」生成，rotate 在滤镜里做**，否则倾斜角与位移中心会偏；渲染时按旋转后包围盒计算位置上限（飞剪中 w/h 为 overlay 输入尺寸，需以 rotw/roth 或 atan 公式在规则里预先算出，确保与飞剪位置语义一致）。
- 窗口：`pages/watermark/`（`WatermarkPage.vue`（文件列表/清空/换图/图片选择）、`StylePanel.vue`（样式/调节两页 + 预设区）、`PreviewStage.vue`、`PresetsDialog.vue`）；预览帧：core 抽帧写临时 JPEG，窗口请求字节转 blob 显示；样式改动在窗口 canvas 上即时重绘（位置/旋转/透明度/平铺近似所见即所得），点「换一帧」请求 core 重新抽帧；最终参数与飞剪一致。
- core：`features/watermark/rules.ts` 移植 `watermark.dart` 全部常量/位置/滤镜构建/预设（JSON 存取走 `ctx.store` 或插件数据文件，与现有 store 体系一致）；`service.ts` 抽帧（`watermarkPreviewFrameArgs`）、渲染（`watermarkArgs`）、任务队列与命名。
- 权限：无新增宿主权限；`ctx.store` 用于预设与上次样式（core 可直接用）。

**验收**
- 规则单测：`watermarkFontSize`、`cycleSeconds`、`watermarkImageSize`、`section` 位置表达式固定/随机（周期序号变化时位置变化、贴边 clip）、`watermarkOutputExtension`、`watermarkSingleName`/批量命名冲突、预设序列化容错与上限 12、`looksSameAs`。
- 实机：10s 视频文字水印（白字阴影、0.5 透明、21°、随机、每 5 秒现 2 秒）导出后抽帧核对 0–2s 有权 2–5s 无；固定位置九宫格任选 2 个核对贴边留白；平铺三档密度成比例；图片水印大小/透明度/倾斜；音频拷贝（mp4）与重编码（mkv）音画正常；预设保存→重启仍在→删除；批量 3 文件目录命名正确；HDR 视频（iPhone 样片）成片不过曝不发灰。
- mock：样式面板交互（色点、滑杆、九宫格、密度、预设对话框）与预览加载态。

### 2.9 字幕（`subtitle`，路由 `/subtitle`）

**行为与默认值**（`core/lib/src/subtitle/{subtitle,link_utils}.dart`、`core/lib/src/asr/{asr_transcript,script_align,ai_proofread,common_words,number_format,word_table}.dart`、`services/asr/{asr_models,local_asr}.dart`、`features/subtitle/*`）
- 输入：视频/音频文件（`isSubtitleSource`）；流程：抽 16k 单声道 s16le PCM（`asrAudioArgs`，取第一音轨、不破坏原片时间轴）→ 本机识别（Paraformer 中文 int8 + 标点 CT-Transformer zh-en int8 + silero VAD；模型在 `models/asr-v1/`：约 308MB，逐文件 SHA-256，镜像顺序 自定义→魔搭→hf-mirror→huggingface；VAD 可随包 630KB）→ `transcriptFromAsr`（拼词、中文数字保守规范化 `formatChineseNumbers`、常用词纠正表 `word_table`、可选口播稿对齐 `alignScript`（拼音比较，同音/平翘舌/前后鼻音以稿为准、英文数字写法以稿为准、读音不同保留识别、coverage<0.5 不改）、句长目标 10/上限 14/最小 4 的 `splitAsrLines` 打分断句）→ 可选 AI 校对（`proofreadMessages` 只改同音/近音错字、不润色、不改数字标点、批量 150 行、只回 JSON `fixes`，响应经 `parseProofread` 与确定性校验应用）→ 生成 `SubtitleLine`（`subtitleLinesFromTranscript`：保持到下一句，末句 +0.3s）。
- 导出：每次新建独占目录 `非丨已提取_YYYYMMDD_HHMMSS/`，写 `<标题>.srt` 与 `<标题>.txt`；标题 `subtitleTitleFileName`（去控制字符、`\/:*?"<>|#`→`_`、≤100 字、去尾 `. `、Windows 保留名前置 `_`、空→`video`）；SRT `HH:MM:SS,mmm`；文案识别完自动复制剪贴板。
- 链接提取/下载（`packages/online/lib/src/downloader.dart`、`yt_dlp.dart`、`parsers.dart`）：从剪贴板文案抽链接（抖音/小红书/B站/快手/微博/皮皮虾…），图集直接下图片，视频优先 yt-dlp（解析地址与原地址），再直链；**轻剪 v1 不做**（无 yt-dlp 随包、平台解析依赖网页脚本），入口移除，不建假按钮。
- 常用词表/数字规范化细表在 `common_words.dart` / `number_format.dart`（本阶段未逐行读，实施时随移植照抄并加单测）。

**轻剪落地**
- 新 sidecar：在现有 Rust 工程（`sidecar/`）增加子命令 `asr <pcm.f32|s16> <modelDir> <mode>` 与 `vad <pcm>`；用 sherpa-onnx 的离线识别（Paraformer）、标点、silero VAD API（需对照 sherpa-onnx-sys 当前版本核对其 C API 符号；若版本过旧先升级绑定）；协议沿用 `PROGRESS <0..1>` stdout 行 + 结果 JSON 写文件（避免大 JSON 走日志）。产物：`transcript.json`（tokens + 时间戳 + 标点）给 core，core 做全部转写/断句/对稿/校对规则（TS 移植，可单测）。VAD 输出语音段（供整理算说话占比、过滤可复用）。
- 模型管理：把 `ModelManager` 升级为「模型包」概念：`uvr`（现有）、`denoise`、`asr`（3 文件 + 可选随包 VAD，展示总大小约 308MB，按文件校验，任一缺失重新下载该文件）；事件继续用 `qj:model` 扩展 `id` 字段；下载失败原因只写日志，界面结论式。
- 权限：core-base 已含 `shell:allow-spawn`；解压 `tar.bz2` 的标点备选包需处理解压（可用 Node 内置 zlib 可解 gzip 不是 bz2；选魔搭 int8 直链优先，若无则把 bz2 解压交给 `ctx.shell` 的 `tar` 系统命令或改选不打包的直接文件镜像；实施时确认选用镜像只留直文件）。
- AI 校对：用宿主 `ctx.ai.chat`（core 或窗口），未配置模型/失败时给 `aiError` 结论式提示「智能校对没做成，字幕已按识别结果导出」，结果的 `aiFixes` 可查看；发送前提示用户文本将交给其配置的模型。
- 窗口：`pages/subtitle/`（`SubtitlePage.vue`、`SubtitleOptions.vue`（口播稿文本域/去口播稿/导入稿文件）、`ProofreadDialog.vue`（校正前后对照、接受/全收）、`ResultCard.vue`（srt/txt 路径、复制文案、在访达显示））；进度：识别 30–85% 段、写文件 85–100%。
- 不做：链接/剪贴板下载、图集、口播稿拖入文件外的其它在线能力。

**验收**
- 规则单测（纯 TS）：`buildSrt`/`buildTxt` 时间格式与换行；`srtTimestamp` 进位；`subtitleTitleFileName` 非法字符/保留名/超长/空；`displayWidth`、`splitAsrLines` 合成的词序列在禁用行首/行尾、长度上限、停顿处断句符合预期；`formatChineseNumbers` 保守规则样例；`parseProofread` 容错与超行号/音节数不符拒绝；`alignScript` 同音改字、异音保留、coverage<0.5 不改。
- sidecar 实机：一段 60 秒普通话讲解视频识别出逐字稿与时间戳，断句合理；带稿对稿修正专有名词；AI 校对开/关对比（失败路径模拟断网）；导出 SRT 在播放器可加载、时间轴与画面口型偏差 ≤0.3s；长音频（>30 分钟）分块识别不断流，可取消；模型未下载时按钮引导下载、下载中断重下续接（或重头）正确。
- mock：页面选项、进度、错误态、复制反馈。

### 2.10 加壳（`frame`，路由 `/frame`）

**行为与默认值**（`protect/phone_spec.dart`、`protect/protect.dart`、`features/protect/{protect_controller,protect_page,phone_frame_painter}.dart`）
- 机型：`phone_spec.dart` 17 款（iphone17promax / iphone17pro / iphoneair / iphone17 / iphone16promax / iphone16pro / iphone16 / iphone15pro / iphone15 / xiaomi17 / xiaomi15 / mate70pro / pura80pro / vivox300pro / findx9pro / magic7pro / oneplus13），每款 3–5 配色（如 曜石黑/雪域白/金砂…）、机身宽高毫米/屏幕像素/ppi/圆角/挖孔/按键/金属度等；默认 `PhoneModel.standard()`（清单首机型首配色）；按输入横竖 `orientedFor`；选择记忆 `protect.phone`。
- 壳绘制（Feijian 用 Flutter Canvas 现画，`phone_frame_painter.dart`）：按 `pxPerMm` 标定、屏幕区透明、边框金属渐变、黑边、挖孔/药丸、按键、天线线，横放时整体逆时针 90°（摄像头在左），按「机型/配色/横竖」缓存到 `frames/<id>_<idx>_横?.png`（先写 `.tmp` 再改名）。
- 模式：单个（默认）/ 拼贴（图片视频一起切）。单个图片：缩放适配屏幕 + 圆角遮罩（`roundedMaskArgs`+`_roundedChain`）叠在壳上，输出 PNG，压到约 ≤1.95MB 反复缩小（`kFramedImageTargetBytes`）；单个视频：同链逐帧 + 壳，输出 `.mov` 透明视频（`TransparentEncoding` 探测：hevc_videotoolbox（`bgra`、alpha_quality 0.9、q:v 60 或 b:v 8M、tag hvc1）优先于 prores_ks 4444；失败回退 ProRes 长边 1280；HDR 先转 SDR；音频 copy 或 AAC 128k），命名 `已加壳_名_YYYYMMDDHHMMSS.png/.mov`；批量文件夹 `非丨已处理完毕_时间`（图）/ `视频丨已处理完毕_时间`（视频）。
- 拼贴：图片 2 张起，2–3 张横放手机上下排、≤3 竖放手机横排、≥4 网格 `ceil(√n)`，间隔 50px；`imageCollageName` `已加壳_组合_时间.png`；超像素上限 `kCollageMaxPixels=2e8` 提示压缩或分几批；支持「压缩组合图片？」（默认不压，选压后先按 `kCollageCompressPixels=1.6e7` 缩小重拼，目标 2MB，重试）。视频拼贴 2–4 个：`videoCollageLayout`（2 上下、3 上一 下二、4 田字，间隔 10px，屏幕偏移加壳，宽高偶数），同一背景渲染同步，输出 `视频拼贴_时间.mov`（透明编码同上，fps clamp 1–120 且 ≤60，`-an`）；非 2–4 报「视频拼贴功能支持 2–4 个视频」。
- 交互：拖入自动处理（自动按文件类型分）；结果文件清单/失败跳过说明/「在访达中显示」；压缩对话框（不压缩/压缩）。

**轻剪落地**
- 壳生成：把 `phone_spec.dart` 机型表（数值、配色、金属色）原样移植到 `src/pages/frame/lib/phoneSpec.ts`；`framePainter.ts` 用 **Canvas 2D** 重写绘制（层叠渐变可以精确用 `createLinearGradient`/阴影/圆角半径、挖孔/药丸、侧键、天线；横放 `ctx.rotate(-π/2)`）；每个「机型|配色|竖/横」生成一张 PNG，字节经 API `frameSaveFrame(key, bytes)` 交给 core 缓存到 `ctx.paths.data/frames/<key>.png` 和临时文件用于 ffmpeg（窗口在每次任务开始时先确保壳图存在，或 core 启动时调用窗口生成——更简单：**窗口侧生成全部必要壳图后把路径传给 core**，core 的 API `protectRun(files, modelKey, mode)` 中带 `frameKey`，core 检查缓存不存在则走 `ensureFrame` 回调窗口？core 不能主动调窗口方法，只能 emit 事件；建议：任务开始前窗口先 `generateFrame` 调 core 存图成功后调用 `protectStart`）。
- core：`features/frame/rules.ts` 移植 `protect.dart`（`roundedMaskArgs`、`_roundedChain`、`_screenChain`、`framedImageArgs`、`framedVideoArgs`、`imageCollageLayout/Args`、`videoCollageLayout/Args`、透明编码参数、`*Shrink` 压缩循环、命名）；`service.ts` 编排：先 `transparentTestArgs` 探测一次透明编码可用性并缓存，按结果选 hevcQuality/prores；图片/视频批量任务队列；拼贴需窗口再生成对应壳图（多个机型同款统一），否则同机型批量。**注意**：飞剪 `framedVideoArgs` 用了 ProRes 与 hevc videotoolbox 的 alpha、`_screenChain` 的 `alphaextract/alphamerge`，原型用 ffmpeg 实测命令是否被宿主 ffmpeg 支持（先做一条 spike，这是本模块最大不确定性）。
- 窗口：`pages/frame/`（`FramePage.vue`、`ModelPicker.vue`（品牌分组+机型+配色色点，当前机型标 `label` 规则）、`ModeSwitch.vue` 单个/拼贴、`CollageDialog.vue` 压缩询问、`ResultList.vue`）。
- 权限：无窗口新权限。

**验收**
- 规则单测：`orientedFor`、`screenX/Y/W/H` 含 `kScreenBleed=2`、`imageCollageLayout` 各数量布局坐标与偶数宽高、`videoCollageLayout` 2/3/4 与越界错误、`framedOutputName`/`framedBatchFolder`、`framedImageShrink`/`collageShrink` 收敛与目标字节、`round` 遮罩表达式字符串。
- 实机：竖拍 1080×1920 图选 3 款机型套壳尺寸对齐、无白边/错位；横素材自动横放；视频套壳输出 .mov 能播放且系统/剪辑软件识别透明通道（QuickTime/Finder 预览；若 hevc 透明不被所有播放器支持则记录已知）；批量 5 张/3 个视频目录命名；2/3/4 拼贴图片各一例与 2/3/4 视频拼贴，总时长=最短，画面同步；单图超 2MB 自动压到 <1.95MB；组合图选压缩后 <2MB；不可读文件跳过并说明；取消无残留。

### 2.11 运镜（`motion`，路由 `/motion`）

**行为与默认值**（`native/yunjing/Sources/yunjing/*.swift`、`features/yunjing/*`）
- 输入：截图（png/jpg/jpeg/webp/heic/bmp/tif/tiff，走 `preview --still` 摆正）与录屏（mp4/mov/m4v，先 `plan` 分析再 `preview`）；输出 `名_运镜_{style}.mp4`（透明 `--look 透明` 用 ProRes 4444 `.mov`），冲突 `_1`；默认样式 `侧滑`，幅度 `轻`，外观 `深色`；样式 10 种（平推/侧滑/立起/悬浮/拉远揭示/聚光/放大镜/分层浮起/甩镜/跳切），幅度 轻/中/强，节奏曲线 自动/柔和/利落/弹性/匀速/甩（每样式有自动曲线），外观 深色/浅色/透明；截图时长默认 `min(10, max(6, 3.2+2.2*blocks.count))`，输出 1920×1080 默认，采样 `--samples 16`（景深/运动模糊，每帧多次渲染平均）。
- 分析（`Analyze.swift` 487 行，本阶段未逐行）：截图找字块（`findBlocks`）→ 焦点块与点击；录屏追踪鼠标、画面变化、点击时刻、时间映射（`--retime` 用于改焦点后重排时间）。
- 渲染（`Render.swift`）：SceneKit+Metal（`SCNRenderer`），每帧多次偏移采样并平均，`snapshot`→RGBA；无 Metal 提示「这台电脑的显卡用不了 Metal，没法渲染 3D」；输出由 `Encoder` 起 ffmpeg（`--ffmpeg`/PATH/常见路径查找），H.264 crf 18 or ProRes 4444 alpha。
- 交互：取景器 6fps 960 宽小图逐帧回放（`preview` JSON 每帧 u,v,Z,yaw,pitch,roll,bob 与各块 lift/scale/pull/dim）；截图可点重点位置（最多 6 处，点已有可删，框 0.28×自适应，zoom clamp 1.15–2.4，`--retime` 重排）；按快门时冻结样式/幅度/外观/输出目录逐条 `render`，进度事件 `分析`/`进度`，可取消（kill 进程）；临时目录 `feijian_yunjing/run_<pid>` 并清理过期目录；启动即探测可用性。

**轻剪落地（最大不确定项，明确排最后并先做 spike）**
- 问题：Swift 渲染器内部要起 ffmpeg，而搭手宿主不把 ffmpeg 路径暴露给插件（窗口只能 `invoke('plugin:ffmpeg|run')`），sidecar 直接调 PATH 里的 ffmpeg 在用户机器上不可靠（可能没装 homebrew ffmpeg）。
- 默认方案（推荐）：移植 `native/yunjing` 到 `QingJian/sidecar-yunjing/`（SwiftPM），**替换 `Encoder.swift`**：用 AVFoundation `AVAssetWriter` 直接写文件——H.264 mp4（`AVVideoCodecType.h264` + bt709 色彩标签）与透明 ProRes 4444（`AVVideoCodecType.proRes4444`、`AVFileType.mov`、`yuva` 像素缓冲；`AVAssetWriterInputPixelBufferAdaptor`）；渲染循环把 RGBA buffer 转 `kCVPixelFormatType_32BGRA`/`_ARGB`；不再依赖外部 ffmpeg；输出保持同命令行 `plan|preview|render` 协议，便于其余 Swift 文件原样复用。分辨率/帧率参数同飞剪。
- 备选方案（若 AVAssetWriter ProRes 透明或色彩管理试做不过）：向宿主团队确认能否给插件提供「ffmpeg 可执行路径」或「核心侧 ffmpeg run」；或在 `.dsp` 内自带精简 ffmpeg 作随包二进制（体积 ~80MB 且与宿主重复，不首选）。
- 打包：`bundle.externalBin` 加 `"binaries/yunjing"`，产物名 `binaries/yunjing-macos-arm64`（先例同 `qingjian-separate-macos-arm64`）；构建脚本在 README/docs 写明需本机 Xcode 命令行工具编译 Swift（非用户运行期需要）。`platforms` 仍只有 macos，Windows 后续另议（飞剪自身提示「只有 Mac 和 Windows 版」）。
- core：`features/motion/service.ts`：spawn sidecar（`ctx.shell.spawn`，非 `encoding:'raw'`，按行读 stdout `分析 0.x / 进度 0.x` 与 JSON 行，stderr 收集、按 pid 匹配沿用 `SidecarRunner` 机制）；临时目录 `ctx.paths.temp/qingjian-yunjing/<jobId>/`（删旧）；保存输入文件路径（图片直接用路径；录屏先用现有探测拿时长/尺寸后传）；输出先写临时名再改名 `writingPath` 语义（先写 `非剪写入中_…` 或 `.part` 再 rename，避免中途文件被误用）。
- 窗口：`pages/motion/`（`MotionPage.vue`、`ViewerStage.vue`（对齐小图序列播放）、`StyleBar.vue`（样式/幅度/节奏/外观）、`FocusOverlay.vue`（截图点击取景框）、`MotionResult.vue`）；取景器数据：core 把 `preview` 写的 6fps jpg 小图目录逐帧字节按需读给窗口（或打包成一个 zip/JSON+若干 JPEG 通过新 API 取块），窗口用 `<img>`/canvas 播放；大文件不整包 base64。
- 权限：core 现有 `shell:allow-spawn/kill` 足够；无窗口新权限。

**验收**
- spike（先于完整开发，1–2 天）：编译 `sidecar-yunjing` 可执行；对一个 PNG 跑 `plan`/`preview`/`render`，AVAssetWriter 输出 mp4 可播放、分辨率/时长/帧率正确；透明外观输出 .mov 带 alpha；记录样本渲染耗时。
- 规则/协议：Swift 原有 `Plan.swift` 样式/幅度/曲线映射测试用命令行 `plan` 对同一输入输出稳定 JSON；core 进度解析（分析/进度行）与取消、异常退出文案；命名 `名_运镜_侧滑.mp4` 冲突 `_1`。
- 实机：截图 10 种样式各出 1 条 6s 左右成片（抽查 3 种细节）；录屏 2 种样式 5s 成片；截图点 2 处重点、删 1 处后重排再渲染（重排后的镜头顺序与点击顺序一致）；透明输出可被剪辑软件导入；取消中途任务进程被杀且无残留目录；无 Metal 环境（可用软件强制禁用检测）提示正确（可跳过或直接验代码路径）。

### 2.12 审片（`review`，路由 `/review`）

**行为与默认值**（`review/review.dart`、`features/review/*`）
- 探测后跑两段分析：声音 `reviewSoundArgs`（`ebur128=peak=true:framelog=quiet,silencedetect=n=-45dB:d=0.4 -f null -`，读全片响度 LRA/峰值与静音段）与画面`reviewPictureArgs`（头 12s 与尾 12s，`scale=240:-2,blackdetect=d=0.2:pix_th=0.10,freezedetect=n=0.003:d=1` 读黑屏/静帧；`kReviewEdgeSeconds=12`）。
- 规则 `reviewIssues(m,{sound,head,tail,hits,soundChecked})`：
  - 声音：无音轨→noSound（提示级）；响度 [−19,−11] LUFS、峰值 ≤−0.5 dB、LRA ≤15 综合判 loud/quiet/peak/uneven；loud/quiet 给 gain 归一 −16；uneven 拉平；无声音只能提示。
  - 开头（0–12s）：黑屏≥0.2s、静帧≥1.0s、静音≥0.8s 且满足「从 0 起、结束 < d−1」判 `headBlack`/`headFreeze`/`headSilence`；开头 8s 内长停顿 >1.5s（留 0.15 边）判 `earlyPause`。
  - 结尾（最后 12s 到结尾）：黑、静帧（仅当静音覆盖到结尾或无声）判`tailBlack/tailFreeze`；可剪出建议区间。
  - 信息级：`platformMark`（tags comment/description 以 `vid:v\w{10,}` 开头→抖音标记）、`location`（tags 含 location 非 accuracy）、`hdr`（colorTransfer）、`lowQuality`（短片 <720p、hevc/av1/vp9 码率阈值×0.6、1080 以下 2.5Mbp/1.5Mbp 之类）、`lowFps`（>1 且 <23）、`landscape`、`words`（敏感词，见下）。
  - 敏感词 `findReviewWords`：5 类词表（极限用语 28、效果承诺、引流、粗口、诱导互动）+ 例外词（第一步/之一/绝对值/微信公众号…）+ 效果承诺正则（提高/提升/涨 N%）；同句同种报一次；用户点「不算」写 ignored（`review.ignored`）；口播敏感词用 ASR 逐字稿检（可选，依赖 ASR 模型）。
  - 排序 fix → look → info；`ReviewCounts`。
- 修正 `ReviewFix`：用户勾选要修的项 → 一次 ffmpeg 出 `名_审过.ext`（mp4/mov/m4v 保留否则 mp4，冲突 `_1`），源文件不动；能剪的相邻 cut 合并成保留段（间隙 >0.05）、`soundFilter`（uneven→`loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000`；loud/quiet→`volume=±XdB,alimiter=limit=0.841:attack=5:release=60:level=false:latency=true`；peak→limiter）、`_stripInfo` 时 `-map_metadata -1`，需要时重编码 H.264 medium crf 18，流拷贝条件 `_copyable={h264,hevc,mpeg4,av1}` 同容器不动；修好后再审一遍；已修展示「已修好 N 处 → 文件名」。
- 交互：拖入→自动审；面板分「能一键修」「要你看」「说明」；每项勾选；「修好再审一遍」；修造成失败/该文件不支持时的提示；声音/画面检查失败分别标「没查成，发之前自己看一眼」。

**轻剪落地**
- 探测：core 新 `probe.ts`：经 ffmpeg 桥执行 `ffmpeg -hide_banner -i <path>`，桥需把非零退出也当结果返回日志；解析 Duration、Streams（video/audio codec、w/h、fps、pix_fmt、bit_rate、color_transfer）、format/tags（ffmpeg 打印的 `comment`/`location` 等 metadata）；`hasAlpha`/rotation 从侧数据推断（rotation 可读 `Display Matrix: rotation of`）；缺失字段按 `undefined`，不猜。风险：某些容器 ffmpeg -i 不出 tags 或码率（未写 bit_rate 用文件大小/时长估）。在规则中把不确定字段降级为「不判该条」。
- 执行：`features/review/rules.ts` 移植 `review.dart`（全部阈值/词表/例外/正则/修正参数）；`service.ts`：probe → 并发 3 个 ffmpeg 分析任务（sound、头 picture、尾 picture），拿到 logs 调 `parseReviewSound`/`parseReviewPicture`；「口播敏感词」按需调 ASR sidecar；修正：构建 `ReviewFix` → 一条 ffmpeg 命令（多段时脚本文件版本问题同过滤）→ 完成后重新跑审查；进度分段（探测/分析/修正/复审）。
- 窗口：`pages/review/`（`ReviewPage.vue`、`ReviewResultCard.vue`（分组与勾选）、`IssueItem.vue`（跳到对应时间预览可选，P2）、`FixDialog.vue`（确认修正与目标文件名）、`WordSettingsDialog.vue`（忽略词管理/总开关））；文案结论式（「开头 1.2 秒是黑屏，可以剪掉」式，不写 dB 术语除非是用户需要理解的「偏小声/偏大声」）。
- AI 不参与；无新 model 外依赖（口播词可选依赖 ASR 包）。

**验收**
- 规则单测：`parseReviewSound`（silence 开闭对、Summary 解析、−70→null、open 补满、间隔 <0.05 合并）；`parseReviewPicture`（black/freeze 段、偏移、到结尾截断）；`reviewIssues` 合成媒体场景逐条命中/不命中（loud −9.5、quiet −20.2、peak −0.4、uneven 16、loud 与 uneven 互斥规则按飞剪原判断条件照抄）；头/尾剪区间边界（恰好 d−1、短于 min）；`findReviewWords` 例外词与同句去重、大小写/空白；`ReviewFix` 的 keep 合并、`soundFilter` 串、`encodeVideo/encodeAudio` 判定矩阵；`reviewOutputPath` 冲突。
- 实机：准备 4 条样片（正常/开头黑屏+静音/尾黑屏+偏小声/带口误或重复和长停顿）审出对应项；勾选全部可修剪项修正后新文件时长正确、首尾干净、响度回到范围内、画面无跳帧错位；原文件未改；再点审查显示全部通过；只勾一部分修正只动所选；仅信息级问题（如 HDR）时修正按钮禁用并说明；带抖音 comment tag 的样片识别出平台标记并修正后 metadata 清除；口播敏感词在 ASR 就绪时可查、未就绪给下载引导不阻断其它检查。
- mock：拖入解析态、无问题「通过」态、分组计数、失败态。

## 3. 共享基础设施建议

### 3.1 路由与首页开放

- `router/index.ts` 增 12 条 hash 路由：`/sound`（已有）、`/convert`、`/organize`、`/filter`、`/split`、`/mix`、`/camera`、`/watermark`、`/subtitle`、`/frame`、`/motion`、`/review`；不存在的路径保持 catch-all 到 `/`。
- `ModuleGrid.vue`：每格绑定 `route`，实现一个模块就把对应 `soon` 去掉；点击即 `router.push`，首页不再用 emit `select`。未开放格子点击仍提示「这个功能还在准备中。」。`HomePage.vue` 若仍需处理 `select`，改为查表导航。
- 所有新页面放进 `src/pages/<name>/`，私有组件/组合式函数同目录（RL-07）；`.vue` ≤300 行、`.ts` ≤500 行，大页面拆子组件。
- 窗口当前 520×590（`plugin.json`）偏小：建议把默认窗口调到可容纳列表/预览的尺寸（如 1120×780、min 940×640），并在各页用响应式栅格；若不想动默认尺寸，至少 `watermark/frame/motion/review` 采用单列可滚动布局。这是待确认决策（见第 6 节）。

### 3.2 core 模块组织

- 保持 `src-dashou/index.ts` 的 `definePluginApi` 平铺 api（窗口 `useApi` 不能嵌套命名空间）；新增方法命名按模块前缀：`convert*`、`tidy*`、`filter*`、`split*`、`mix*`、`camera*`、`watermark*`、`subtitle*`、`frame*`、`motion*`、`review*`、`probeMedia`、`sound*`（密音扩展）。`src-dashou/types.ts` 逐步膨胀时拆出 `src-dashou/contracts/<feature>.ts`（纯共享类型），`types.ts` 仅做重导出与通用类型；规则函数不放进 types 文件。
- core 内部按域建目录：`src-dashou/features/<domain>/{rules.ts, service.ts}`；`Center` 增加各 service 字段，事件统一命名 `qj:<domain>`；`service.ts` 不直接 `import node:fs` 做业务判断以外的共享逻辑，统一走 `lib/fsUtil.ts`（写临时、原子改名、清理、路径冲突）与 `lib/probe.ts`。
- 通用任务队列：从现 `jobs.ts` 抽出 `lib/taskQueue.ts`（状态机 `pending → running → done/failed/canceled`、串行、节流 120ms 发事件、`cancel(id)/cancelAll()/clearFinished()`、进度 `0..1` 与阶段文本；每任务带 AbortSignal 与清理函数列表），`sound` 后续可迁移进来，新模块直接复用；每模块一个队列实例，事件 payload 带模块的 `jobs` 快照（沿用现有 `JobState` 形状可泛化为 `TaskState<T>`）。
- ffmpeg 桥扩展（`src-dashou/ffmpeg.ts`、`src/lib/ffmpegBridge.ts`、`src/lib/hostFfmpeg.ts`、事件类型）：
  - `FfmpegBridge.run(args, signal, { timeoutMs, durationSeconds? })` → 返回 `{ code, logs }`，非零退出不再抛错（由调用方判断，如探针本来就返回 1、`-f null -` 分析也可能非零）；
  - 桥事件 `qj:ffmpeg-run` 增加 `durationSeconds`；窗口 `ffmpegBridge` 监听 `ffmpeg:progress` 用 `time/duration` 节流上报进度（新事件 `qj:ffmpeg-progress` 或合并进任务事件）；
  - `hostFfmpeg` 增加可选日志上限参数（默认 64KB；分析类任务如关键帧/场景放 1–4MB，注意宿主事件负载上限需实测），并在 `ffmpeg:exit` 时立刻返回 `{code, logs}`；
  - 窗口 `pagehide` 清理保持；core 侧超时按模块设置（默认 15 分钟可配，长任务 60 分钟，`onBeforeQuit` 等待 3s 仍保留，其余由 sidecar kill/ffmpeg kill 兜底）。
- ffmpeg 能力探测：`lib/ffmpegCapabilities.ts` 首次启动时让窗口桥跑 `ffmpeg -hide_banner -encoders` 与 `ffmpeg -hide_banner -filters`（日志文本），解析可用编码/滤镜/版本保存到 core 内存与 `ctx.store`；模块据此隐藏不可用输出并选择 `-/filter_complex` 还是 `-filter_complex_script`；探测结果进 `bootstrap` 供窗口使用。mock 下这些是空（mock 未实现 ffmpeg），需要 mock 环境下不阻塞渲染（视为“未知”，允许操作但实机才验证）。
- 探测 `probe.ts`：统一「ffmpeg -i 解析」，结果类型 `MediaProbe{duration,hasVideo,hasAudio,width,height,fps,videoCodec,audioCodec,videoBitRate,pixelFormat,colorTransfer,rotation,tags,hasAlpha}`；需要精确字段时再用 ffmpeg 短解（如 keyframe 时间、首帧）。

### 3.3 sidecar 与模型管理

- sidecar 统一保留一个 Rust 工程（`QingJian/sidecar/`，已有人声分离）为主，子命令路由：`separate`（现状）、`denoise`；ASR/VAD 建议**独立二进制 `qingjian-asr`**，避免 Paraformer+punct 模型体积与初始化拖慢分离任务、也便于单独更新 sherpa-onnx 依赖；`bundle.externalBin` 变为 `["binaries/qingjian-separate", "binaries/qingjian-asr", "binaries/yunjing"]`（运镜若落地）。dev 变体名 `<base>-macos-arm64`。
- `SidecarRunner` 抽通用 `spawnTool(bin, args, {onLine,onProgress,onResultFile,signal})`：按 pid 匹配 + 缓存早到事件（宿主 runId 空串问题原样保留），stdout 行协议统一：`PROGRESS <0..1>`、`LOG <文本>`（可选）、终态退出码 0=成功、结果写路径由参数传入；取消= `ctx.shell.kill(pid)`；启动失败文案按能力区分（「分离组件不可用，请重新安装轻剪。」/「识别组件不可用，请重新安装轻剪。」/「运镜组件不可用，请重新安装轻剪。」）。
- `ModelManager` 升级为多包清单（见 2.9），每包字段：`id`、`title`、`files: [{path, size, sha256, urls[]}]`、`totalBytes`、可选 `bundled`；状态事件 `qj:model` 带 `packId`；下载逻辑复用现 `.part` 流式+校验、三镜像顺序（429 不用）与 140ms 节流；并行下载只允许一个包；取消下载清理 `.part`；`bootstrap` 返回各包状态数组（保留现有字段兼容 `sound` 页）。
- `http:allow-fetch` 不用于 core 下载（core 用 Node fetch 现路径），窗口不直接下载模型。

### 3.4 公共 UI 组件与状态

- 把「文件列表 + 任务队列 + 结果卡」从 `pages/sound/components/` 逐步泛化到 `src/components/common/`：`FileDropArea`（选文件/选目录/清空）、`TaskList`（按任务展示状态/进度/取消/清空，替代或包装现 `JobList`）、`ResultCard`（成功/跳过/失败列表 + 在访达显示 + 打开目录）、`ModelBanner`（某模型包状态与下载按钮，包装 `ModelBar`）、`DirPickerButton`（记住上次目录，`ctx.store`）。
- 格式化：`src/lib/format.ts` 扩 `formatDuration`、`formatBytes`、`formatTime`；文案规范：不露「ffmpeg/模型/编码器/参数」等词，失败用结论式（RL-08）。
- 设置页：`SettingsPage.vue` 增加“输出位置（默认源目录/上次选的目录）”“运镜/加壳等组件状态”“识别模型状态”分区；不把内部参数放给用户。
- 权限与清单增量：`plugin.json` 窗口 `main-ui` 新增 `opener:allow-open-path`（若试听/打开成片走系统播放器）、`ai:allow-chat`（若 AI 在窗口调用；推荐 core 侧用 `ctx.ai` 则不加）；`core-base` 同步加 `opener:allow-open-path`（旧宿主）；`bundle.externalBin` 增加新 sidecar；无需新增 fs/http 权限给窗口；`csp` 维持；`platforms` 维持 `["macos"]`。所有含随机性的规则依赖（分割/混剪乱序）允许注入 rng 便于测试。

### 3.5 逐模块预计新增文件清单（供拆任务）

| 模块 | core 侧（`src-dashou/`） | 窗口侧（`src/`） | 新文档（`docs/modules/`） |
|---|---|---|---|
| 基础设施 | `lib/taskQueue.ts`、`lib/probe.ts`、`lib/ffmpegCaps.ts`、`lib/fsUtil.ts`、`lib/sidecarTool.ts`、`ffmpeg.ts`/`model.ts` 改造 | `lib/hostFfmpeg.ts`/`lib/ffmpegBridge.ts` 改造、`components/common/{FileDropArea,TaskList,ResultCard,ModelBanner,DirPickerButton}.vue`、`lib/format.ts` 扩展 | `core.md`、`model.md`、`sidecar.md` 更新；新增 `host-ffmpeg-matrix.md` |
| 密音 | `features/sound/{rules,service}.ts`、`jobs.ts` 扩展、`sidecar/` denoise、模型清单 | `pages/sound/{SoundPage.vue,components/*}` 扩展（四动作卡、二级页） | `sound.md` 更新 |
| 转换 | `features/convert/{rules,service}.ts`、`contracts/convert.ts` | `pages/convert/{ConvertPage.vue,components/{KindTabs,VideoPanel,AudioPanel,ImagePanel,PdfPanel,OutputPlace}.vue}`、`pages/convert/lib/{pdfRender,pdfEdit}.ts`（动态 import pdfjs-dist/pdf-lib） | `convert.md` |
| 整理 | `features/organize/{rules,scanner,service}.ts`、`contracts/organize.ts`、`sidecar/` vad | `pages/organize/{OrganizePage.vue,components/{SourcePicker,BatchList,PlanCard,PairList,ResultList}.vue}` | `organize.md` |
| 过滤 | `features/filter/{rules,retake,patch,service}.ts`、`contracts/filter.ts` | `pages/filter/{FilterPage.vue,components/{ModeCards,RetakePanel,PatchPanel,PatchLinesDialog,ResultDialog}.vue}` | `filter.md` |
| 分割 | `features/split/{rules,shot,service}.ts`、`features/shared/{frameStream,frameAnalysis}.ts`（分割/混剪共用）、`contracts/split.ts` | `pages/split/{SplitPage.vue,components/{DurationForm,ShotForm,SegmentList,SplitResultDialog}.vue}` | `split.md` |
| 混剪 | `features/mix/{rules,service}.ts`、`features/shared/frameAnalysis.ts` 复用、`contracts/mix.ts` | `pages/mix/{MixPage.vue,components/{SourcePanel,ParamsDialog,MixProgress,MixResultDialog}.vue}` | `mix.md` |
| 机位 | `features/camera/{math,rules,service}.ts`、`contracts/camera.ts`、`resources/fonts/…` | `pages/camera/{CameraPage.vue,components/{LaneList,SyncSheet,PreviewChoice,ResultOverlay}.vue}` | `camera.md` |
| 水印 | `features/watermark/{rules,service}.ts`、`contracts/watermark.ts` | `pages/watermark/{WatermarkPage.vue,components/{FileList,StylePanel,PreviewStage,PresetsDialog}.vue}`、`pages/watermark/lib/textWatermarkPng.ts` | `watermark.md` |
| 字幕 | `features/asr/{rules,proofread,align}.ts`（纯规则）、`features/subtitle/{rules,service}.ts`、`contracts/subtitle.ts`、`sidecar-asr/`（独立 Rust 工程或子目录） | `pages/subtitle/{SubtitlePage.vue,components/{SubtitleOptions,ProofreadDialog,ResultCard}.vue}` | `subtitle.md`、`asr.md`（模型包与 sidecar） |
| 加壳 | `features/frame/{rules,service}.ts`、`contracts/frame.ts` | `pages/frame/{FramePage.vue,components/{ModelPicker,ModeSwitch,CollageDialog,ResultList}.vue}`、`pages/frame/lib/{phoneSpec,framePainter}.ts` | `frame.md` |
| 运镜 | `features/motion/{rules,service}.ts`、`contracts/motion.ts`、`sidecar-yunjing/`（SwiftPM，含 `Encoder` 改造） | `pages/motion/{MotionPage.vue,components/{ViewerStage,StyleBar,FocusOverlay,MotionResult}.vue}` | `motion.md` |
| 审片 | `features/review/{rules,service}.ts`、`contracts/review.ts` | `pages/review/{ReviewPage.vue,components/{ReviewResultCard,IssueItem,FixDialog,WordSettingsDialog}.vue}` | `review.md` |

> 上表文件名可按实现拆分微调，但**目录归属（RL-02/RL-07）与“规则/服务分离”红线不变**；每个 `.ts` 超 500 行前先按规则/执行/契约拆开。

## 4. 实施阶段与验收

用户确认的大方向是「密音补全 → 转换 → 整理 → 过滤 → 分割 → 混剪 → 机位 → 水印 → 字幕 → 加壳 → 运镜 → 审片」。按依赖做 3 处微调并说明：

1. **基础设施准备（阶段 0，与密音并行/先做小 spike）**：ffmpeg 桥改造（进度/非零码/日志上限）、`probe.ts`、能力探测、通用任务队列、`ModelManager` 多包、`http` 无关；对宿主 ffmpeg 跑一组 spike 命令（`-/filter_complex`、libwebp/av1、h264_videotoolbox、prores_ks 透明、hevc alpha、drawtext、xstack、overlay rotate）记录结果——这些结果决定后续模块的降级分支。
2. **VAD/ASR sidecar 提前**：整理需要 VAD（小模型 630KB），过滤去口误需要 ASR（308MB），原顺序里字幕在很后面。建议把 sidecar 分两段：VAD（可随包，阶段 2 之前）→ Paraformer+punct（阶段 4 过滤之前），字幕页 UI 仍按原顺序排在第 9。理由：不让过滤、整理依赖“未来的模块”。

阶段 0 的 ffmpeg spike 至少覆盖以下命令（用宿主窗口 ffmpeg 在实机各跑一次，记录版本号与退出码/日志；失败项直接决定对应模块的降级开关）：

```text
ffmpeg -hide_banner -version
ffmpeg -hide_banner -encoders        # 关注 libx264 libx265 h264_videotoolbox hevc_videotoolbox prores_ks libwebp libaom-av1 libvpx-vp9 libmp3lame libvorbis libopus gif mjpeg png
ffmpeg -hide_banner -filters         # 关注 overlay rotate scale2ref gblur eq xstack drawtext afade tpad loudnorm ebur128 silencedetect blackdetect freezedetect geq alphamerge alphaextract zscale
ffmpeg -hide_banner -i <mp4>         # 探测字段完整度：Duration / Streams / Display Matrix / metadata tags
ffmpeg -filter_complex_script <file> -i <in> -f null -   # 旧写法
-/filter_complex <file> 形式的等价测试（FFmpeg 7+）
同一段测试素材：音量统一 loudnorm JSON 是否出现在日志且 <64KB；ebur128+silencedetect 日志长度；blackdetect/freezedetect 日志格式
lavfi color red@0.5 128x128 透明探测（protect 的透明编码 hevc/prores 各一次，输出 .mov 用系统预览检查 alpha）
overlay 旋转带透明（已旋转 PNG）是否可用；xstack 4 路拼屏 + 时间码
```

阶段 0 结束产出：`docs/modules/core.md` 更新桥事件/API 变更与能力探测清单；`docs/modules/host-ffmpeg-matrix.md` 记录每个能力「支持/不支持/有差异」及对应模块降级结论。

推荐顺序与每阶段验收：

| 阶段 | 内容 | 关键依赖 | 验收标准（阶段出口） |
|---|---|---|---|
| 0 | 基础设施 + host ffmpeg spike | 宿主 ffmpeg | 桥新接口在实机通过：能拿到日志 JSON、进度有百分比、非零退出返回；能力探测落盘；spike 清单记录每项支持与否并落到各模块降级开关 |
| 1 | 密音补全（提取音频/音量统一/降噪/人声分离命名对齐） | 0、降噪模型、sidecar denoise | 2.1 验收全过；人声分离回归；降噪实机可听提升且不崩 |
| 2 | 转换（视频改画/音频/图片/PDF/GIF） | 0、能力探测 | 2.2 验收全过；PDF 100 页内不崩、带密码提示 |
| 3 | 整理（VAD sidecar 先做） | 0、VAD、模型包（VAD 随包/下载） | 2.3 验收全过；只移动不删除；扫描耗时达标 |
| 4 | 过滤（三模式、去口误、导入 WAV 补录；ASR sidecar 先做） | 0、ASR、VAD 可选 | 2.4 验收全过；ASR 模型未就绪时三模式仍可用；大滤镜脚本实测通过 |
| 5 | 分割（按时长/按镜头；无损列为 P2 可选） | 0、镜头检测 TS | 2.5 验收全过（无损项标记为未启用） |
| 6 | 混剪（穿插/首尾相接） | 0、分割帧管线 | 2.6 验收全过；30 素材扫描与渲染可取消 |
| 7 | 机位 | 0、TS 数学移植、字体资源 | 2.7 验收全过；拿不准交互闭环；拼屏口型对齐 |
| 8 | 水印 | 0、窗口 canvas 叠字 PNG、sharp 可用 | 2.8 验收全过；HDR 样片颜色正常 |
| 9 | 字幕页（识别/断句/对稿/AI 校对/导出；链接功能不做） | 4 的 ASR、`ctx.ai` | 2.9 验收全过；导出 SRT 时间轴准确 |
| 10 | 加壳（手机壳 canvas 绘制 + 透明视频；先 spike 透明编码） | 0、canvas 绘制、ffmpeg 透明编码 | 2.10 验收全过；透明视频可被验证；透明编码不可用时自动回退 ProRes |
| 11 | 运镜（Swift sidecar，先 spike AVAssetWriter） | 0、Xcode 构建环境 | 2.11 spike 与验收全过；不依赖系统 ffmpeg |
| 12 | 审片（探测 + 分析 + 修正 + 可选口播敏感词） | 0、probe、ASR（可选） | 2.12 验收全过；修正后复审通过 |

每个阶段内部完成度要求：对应规则函数有单测（如工程无测试运行器，本阶段 0 加入 `vitest` 或在 `package.json` 加 `test` 脚本，纳入 typecheck 同一验收口径）；`pnpm typecheck` 通过；mock 页面状态可走通；实机按该节验收；同步 `docs/modules/<模块>.md`（新模块新建，更新 `docs/README.md` 索引）与 `docs/modules/core.md` 中路由/契约/权限表。

## 5. 风险与缺口清单（含降级）

| # | 风险/缺口 | 影响 | 降级/对策 |
|---|---|---|---|
| R1 | 宿主 ffmpeg 缺滤镜/编码器（libwebp、libaom-av1、libvpx、drawtext、xstack、overlay rotate、prores_ks、hevc_videotoolbox、`-/filter_complex` 文件参数） | 转换图片/WebM/GIF、水印、机位拼屏、加壳透明、长滤镜脚本 | 阶段 0 spike 逐项实测；能力探测后隐藏不可用输出项；脚本参数新旧双写法；文字与标注统一改 PNG 叠加避开 drawtext；透明编码不可用回退 ProRes；最后兜底「该功能暂不可用」但不假成功 |
| R2 | 无 ffprobe，`ffmpeg -i` 解析字段不全（tags、码率、旋转、alpha） | 审片/整理/混剪/机位探测精度 | probe 返回可选字段；规则对缺失字段不判；需要精确值时用一次 ffmpeg 短解/日志补（如 `-vf showinfo` 第一帧）；把已知差异写进验收用例 |
| R3 | 窗口 ffmpeg 无 stdout 数据流 | 分割/混剪流式镜头与废片分析、整理取帧 | 分块写 rawvideo 临时文件，core 读 Buffer 逐帧；块大小上限 8MB；长时间素材有磁盘/耗时成本，进度可见可取消 |
| R4 | 无麦克风/录音 API | 密音录音、过滤补录录音 | 密音不做录音；过滤补录只接受导入 WAV（可选 WAV 试听原片上下文）；UI 不出现假录音按钮 |
| R5 | 无 yt-dlp/在线解析，`http:allow-fetch` 白名单与单包 8MB 限制 | 字幕链接下载 | v1 不做，入口去掉；未来若做需另评估自带二进制与网络策略 |
| R6 | 无 PDF 原生库 | 转换 PDF | 窗口 pdf.js/pdf-lib 分块读写；超大/复杂 PDF 可能慢或内存高，加页数/大小提示与分块释放；失败给结论文案 |
| R7 | ASR 模型约 308MB、下载链路易失败；sherpa-onnx 绑定版本 | 字幕、过滤去口误、审片敏感词、整理说话占比 | 分文件下载与重试、镜像顺序；VAD 随包仅 630KB 先解锁整理；ASR 未就绪时各功能明确降级不阻断；阶段 0 先验证 Rust 绑定符号可用 |
| R8 | 滤镜图很大（过滤多停顿、机位多片段、混剪多片段）→ 命令行长度/解析耗时 | 过滤/机位/混剪/审片修正 | 优先文件参数；必要时合并/简化表达式或拆成多趟中间文件（先无损中间再二次处理）；单任务片段上限并在界面提示分批发 |
| R9 | 运镜 Swift 渲染器原本内部调 ffmpeg，宿主路径不可得 | 运镜 | 阶段 11 前 spike：改 AVAssetWriter；若透明 ProRes 写不出，与 Team Leader/宿主确认 ffmpeg 路径方案；再不行降级只做 H.264 不透明并明示限制 |
| R10 | 自动改写用户文件（整理移动、分割/过滤/审片输出位置） | 数据安全 | 整理只移动不删除、先方案后确认、待删目录可恢复；所有模块默认输出新文件不覆盖源，冲突加序号；写临时名后原子改名；取消清理临时目录 |
| R11 | macOS TCC / 沙箱：core Node 写桌面/下载/外部盘可能弹权限或失败；窗口读临时文件受限 | 全模块输出与预览 | 路径写入错误分类记录到日志并给结论式提示；预览数据一律经 core API 读字节；必要时提示用户换目录到用户选择的位置 |
| R12 | `resources/` 随包资源（字体、VAD 包）在 `.dsp` 内的解析路径未确认 | 机位标注字体、VAD 随包 | 阶段 0 确认 `ctx.plugin.info()`/插件根路径能否拿到以及随包程序能否读；拿不到就全部改下载（字体改窗口 canvas 画字转 PNG，VAD 改下载 630KB） |
| R13 | 窗口默认尺寸 520×590 对 12 个页面偏小 | 布局与验收体验 | 待确认：调大默认窗或各页响应式；组件按现尺寸也能用 |
| R14 | 端口/产物/类型红线 | 工程规范 | 新依赖（pdfjs-dist、pdf-lib、vitest）走 pnpm；禁 `any`、`as`；`.vue≤300`、`.ts≤500`；不改生成物；不动宿主 app |

## 6. 待 Team Leader / 用户确认的决策

按推荐默认给出，未回复即按默认推进：

1. **窗口尺寸**：默认调大到约 1120×780（min 940×640）以容纳列表/预览（推荐）；或保持 520×590 全部单列布局。
2. **存在感文案与命名**：人声分离输出后缀与标签统一为飞剪的「人声/配乐」（`_人声`/`_伴奏`），v1 的「环境音」更名（推荐）；若需保留旧名则做映射并在 docs 注明。
3. **过滤「补录」**：只支持导入 WAV + 试听原片（推荐）；或 v1 完全隐藏补录入口，仅保留三模式+去口误。
4. **过滤/分割无损**：v1 关闭无损快切，默认重编码（推荐，等关键帧扫描方案验证后再开）；或在阶段 5 同时实现 showinfo 关键帧扫描并提高日志上限。
5. **转换 PNG/WebP/AVIF 输出**：以能力探测为准，缺 libaom-av1 时 AVIF 项不出（推荐）；是否接受 AVIF 走另一可用方案由实施 spike 决定。
6. **机位拼屏文字**：随包 OFL 中文字体子集并 `fontfile`（推荐）还是改用无文字拼屏 + 窗口叠加标签；需先确认 R12 资源路径。
7. **运镜编码**：改 AVAssetWriter（推荐）还是先申请宿主提供 ffmpeg 路径/spawn；若两者都不通，是否接受 v1 运镜只出 H.264 无透明。
8. **AI 能力位置**：整理复核、字幕校对走 core `ctx.ai.chat`（推荐，窗口无需 `ai` 权限），首次使用弹出「文本将交给所选模型」确认；或完全不做 AI（提供普通按钮不出现）。
9. **审片敏感词与口播**：ASR 就绪才显示「听口播」入口（推荐）；不做口播检测仅检画面前后与音频指标。
10. **测试工具**：新增 `vitest`（推荐）或使用 `node:test` + `tsx`（取决于工程偏好/已装依赖）。

---

本文档供后续阶段按模块拆任务与写实现文档使用；模块落地时以各节「验收」作为可测标准，任何与飞剪原值的偏差需在对应 `docs/modules/<模块>.md` 记录理由。

## 附录 A：飞剪源码 → 轻剪移植对照速查

| 飞剪源文件 | 迁移方式 | 轻剪落点 | 备注 |
|---|---|---|---|
| `packages/core/lib/src/media_formats.dart`、`sorting.dart`、`video_rate.dart`、`versions.dart`、`output_planner.dart` | 1:1 TS 移植为共享规则 | `src-dashou/features/shared/{mediaFormats,sorting,videoRate,versions,outputPlanner}.ts` | 扩展名表、自然排序、`h264EncodeArgs` 被多个模块复用；先做 |
| `miyin/{miyin,sound}.dart` | 规则移植（`take.dart` 不迁） | `features/sound/rules.ts` | 录音不可做 |
| `convert/convert.dart`、`gaihua/gaihua.dart` | 规则移植 + GIF 档位补读 | `features/convert/rules.ts` | PDF 部分改为窗口 js 库 |
| `engine/lib/src/pdf_tool.dart` | 不移植 | 窗口 pdfjs-dist/pdf-lib | PDFium 不可随包 |
| `tidy/tidy.dart`、`features/tidy/tidy_scanner.dart` | 规则全移植；扫描部分重写 | `features/organize/{rules,scanner}.ts` | 指纹/批方案纯函数可直接测；VAD 走 sidecar |
| `filter/{filter,retake,patch}.dart` | 全量规则移植 | `features/filter/{rules,retake,patch}.ts` | `findRetakes` 依赖 ASR 输出结构，先定 `AsrWord` TS 类型 |
| `split/{split,shot_detect,lossless}.dart` | 规则 + 检测器移植；无损看 keyframe 条件 | `features/split/{rules,shot}.ts` | `shotFrameArgs` 改输出 raw 文件 |
| `montage/{montage,smart_montage}.dart` | 全量规则移植 | `features/mix/rules.ts` | 与分割共用 `frameAnalysis` |
| `tongbu/{tongbu,tongbu_math}.dart` | 全量纯 TS 移植（core Node 跑） | `features/camera/{rules,math}.ts` | `SyncSpectra` 缓存、FFT 预计算保留 |
| `watermark/watermark.dart` | 全量规则移植；文字改 PNG 叠加 | `features/watermark/rules.ts` + `pages/watermark/lib/textWatermarkPng.ts` | 角度/尺寸位置语义需与飞剪 `rotw/roth` 对齐 |
| `subtitle/{subtitle,link_utils}.dart`、`asr/*.dart` | 文本规则移植；`link_utils` 只保留 `sanitizeFilename` 等本地部分 | `features/asr/rules.ts`、`features/subtitle/rules.ts` | 在线下载与平台判定不迁 |
| `protect/{phone_spec,protect}.dart`、`features/protect/phone_frame_painter.dart` | 数据表移植；绘制改 Canvas 2D | `pages/frame/lib/{phoneSpec,framePainter}.ts`、`features/frame/rules.ts` | 壳图生成在窗口，ffmpeg 在 core |
| `native/yunjing`（Swift） | 原样移植 + `Encoder` 改 AVAssetWriter | `sidecar-yunjing/` | 其余 Swift 文件复用；先 spike |
| `review/review.dart` | 全量规则/词表移植 | `features/review/rules.ts` | 探测字段来自 `probe.ts`（ffmpeg -i） |
| `engine` 的 `progress_parser.dart`/`job_queue.dart` | 思路复用 | `lib/taskQueue.ts`、`lib/probe.ts` | 进度优先用宿主 `ffmpeg:progress.time` |
| `packages/online/*`、`services/asr/*`、`services/sound/*`、`features/record/*` | 不直接移植（模型清单/下载逻辑参考） | `ModelManager` 多包 + `sidecar*` | 在线下载、录音不做 |

## 附录 B：实现前必须先确认的事实项（避免按猜测编码）

1. `ctx.plugin.info()`/插件根路径能否让 core 与随包子进程访问 `resources/` 下的字体与随包模型（R12）。
2. 宿主 ffmpeg 的版本与 §4 阶段 0 spike 清单结果；`ffmpeg:log` 单事件与总计上限能否按需调高（关键帧/场景检测日志）。
3. `shell:stdout` 行协议在现有 `encoding` 缺省下是否按行切；若否，ASR/运镜 sidecar 的进度与结果读取需按原始 `encoding:'raw'` 自行缓冲（`SidecarRunner` 已有类似处理可参考）。
4. 窗口预览数据通道：大体积字节（帧序列/PDF 页）经 core API 分块或 `convertFileSrc` 哪种可用、单次调用负载上限多少；试听走 `opener.openPath` 的权限在实机是否成功。
5. `ctx.ai.chat` 的模型配置为空时返回形态，用于把「未配置」与「失败」区分成不同结论文案。
6. 加壳/转换中依赖的 PNG 透明、hevc alpha、ProRes 4444 输出在宿主 ffmpeg 下能否被系统与剪辑软件正确识别（决定导出格式矩阵）。

