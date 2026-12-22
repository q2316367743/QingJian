# 轻剪 · 转换

转换（`convert`，路由 `/convert`）对齐飞剪 `packages/core/lib/src/convert/convert.dart`、
`gaihua/gaihua.dart`、`engine/lib/src/pdf_tool.dart` 与 `features/gaihua/gaihua_controller.dart`。
规则、队列编排与落盘在 core；ffmpeg 任务经宿主 ffmpeg 桥在窗口执行；PDF 解析与渲染在窗口内动态加载
`pdfjs-dist` / `pdf-lib`，core 只负责读字节与原子写入成品，不增加原生依赖。

## 入口与页面

- 首页 `ModuleGrid` 的「转换」tile 为开放态（说明「换格式、压体积、处理 PDF」），`HomePage` 的
  `onSelectModule` 点击后进 `/convert`；首页顶部提示同步提到密音与转换。
- `src/router/index.ts` 注册 `/convert` 懒加载 `pages/convert/ConvertPage.vue`。

| 文件 | 职责 |
|------|------|
| `pages/convert/ConvertPage.vue` | 页头（标题「转换」、返回、总进度、设置入口）、文件卡、类型分栏、当前面板、导出位置、结果区、底部开始 / 取消全部 |
| `pages/convert/components/FileBar.vue` | 已选文件卡（数量 / 类型汇总 / 大小，可继续添加文件、添加文件夹、清空、展开列表逐个移除） |
| `pages/convert/components/KindTabs.vue` | 选到多种类型时出现，点按切换当前类型；只对列表里有文件的类型显示 |
| `pages/convert/components/VideoPanel.vue` | 改尺寸（6 种比例）/ 转格式（MP4/MKV/MOV/GIF/AVI/FLV/WMV，按能力过滤；MP4/MKV/MOV/FLV 另选 H.264 / H.265 编码，按能力过滤），显示 GIF 10MB 提示与当前格式+编码提示 |
| `pages/convert/components/AudioPanel.vue` | 8 种音频格式，按常用 / 无损 / 专业分组，按能力过滤 |
| `pages/convert/components/ImagePanel.vue` | 四种任务（转格式 / 压小一点 / 做成图标 / 合成 PDF）与转格式目标 JPG/PNG/WebP/AVIF/ICO |
| `pages/convert/components/PdfPanel.vue` | 四种 PDF 任务（转 JPG / 转 PNG / 拆成单页 / 合并成一个）与结论提示 |
| `pages/convert/components/OutputPlace.vue` | 默认保存位置或用户选定文件夹（只展示文件夹名，不显示绝对路径） |
| `pages/convert/components/ResultList.vue` / `ResultItem.vue` | 成功 / 失败汇总、预错误列表、逐任务进度条、取消、输出文件条（在文件夹中显示）、清空已完成 |
| `pages/convert/convert.css` | 转换页共享样式（卡片、网格、分段、选项卡、提示），只用 `--fj-*` 变量 |
| `pages/convert/lib/pdfRun.ts` | 手动任务（PDF 与图片合成 PDF）的窗口编排：读取、数页、驱动、写页 / 写 PDF、收尾 |
| `pages/convert/lib/pdfBytes.ts` | base64 转换、25MB 阈值读取（分块拼装）、密码 / 损坏结论映射 |
| `pages/convert/lib/pdfRender.ts` | 动态加载 pdf.js、blob worker、按 200 DPI 渲染页面到 canvas（白底）并转 JPG / PNG |
| `pages/convert/lib/pdfEdit.ts` | 动态加载 pdf-lib：数页、逐页拆成单页 PDF、按顺序合并、图片合成 PDF |
| `src/stores/convert.ts` | 页面选择状态（文件列表、类型分组、各项选项、输出目录、预错误、手动任务占用） |
| `src/stores/app.ts` | 转换任务队列、能力快照、订阅与全部 `convert*` 桥接方法 |
| `src/lib/format.ts` | 类型 / 动作 / 状态中文文案、任务进度与文件名截取 |

界面文案只写结论（不出现 ffmpeg、编码器、滤镜、参数、错误码与路径）；禁用原生弹窗，统一用
TDesign `MessagePlugin`；图标经 `AppIcon` 映射；暗色主题由 `--fj-*` 变量自动适配。

### 页面流程

1. 「添加文件 / 添加文件夹」→ `app.convertPick(kind)`；文件夹递归 3 层、最多 500 个，跳过 `.` 开头项与
   不支持扩展名；不支持的选中项计入 `skipped`；已存在的同路径文件去重。
2. 文件按类型分组（视频 / 音频 / 图片 / PDF），列表有多个类型时显示 `KindTabs`，默认选数量最多的类型
   （相同数量按固定顺序视频 → 音频 → 图片 → PDF）。
3. 各面板选择任务与选项；目标选项按 `capabilitiesAllow(app.convertCapabilities, needs)` 隐藏不可用项，
   当前选中项不可用时自动切到第一个可用项；探测未完成或列表为空时按未知处理，显示全部选项。
4. 开始：PDF 四种任务与「图片合成 PDF」走 `startManualConvert`（窗口读取 + JS 库），其余走
   `app.convertStart`（core 队列调 ffmpeg）。开始前按需探测能力（`onMounted` 调
   `ensureConvertCapabilities`，已探测到则不再请求）。
5. 结果区轮询 store 中的任务列表：运行中显示进度与百分比，完成后显示结论或输出文件名（只显示
   文件名，点击调用 `convertRevealPath`），失败显示文件名与结论；手动任务占界面锁 `manualBusy`。

## 共享契约（`src-dashou/contracts/convert.ts`）

纯类型与只读常量，窗口与 core 共用，不引入 Node / 浏览器专用模块：

- `ConvertKind = 'video' | 'audio' | 'image' | 'pdf'`；`ConvertAction` 12 种；`ConvertStatus` 5 种；
  `ConvertAudioFormat` 8 种；`ConvertImageFormat` 5 种；`ConvertVideoCodec = 'h264' | 'h265'`。
- `ConvertJob { id, path, name, action, status, progress, message, outputs }`；
  `ConvertJobState { jobs, running, currentId }`；
  `ConvertCapabilities { known, encoders, filters, version }`；`ConvertBootstrap { jobs, capabilities }`。
- 输入 / 输出：`ConvertStartInput { action, files, outputDir?, format?, codec?, ratio?, pageTotals? }`、
  `ConvertStartResult { jobIds, folder }`、`ConvertBinary { name, size, data }`（base64）、
  `ConvertChunk { data, offset, nextOffset, done, size }`、`ConvertReadChunkInput { path, offset, length }`、
  `ConvertWritePageInput { jobId, page, totalPages, data }`、
  `ConvertWritePdfInput { jobId, data, input?, page?, totalPages?, suffix?, extension? }`、
  `ConvertPreparedImage { data, width, height }`、`ConvertWriteResult { path }`、
  `ConvertFinishInput { jobId, error?, message? }`。
- 选项表：`VIDEO_SIZES`（6 种比例）、`VIDEO_FORMAT_OPTIONS`（7 种目标，含 `needs`）、
  `VIDEO_CODEC_OPTIONS`（H.264 / H.265，含 `needs`）、`VIDEO_CODEC_FORMATS`（`.mp4 .mkv .mov .flv`）与
  `videoFormatSupportsCodec(ext)`（判断目标格式是否支持选编码）、
  `AUDIO_FORMAT_OPTIONS`（8 种，按常用 / 无损 / 专业分组，含 `needs`）、
  `IMAGE_FORMAT_OPTIONS`（5 种，含 `needs`）、`PDF_ACTION_OPTIONS`（4 种）；
  `capabilitiesAllow(capabilities, needs?)`：未探测（`known:false`）或能力列表为空（探测不完整）一律允许，
  探测完整后缺任一编码器或滤镜即隐藏；PDF 选项不带 `needs`。
- 扩展名与归类：`CONVERT_VIDEO_EXTENSIONS`（12 个，含 `.webm`、`.m4v`、`.3gp`、`.mpeg`、`.mpg`、`.ts`）、
  `CONVERT_IMAGE_EXTENSIONS`（10 个：`.jpg .jpeg .png .webp .heic .heif .avif .bmp .tif .tiff`）、
  `CONVERT_AUDIO_EXTENSIONS`（21 个，与密音一致）、`extensionOfName`、`convertKindForName`
  （顺序视频 → 音频 → 图片 → PDF，`GIF` 不算图片，不支持返回 `null`）。
- PDF 尺寸：`PDF_RENDER_DPI = 200`、`PDF_RENDER_MAX_EDGE = 6000`、`PDF_IMAGE_MAX_EDGE = 2560`；
  `pdfRenderSize(widthPt, heightPt, { dpi?, maxEdge? })`（按 72/in 换算、长边封顶、像素至少 1）；
  `pdfPageSizeForImage(width, height)`（长边固定 842 点等比，非法尺寸回退 `[595, 842]`）。
- 事件名：`CONVERT_EVENT = 'qj:convert'`（任务快照）、`CONVERT_CAPABILITIES_EVENT = 'qj:convert-capabilities'`（能力快照）。

## core 规则（`src-dashou/features/convert/`，均为无 I/O 纯函数，另有说明除外）

| 文件 | 内容 |
|------|------|
| `rules-media.ts` | `convertKindOf`、`groupByConvertKind`（固定组序、组内保序、丢弃不支持）、`defaultConvertKind`（最多者，平局按固定顺序）、`isImageFile` / `isPdfFile` / `isConvertAudioFile` / `isConvertVideoFile` |
| `rules-video.ts` | `videoSizeFor`、`isAllowedVideoFormat`（`.mp4 .mkv .mov .gif .avi .flv .wmv`）、`isAllowedVideoCodec`（`h264` / `h265`）、`isGaihuaVideo`、`gaihuaFolderName`、`gaihuaUsesFolder`（>1 个才建目录）、`gaihuaOutputPath`、`SQUARE_PIXELS`、`resizeArgs`、`convertArgs`（含 `codec`） |
| `rules-gif.ts` | 10MB 严格上限、8 档默认档位与 3 档兜底、手机遮罩判定、两遍调色盘参数、时长估算、进度区间、MB 文案、截短步长 |
| `rules-audio.ts` | `isAllowedAudioFormat`、`audioConvertArgs`（复用密音 `audioFormatCodecArgs`）、`audioConvertBaseName`、`audioConvertOutputPath` |
| `rules-image.ts` | `imageFormatMatches`、`imageTargetFormat`、`icoSizesFor`、`imageCompressFormat`、`imageArgs`、`imageFolderName`、`imageOutputPath`、ICC 配置查找与 Display P3 判定 |
| `rules-pdf.ts` | `PDF_ACTIONS`、`pdfActionToImage`、`pdfFolderName`、`pdfPageSuffix`、`pdfOutputPath`（输入名 / 后缀 / 扩展名安全校验），并重导出页面尺寸规则 |
| `capabilities.ts` | `parseEncoders`（`^\s*[A-Z.]{6} ([A-Za-z0-9][A-Za-z0-9_.-]*)\s`，兼容表头 `=` 行不误收）、`parseFilters`（`^\s*[A-Z.|]{2,3} ([A-Za-z0-9][A-Za-z0-9_.-]*)\s`，兼容 ffmpeg 9 两字符标志位与旧版三字符标志位）、`parseVersion`、`FfmpegCapabilities`（缓存、8 秒超时、依次跑 `-hide_banner -encoders` / `-filters` / `-version`，任一失败或解析结果为空保持 `known:false`，成功后 emit 能力事件） |
| `probe.ts` | `parseConvertProbe`（`ffmpeg -hide_banner -i` 日志：容器时长、视频流自身时长（流 `DURATION` 元数据）与起点偏移 `videoStartOffset`、视频流尺寸与像素格式、透明通道、smpte432 提示、旋转 90/270 时交换宽高、SAR（`SAR n:m` / `sample_aspect_ratio` 元数据）与 `sampleAspect` / 按 SAR 还原并偶化再按旋转转正的 `displayWidth/displayHeight`（供混剪使用，既有 `width/height` 语义不变）、音频流字段）、`probeConvertMedia`、`measureVideoDuration`（只复制视频流跑空输出，从进度日志解析画面时长，失败回退容器时长）、`probeImage`（透明通道时再用 `alphaextract + signalstats YMIN` 判真实透明像素，读取文件头识别内嵌 Display P3 ICC，PNG 配置用 zlib 解压） |
| `safety.ts` | 路径与写入净化：`allowedPathKey` / `isAllowedPath` / `matchesAnyPath`、`PathAllowlist`（来源文件与输出目录白名单）、`isSafeNamePart` / `isSafeSuffix`、`safeBaseName`（拒绝空名、`.`、`..`、路径分隔符与 NUL）、`isDirectChild`（成品必须在任务输出目录直属一层）、`shouldDiscardManualOutput`（写入后取消 / 结束丢弃判定） |
| `rules-image.test.ts`、`rules.test.ts`、`rules-gif-pdf.test.ts`、`capabilities-probe.test.ts`、`safety.test.ts` | `node --test` 规则测试，覆盖图片 / 视频 / 音频 / GIF / PDF / 归类分组 / 能力与探测解析 / 路径净化与白名单 / PDF 批量目录 / 取消丢弃判定，共 33 项 |
| `plan.ts` | `planConvertStart`：校验动作 / 格式 / 编码 / 尺寸与合并至少两份，按可选 `isAllowed` 白名单与类型过滤不存在、越权或类型不符的文件并按 `pathKey` 去重；决定输出基础目录、批量文件夹前缀（PDF 按本批输出页数合计 >1 建目录，页数列表与去重后文件数一致时才采信）、是否手动任务与任务条目（合并与图片合成 PDF 各 1 条，其余每文件 1 条） |
| `runtime.ts` | `ConvertRuntime` / `ConvertOutputContext` 与 `runBridge`（ffmpeg 进度映射） |
| `service.ts` | `processConvertJob`：按动作分发改尺寸 / 转格式 / GIF / 音频 / 图片，逐任务探测、预留路径、原子写入与结论文案 |
| `gif.ts` | `convertVideoToGif`：默认 8 档逐档两遍调色盘试转，全超限后按体积估算时长截短并用兜底 3 档 × 最多 3 轮继续试；截短按视频画面时长（流时长优先，缺失时测视频流时长，再回退容器时长），并向两遍参数传视频流起点偏移 `startOffset` |
| `image.ts` | `runImage`：转格式 / 压小 / ICO；同格式跳过、压小后不更小则删成品保留原图；HEIC / HEIF / AVIF 首次失败时用 tile 网格 `[0:g:0]` 重试 |
| `pdfIO.ts` | `readSourceFile`、`readChunkFile`（单次最多 8MB，非法长度回退 4MB）、`writePdfPage`（临时写渲染页 → ffmpeg 压到长边 2560 → 原子落盘）、`writePdfDocument`（校验输入属于当前任务、后缀 / 扩展名安全、成品在任务输出目录直属一层）、`prepareImageForPdf`（探测并转高质 JPG、透明铺白底、base64 返回 `{ data, width, height }`）、`commitManualOutput`（写入后复核取消 / 结束并删成品）；写入后复查取消并删除已落盘成品 |
| `queue.ts` | `ConvertQueue`：任务队列、批次目录、预留防重、顺序执行、手动任务驱动、取消 / 清空 / 收尾、`qj:convert` 节流（120ms，阶段/终态强制）；记录 `convertPick` 来源路径与输出目录白名单，`readSource` / `readChunk` / `prepareImage` / `start` 与手动写入入口校验；写入返回后调 `commitManualOutput` 复查取消 / 任务状态并清理成品 |

### 文件归类与默认分组

- 支持类型由扩展名（不区分大小写）判断：视频、音频、图片、PDF；`.gif` 不归入任何一类（不按图片处理），
  其余不支持的扩展名被过滤。
- 选入多个类型时组顺序固定为视频 / 音频 / 图片 / PDF；默认类型取文件数最多者，数量相同取固定顺序靠前者。

### 命名与输出位置

默认保存在第一个源文件所在文件夹；用户通过「选择文件夹」指定导出目录时保存在该目录（不存在会自动创建，
失败文案「写不了文件，请检查磁盘空间或权限。」）。一次提交产生多个输出时在基础目录下新建时间戳文件夹
（`createUniqueFolder` 重名依次 `_2`、`_3`…），整批结束且目录为空时自动清理。

| 动作 | 单次输出数 | 批量文件夹前缀 | 命名与冲突 |
|------|------------|----------------|-------------|
| 视频改尺寸 | 每个输入 1 个 | `非丨尺寸_YYYYMMDD_HHMMSS`（输入 >1） | `原名_9x16.mp4`（比例冒号换 `x`，保留输入扩展名；WebM 输入仍输出 `.webm`）；冲突或等于源文件加 `_1`、`_2`… |
| 视频转格式 / GIF | 每个输入 1 个 | `非丨格式_YYYYMMDD_HHMMSS`（输入 >1） | `原名.ext`；冲突或等于源文件加 `_1`、`_2`… |
| 音频转格式 | 每个输入 1 个 | `非丨觅音导出_YYYYMMDD_HHMMSS`（输入 >1） | 目标扩展名与原扩展名不同：`原名 (原格式_ext).ext`；相同：原名（`.m4a` 转 ALAC 为 `原名 (ALAC).m4a`）；冲突或等于源文件加 `_1`、`_2`… |
| 图片转格式 / 压小 / 图标 | 每个输入 1 个 | `非丨图片_YYYYMMDD_HHMMSS`（输入 >1） | 转格式与图标用原名，压小加 `_压缩`；冲突或等于源文件加 `_1`、`_2`… |
| PDF 转 JPG / PNG | 每页 1 张 | `非丨PDF_YYYYMMDD_HHMMSS`（本批输出页数合计 >1） | `原名_第03页.jpg`；只有一页不加后缀；页码位数取 `max(2, 总页数位数)`；冲突或等于源文件加 `_1`、`_2`… |
| PDF 拆分 | 每页 1 份 | `非丨PDF_YYYYMMDD_HHMMSS`（有输出的文件页数合计 >1） | 同页后缀；只有一页的 PDF 在开始前跳过 |
| PDF 合并 | 1 份 | 无（单条目） | 条目名「合并 N 份 PDF」；成品以排序后第一份的名字加 `_合并.pdf`；冲突加 `_1`… |
| 图片合成 PDF | 1 份 | 无（单条目） | 条目名「合成 PDF」；成品以第一张成功准备的图片名字加 `_等N张.pdf`（仅 1 张时无后缀）；冲突加 `_1`… |

冲突判断同时看本批已预留路径与磁盘上已存在文件（`pathKey` 归一 + `fileExistsSync`），输出路径与源文件
的同路径判断用 `resolve` 归一（兼容 Windows 反斜杠与 POSIX 斜杠）；成品一律先写临时文件再原子落入目标
（`writeOutput`），失败或取消不会留下半成品。

## 动作细节

### 视频改尺寸（`video-resize`）

- 目标尺寸：`16:9` 1920×1080、`9:16` 1080×1920、`1:1` 1080×1080、`4:3` 1440×1080、
  `3:4` 1080×1440、`21:9` 2560×1080；非法比例报「请选择目标尺寸。」。
- `resizeArgs`：`-y -loglevel error -i 输入`，映射 `-map 0:V:0 -map 0:a? -sn -dn`（保留全部音轨），
  滤镜 `SQUARE_PIXELS`（`scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1`）后
  `scale=W:H:force_original_aspect_ratio=decrease,pad=W:H:(ow-iw)/2:(oh-ih)/2,setsar=1` 等比缩边居中黑边。
- 默认视频 `libx264 -preset slow -crf 20 -maxrate 50M -bufsize 50M -profile:v high`、`yuv420p`，音频
  `-c:a copy`，MP4 系（`.mp4 .mov .m4v .3gp`）加 `-movflags +faststart`；输出扩展名为 `.webm` 时改用
  `libvpx-vp9 -crf 24 -b:v 0 -row-mt 1 -deadline good -cpu-used 2`，不加 `-movflags`。
- 首次转码非零退出时改为 `copyAudio:false` 重试一次（WebM 用 `libopus 160k`，其余 `aac 192k`）；
  仍失败记日志「视频改尺寸失败（退出码 N）：…」并报「这个视频改尺寸没有成功，请重试。」。

### 视频转格式（`video-format` / `video-gif`）

- 目标扩展名允许 `.mp4 .mkv .mov .gif .avi .flv .wmv`；提交时 `format: '.gif'` 由 `planConvertStart`
  归一为动作 `video-gif`；不支持的格式报「请选择要转成的格式。」。
- 编码选择：目标为 `.mp4 .mkv .mov .flv` 时可传 `codec: 'h264' | 'h265'`（缺省 `h264`，非法报
  「请选择要转成的视频编码。」）；`.avi` / `.wmv` / GIF 忽略 `codec`。界面按
  `capabilitiesAllow` 隐藏缺 `libx264` / `libx265` 的编码选项。
- `convertArgs` 保留输入视频像素格式归一（`SQUARE_PIXELS`）：
  - `.mp4 .mkv .mov .flv`：H.264 用 `libx264 -preset medium -crf 23 -pix_fmt yuv420p`；
    H.265 用 `libx265 -preset medium -crf 28 -pix_fmt yuv420p`，`.mp4` / `.mov` 另加 `-tag:v hvc1`；
    音频 `aac 192k`。MP4/MKV/MOV 映射全部音轨（`0:V:0`、`0:a?`），FLV 只取首条音轨（`0:a:0?`）。
  - `.avi`：`mpeg4 -q:v 6` + `libmp3lame 192k`，只取首条音轨。
  - `.wmv`：不指定视频编码器（沿用 ffmpeg 默认），音频 `wmav2 192k`，只取首条音轨。
  - MP4 系输出加 `-movflags +faststart`。
- 失败日志「视频转格式失败（退出码 N）：…」，结论「这个视频转换没有成功，请重试。」。

### GIF（`video-gif` 与转格式选 GIF）

- 严格小于 `GIF_SIZE_LIMIT_BYTES = 10_000_000` 字节才算达标（`size < 10MB`）。
- 两遍调色盘：第一遍 `gifPaletteArgs` 输出 `palettegen=max_colors=N:reserve_transparent=0`；
  第二遍 `gifArgs` 用 `paletteuse=dither=bayer:bayer_scale=N` 并带 `-loop 0`。滤镜先
  `setpts=PTS-STARTPTS`（截短时加 `trim=duration=…`）、`scale=trunc(iw*sar/2)*2:ih,setsar=1`、按档位帧率
  `fps=N`，再 `scale='min(档位宽度,iw)':-1:flags=lanczos`；带透明通道的输入先铺白底再叠加，尺寸为
  `1530×3036`（±2 像素内）的视频额外套圆角手机屏白色遮罩。
- 默认 8 档（帧率 / 宽度 / 颜色数 / bayer 档）：12/540/128/5 → 11/520/128/5 → 10/480/96/5 →
  9/440/96/4 → 8/420/64/4 → 6/360/48/4 → 5/320/40/3 → 4/280/32/3；第一档进度 5→78%，其余档平分
  78→95%。首个达标档直接作为成品，结论文案「已自动压缩到 10MB 内」。
- 全部超限时用最后一档体积估算可保留时长：`min(原时长, 原时长 × 10MB / 实测体积 × 0.92)`，至少 1 秒；
  对齐飞剪 `gaihua.dart`：原时长优先取视频流自身时长（`probe.videoDurationSeconds`，日志没有流时长时用
  `measureVideoDuration` 只复制视频流量一次，超时 / 失败再回退容器时长），音轨比画面长时不会多估；
  再按兜底 3 档（4fps/280/32/3、2fps/240/16/3、2fps/200/8/2）各最多 3 轮尝试，每轮失败后时长乘 0.82
  （不小于 1 秒，等于 1 秒后该档不再继续），两遍参数都带 `startOffset = max(0, 视频流起点 - 容器起点)`，
  读取时加 `-t (时长 + startOffset + 1).000`（对齐飞剪 `common(offset: v.startOffset)`；飞剪数值来自 ffprobe
  包级探测，本插件没有 ffprobe 通道，以 ffmpeg 日志与视频流空跑进度获得等价结果）；成功文案
  「已自动压缩到 10MB 内，只保留了前 X 秒」；进度 95→99%。全部失败报
  「无法将 GIF 压缩到小于 10.00MB，最小尝试结果为 Y.MB。」。中间临时文件在任务结束（含取消）后清理。

### 音频转格式（`audio-convert`）

- 8 种目标：`mp3`（`libmp3lame`，44.1kHz、320k、双声道）、`aac`（`aac`，同前）、`m4a`（`aac 256k`，
  `+faststart`）、`flac`（`flac`，16-bit 或源 >16-bit 时 32-bit）、`wav`（16-bit PCM 或源 >16-bit 时
  `pcm_s24le`，带 `-rf64 auto`）、`alac`（`alac` `s16p`/`s32p`，`-f ipod`，输出 `.m4a`）、
  `ogg`（`libvorbis`，320k）、`opus`（`libopus 128k`、`-vbr on -compression_level 10`，先以 `aformat`
  把声道布局收进 mono/stereo/3.0/quad/5.0/5.1/6.1/7.1）。
- 统一参数 `-y -i 输入 -vn -sn -dn … -map_metadata 0 输出`；源位深由 ffmpeg 探测日志解析（`probeConvertMedia`
  的 `bits`）决定高位深是否保留。非法格式报「请选择要转换的格式。」。
- 失败日志「音频转换失败（退出码 N）：…」，结论「这个音频转换没有成功，请重试。」。

### 图片（`image-format` / `image-compress` / `image-ico`）

- 读入格式：`.jpg .jpeg .png .webp .heic .heif .avif .bmp .tif .tiff`（`.gif` 不算图片）。
- 转格式目标 `jpg / png / webp / avif / ico`：请求 JPG 但图片带透明时自动改存 PNG
  （`imageTargetFormat`）；源扩展名已经是目标格式（`.jpeg` 算 JPG）时跳过，文案「已经是这种格式了，没有重新转换。」。
- 压小一点：长边超过 2560 时等比缩到 2560，使用均衡档（JPG `q:v 6`、WebP `quality 80`、AVIF `crf 32`）；
  目标格式：AVIF 保持 AVIF，WebP 或带透明存 WebP，其余存 JPG；成品不小于原图时删除成品并保留原图，文案
  「这张图片已经很小了，保留原图。」。
- 做成图标：按原图长边从 `[16, 32, 48, 64, 128, 256]` 取不超过长边的尺寸（太小保底 `[16]`），
  透明背景保留；一条 `-filter_complex` 内最大尺寸等比缩放 + 白底 pad（不透明填充保护）后 `split` 到
  各尺寸，每个尺寸一路 `-map [oN]`，`-c:v png -f ico`；只取一帧。
- `imageArgs`：`-filter_complex` 固定按「Display P3 转 bt709 基色（保持 sRGB 传递）→ 缩小长边
  （`min(iw,maxEdge)` lanczos）→ `sidedata=mode=delete` → `format=rgba|rgb24`」顺序；带透明转不透明格式
  时先铺白底再叠加；AVIF 透明拆为彩色与 alpha 两路（`yuva444p` → `split` / `alphaextract` 双 map）；
  HEIC / HEIF / AVIF 首次失败时用 `[0:g:0]`（tile 网格）重试一次；码率 / 质量默认档：JPG `q:v 2`、
  PNG `-pred mixed`、WebP `quality 92 -compression_level 6`、AVIF `libaom-av1 -still-picture 1 -crf 20
  -cpu-used 6`；统一 `-map_metadata -1 -frames:v 1`。
- `probeImage` 先看像素格式是否带 alpha 通道，再用 `alphaextract + signalstats` 的 `YMIN < 255` 判实际
  透明像素；Display P3 判断优先看流信息里的 `smpte432`，否则读文件头 ICC 配置（支持 PNG 内嵌解压）比对
  rXYZ ≈ 0.515 / gXYZ ≈ 0.292。失败日志「图片处理失败（退出码 N）：…」，结论「这张图片没有处理成功，请重试。」。

### PDF 与图片合成 PDF（手动任务）

这五类动作（`pdf-to-jpg`、`pdf-to-png`、`pdf-split`、`pdf-merge`、`image-pdf`）不经过 ffmpeg 队列，由窗口
在运行时动态加载 JS 库处理；core 侧任务以 `running` 状态创建并等待窗口回调，同一时间只允许一个手动
批次（页面的 `manualBusy` 锁按钮）。

- **读取**：窗口 `readPdfBytes` 先看文件大小：小于 25MB 调 `convertReadSource(path)` 一次取回 base64；
  25MB 及以上按 8MB 分块循环调 `convertReadChunk({ path, offset, length })`，依次拼成完整
  `Uint8Array`（单块出错或 `done` 即停）。core 的 `readSourceFile` / `readChunkFile` 只读普通文件，且
  `ConvertQueue` 要求路径属于 `convertPick` 来源白名单或任一任务文件（否则超时/越权读取直接拒绝），失败
  统一报「读不了这个文件。」。
- **密码 / 损坏**：`pdf.js` 抛出 `PasswordException` 或 `pdf-lib` 抛出 `EncryptedPDFError` / 含 encrypted
  信息时，界面显示「这个 PDF 有密码，先去密码再试。」；其余解析错误显示
  「这个 PDF 打不开，可能已损坏。」。预检阶段失败会记入页面预错误列表（文件名 + 原因）并跳过该文件。
- **PDF 转 JPG / PNG**：开始前逐份读取并数页（pdf.js），请求 `convertStart` 时附带每份页数
  `pageTotals`（本批输出页数合计 >1 时 core 建 `非丨PDF_时间` 批量目录，单份多页也建；`pageTotals` 与去重后
  文件数不一致时按文件数保守判断），每份文件一个任务。窗口逐页渲染：
  pdf.js worker 以 `?raw` 源码生成 Blob URL 启动（清单 CSP 的 `worker-src blob:` 已满足），页面点按
  72/in、200 DPI 换算到像素且长边封顶 6000，canvas 先铺白底再渲染，JPG `toBlob` 质量 0.92 / PNG
  无损；每页经 `convertWritePage({ jobId, page, totalPages, data })` 交给 core，core 先用 ffmpeg
  `imageArgs` 把渲染页压到长边 2560（JPG 高档 `q:v 3`、PNG 无损）并原子落盘为
  `原名_第NN页.(jpg|png)`；单页渲染或写入失败时记录首条原因并继续其余页；取消时停止循环。收尾调
  `convertFinishJob`：有错误时任务失败并删除已写出的页；无错误且成功写出时置完成（进度 1）。
- **拆成单页**：开始前用 pdf-lib 数页，只有一页的文件跳过并提示「只有一页的 PDF 不用拆分。」；`pageTotals`
  为有输出的文件页数，合计 >1 时 core 建 `非丨PDF_时间` 目录（单份多页也建）。窗口逐页用
  `PDFDocument.create()` + `copyPages` 生成单页 PDF（一次只产出一页），调用
  `convertWritePdf({ jobId, data, input, page, totalPages, extension: '.pdf' })`，core 校验 `input` 属于当前任务、
  以 `pdfPageSuffix(page, total)` 命名、成品必须是任务输出目录直属子文件，再原子写入；全部页写完后收尾。
- **合并成一个**：至少两份 PDF（否则提示「至少要选两份 PDF 才能合并。」）；窗口按文件名排序（`zh-Hans-CN`
  数字顺序）后依次读取并 `copyPages` 接进一个新文档，一次 `convertWritePdf` 写回；core 以
  `文件列表第一份名字 + _合并.pdf` 命名（`baseInput = files[0]`）。单份读取或合并失败按飞剪
  `pdf_tool.dart` 逐份包装为 `${文件名}：原因`（原因为结论式中文，带出具体是哪一份，不暴露路径 / 技术词
  / 错误码）；整体保存失败只报结论。
- **图片合成 PDF**：每张图先调 `convertPrepareImage({ jobId, path })`：core 探测图片（尺寸 / 透明 /
  Display P3）并用 ffmpeg 转为长边不超过 2560 的高质 JPG（带透明先铺白底；HEIC/AVIF 失败可 tile 重试），
  临时文件读取后立即删除，返回 `{ data, width, height }`（原始宽高）；窗口把成功的图片按列表顺序
  `embedJpg` 写进新 PDF，每张一页，页面长边 842 点等比铺满；随后调用 `convertWritePdf({ jobId, data,
  input: 第一张成功图片路径, totalPages, suffix: N>1 ? _等N张 : '', extension: '.pdf' })`。`input` 必须属于
  当前任务文件，`suffix` 为空或仅含安全文件名片段（拒绝 `..`、路径分隔符、空名），成品必须落在任务输出
  目录直属一层。部分图片失败时记预错误并在完成任务时附消息「有 N 张图片没有放进去。」；全部失败报
  「没有可以合成 PDF 的图片。」或首条原因。
- **写入净化与取消竞态**：`convertPrepareImage` 只接受属于当前 `image-pdf` 任务的文件；`convertWritePage` /
  `convertWritePdf` 的输入路径、后缀与扩展名经 `safety.ts` 校验，`pdfOutputPath` 只取安全基名并拒绝不合法
  片段，最终路径必须满足 `isDirectChild(任务输出目录, 成品)`。`pdfIO` 在原子落盘后再查一次取消并删除已写
  成品；`commitManualOutput`（`pdfIO.ts`）在写入返回后用 `shouldDiscardManualOutput` 复核 `aborted` / 任务
  状态 / `meta.active`，若已取消或任务已结束就释放预留、删除成品并抛 `CanceledError` /「任务已经结束。」，
  不再把路径写进 `job.outputs`、进度或事件，避免取消瞬间遗留磁盘文件。写入提交前 `writeOutput` 也会检查
  `signal.aborted`。
- **手动任务收尾规则**（`ConvertQueue.finishJob`）：任务不再 `running` 时忽略（取消或已收尾不重复处理）；
  传入 `error` → 删除本任务已写输出并置 `failed`（结论文案经 `conclusionText`）；`error` 为空且
  `outputs` 为空且 `message` 也为空 → `failed`「没有生成任何文件。」；逐个 `stat` 输出必须存在且非空，
  否则删除输出并 `failed`「文件没有保存成功，请重试。」；否则置 `done`、进度 1、保留 `message`。
  每次收尾都会释放批次名额；批次全部结束后若非空批量目录为空则自动删除。
- **取消手动任务**：`cancelJob` 对运行中的手动任务 abort 对应信号、把任务置 `canceled`、清空并异步删除
  已写出的输出、释放预留路径与批次；窗口侧的 `convertWrite*` 抛出带 `CanceledError` 名称或含
  「已取消 / 任务已经结束」的错误，编排代码据此停止循环直接返回；`cancelAll` 同时取消全部等待任务与
  运行中的手动任务。

### 能力探测

`convertProbeCapabilities` → `FfmpegCapabilities.ensure()` 只真正探测一次并缓存（并发调用复用同一个
Promise）；依次用宿主 ffmpeg 桥跑 `-hide_banner -encoders`、`-hide_banner -filters`、`-hide_banner -version`
（各 8 秒超时、日志 256KB 上限）。任一命令非零退出或抛错时保持 `known:false`，不阻断界面（mock 下即
如此）；成功后用 `parseEncoders` / `parseFilters` / `parseVersion` 解析并 emit `qj:convert-capabilities`。
当前宿主 ffmpeg 桥只把 stderr 作为 `ffmpeg:log` 转发，而列表命令输出到 stdout，日志为空时解析结果为空，
此时同样保持 `known:false`（不隐藏任何选项）；探测完整后界面用 `capabilitiesAllow` 隐藏缺编码器 / 滤镜的
目标选项，例如缺 `libaom-av1` 不显示 AVIF、缺 `palettegen/paletteuse` 不显示 GIF，文案不出现技术词。

## 队列与调度（`ConvertQueue`）

- 路径白名单：`convertPick` 返回的来源文件经 `rememberSources` 以 `pathKey` 归一保存，`convertPickOutput`
  返回的输出目录经 `rememberOutputDir` 保存。`convertStart` 只接受来源白名单内的文件（`planConvertStart`
  的 `isAllowed` 谓词）；显式 `outputDir` 必须属于已选输出目录白名单，否则报「请重新选择输出文件夹。」。
  `convertReadSource` / `convertReadChunk` 只允许白名单来源或任务文件，避免窗口读取任意路径或让 ffmpeg
  访问任意文件；`convertPrepareImage` 要求路径属于当前 `image-pdf` 任务。
- 一次 `convertStart` 由 `planConvertStart` 生成计划：动作与文件类型匹配（视频动作只收视频等）、非法或
  空列表报「没有可以处理的文件。」/「没有可以处理的 PDF。」、同批目录与批量前缀见上节。
- 自动任务（改尺寸 / 转格式 / GIF / 音频 / 图片）创建为 `pending`，由内部循环逐个取出执行（相邻任务
  间让出一拍事件循环），每任务创建独立 `AbortController`；手动任务在创建时即 `running`，不进入
  ffmpeg 循环。
- `processConvertJob` 每任务先更新进度到 2%，再探测（视频/音频用 `probeConvertMedia`，图片用
  `probeImage`），“预留成品路径 → `writeOutput` 原子写 → 校验成品存在且非空（否则报「文件没有保存成功，
  请重试。」）”；取消或抛 `CanceledError` 时删除本次产物并置 `canceled`；其它错误写错误日志
  `转换失败 <文件名>：…` 并置 `failed`，界面只显示结论文案。
- `cancelJob`：等待中的直接置 `canceled` 并释放批次；自动任务当前项 abort；手动运行中项按上节处理。
  `cancelAll` 取消全部等待任务、中止当前自动任务并取消运行中的手动任务。`clearFinished` 删除
  `done / failed / canceled` 且不在当前执行的条目。`shutdown` 取消全部并在最多 3 秒内等待自动循环退出。
- 事件 `qj:convert` 推送 `ConvertJobState`（含历史已完成任务），`snapshot()` 中 `running` 表示自动循环
  或存在手动运行中任务，`currentId` 优先取自动当前任务、否则取手动运行中任务。
- `hasOutput(path)`（供 `revealPath` 安全校验）检查该路径是否属于任意转换任务的已知输出；转换队列另以
  来源 / 输出目录白名单约束读写入口（见上节）。

## 暴露给窗口的 core API（`src-dashou/index.ts`，共 15 个 `convert*` 方法）

所有方法在 `Api`（`src-dashou/types.ts`，重导出 `contracts/convert.ts` 类型）中登记；窗口经
`useApi<Api>()` 调用时不传首参 `_ctx`。

| 方法 | 参数 | 返回 | 说明 |
|------|------|------|------|
| `convertBootstrap` | — | `ConvertBootstrap` | 当前转换任务快照 + 能力快照（`bootstrap` 也一并返回 `convert`） |
| `convertProbeCapabilities` | — | `ConvertCapabilities` | 首次真正探测 ffmpeg 编码器 / 滤镜 / 版本并缓存 |
| `convertPick` | `kind: 'files' \| 'folder'` | `PickedResult` | 系统选择框选可转换文件（视频 / 音频 / 图片 / PDF；文件夹递归 3 层、500 个，跳过 `.` 开头项）；取消 `canceled:true`，不支持项计入 `skipped`；返回的文件写入 core 来源白名单（`pathKey` 归一） |
| `convertPickOutput` | — | `string \| null` | 选输出文件夹；取消返回 `null`；结果目录写入 core 输出目录白名单 |
| `convertStart` | `ConvertStartInput` | `ConvertStartResult` | 校验并创建任务；文件与显式输出目录必须在白名单内；返回 `{ jobIds, folder }`，非法输入抛中文结论错误 |
| `convertCancelJob` | `id: string` | `void` | 取消等待 / 当前自动 / 运行中手动任务 |
| `convertCancelAll` | — | `void` | 取消全部等待任务并中止当前任务 |
| `convertClearFinished` | — | `void` | 清空已完成 / 失败 / 已取消条目 |
| `convertRevealPath` | `path: string` | `void` | 在系统文件管理器中显示；只允许队列已知输出或磁盘上存在的普通文件 |
| `convertReadSource` | `path: string` | `ConvertBinary` | 读取普通文件为 `{ name, size, data(base64) }`；只允许来源白名单或任务文件 |
| `convertReadChunk` | `ConvertReadChunkInput` | `ConvertChunk` | 按偏移读取分块（单次上限 8MB），返回 `{ data(base64), offset, nextOffset, done, size }`；只允许来源白名单或任务文件 |
| `convertWritePage` | `ConvertWritePageInput` | `ConvertWriteResult` | PDF 转图任务写入一页（仅 `pdf-to-jpg` / `pdf-to-png`）；core 校验名称与输出目录边界、压缩并原子落盘、写入后复查取消，返回 `{ path }` |
| `convertWritePdf` | `ConvertWritePdfInput` | `ConvertWriteResult` | 拆分 / 合并 / 图片合成 PDF 写入一份 PDF（仅对应动作）；core 校验输入归属与名称片段、定名在任务输出目录直属一层并原子落盘，写入后复查取消 |
| `convertPrepareImage` | `{ jobId, path }` | `ConvertPreparedImage` | 图片合成 PDF 前把一张图转成高质 JPG 返回 `{ data(base64), width, height }`（仅 `image-pdf`，且路径属于当前任务） |
| `convertFinishJob` | `ConvertFinishInput` | `void` | 手动任务收尾（成功 / 结论消息 / 失败原因 / 校验成品 / 清理批次） |

事件：`qj:convert`（`ConvertJobState`）、`qj:convert-capabilities`（`ConvertCapabilities`）；窗口 store
在 `bootstrap` 读取 `state.convert`（含 `jobs` 与 `capabilities`）并订阅两条事件。

## 权限与依赖

- 未新增宿主权限、未改动版本号（仍 `1.0.0`）：沿用 `main-ui` 的 `ffmpeg:default`、`core:event:allow-listen`
  与 `core-base` 的 `dialog:allow-open`、`opener:allow-reveal-item-in-dir`、`log:allow-log` 等；
  `plugin.json` 只补充了描述与搜索关键词（转换 / 转格式 / 压缩 / PDF 等）。
- `csp` 保持 `img-src 'self' plugin: data: blob:; worker-src blob:`：pdf.js worker 走 Blob URL，
  canvas 导出无需额外权限。
- 新依赖只有前端窗口侧动态加载的 `pdfjs-dist`（`^6.5.438`）与 `pdf-lib`（`^1.17.1`），不进 core 原生
  绑定，也不进随包程序。`pnpm install` 时宿主 esbuild 的安装脚本被忽略（`ERR_PNPM_IGNORED_BUILDS`）
  属于工作区已有现象，未执行额外授权操作；`pnpm build`（`vue-tsc -b && vite build`）已验证可正常出包。

## 测试与验收

- `pnpm test` 共 48 项通过（密音 15 + 转换 33）：
  - `rules.test.ts`（8 项）：文件归类与不支持的扩展名、分组与默认类型（组序 / 最多 / 平局）、
    视频尺寸与允许格式、改尺寸命名与冲突、`resizeArgs`（H.264 / VP9 / 音轨保留与重试）、`convertArgs`
    （各容器编码与映射、H.265 与 `hvc1` 标签、非编码格式忽略编码）、音频八种格式参数与高位深、音频命名与冲突。
  - `rules-image.test.ts`（11 项）：`imageTargetFormat`、`icoSizesFor`、`imageCompressFormat`、
    `imageFormatMatches`、JPG / PNG / WebP / AVIF 参数与质量档位、透明铺白 / P3 / 缩小滤镜、tile 重试与
    ICO 多尺寸、输出路径与批量文件夹、ICC / Display P3 识别。
  - `rules-gif-pdf.test.ts`（7 项）：10MB 严格上限与档位顺序、时长估算（8% 余量 / 下限 1 秒）、进度区间、
    MB 文案 / 截短步长 / 手机遮罩判定、两遍调色盘参数与透明铺白（含 `startOffset` 读取上限）、PDF 动作与
    页码后缀 / 冲突、PDF 渲染与图片页尺寸。
  - `capabilities-probe.test.ts`（3 项）：编码器 / 滤镜 / 版本日志解析（含表头过滤与 ffmpeg 9 两字符标志位）、
    能力过滤规则（含空列表按未知处理）、探测日志解析（时长、视频流自身时长与起点偏移、尺寸、音轨、旋转交换
    宽高、透明通道与 P3 提示、视频流空跑进度解析）。
  - `safety.test.ts`（4 项）：路径白名单键与安全命名（拒绝空值 / NUL / `..` / 分隔符）、输出目录直属边界
    与取消 / 结束丢弃判定及 `pdfOutputPath` 净化、`planConvertStart` PDF 按输出页数合计 >1 建目录（单份
    多页 / 多份单页 / 单份单页）、白名单外文件过滤与全部越权拒绝。
- 规则测试的路径期望统一用 `node:path.join` 生成，同路径避让与冲突编号在 Windows 反斜杠路径下同样通过。
- 未在单测中覆盖（需实机或 mock 浏览器验收）：真实 ffmpeg 各输出一例、透明 PNG 转 JPG 白底、HEIC 输入、
  改尺寸横竖视频、30 秒 1080p 视频转 GIF 的截短兜底（含视频流时长测量与 `startOffset`）、音频八种抽查、
  PDF 转图 / 拆页 / 合并 / 图片合成、带密码 PDF 提示（含 `${文件名}：原因` 显示）、100MB PDF 分块读取、
  core 白名单拦截与写入后取消清理的端到端流程；以及 mock 下的类型检查与状态流。真实 ffmpeg 与 PDF 库
  运行时行为以真机为准。
- `pnpm typecheck` 通过；`pnpm build`（`vue-tsc -b && vite build`）已执行通过（仅 Vite 常规体积提示）。

## 排障

| 现象 | 先查 |
|------|------|
| 选项少了 AVIF / WebP / GIF / 某种音频格式 | 真实宿主 ffmpeg 是否包含对应编码器 / 滤镜；查看 core 日志与能力事件；`known:false` 或能力列表为空时不会隐藏选项；宿主 `ffmpeg:log` 只含 stderr 时保持未知、全部展示 |
| 视频 / 图片 / 音频任务失败只显示结论 | core 日志里的 `转换失败 <文件名>：…` 及具体动作失败日志末尾 1500 字（ffmpeg 退出码与日志） |
| GIF 报无法压到 10MB 内 | 源视频时长与分辨率；尝试档位会逐档缩小并截短时长，兜底仍超限时给出最小尝试体积 |
| PDF 提示有密码 / 打不开 | pdf.js 的 `PasswordException` / pdf-lib `EncryptedPDFError` 映射为密码文案；其它解析异常映射为损坏文案；检查 PDF 是否加密或损坏 |
| 大 PDF 读取失败或卡住 | 25MB 以上走 `convertReadChunk` 分块（每块 8MB）；core 侧 `readChunkFile` 只接受普通文件且路径属于来源白名单或任务文件；查看内存与传输耗时 |
| 手动任务卡在运行中 | `manualBusy` 是否释放；是否已调用 `convertFinishJob`；取消后窗口循环是否因 `CanceledError` 正常退出；写入返回后是否经 `commitManualOutput` 清理；core 日志有无例外 |
| 提示读不了这个文件 / 请重新选择输出文件夹 | 是否经 `convertPick` / `convertPickOutput` 选择（白名单按 `pathKey` 归一）；重新选择后再提交 |
| 输出文件名带 `_1` | 源目录已有同名文件/本批已有预留，或原名与源文件相同（不覆盖原文件），属预期冲突编号 |
| 批量输出没建文件夹 / 多了空文件夹 | 单输出不建时间戳文件夹；空批量目录在批次全部结束后自动清理 |
| 窗口收不到任务 / 能力更新 | `main-ui` 的 `core:event:allow-listen` 与 core 的 `core:event:allow-emit` 是否声明 |
