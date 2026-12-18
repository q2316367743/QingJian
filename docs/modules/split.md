# 分割

第 5 个开放模块「剪 · 分割」（路由 `/split`），功能对齐飞剪 `split.dart` / `shot_detect.dart` / `split_controller.dart` / `split_dialogs.dart`：
按时长或镜头把视频切成多段，原视频不改动，片段统一另存到新建文件夹。

## 入口与交互

- 首页「剪」组「分割」tile 已开放（`soon: false`），点击进入 `/split`；首页简介补充「分割按镜头或时长把视频切成多段」。
- 页面复用现有 `WindowHeader` + `.page-scroll` + `fj-card` / `fj-card-flat` / `--fj-*` 令牌体系（`split.css`，深色跟随宿主主题）。
- 导入：点「选择导入」弹出「选择导入类型」对话框（「文件夹 / 分割文件夹里的所有视频」「单个视频 / 只分割选中的视频」，取消）；
  也可以直接把单个文件或文件夹拖进导入卡（`DataTransfer` 文件取 `path`）。文件夹输入只处理第一层视频、忽略 `.` 开头文件，按文件名自然排序。
- 保存位置：默认放在原视频旁边（单个视频取所在目录；文件夹输入取文件夹本身），点击「选择文件夹」可指定其他目录，「改回默认」清除；
  每次运行都会在根目录下新建 `非丨按时长分割_YYYYMMDDHHMMSS` / `非丨按镜头分割_YYYYMMDDHHMMSS`（同日重名自动加 `_2`…）。
- 分割方式两张入口卡（选择输入后可用）：
  - **按时长分割**弹窗：标题「按时长分割」、说明「在设定的时长区间内随机切分」、输入框「最短」「最长」（占位同左）、
    「随机变速」开关（默认关，开启时说明「速度在 0.95 倍到 1.05 倍之间随机」，关闭时「关闭时按原速度生成」）、「取消 / 开始分割」。
    校验沿用飞剪四类结论：`请输入最小和最大时长！`、`时长必须为整数！`、`最小时长不能大于最大时长！`、`时长必须大于0！`。
  - **按镜头分割**弹窗：标题「按镜头分割」、说明「自动检测镜头切换点进行切分」、提示「快速运动不误切，闪光、叠化转场也能识别」、
    灵敏度分段按钮「低 / 中 / 高」（默认中，越高切得越细，记在 `localStorage` 的 `split.shotSensitivity`）、随机变速开关、「取消 / 开始分割」。
- 运行中显示进度条与当前阶段文案（读取 / 检测镜头 / 正在准备编码 / 生成第 N 段），页面与标题栏都有进度，底部与横幅可取消全部；
  阶段文案变更强制发事件，不会被进度节流吞掉。
- 正常结束且结果非空、未取消时自动弹出结果对话框，且同一结果只自动弹出一次（后续更换输出 / 输入或 bootstrap 等状态刷新不会重复弹出）；
  取消不自动弹窗，只在页面结果区说明。
  - 标题按结果取「处理完成 / 部分完成 / 分割失败」，副标题「共 N 个片段」或「这次没有生成片段」。
  - 保存位置只显示文件夹名（不展示完整路径）；处理结果给出结论，硬件编码回退时显示「其中 N 段硬件编码失败，改用 CPU」。
  - 列出未成功的片段与原因；提示最多展示 4 条，其余折叠为「还有 N 条类似提示」。
  - 按钮「好的」与「打开文件夹」（有片段时显示），打开文件夹只允许本次结果目录。
- 页面结果区同步展示结果（可用片段、失败项、提示、在访达显示 / 显示），取消结果说明「已取消，这次生成的文件都清理干净了，原视频没有改动。」
- 界面文案只给结论（RL-08）：不展示 ffmpeg 参数、路径、错误码或编码器内部名称；唯一保留的技术表述是产品要求的回退结论「N 段硬件编码失败，改用 CPU」。

## 核心规则（`src-dashou/features/split/rules.ts`、`shot.ts`、`contracts/split.ts`）

- **模式与命名**：`SPLIT_MODES` 为 `duration` / `shot`，文件夹前缀 `非丨按时长分割` / `非丨按镜头分割`，片段词 `part` / `shot`；
  `segmentBaseName` 生成 `原名_partN` / `原名_shotN`（从 1 起，扩展名固定 `.mp4`），
  `uniqueSegmentName` 遇同名（磁盘已存在或本次已预留）依次追加 ` [1]`、` [2]`…，最多到 10000。
- **时长模式**：`randomDurations(total, min, max, rng)` 忠实移植飞剪：
  - 非法区间抛 `时长区间无效：min ~ max`；`total` 比 `min` 还短返回空列表（该视频跳过并写提示）。
  - 每次在 `[min, max]` 随机取一段并检查剩余是否仍可整分（存在整数段数落在区间内），最多试 64 次后按 0.001 步长枚举；
    无法整分时按超出区间最少的一侧取段数均分，总时长保持不变。
  - `segmentsFromDurations` 把时长转为首尾相接的 `Segment { start, end }`。
- **镜头模式**：
  - `ShotDetector`（位于 `features/shared/shotDetector.ts`，`features/split/shot.ts` 重导出）是 `shot_detect.dart` 的纯 TS 忠实移植：输入长边 64、短边按比例取偶数（至少 16）的 RGB24 小图，
    逐帧算 HSV（OpenCV 口径 H 0~179）内容变化、37 桶颜色直方图（色相 12 + 无彩色 1 + 饱和度 8 + 亮度 16）与 16×9 缩略图；
    硬切采用前后各 2 帧的自适应比值阈值或直方图阈值，过滤「前后 8 帧内又回到原样」的闪光，
    叠化按 0.5 秒前后差别大且两侧稳定的峰值取中点，合并去重后去掉距上一刀不足 0.5 秒的切点。
  - 灵敏度 `SHOT_SENSITIVITY_CONFIG`：低 `4.0/20/0.55/0.40`、中 `3.0/15/0.45/0.32`、高 `2.2/10/0.35/0.25`
    （自适应阈值 / 最小内容变化 / 硬切直方图阈值 / 叠化直方图阈值），默认中。
  - `shotFrameSize` 计算小图尺寸；`shotDetectFps` 源帧率不超过 30.5 时照用，否则按整数倍抽帧到 30 以下，读不到或非法回退 30。
  - `shotSegments(sceneTimes, duration)` 过滤越界切点，切点间距至少 `K_SHOT_MIN_GAP = 1.5` 秒（更近的丢弃），极短视频（≤1 秒）返回空；
    没检测到切点时用 `intervalSegments` 兜底：`smartIntervals` 按视频长短选 5 / 10 / 15 / 20 / 30 秒间隔，片尾不足半个间隔并入上一段。
  - 共享帧流（`features/shared/frameStream.ts`，检测器与帧分析在 `features/shared/shotDetector.ts`、`frameAnalysis.ts`，后续混剪可复用）：宿主窗口桥没有原始数据通道，
    因此按帧字节数与抽帧帧率估算分块（单块 ≤ 8MB 且 ≤ 60 秒），每块用 `-ss <块起点> -t <块时长> -i <输入>` 配合
    `fps=<检测帧率>,scale=<小图>:flags=area,format=rgb24` 把 rawvideo 写到临时文件 `frames-<块>.rgb`，
    core 读入后按 `frameBytes` 切片喂给 `ShotDetector`，每块读完/失败都在 `finally` 删除临时文件；进度按块推进；
    取消走 `AbortSignal`，块间与桥调用返回后都检查。
  - 旧版 ffmpeg `scene` 参数（`sceneDetectArgs` / `parseSceneTimes` / `K_SHOT_SCENE_THRESHOLD`）保留为规则与测试用，v1 不调用。
- **随机变速**：`randomSpeed(enabled, rng)` 关闭返回 `1`，开启在 `[0.95, 1.05]` 取值并保留 4 位小数，默认关闭。
- **编码**：
  - 编码器候选 `hardwareEncoderCandidates`：macOS `[videoToolbox]`、Windows `[nvenc, amf, qsv]`、其它 `[]`（最终回退 `x264`）；
    运行前用 `encoderTestArgs` 给每个候选试编 1 秒空画面，超时 15 秒、只留 8KB 日志，失败或非零退出换下一个，取消则中止。
  - `h264EncodeArgs`：CPU `libx264 -preset veryfast -crf 23 -threads 4`（HEVC 时 `libx265 -crf 25 -x265-params log-level=error:pools=4 -tag:v hvc1`）；
    硬件编码器 `-b:v 5M -maxrate 8M -bufsize 10M`（nvenc `-preset fast`、amf `-quality balanced`、qsv `-preset medium`，VideoToolbox 不传 `-preset`），
    HEVC 带 `-tag:v hvc1`。v1 执行默认只用 H.264。
  - `subclipArgs` 逐个片段重新编码：根据 fps 四舍五入切点到帧边界（`segmentFrames`），提前 `K_SEEK_PREROLL = 3` 秒预卷 seek，
    滤镜图 `trim=start=…:end=…,setpts=PTS-STARTPTS,crop=trunc(iw/2)*2:trunc(ih/2)*2[,setpts=PTS/<speed>]`；
    有音轨时加 `atrim=start=…:end=…,asetpts=PTS-STARTPTS[,atempo=<speed>]`，`-map [v]` / `[a]`；
    `-pix_fmt yuv420p`、AAC 128k 或 `-an`、`-movflags +faststart`。
  - 每个片段经 `writeOutput` 先写 `非剪写入中_` 临时文件，成功后原子落成品；硬件编码失败（且不是取消）自动用 `x264` 重试一遍，
    成功返回 `fallback: true`，计入结果的 `cpuFallbackClips`，写入 warn 日志「分割硬件编码失败，已改用 CPU（文件名）」并在界面显示回退结论。

## 服务与执行（`features/split/service.ts`、`run.ts`、`media.ts`、`render.ts`、`reveal.ts`）

- 媒体探测 `probeSplitMedia` 调 `ffmpeg -hide_banner -i`（30 秒 / 32KB 日志）并用 `parseConvertProbe` + 帧率解析得到
  `durationSeconds`、画面流时长 `videoDurationSeconds`、起点偏移 `startOffset`、有无画面/音轨、宽高、源帧率与数值 fps；
  时长取画面与容器中较短的有效值（声音比画面长超过 1 秒会写提示「声音比画面长 X，只分到画面结束的地方」）。
- 文件/文件夹选择、输入路径与输出根目录校验走中文结论；`PathAllowlist` 记住输入来源与可选输出目录（输入目录或文件所在目录也可作为默认输出根）。
- 执行流程 `executeSplitRun`：
  1. 在临时目录 `qingjian-split-run-<jobId>` 建工作目录；在导出根创建唯一结果文件夹（`createUniqueFolder`）。
  2. 准备阶段（进度 0–25%）：逐视频探测；时长模式直接 `randomDurations` → 片段；镜头模式调 `analyzeShotFrames` 得切点再 `shotSegments`，
     没检测到切点用 `intervalSegments` 兜底。各跳过原因写入提示（无法读取、没有画面/读不到时长、比最短时长短、镜头检测失败、太短、已按固定间隔切成 N 段）。
  3. 如果没有任何片段：删除新建空文件夹，任务失败并返回带提示的结果。
  4. 编码阶段（进度 25–99%）：选择编码器后逐片段顺序执行（并发 1）；每个片段生成前检查取消；输出名经 `segmentBaseName` + `uniqueSegmentName`，
     预留本次已用名；调用 `renderSplitClip`；单片段失败记入 `errors` 并继续其余片段；进度按完成片段推进。
  5. 成功：有片段则任务完成（有失败项时提示「已生成 N 个片段，有 M 段没成功。」）；没有任何片段则删文件夹并失败。
  6. 取消：`AbortSignal` 立即中止当前 ffmpeg，清理本次已生成片段与新建文件夹，任务状态 `canceled`，返回 `canceled: true` 的结果，原视频不变。
  7. 其它异常：清理本次新建文件夹，任务失败，结果为 `null`；临时工作目录最后总会清理。
- 服务 `SplitService`：保存 `input`、`exportDir` / `exportName`、`running`、`jobs`、`result`、`controllers`、`active`；
  状态事件节流 120ms（强制事件立即发）；同一时间只允许一个分割任务（`正在分割，请稍等。`）；`shutdown()` 取消全部并最多等 3 秒；
  `cancelJob` / `cancelAll` / `clearFinished` / `revealPath` 与过滤模块一致。`revealSplitPath` 只允许显示本次片段文件或结果目录（取消结果拒绝）。
- 共享类型与校验在 `contracts/split.ts`（窗口与 core 共用，不依赖 Node 或浏览器）：`SplitMode`、`ShotSensitivity`、`SPLIT_MODES`、
  `SHOT_SENSITIVITIES`、`SplitStartInput`、`SplitState`、`SplitResult` 等；`splitDurationError` 供 core 校验，`splitDurationInputError` 供窗口表单校验。

## API 与事件

事件：`qj:split` 载荷为 `SplitState`；非强制事件节流 120ms，阶段切换与终态强制 emit。

| 方法 | 参数 | 返回 / 说明 |
|---|---|---|
| `splitBootstrap` | — | `{ state: SplitState }` |
| `splitPickInput` | `'file' \| 'folder'` | 弹系统选择框，校验并接受输入，返回 `{ canceled, path, name, isDir }` |
| `splitSetInput` | `{ path }` | 直接设置输入（拖放路径），校验视频或文件夹 |
| `splitPickOutput` | — | 弹目录选择框，返回目录或 `null`，同时写入允许白名单 |
| `splitSetOutput` | `{ path: string \| null }` | 设置或清除输出目录（非白名单目录拒绝「请重新选择输出文件夹。」） |
| `splitRun` | `SplitStartInput` | 启动分割（校验参数与输入/输出后异步执行，立即返回） |
| `splitCancelJob` | `id` | 取消指定等待/进行中任务 |
| `splitCancelAll` | — | 取消全部 |
| `splitClearFinished` | — | 清空已完成 / 失败 / 已取消的记录 |
| `splitRevealPath` | `path` | 只显示本次结果片段或结果目录 |

`BootstrapState` 增加 `split: SplitBootstrap`，`EVENTS` 增加 `SPLIT: 'qj:split'`；`pick.ts` 增加 `pickSplitVideo` / `pickSplitFolder` / `pickSplitOutputDir`；
`Center` 增加 `split` 服务与对应转调，退出时一起关闭。未新增权限、命令或关键词，版本保持 `1.1.1`。

## 窗口结构

- `src/stores/split.ts`：订阅 `qj:split`，`ensureReady` 拉 `splitBootstrap`；维护 `input` / `exportDir` / `running` / `jobs` / `result`、
  `activeJob` / `headerProgress` / `headerBusy`；`sensitivity` 读 `localStorage` `split.shotSensitivity`（默认 `medium`）；提供
  `pickInput` / `setInput` / `pickOutput` / `setOutput` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal` / `unlistenAll`。
- `src/pages/split/SplitPage.vue`：标题栏（返回、中央进度条、右上设置按钮）、导入卡（点击选择类型 / 拖放）、保存位置卡、
  运行/失败横幅、两张模式入口卡、结果区、底部说明与取消 / 查看结果；对话框状态管理，并在结果从空 / 取消变为可展示结果时自动打开一次结果对话框（后续状态刷新不重复弹出，取消不弹窗）。
- 组件：`ImportDialog.vue`（选择导入类型）、`DurationForm.vue`（时长区间与随机变速）、`ShotForm.vue`（灵敏度与随机变速）、
  `SegmentList.vue`（结果区）、`SplitResultDialog.vue`（完成弹窗）；`lib.ts` 提供 `safeMessage`、`formatDuration`、`plainText`、`clipMeta`、`SPEED_HINT`。
- 每个 `.vue` ≤ 300 行；所有图标名都在 `AppIcon` 映射内；不使用原生 `alert/confirm/select`；样式只用 `--fj-*` 令牌，无裸色值。

## 与飞剪的差异与 v1 取舍

- **无损快切关闭**：v1 所有片段都重新编码为 `.mp4`，不实现飞剪默认的无损 `-c copy` 快切，界面也不承诺「无损」。
- **编码参数简化**：飞剪有 VideoRate 多档码率 / HDR 保留 / 音频采样策略等分支；v1 固定使用上述默认参数（x264 veryfast + CRF 23、硬件固定 5M/8M/10M），
  默认输出 H.264；`rules.ts` 保留 HEVC 参数以备后续启用，但当前执行路径不选择 HEVC。
- **取消策略**：飞剪 `stopEncoding` 会保留已经完成的片段；轻剪按任务要求取消即清理本次生成的全部片段与新建文件夹，原视频不改动，并在结果中标记取消；取消不自动弹结果窗，只在页面结果区说明。
- **默认保存位置**：飞剪默认写桌面；轻剪默认写原视频所在目录 / 输入文件夹（新建时间戳子文件夹），也可手动选择输出目录，并沿用路径白名单。
- **结果弹窗编码行**：不展示 ffmpeg 编码器内部名或平台编码器名称，只显示结论与 CPU 回退提示（`cpuFallbackClips`），避免技术词暴露到界面（RL-08）。
- **帧流方式**：因轻剪窗口 ffmpeg 桥没有 stdout 原始数据通道，检测帧通过临时 rawvideo 分块文件读取并即时删除，行为与飞剪内存流等价但多一次临时磁盘读写。

## 测试与未验证项

- 单测新增 3 个文件共 25 项（分割交付时全部套件 122 项）：`features/split/rules.test.ts`（随机时长区间/均分/总和不变量、随机变速、目录与片段命名、冲突编号、
  扩展名与自然排序、帧率解析、镜头切点合并与间隔兜底、旧版 scene 解析、表单校验文案、模式灵敏度契约、编码器候选与参数矩阵、片段帧边界、
  `subclipArgs` 预卷/帧精确/变速/无音轨/偏移/HEVC/各编码器）、`shot.test.ts`（检测小图尺寸、检测帧率抽帧、帧流参数、灵敏度阈值、硬切命中、
  两帧闪光过滤、叠化取中点、静止与缓慢平移不切、过短输入与坏帧）、`media.test.ts`（探测日志解析：容器/画面时长、起点偏移、有无画面音轨、帧率回退、
  时长文案、文件夹第一层视频自然排序、`revealSplitPath` 白名单与取消/缺失拒绝）。
  `split` 的媒体探测（`parseSplitProbe`）同时提供 `displayWidth/displayHeight` 给混剪使用（`width/height` 保持原语义；见 [mix.md](mix.md)）。
- `pnpm typecheck`、`pnpm build` 通过；`pnpm test` 在分割交付时为 19 个测试文件 122 项全过（加入混剪后当前全套为 22 个测试文件 152 项，见 [mix.md](mix.md)）。
- 未在真机验证（单测不启动 ffmpeg）：真实视频的硬件编码器探测与回退、ffmpeg 分块 `-ss/-t` 抽帧在长视频/高帧率/非零起点流上的时间精度、
  `subclipArgs` 在真实视频上的音画同步与变速效果、访达显示与拖放真实路径、宿主窗口实际呈现的交互与视觉细节；这些需要后续真机回归。
