# 混剪

第 6 个开放模块「剪 · 混剪」（路由 `/mix`），功能对齐飞剪 `montage.dart` / `smart_montage.dart` / `montage_controller.dart`：
读取一个素材目录（含一级子目录）里的视频，按设定时长生成一批新成片，原视频不改动。

## 入口与交互

- 首页「剪」组「混剪」tile 已开放（`soon: false`），点击进入 `/mix`；首页简介补充「混剪把素材拼成一批成片」。
- 页面复用 `WindowHeader` + `.page-scroll` + `.fj-card` / `.fj-card-flat` / `--fj-*` 令牌体系（`mix.css`，深色只走令牌）。
- **素材与保存位置**（`SourcePanel.vue`）：
  - 素材目录通过「选择目录 / 更换目录」按钮选择；选完自动读取目录及一级子目录里的视频并探测时长，显示素材数量、总时长；
    穿插方式下分析完镜头后还会显示「可用画面」时长。读取中的提示与读不出来的跳过数量只给结论。
  - 保存位置默认桌面（若桌面不存在则用户主目录），也可用「选择文件夹 / 更换」指定其他目录，「改回默认」清除；
    每次运行都会在根目录下新建 `合成结果_YYYYMMDD_HHMMSS` 文件夹（重名自动加 `_2`…），成片保存为 `montage_1.mp4`、`montage_2.mp4`…。
  - 单个成片时长输入框（秒，默认空，示例占位「例如 30」），下方实时显示「可合成数量：约 N 条」；
    校验结论：`请填写单个合成时长！`、`请输入有效的时长数值！`、`合成时长必须大于0！`、`单个合成时长至少 1 秒！`。
- **任务横幅**（`MixProgress.vue`）：运行中显示阶段与进度条（「正在分析镜头 X%」/「正在生成成片」）；
  已取消显示「已停止混剪」说明；失败显示「混剪没有成功」与结论原因。阶段文案变更强制发事件，不被进度节流吞掉。
- **操作区**（`MixPage.vue`）：当前方式与参数摘要（如「穿插 · 适中 · 跳过废片段 · 模糊背景 · 保留原声」）；
  「合成参数」按钮（运行中禁用）；有可展示结果且未运行时可「查看结果」；主按钮在空闲时为「开始混剪」，
  运行中按任务阶段变为「停止分析」或「停止混剪」，点击统一取消当前任务。
  - 穿插方式：选择素材后开始混剪时自动逐个分析镜头与废片段（有缓存），分析完直接出片；
  - 首尾相接方式：不做镜头分析，直接按时长切片。
  - 读取素材目录时重新选择目录会取消旧扫描并开始新扫描；没有单独的「开始扫描」按钮。
- **合成参数弹窗**（`ParamsDialog.vue`）默认值与飞剪一致：穿插、适中、跳过废片段、乱序、模糊背景、不静音；点「确定」后记入
  `localStorage` 的 `mix.options`，同时更新当前 state 并同步给 core（`mixSetOptions`）；同步失败时给出结论提示，本地记忆保留。
  - 混剪方式分段按钮：穿插 / 首尾相接；
  - 穿插时显示节奏（快 1～2 秒 / 适中 2～4 秒 / 舒缓 4～7 秒）与「跳过废片段」开关；
  - 首尾相接时显示合成顺序（顺序 / 乱序）与说明「不看镜头，素材里的每一秒都会用上。」；
  - 画面填充（模糊背景 / 黑边）与静音导出开关。
- **结果弹窗**（`MixResultDialog.vue`）：正常结束且结果非空、未取消时自动弹出，且同一结果只自动弹出一次；
  取消不自动弹窗，只在页面横幅说明。
  - 标题按结果取「混剪完成 / 部分完成 / 混剪失败」；副标题「共 N 条成片」或「这次没有生成成片」；
  - 行：保存位置（只显示文件夹名）、方式（「穿插，用到 N 个素材」）、已跳过（跳过废片段且跳过时长 ≥1 秒时显示
    「黑场和定格画面 X 秒」）、处理结果（「已生成 N 条成片，已另存为新的视频」）；
  - 失败项列出未成功的成片与结论原因，最多展示 6 条，其余折叠为「还有 N 条没成功」；
  - 按钮「好的」与「打开文件夹」（有成片时显示，只允许打开本次结果目录）。
- 界面文案只给结论（RL-08）：不出现 ffmpeg、编码器、滤镜、参数名、完整路径或错误码。

## 核心规则（`src-dashou/features/mix/rules.ts`、`rules-smart.ts`、`contracts/mix.ts`）

- **素材筛选与命名**：
  - `selectMontageFiles(relativePaths)`：只取第一层和一级子目录（相对路径 1～2 段）的视频，跳过任一段以 `.` 开头的项，
    扩展名与分割共用 `SPLIT_VIDEO_EXTENSIONS`，按相对路径自然排序。
  - `montageResolution(clips)`：按自然排序累计各显示尺寸的总时长，取最长的那种尺寸并把宽高向下取偶（至少 2），并列取靠前，全未知回退 `1080×1920`；`MontageClip.width/height` 保存按 SAR 还原、取偶并按旋转转正后的**显示宽高**（见下条）。
  - `montageCount(total, target)`：按微秒整数计算 `floor(total / target)`，抹平浮点误差；非法或非正返回 0。
  - `montageFolderName(now)` → `合成结果_YYYYMMDD_HHMMSS`（对齐轻剪 parity-plan；飞剪源码为无下划线的 `YYYYMMDDHHmmss`）；
    `montageFileName(n)` → `montage_N.mp4`。
  - 参数默认 `MIX_DEFAULT_OPTIONS = { mode:'smart', pace:'medium', skipWaste:true, order:'random', fill:'blur', mute:false }`；
    `mixTargetInputError`（窗口字符串）与 `mixTargetError`（core 数值）共用 1.0 秒下限校验；`mergeMixOptions` 对非法字段保留原值。
- **首尾相接**（`planMontage(clips, target, {order, random})`）：素材按自然排序（乱序模式先 Fisher–Yates 打乱），
  按 `montageCount` 的条数连续取满每条 `target` 秒，跨素材接续，零头不用；按微秒整数推进避免浮点误差；记录 `hasAudio` 等信息。
- **穿插**：
  - `WasteDetector`：逐帧在长边 64 的小图 RGB24 上算 BT.601 近似亮度；黑场判定 `平均亮度 < 16` 且亮像素（≥48）占比
    ≤0.003；定格判定与上一帧相比变化像素（|Δ亮度|≥4）占比 ≤0.002 连续 ≥3 秒；黑段需 ≥0.3 秒；连续区间在 `finish()`
    排序、相邻或重叠合并。判得保守，宁可漏掉也不误删。
  - `subtractRanges`：按起点排序做区间扣除，支持重叠与越界；`shotsFromCuts` 把切点变成镜头区间（每个切点都算，不合并近切点）；
  - `usableRanges`：每个镜头在切换点一侧让出 `K_MONTAGE_SHOT_INSET = 0.1` 秒（素材开头结尾不让），扣除废片段，
    按微秒比较丢弃短于 `K_MONTAGE_MIN_PIECE = 0.8` 秒的部分。
  - `planSmartMontage(sources, target, {pace, random, maxCount})`：按节奏切片（快 1–2 / 适中 2–4 / 舒缓 4–7 秒；
    单条短于一小段时缩短下限，切片尾零头并入不超过 1.25 倍上限，慢于节奏下限但 ≥0.8 秒的快切镜头也保留）；
    逐条取满 `target` 秒，尽量不连续使用同一素材，按各素材剩余时长加权抽签，未用完部分够长则回池；
    结尾不留一闪而过的碎片（可换够长素材或对半分）；凑不满一条即停止且不返回残条；`maxCount` 可限制条数；
    非法目标时长返回空。`smartMontageCount` 仅按可用总时长估算。
- **显示尺寸与非方形像素**：`parseConvertProbe` 解析视频行的 `SAR n:m` / `DAR` 信息与 `sample_aspect_ratio` 元数据，计算
  `sampleAspect`（默认 1）以及 `displayWidth/displayHeight`：显示宽 = 偶化(原始宽 × SAR)、显示高 = 偶化(原始高)，再按旋转
  90/270 交换；既有 `width/height` 语义保持不变（供分割等已上线模块继续使用）。混剪扫描（`scanMixSource`）、分析降采样
  （`analyzeClip`）与 `MontageClip.width/height` 全部使用显示宽高，因此成片分辨率与 `fitMontagePiece` 的比例判断都按实际
  显示比例（如 DV 720×576 SAR 64:45 → 显示 1024×576）；滤镜链仍先用 `scale=trunc(iw*sar/2)*2:ih,setsar=1` 还原方形像素。
- **渲染参数**（`montageArgs`）：
  - 每条成片一次命令：输入侧提前 `K_SEEK_PREROLL = 3` 秒粗跳（沿用分割），`-t` 覆盖片长 + 1 秒；
  - 滤镜图逐片按整条累计时间分配帧数（`MONTAGE_FPS = 30`，`round(endUs*fps/1e6)-round(startUs*fps/1e6)`）与采样数
    （`MONTAGE_SAMPLE_RATE = 44100`），保证总帧数/采样数与目标时长零误差：
    `trim`（起点再向前留 0.25 秒）、`setpts`、`scale=trunc(iw*sar/2)*2:ih`、`setsar=1`、`fps=30:start_time=0`、`format=yuv420p`、
    画面填充、`setsar=1`、`tpad=stop_mode=clone:stop_duration=2`、`trim=end_frame=N`、`setpts=PTS-STARTPTS`；
  - 画面填充（`fitMontagePiece`）：已知比例差 <0.01 直接 `scale=W:H`；否则比例已知时按 `contain` 缩成偶数尺寸，
    比例未知时用 `force_original_aspect_ratio=decrease:force_divisible_by=2`；黑边填 `pad` 黑色；模糊背景用
    `split → 放大裁切 bw×bh → gblur sigma=6 → eq brightness=-0.06 → scale=W:H → overlay 居中`（bw/bh 为输出 1/8 向下取偶，至少 2）；
  - 音频非静音时逐片 `atrim/asetpts/aresample=async=1:first_pts=0/aformat 44100 stereo/apad/atrim=end_sample/asetpts`，
    无音轨素材补 `anullsrc` 静音；视频 `concat=n:v=1:a=0`，非静音再音频 `concat=n:v=0:a=1`；
  - 输出 `-map [v]`（非静音加 `-map [a]`）、`h264EncodeArgs(encoder, { crf: 18 })`（x264 veryfast + CRF 18 / 硬件 5M、8M、10M）、
    `-pix_fmt yuv420p`、AAC 128k 或 `-an`、`-movflags +faststart`。
  - `splitMontageOutputs(plan, 60)`：单条成片片段数超过上限时按每 60 段拆成多条并保持先后顺序，避免单条滤镜图过大。

## 服务与执行（`features/mix/{service,run,render,reveal}.ts`）

- **扫描素材** `scanMixSource`：`readdir` 素材目录与一级子目录，跳过 `.` 开头项与非视频，逐文件用 `probeSplitMedia`
  取画面流时长、显示宽高、音轨、起点偏移与源帧率；读不出来的文件或打不开的子文件夹统计为跳过提示，全部不可读时给出结论。
- **状态与白名单**（`MixService`）：维护素材目录与名称、扫描状态与进度、素材列表、参数、导出目录与名称、任务队列与结果；
  选素材目录和导出目录都走 `PathAllowlist`；`pickSource` 选完立即开始扫描，`scanToken` 丢弃过期扫描结果，换目录会取消旧扫描
  并清空素材/分析缓存/上次结果；`pickExport` / `setExport` 校验白名单与目录是否存在；未选导出目录时运行默认解析到桌面（无桌面则主目录）。
  参数由 `setOptions` 合并更新（运行中拒绝）并强制 emit `qj:mix`，`state()` 按最新 `skipWaste` 重算每个素材的 `usableSeconds` 与
  可用总时长，窗口的可用画面与可合成数量随之刷新；`qj:mix` 事件不再覆盖窗口本地保存的参数。
- **开始混剪校验**：`assertIdle` 互斥（运行中抛「正在混剪，请稍等。」）；依次校验目标时长、素材目录已选且扫描完成、有可用素材、
  可合成数量 >0、素材目录仍在白名单且存在、导出根允许且存在；合并参数后创建任务，状态置 `running` 并返回事件，异步执行。
  取 ffmpeg 版本前先等待能力探测（`capabilities.ensure().catch(() => capabilities.current())`），避免首次直接进混剪时按旧版
  滤镜脚本参数失败一次。
- **执行** `executeMixRun`：
  1. 临时工作目录 `qingjian-mix-run-<jobId>`；
  2. 穿插阶段（进度 0–25%）：对尚未分析的素材逐个探测并用共享帧流 `streamFrames` 读小图 RGB24，
     同时喂给 `ShotDetector`（镜头切点）与 `WasteDetector`（废片段）；尺寸取 `shotFrameSize`，检测帧率取 `shotDetectFps`；
     探测或分析失败（非取消）按一个镜头、无废片降级并写 warn 日志；分析结果按素材绝对路径缓存在服务中；
     `usableRanges`（按 `skipWaste` 决定是否扣废片段）→ `planSmartMontage`；空计划给出结论原因（区分是否因跳过废片段导致）；
  3. 首尾相接阶段：`planMontage`，空计划报「视频总时长不足。」；
  4. 片段过多按 60 段拆条；`sourceCount` 改为按**实际成功成片**用到的素材去重计数；`chooseMixEncoder` 复用分割的硬件编码器探测（失败回退 CPU）；
     取 `montageResolution`；用 `createUniqueFolder` 在导出根新建 `合成结果_YYYYMMDD_HHMMSS`；
  5. 编码阶段（进度 25–98%）：逐条串行（并发 1）调用 `renderMontageOutput`，每条前检查取消，进度按条推进；
     单条失败记入 `errors`（显示为「第 N 条」+ 结论原因）并继续其余条；
  6. 渲染 `renderMontageOutput`：用 `writeOutput` 先写临时文件再原子落成品；滤镜文本写入工作目录 `mix-<tag>.txt`，
     按 ffmpeg 主版本选 `-/filter_complex <file>`（≥7）或 `-filter_complex_script <file>`（旧版），选项不兼容时尝试另一种形式，
     文本 ≤8000 字符时再回退为 `-filter_complex` 内联并尝试一次；单条滤镜过长无法兼容时给结论「这一条画面拼得太碎，请把单条时长改短再试。」；
     硬件编码器失败（且非取消）自动用 `x264` 重试一次并记 `cpuFallbackClips`、写 warn 日志；取消抛 `CanceledError`；
  7. 结束时没有生成任何成片：删除新建文件夹，任务失败并返回带失败项的未取消结果（`sourceCount: 0`，保留已记录的 `cpuFallbackClips`）；否则任务完成（有失败项时提示
     「已生成 N 条成片，有 M 条没成功。」），终态 `phase` 置空；
  8. 取消（`AbortSignal`）：立即中止当前 ffmpeg，删除本次已生成成片与新建文件夹，任务状态 `canceled`，返回 `canceled: true` 的结果；
     其它异常清理本次新建文件夹，任务失败，结果为 `null`；临时工作目录在 `finally` 清理。
- 事件 `qj:mix` 节流 120ms，阶段切换与终态强制发；`shutdown()` 取消扫描与全部任务并最多等 3 秒。
- **显示白名单** `revealMixPath`：只允许显示本次结果的成片或结果文件夹（取消结果拒绝），校验文件/目录类型后再调宿主显示；
  结论与分割一致（「找不到要显示的文件 / 文件夹」）。
- 共享类型与校验在 `contracts/mix.ts`（窗口与 core 共用，不依赖 Node 或浏览器）：`MixMode` / `MixPace` / `MixOrder` / `MixFill`、
  `MixOptions`、`MixStartInput`、`MixClipView`、`MixJob`、`MixResult`、`MixState`、`MixBootstrap`、`MixPickSourceResult`、`MixSetExportInput`、`MixSetOptionsInput`
  及选项表 `MIX_MODES` / `MIX_PACES` / `MIX_ORDERS` / `MIX_FILLS`。

## API 与事件

事件：`qj:mix` 载荷为 `MixState`；非强制事件节流 120ms，阶段切换与终态强制 emit。

| 方法 | 参数 | 返回 / 说明 |
|---|---|---|
| `mixBootstrap` | — | `{ state: MixState }` |
| `mixPickSource` | — | 弹素材目录选择框，校验目录后接受并立即开始扫描，返回 `{ canceled, path, name }` |
| `mixPickExport` | — | 弹导出目录选择框，校验并写入白名单，返回目录或 `null` |
| `mixSetExport` | `{ path: string \| null }` | 设置或清除导出目录（须在白名单内且为目录） |
| `mixSetOptions` | `{ options: MixOptionsInput }` | 运行中拒绝；合并更新合成参数并 emit `qj:mix`，`usableSeconds` / 可用画面按新 `skipWaste` 重算 |
| `mixRun` | `MixStartInput` | 校验参数、素材与白名单后启动混剪，立即返回 |
| `mixCancelJob` | `id` | 取消指定等待/进行中任务 |
| `mixCancelAll` | — | 取消全部（运行中即停止分析或混剪并清理） |
| `mixClearFinished` | — | 清空已完成 / 失败 / 已取消的任务记录 |
| `mixRevealPath` | `path` | 只显示本次结果成片或结果目录 |

`BootstrapState` 增加 `mix: MixBootstrap`，`EVENTS` 增加 `MIX: 'qj:mix'`；`pick.ts` 增加 `pickMixSourceDir` / `pickMixExportDir`；
`Center` 增加 `mix` 服务与对应转调（`shutdown` 一起关闭）。未新增权限、命令或关键词，版本保持 `1.1.1`。

## 窗口结构

- `src/stores/mix.ts`：订阅 `qj:mix`，`ensureReady` 拉 `mixBootstrap`；维护 `state`、`options`（localStorage `mix.options`，默认对齐飞剪）、
  `targetText`、`activeJob` / `analyzing` / `headerProgress` / `headerBusy`；对 state 做防御性归一化，但 `qj:mix` 不覆盖本地 `options`；
  bootstrap 后若 core 参数与本地记忆不同会通过 `mixSetOptions` 把本地参数同步给 core（处理直接进混剪 / 启动顺序）；
  `updateOptions` 保存本地与 state 并串行同步 core（失败保留本地记忆）；`pickSource` 先确保订阅与 bootstrap 就绪，只等 core 的
  扫描事件更新状态，不再在选目录响应后乐观清空扫描态，避免终态先到被覆盖；提供
  `pickSource` / `pickExport` / `resetExport` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal` / `unlistenAll`。
- `src/pages/mix/MixPage.vue`：标题栏（返回、中央进度条、右上设置）、`SourcePanel`、`MixProgress`、操作区与说明；
  在可展示结果首次出现时自动打开结果对话框一次（状态刷新不重复弹出，取消不弹窗）。
- 组件：`SourcePanel.vue`（素材目录 / 保存位置 / 单个成片时长与可合成数量）、`ParamsDialog.vue`（六项参数与默认值）、
  `MixProgress.vue`（运行 / 已取消 / 失败横幅）、`MixResultDialog.vue`（完成弹窗）；`lib.ts` 提供 `safeMessage`、`formatDuration`、
  `plainText`、`secondsLabel`。
- 每个 `.vue` ≤ 300 行、`.ts` ≤ 500 行；图标名均在 `AppIcon` 映射内（`swap` / `folder-open` / `time` / `check` / `setting`）；不使用原生 `alert/confirm/select`；样式只用 `--fj-*` 令牌。

## 与飞剪的差异与 v1 取舍

- **结果目录名**：按轻剪 parity-plan 使用带下划线的 `合成结果_YYYYMMDD_HHMMSS`（飞剪源码测试为无下划线 `合成结果_YYYYMMDDHHmmss`）。
- **取消策略**：按任务要求取消即停并清理本次全部成片与新建文件夹，结果为取消态；取消不自动弹结果窗，只在页面横幅说明。
- **编码参数简化**：v1 不实现飞剪的 VideoRate 多档码率，CPU 固定 x264 veryfast + CRF 18，硬件编码固定 5M / 8M / 10M；
  硬件编码失败自动 CPU 重试，`cpuFallbackClips` 记入结果并写日志，但按 RL-08 不在界面展示编码器或回退明细。
- **分析流程**：废片检测与镜头检测共用同一批共享帧流小图（同一检测帧率），不额外读取第二次；穿插分析在开始混剪后自动完成并缓存，
  首尾相接不做分析；页面用同一个主按钮按阶段显示「停止分析 / 停止混剪」，不提供单独的开始 / 停止分析按钮；扫描随选目录自动触发。
- **片段上限**：单条成片超过 60 段时按 60 段拆成多条（沿用任务上限），拆出的最后一条可能不足单条时长。
- **导出默认位置**：未选导出目录时默认桌面（无桌面则用户主目录）下新建结果文件夹，也可手动选择并走路径白名单。
- **HDR**：v1 不处理 HDR 素材，HDR/HLG/PQ 可能颜色偏差（未实现 HDR 转 SDR，探测也未解析 `color_transfer`）。
- **首页入口**：v1 不支持从首页携带素材目录直接进入，需在混剪页选目录（不新增路径 / 查询参数入口）。
- **文案简化**：扫描不可读文件 / 子文件夹、单条失败与滤镜过长等均给中文结论，不展示技术细节、完整路径或错误码。
- **分析失败降级**：单个素材探测或帧流分析失败时按「一个镜头、无废片」继续进入规划，不阻断整次混剪。

## 测试与未验证项

- 单测新增 3 个文件共 30 项：`features/mix/rules.test.ts`（14 项：素材收集跳过隐藏 / 一级子目录 / 自然排序、可合成数量、
  目录与文件名、默认参数与选项契约、时长校验文案与参数合并、首尾相接顺序 / 乱序 / 零头不丢 / 音轨标记、分辨率偶数化与并列 / 缺省、
  `montageArgs` 预卷 / 滤镜图 / 帧与采样按累计时间分配 / 极短片段只留声音 / 偏移 / 静音 / 硬件参数 / 空片段报错、
  模糊背景与黑边、极窄不塌、超过 60 段拆条）；`features/mix/rules-smart.test.ts`（15 项：`subtractRanges`、`shotsFromCuts`、
  `usableRanges` 含切换点让出 / 废片段 / 浮点边界、`WasteDetector` 合成亮度序列黑场 / 定格 / 短黑短静 / 小范围运动与动态字幕、
  `planSmartMontage` 时长精确与画面不重复、相邻尽量不同素材、超大素材、随机组合下限 / 条数 / 可用范围 / 单素材 / 非法时长与可复现）；
  `features/mix/rules-sar.test.ts`（1 项：非方形像素 SAR 还原 `displayWidth/displayHeight`（含旋转交换与 `sample_aspect_ratio` 元数据回退）、
  既有 `width/height` 语义保持、`montageResolution` 与 `fitMontagePiece` 按显示比例排版）。
- `pnpm typecheck` 通过；`pnpm build` 通过；`pnpm test` 共 22 个测试文件 152 项全过（原有 122 项 + 新增 30 项）。
- 未在真机验证（单测不启动 ffmpeg）：真实素材的探测与分块帧流分析、`WasteDetector` 在真实黑场 / 定格片段上的阈值表现、
  `montageArgs` 在真实多素材上的滤镜图时长 / 音画同步 / 硬件编码器探测与 CPU 回退、旧版 ffmpeg 的滤镜脚本兼容分支、
  访达显示，以及宿主窗口中的真实交互和视觉效果；这些需要后续真机回归。
