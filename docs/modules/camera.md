# 机位

第 7 个开放模块「剪 · 机位」（路由 `/camera`），功能对齐飞剪 `tongbu.dart` / `tongbu_math.dart` / `tongbu_controller.dart`：
把同一场录的多路视频和录音按声音对齐到同一条时间线，每台设备导出一条对齐文件，并生成一条拼屏检查视频；原文件不改动。

## 入口与交互

- 首页「剪」组「机位」tile 已开放（`soon: false`），点击进入 `/camera`；首页简介补充「机位按声音把同一场的多路画面和录音对齐到同一条时间线」。
- 页面复用 `WindowHeader` + `.page-scroll` + `.fj-card` / `.fj-card-flat` / `--fj-*` 令牌体系（`camera.css`，深色只走令牌）。
- **拖入与选择**：顶部卡片可拖入文件 / 文件夹，也可点「选择文件」「选择文件夹」；运行或分析中禁用。
  分析时显示阶段与进度条（正在读声音 N/M / 正在比对声音 / 正在排时间线），读不出来或少于两个有声文件时显示结论横幅。
- **时间线与拿不准片段**（`LaneList.vue`）：显示总时长、已对齐文件数、拿不准处数；每台设备一行（录音行带音频图标），
  片段按时间线比例排布；空档时间线用底纹显示。拿不准的片段是黄色边框按钮，带「?」标记，点击打开确认弹窗；
  其余片段只展示名称与位置。说明「黄色边框的片段拿不准位置，点一下可以试听或改选。」
- **确认弹窗**（`SyncSheet.vue`）：列出这处分不清的两个位置（时间线上 `0:21` 处等），每处可「试听」或「用第 N 处」；
  试听由 core 生成一段小视频（画面配挂靠那台设备的声音）并用系统播放器打开；「都不对，这段不要了」会放弃该片段并重排时间线；
  「再看看」关闭弹窗。试听片段太短时给结论提示。
- **未对齐说明**：读不了 / 没有声音 / 太短（不到 4 秒）以及能读但没对上的文件列在下方，最多显示 6 条，其余折叠为还有 N 个文件没对上；
  原因用危险色展示。
- **保存位置**：默认不选时保存到桌面（桌面不存在则用户主目录），对齐好的文件会收进新建的文件夹；可选择 / 更换文件夹与「改回默认」，
  手动选择的目录走路径白名单。
- **出对齐好的文件**：摘要显示共几个有声文件、已对齐几个、拿不准几处；无运行时有结果可「查看结果」；
  空闲时主按钮为「出对齐好的文件」，运行中变为「停止」并显示进度；原视频不会被改动，文件另存到新建文件夹。
- **结果弹窗**（`ResultOverlay.vue`）：有结果时从无到有自动打开一次（状态刷新、改选 / 弃用、换保存位置重建结果对象都不重复弹出；关闭后可用页面「查看结果」再打开）；
  标题按结果取「对齐好了 / 部分完成 / 对齐没有成功」，副标题给生成数量或没有生成文件的说明；
  列出保存位置（只显示文件夹名）、对齐结果文件（录音文件显示音频图标）、对齐检查（可「打开看看」）、
  未成功项（最多 6 条，其余折叠）；「打开文件夹」只在有结果时显示且只允许打开本次结果目录。取消不保留结果、不弹结果窗，页面横幅提示「已停止对齐」。
- 界面文案只给结论（RL-08）：不出现 ffmpeg、编码器、滤镜、参数名、完整路径或错误码。
- 每个 `.vue` ≤ 300 行、`.ts` ≤ 500 行；图标名均在 `AppIcon` 映射内；不使用原生 `alert/confirm/select`。

## 核心规则

- **声音数学**（`features/camera/math.ts`，从飞剪 1:1 移植）：
  - 读取声音固定 8000 Hz 单声道；`SyncEnvelope` 每 80 个采样点（10 毫秒）一格，512 点 Hann 窗，
    300–3400 Hz 分 24 个对数频带，能量取 `log(1 + sum × 50)`，只保留正向频带差并减去 ±25 格（半秒）均值。
  - `syncFft` / `syncPow2`：原地基 2 FFT（不除以长度）；`SyncSpectra` 按 `id:size` 缓存长文件的频谱。
  - `syncMatch(a, b)`：只在重叠部分算相似度，至少重叠 3 秒（300 格）；分数 `r × √k`；`r < 0.2` 或 `score < 8` 返回 `null`；
    最像位置与其余位置隔开 2 秒以上再找第二、第三像。最像明显高出第二像（`z ≥ 1.5 × z2`）为有把握；
    否则若第二像也明显高出第三像（`z2 ≥ 1.5 × z3` 且 `z2 ≥ 8`）标为两可并给出 `alternative`，不然返回 `null`。
  - `syncGccPhat(a, b, maxShift)`：只按相位相关求 `b` 相对 `a` 的采样点延迟，抛物线插值到零点几个采样点。
- **时间线布局**（`features/camera/rules.ts`）：
  - `syncMatchAll` 两两比对留下可信连线；`syncRefine` 先在重叠开头细对，重叠够长（`tail - head > 8` 秒）时再对结尾算时钟快慢，
    `|b − 1| ≤ 0.002` 才采用，否则按粗略位置不拉伸。
  - `syncPlace`：只在连线最多（数量相同比分数）的连通组里排，不和互不相连的组硬拼；参考文件取该组最长的视频（没有视频才取最长录音），
    先以 ≥20 秒的参考文件搭骨架（只用有把握的连线），再按最强连线逐个挂上短片段 / 非骨架文件。
  - 短片段每条连线给出位置票（两可连线两处都投），间隔 ≤0.1 秒的票并成一处并累加分数，每处用最可信连线细对；
    若第二处分数 ×1.5 > 第一处，标为拿不准并保留两处起点，`chosen` 记录用户当前选的那处（可由 `cameraChoose` 改选，`cameraDrop` 弃用）。
  - 录音行按量出的时钟比例缩放并复量（与视频重叠 >12 秒才量），最后把整组平移到起点 0。`syncLayoutTotal` 取最晚结束时间。
- **设备与命名**（`features/camera/naming.ts`）：
  - `syncDevice`：按顺序取子文件夹名（多文件夹时取其根文件夹名 / 单文件夹且有多子目录时取一层子目录名）→
    QuickTime / Android 机型标签（Apple 品牌不重复拼厂商）→ 文件名开头非数字前缀 + 画面大小；key 相同进同一行。
  - `syncLanes`：同设备同类型（视频 / 录音分开）配对排序；同一设备多段重叠超过 0.5 秒的拆成多条子行；
    同名字既有视频又有录音时录音行叫「名字 录音」；无名字视频按 `机位 A`、`机位 B`…（26 个循环），
    无名字录音按 `录音`、`录音 2`…；重名追加 ` 2`、` 3`…；录音行排在视频行前，同类型按起始时间排。
  - `syncOutputNames`：结果文件夹 `非丨机位导出_YYYYMMDD_HHMMSS`；文件名替换 `\/:*?"<>|` 为 `_` 并去首尾空白，
    去重不分大小写，避开 `对齐检查.mp4`；视频行 `.mp4`，录音行 `.wav`。
  - `syncDecodeArgs`：读声音用 8000 Hz 单声道 16 位 PCM 临时文件；`syncTimeLabel` 给 `1:02:03` / `02:05`；
    `isCameraOutputPath` 识别以前导出的 `非丨机位导出_` 目录（收集时跳过）。
- **滤镜与参数**（`features/camera/filters.ts`）：
  - `syncSegments`：一行片段排成「空、片段、空、片段…」，每段取整到帧（录音行按 48000 采样率），总帧数 / 总采样数正好等于整条时间线。
  - `syncVideoLaneFilter`：空档用黑屏 + 静音；片段统一尺寸（等比缩边 + 黑边居中，奇数裁偶）、帧率、SAR=1、yuv420p，
    补帧到指定帧数；有声音时补静音、按 `tempo` 变速（`asetrate` + `aresample`）并截到对应采样数；输出 `[v]`、`[a]` 后 `concat`。
  - `syncAudioLaneFilter`：录音行只排声音，输出 `[a]`；`syncCheckFilter`：多路视频按 `syncCheckGrid`
    （≤3 台单行；4 台竖屏 4×1 / 横屏 2×2；更多台按 `ceil(√n)` 并竖屏加一列；单格竖屏 360×640 / 横屏 640×360）用 `xstack` 拼接，
    单路用 `null`；每格画设备名、未录制时段画「没在录」，顶部加 56px 黑边与时间码；字体路径中的单引号与冒号转义，标题文字去掉会破坏滤镜的符号。
  - `syncPreviewArgs`：试听最多 15 秒，画面从对应位置起、配另一台的声音，缩到宽 ≤1280 的偶数高度，H.264 编码 + AAC 192k，
    `-shortest` 与 faststart。

## 服务与执行

- **收集**（`collect.ts`）：文件 / 文件夹展开为待对齐文件；文件夹递归最多 4 层、最多 500 个文件，跳过 `.` 开头项、
  非视频 / 音频与 `非丨机位导出_` 成品目录，去重；返回每个文件的设备文件夹归属与跳过数量。
- **读声音与对齐**（`analyze.ts`）：逐文件用宿主 ffmpeg 探测；没有声音 / 探测失败 / 解码失败 / 声音不到 3.5 秒（显示「太短（不到 4 秒）」）
  记为问题文件；有声文件解码为 8000 Hz 单声道 16 位 PCM 临时文件并按 1 MB 分块算起伏曲线；随后两两比对（分块让出事件循环，进度 92–96%）、
  `syncPlace` 排时间线（97%）。可用文件少于两个时直接返回空布局，窗口提示「对不了：有声音的文件不到两个，没法按声音对齐」。
  临时目录在 `ctx.paths.temp/qingjian-camera-<uuid>`，取消或下次重新分析时清理。
- **改选 / 弃用**：`cameraChoose` 记录用户选的位置后从 PCM 临时文件重排布局；`cameraDrop` 把该处标为不要后重排；
  重排失败给结论「重新排时间线没成功，请重新对齐。」。
- **试听**（`preview.ts` + `render.ts`）：校验位置后最多截 15 秒（不足 1 秒返回 `false`），画面与声音按挂靠关系组合；
  用分割模块共享的 `chooseSplitEncoder` 选编码器，结果写入临时目录 `preview_<item>_<choice>_<uuid>.mp4`，
  再通过 `ctx.opener.openPath` 用系统播放器打开（打不开时给结论「打不开系统播放器，请稍后再试。」）。
- **导出位置与任务状态**（`service.ts` + `output.ts`）：服务维护分析状态、文件列表、扫描结果、导出目录与名称、运行进度、
  消息与结果；选输入 / 输出走 `PathAllowlist` 白名单；导出默认桌面（无桌面则主目录）；`cameraRun` 先校验临时声音数据与临时目录、
  有已对齐行、每个源文件仍在白名单且存在、导出根仍允许且是目录；运行开始后互斥（「正在出文件，请稍等。」）。
- **出片**（`run.ts` + `render.ts`）：
  - 选择编码器（沿用分割的硬件探测与 CPU 回退）；在导出根新建 `非丨机位导出_YYYYMMDD_HHMMSS`（重名 `_2`…）；
  - 逐行串行（并发 1）渲染：视频行用该行第一个文件的偶数宽高（缺省 1920×1080）和帧率，空档黑屏静音、片段补帧到整条时间线；
    H.264（沿用分割 `h264EncodeArgs` 档位）+ AAC 256k + faststart；录音行按时间线排 48000 Hz 音频、按测得时钟变速、
    输出 WAV 编码文件；硬件编码失败（未取消）自动改用 x264 重试；
  - 有视频行时再出一条 `对齐检查.mp4`：优先用录音行做声音（没有录音行时用第一条视频行的声音），H.264 + AAC 192k + faststart，
    硬件编码失败同样回退 CPU；多路视频需要 `xstack`，能力探测已确认缺失时记为失败项「当前环境做不了对齐检查。」，单路用 `null` 不依赖 `xstack`；
  - 滤镜图写入临时脚本，按 ffmpeg 主版本选 `-/filter_complex <file>`（≥7）或 `-filter_complex_script <file>`（旧版），
    选项不兼容时尝试另一种形式，滤镜文本 ≤8000 字符时再内联 `-filter_complex` 回退一次；成品经 `writeOutput` 原子落盘；
  - 准备阶段校验（没有对上的文件、编码器准备、临时声音目录失效等）失败归「准备」类失败项；创建结果文件夹等文件系统错误归「存放位置」类，
    其余外层错误归「出文件」类，行与对齐检查仍按各自名称记录；
  - 单行失败记入失败项并继续其余行；取消立即中止当前 ffmpeg、删除本次已生成文件并尝试清理空文件夹，不保留结果（与分割 / 混剪一致，
    页面横幅提示已停止、不弹结果窗）；一个文件都没生成时清理新建文件夹并保留失败项；有结果但部分失败时保留结果并提示有 N 个没出来；
  - 状态消息只给结论（正在出某行 / 正在出对齐检查 / 对齐好了 / 有 N 个没出来 / 已停止 / 失败结论）。
- **显示白名单**（`reveal.ts`）：`cameraRevealPath` 只允许本次结果的成片、对齐检查或结果目录；`cameraOpenCheck`
  只允许打开本次结果的 `对齐检查.mp4`；没有结果或越权路径按中文结论拒绝。
- **字体与画字降级**（`run.ts`）：不随包携带字体文件（未找到可确认分发许可的 ≤5MB 中文子集，且宿主对 `bundle.resources` 的支持未确认）；
  改为探测系统候选字体（macOS `/System/Library/Fonts/Hiragino Sans GB.ttc`、`STHeiti Medium.ttc`；Windows `msyh.ttc`、`simhei.ttf`）。
  能力未知（探测未成功 / mock）或已知宿主 ffmpeg 缺 `drawtext`，或系统没有候选字体时，不画设备名、「没在录」与顶部时间码，
  仍保留拼屏与顶部 56px 黑边；能力未知时保守按缺 `drawtext` 处理，避免因缺能力让对齐检查整体失败。

## API 与事件

事件：`qj:camera` 载荷为 `CameraState`；非强制事件节流 120ms，阶段切换、分析结束、改选 / 弃用、运行终态强制发。

| 方法 | 参数 | 返回 / 说明 |
|---|---|---|
| `cameraBootstrap` | — | `{ state: CameraState }` |
| `cameraPick` | `{ kind: 'files' \| 'folder' }` | 弹系统选择框收集视频 / 录音，返回 `{ canceled, files, skipped }` |
| `cameraCollectPaths` | `{ paths: string[] }` | 展开拖入的文件 / 文件夹，返回 `{ canceled: false, files, skipped }` |
| `cameraAnalyze` | `{ files: CameraInputFile[] }` | 校验文件仍在来源白名单后开始读声音与对齐，立即返回 |
| `cameraChoose` | `{ item, choice }` | 拿不准的片段改用第 `choice` 处并重排时间线 |
| `cameraDrop` | `{ item }` | 弃用该片段并重排时间线 |
| `cameraPreview` | `{ item, choice }` | 生成试听小视频并用系统播放器打开；太短不适合试听返回 `false` |
| `cameraPickOutput` | — | 弹文件夹选择框并登记到输出白名单，返回路径或 `null` |
| `cameraSetOutput` | `{ path: string \| null }` | 设置或清除保存位置（须在白名单内且为目录） |
| `cameraRun` | — | 校验后开始出对齐文件，立即返回 |
| `cameraCancel` | — | 停止分析 / 出文件 / 试听并清理本次产物 |
| `cameraClearResult` | — | 清空上次结果与消息（运行或分析中拒绝） |
| `cameraRevealPath` | `path` | 只显示本次结果成片、对齐检查或结果目录 |
| `cameraOpenCheck` | — | 用系统播放器打开本次对齐检查视频 |

共享契约在 `contracts/camera.ts`（窗口与 core 共用，不依赖 Node 或浏览器）：`CameraState` / `CameraBootstrap`、
`CameraPickInput` / `CameraPathsInput` / `CameraInputFile` / `CameraPickResult`、`CameraAnalyzeInput`、`CameraChooseInput`、
`CameraDropInput`、`CameraPreviewInput`、`CameraSetOutputInput`、`CameraItemView`、`CameraPieceView`、`CameraLaneView`、
`CameraProblemView`、`CameraScanView`、`CameraOutputView`、`CameraFailedView`、`CameraResult` 与 `CAMERA_EVENT`。
`BootstrapState` 增加 `camera: CameraBootstrap`，`EVENTS` 增加 `CAMERA: 'qj:camera'`；`pick.ts` 增加 `pickCamera` /
`pickCameraExportDir`；`Center` 增加 `camera` 服务与 `features/camera/ipc.ts` 的 `cameraIpc` 转调（`center.ts` 496 行，`shutdown` 一起关闭）。

权限：为系统播放器试听与打开对齐检查，`core-base` 新增最小权限 `opener:allow-open-path`（未写 scope）；
未新增命令或关键词，版本保持 `1.1.1`。其余复用已有 `dialog:allow-open`、`opener:allow-reveal-item-in-dir` 等权限。

## 窗口结构

- `src/stores/camera.ts`：订阅 `qj:camera`，`ensureReady` 拉 `cameraBootstrap`；对状态做防御性归一化，
  提供 `analyze` / `choose` / `drop` / `preview` / `pickOutput` / `resetExport` / `run` / `cancel` / `clearResult` /
  `reveal` / `openCheck` / `unlistenAll`，以及 `busy`、`headerProgress`（分析进度或出文件进度）。
- `src/pages/camera/CameraPage.vue`（180 行）只做模板编排；展示文案与动作在 `useCameraPage.ts`（218 行）：
  拖入文件取路径走 `cameraCollectPaths`、跳过数量与空结果提示、可展示结果从无到有时只自动弹出一次结果窗、
  取消不保留结果并在页面横幅提示已停止、失败提示只给结论。
- 私有组件：`components/LaneList.vue`（时间线与黄色拿不准片段）、`components/SyncSheet.vue`（试听 / 采用 / 弃用）、
  `components/ResultOverlay.vue`（结果与失败项、打开文件夹 / 对齐检查）；`lib.ts` 提供 `safeMessage`、`formatTime`、`plainText`；
  `camera.css` 使用 `cm-` 前缀且只引用 `--fj-*` 令牌。

## 与飞剪的差异与降级

- **不处理 HDR**：`pre` 固定为 `null`，HDR / HLG / PQ 视频可能颜色偏差；v1 不解析 `color_transfer`。
- **不生成封面图**：飞剪的结果海报 jpg 在轻剪 v1 未实现，结果窗只列成片与对齐检查。
- **字体系统候选**：不随包字体；能力未知、没有候选字体或 `drawtext` 时静默降级为不画字与时间码（布局与黑边不变），不阻断出片。
- **编码档位沿用分割**：`h264EncodeArgs(encoder)` 固定档位（硬件 5M/8M/10M，CPU x264 veryfast），不做飞剪多档码率。
- **取消与清理**：取消立即中止当前 ffmpeg，清理本次已生成文件与空文件夹；飞剪保留已完成项。
- **结果文件夹**：沿用飞剪 `非丨机位导出_YYYYMMDD_HHMMSS`；默认导出位置为桌面（无桌面则主目录），可手动选择并走白名单。
- **试听实现**：由本机 ffmpeg 生成 ≤15 秒、≤1280 宽的 mp4 并调用系统播放器，不内置播放器；试听前需要一次编码。
- **对齐检查缺失 `xstack`**：多路视频时记失败项，不生成检查视频；单路视频不依赖 `xstack`。

## 测试与未验证项

- 单测新增 2 个文件共 20 项：`features/camera/math.test.ts`（7 项：FFT 与直接计算及答案误差 <1e-9 且反变换还原、
  合成节奏与不同音色 / 底噪的两条声轨找位置（偏移容差收紧到 ≤0.01 秒）并细对到 1 毫秒内、只重叠一部分正反向、别的场声音返回 `null`、
  同一段说两遍 → 两可与 `alternative`、GCC-PHAT 亚采样正反方向、合成四路声音选最长视频参考并按投票聚类拿不准处且可改选）；
  `features/camera/rules.test.ts`（13 项：复杂多文件时间线布局与录音时钟快慢 / 弃用、混入无关最长视频不选它当参考、
  拿不准换第二处、分设备、分行 / 分隔同型号与同文件夹录音视频、输出文件名换非法字符与去重避让、成品目录名 / 解码参数 /
  时长文案与成品目录识别、`syncSegments` 段数与总帧采样数、视频与录音滤镜字符串 / 段数 / 总帧数 / 黑屏静音 / 补帧 / 变速、
  拼屏检查多路与单路 / 无字体降级 / 名称转义 / 没在录 / 时间码、试听参数、能力未知或已知缺 `drawtext` 时不画字）。
- `pnpm typecheck` 通过；`pnpm build` 通过；`pnpm test` 共 24 个测试文件 172 项全过（原有 152 项 + 机位 20 项）。
- 未在真机验证（单测不启动 ffmpeg）：真实素材的探测与 PCM 解码、GCC 时钟快慢实测、真实多机位音频对齐与视频 / 录音渲染、
  `xstack` / `drawtext` / 系统字体候选在宿主 ffmpeg 中的实际输出、硬件编码探测与 CPU 回退、系统播放器打开试听与
  `opener:allow-open-path` 在宿主权限下的实际行为（试听文件位于临时目录，scope 未写需真机确认）、访达显示，
  以及宿主窗口中的拖放、弹窗与深色模式视觉效果；这些需要后续真机回归。
