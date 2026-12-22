# 轻剪 · 整理

整理（`organize`，路由 `/organize`）对齐飞剪 `packages/core/lib/src/tidy/tidy.dart` 与
`features/tidy/{tidy_scanner,tidy_controller,tidy_page}.dart`：按上传时间把散放的素材分成批次，
找出内容重复与画面相似的素材，按「类型 + 序号 + 标题」改名并移动进源目录下的「整理」文件夹，
重复与放弃的配对放进「整理/待删」。**只移动，不删除**；执行前方案可见、可改、需用户确认。

规则、扫描编排、方案与移动在 core；取帧 / PCM / 元数据探测经宿主 ffmpeg 桥；说话占比用随包 Rust
sidecar 的 `vad` 子命令（silero VAD）；AI 复核走 `ctx.ai.chat`，不可用时退回普通方案按钮。

## 入口与页面

- 首页 `ModuleGrid` 的「整理」tile 为开放态（不再显示「准备中」），`HomePage` 点击后进 `/organize`；
  首页顶部模型胶囊与提示同步包含整理与识别组件。`src/router/index.ts` 注册 `/organize` 懒加载。
- 设置页新增「整理识别组件」面板与 `<ModelBar pack="vad" />`，关于文案包含整理。
- 页面为单列可滚动，全部文案只说结论（不出现 ffmpeg、模型格式、错误码与绝对路径），TDesign 弹窗与
  `MessagePlugin`，无原生弹窗；颜色只用 `--fj-*` 变量，暗色自动适配。

| 文件 | 职责 |
|------|------|
| `src/pages/organize/OrganizePage.vue` | 页头（「整理」、返回、进度条）、选目录、识别组件提示、扫描状态、方案 / 批次 / 结果区、AI 首次确认与移动确认弹窗（居中、自定义底部按钮） |
| `src/pages/organize/components/SourcePicker.vue` | 空态（未选目录）：说明 +「选择文件夹」+ 有上次目录时「查看上一次」；已选目录卡（名称、「重新查看」「换文件夹」） |
| `src/pages/organize/components/ScanStatus.vue` | 扫描进度条、已查看 / 总数、取消；失败结论与重新查看 |
| `src/pages/organize/components/VadNotice.vue` | 识别组件未就绪提示「分成口播和成片需要先准备好识别组件」，展示下载进度 / 错误、准备 / 取消 |
| `src/pages/organize/components/BatchList.vue` | 批次卡：默认文件夹名、素材总数、类型统计、进入方案 |
| `src/pages/organize/components/PlanCard.vue` | 方案卡：文件夹名输入、「已复核」标记、备注、统计、智能复核与确认整理按钮、换一批 |
| `src/pages/organize/components/PlanFiles.vue` | 保留清单：输出名、原文件名、类型 / 大小 / 时长，可改分类下拉与标题输入；重复清单 |
| `src/pages/organize/components/PairList.vue` | 相似配对：为什么像、留 A / 留 B / 两个都留三选一、AI 理由 |
| `src/pages/organize/components/ResultList.vue` | 结果卡：成功数 / 待删数 / 取消、仅在路径有效时显示「在访达中显示整理文件夹」与「查看待删」、失败逐项结论 |
| `src/pages/organize/lib.ts` | 类型选项（`TIDY_KINDS`）、时长与条目摘要文案、结论错误映射 |
| `src/pages/organize/organize.css` | 整理页共享版式与提示，只用 `--fj-*` 变量 |
| `src/stores/organize.ts` | 整理页状态：订阅 `qj:organize`、调用 `organize*` API、AI 首次确认标记、扫描 / 方案 / 移动桥接；复核与整理启动后等待对应作业终态事件 |

### 页面流程

1. 首次进入空态不自动带出上次目录：页面展示「选择文件夹」；若 core 有上次目录，另显示
   「查看上一次：<名称>」（路径来自 `organize.lastRoot`）。
2. 选目录后 core 记入允许根目录并持久化上次目录，随后开始扫描；顶部进度条显示已查看 / 总数，
   可取消；扫描完成后出现批次列表（最新在前）；无批次显示空态结论。
3. 点某批进入方案：默认文件夹 `MM-DD 段`（无 AI 时），可改文件夹名、备注（最多 2 条）、每份类型与
   标题、每对相似素材留哪份或都留。
4. 智能复核：仅 `aiAvailable` 时显示按钮；首次点击居中弹窗确认后记住本机同意（localStorage
   `qingjian.organize.aiConsent`），之后直接复核。复核是后台任务，启动后立即返回，由 `qj:organize`
   更新进度与终态；等待中锁定编辑与确认，失败 / 取消保留当前方案并给出结论文案。
5. 点「确认整理」弹居中移动确认弹窗（保留数量、目标文件夹、重复数量、原文件不会删除），确认后后台执行；
   启动后立即返回，由事件推进度与终态；成功 / 部分失败显示结果卡，整理文件夹按钮只在有非待删移动成功且
   目录确实存在时出现，「查看待删」只在确实有待删文件且目录存在时出现；失败保留当前方案以便重试。

## 共享契约（`src-dashou/contracts/organize.ts`）

纯类型与只读常量，窗口与 core 共用：

- `TidyKind` 9 种与顺序 `TIDY_KINDS`：`talk` 口播、`finished` 成片、`screenRec` 录屏、`screenshot` 截图、
  `footage` 实拍、`photo` 照片、`image` 图片、`clip` 素材、`audio` 录音；`TIDY_KIND_LABELS` / `tidyKindLabel`。
- `TidyMedia = 'video' | 'photo' | 'audio'`；`TidyReviewState = 'none' | 'running' | 'done' | 'failed'`。
- `OrganizeBatchInfo { id, start, end, total, counts, defaultFolder }`；
  `OrganizePlanEntry { path, name, ext, media, kind, autoKind, title, autoTitle, outputName, size, width,
  height, duration, speech, camera, when }`；`OrganizePlanDup`；`OrganizePlanPair`（含 `keepPath` /
  `dropPath`）；`OrganizePlanView`；`OrganizePlanEdits { folder?, notes?, kindFixes?, titleOverrides?,
  pairKeeps? }`。
- 队列与结果：`OrganizeJobKind = 'scan' | 'review' | 'move'`、`OrganizeJobStatus`、`OrganizeJob`、
  `OrganizeMoveResult { from, to, name, trash }`、`OrganizeFailedMove`、`OrganizeResult { folderPath,
  folderName, trashPath, moved, trashBytes, failed, canceled }`；`contracts/organize-jobs.ts` 提供
  `jobKeysOf` / `terminalJobOf`，用于窗口等待本次新启动作业的终态。
- `OrganizeState { root, rootName, scanning, scanDone, scanTotal, scanError, batches, plan, result, jobs,
  running, currentJobId, aiAvailable, vadReady }`、`OrganizeBootstrap { state, lastRoot, lastRootName }`。
- 输入 / 输出：`OrganizePickSourceResult { canceled, root, name }`、`OrganizeScanInput { root }`、
  `OrganizePlanInput { batchId }`、`OrganizeUpdatePlanInput { planId, edits }`、`OrganizeReviewInput
  { planId, edits? }`、`OrganizeExecuteInput { planId, edits? }`。
- 常量：`ORGANIZE_EVENT = 'qj:organize'`、`ORGANIZE_TRASH_FOLDER = '待删'`、
  `ORGANIZE_OUTPUT_FOLDER = '整理'`。

## core 规则与流程（`src-dashou/features/organize/`）

| 文件 | 内容 |
|------|------|
| `rules.ts` | 全量移植 `tidy.dart` 的纯规则：扩展名归类（视频 / 照片 / 音频）、忽略规则、`makeTidyFile`、`tidyKindOf`、`tidyBatchOf` / `tidyBatches`、`tidyProbeArgs`、`tidyPrint` / `tidyDistance` / `tidySame` / `tidyAlike`、`tidyTitle` / `tidyCustomTitle` / `tidyDayPart` / `tidyDefaultFolder` / `tidyCleanFolder` |
| `rules-plan.ts` | 方案纯函数：`tidyPlan`（重复与相似配对）、`tidyPlanNames`（按类型独立编号）、`tidyPlanCounts`、`tidyKept` / `tidyTrashed` / `tidyPairDrop`、`tidyFreePath` / `tidyMoves`、`tidyClock`、`tidyReviewPrompt`、`parseTidyAdvice` / `tidyApplyAdvice` |
| `scanner.ts` | 列目录、临时文件、ffmpeg 帧与 PCM 提取、元数据 / 拍摄时间解析、说话占比、缓存、quick / full 哈希、内容确认与扫描编排 |
| `scan-run.ts` | 扫描作业编排：临时目录、缓存、取消、进度、收尾清理 |
| `view.ts` | `organizeBatchInfo`、`applyPlanEdits`、`planViewOf`（窗口与 core 共享的展示数据与修改校验） |
| `move.ts` | `executeOrganizeMoves`：按方案移动（整理目录 + 待删）、重名避让、跨卷复制后删源、逐项失败记录、待删前核对保留份 |
| `ai.ts` | `organizeAiOf` / `detectOrganizeAi`：运行时检测宿主 `ctx.ai.models/chat`，无 AI 返回 `null`，不伪造结果 |
| `reveal.ts` | `revealOrganizePath`：仅允许显示本次结果里的整理文件夹 / 待删目录 |
| `service.ts` | `OrganizeService`：状态、作业队列、扫描 / 方案 / 编辑 / AI 复核 / 移动 / 取消 / 清空 / 显示、持久化上次目录与扫描缓存、`qj:organize` 节流事件；复核与移动在 `track` 后台执行，API 启动后立即返回 |
| `rules.test.ts`、`rules-plan.test.ts`、`view.test.ts`、`scanner.test.ts`、`move.test.ts`、`job-wait.test.ts` | `node --test` 规则、扫描、移动、显示与作业等待状态测试，共 27 项 |

### 类型判定（`tidyKindOf`）

- 音频扩展名 → 录音。
- 照片：文件名前缀 `截屏` / `截图` / `Screenshot` / `屏幕截图` → 截图；有相机信息 → 照片；无相机、
  宽高（或转置）命中 16 种手机屏幕尺寸且扩展名为 `.png/.jpg/.jpeg` → 截图；否则图片。
- 视频：`ScreenRecording` / `录屏` / `屏幕录制` / `Screen Recording` 前缀 → 录屏；屏幕尺寸且无相机 →
  录屏；`(speech ?? 0) >= 0.5` 且无相机、`.mp4`、时长 ≥ 60 秒 → 成片；说话占比 ≥ 0.5 → 口播；
  有相机 → 实拍；否则素材。
- 无 VAD（`speech === null`）时退化为 0：口播 / 成片不会被判出，其余分支照常按名称、相机与尺寸判断。

### 指纹、相似与重复

- 每文件抽 17×16 灰度帧：视频 3 帧（`min(0.3, d/3)`、`d/2`、`max(0, d-0.5)` 秒），照片 1 帧；经 ffmpeg
  写临时 raw 文件，core 读回（单次上限 8MB）。
- `tidyPrint`：每行相邻像素比明暗得 256 位（32 字节）指纹；`tidyDistance` 为汉明距离；
  相似阈值 `TIDY_ALIKE_DISTANCE = 34`，视频还要求时长差 ≤ `max(1.5, 0.12 * max(a, b))`；
  多帧取中间帧距离；音频不参与相似配对。
- `tidySame`：同一媒体类型、不同路径、quick（大小 + 首尾块 SHA-1）与 full（完整 SHA-1）都相同才算
  内容一模一样；扫描时对 quick 相同的文件再补算完整哈希确认。
- `tidyPlan`：先与「其他处」（本次扫描到的所选目录内子文件夹文件，以及批内文件）比内容，命中的
  批内文件进入重复并移入待删、不再保留；批内同内容文件优先留名字不像副本的（` 2`、`(1)`、`副本`、
  `copy`），同优先级留最早到达；其余文件两两计算相似度，候选按距离升序贪心配对，每个文件最多一对。
- AI 只改文件夹名、备注、补配对与分类；建议配对的 `keep` 只写进提示文字，**不改 `keepPath`**；已有
  配对只更新理由；不配跨媒体、已配对或已进待删的文件。

### 批次与命名

- 只有根目录直属的媒体文件（loose）参与分批；子目录文件只作为「其他处」参与重复判断。忽略 `.` / `~`
  开头、`非剪写入中_`、`.download/.crdownload/.part/.partial/.tmp`；递归跳过 `.app`、
  `.photoslibrary` 与 `待删` 目录，最大深度 3 层，其他处最多 1500 个文件。
- 按根目录分组、按到达时间（mtime）升序，相邻文件间隔 **严格大于 1 小时** 切新批；批次按结束时间降序
  （最新在前）；id 为 `首个文件路径|批次开始时间`；统计按 `TIDY_KINDS` 固定顺序。
- 默认文件夹：`MM-DD 段`（凌晨 0–5、上午 6–10、中午 11–12、下午 13–17、晚上 18–23，按本地时间）；
  `tidyCleanFolder` 去非法字符、折叠空格、最长 30 字、去首尾点与空白，与 `待删` 撞名改「待删 2」。
- 新名字：`类型 序号 标题.ext`，序号按改后的类型各自从 `01` 起，按拍摄时间（缺失取到达时间）排序；
  标题优先用手改值，否则 `tidyTitle` 清洗原文件名：去尾部 `(n)` / ` n` / `_n`，去非法字符与尾部标点，
  无意义名（IMG/DSC/VID/PXL/WeChat/Screenshot/截屏/录屏/UUID/长哈希/纯数字等）返回空，最多 24 字，
  超长时在后半段最近的标点处截断；扩展名小写。

### 扫描与缓存

- `listOrganizePaths(root)` 列出 loose 与 others（排序稳定、跳过符号链接）。
- 每个文件：读元数据（ffmpeg `-hide_banner -i` 日志解析时长 / 尺寸 / 是否有音轨）、拍摄时间
  （`com.apple.quicktime.creationdate` / `creation_time`）与机型（`com.apple.quicktime.model` /
  `com.android.model` / `model`）；元数据缺失可容忍，失败文件按最小信息继续。
- 说话占比：从视频 / 音频抽前 90 秒 16k 单声道 s16le PCM，若识别组件就绪则调 sidecar
  `vad <pcm> <model>` 读取 sidecar 行协议 `LOG SPEECH <0..1>`（`SidecarTool` 去掉 `LOG ` 后以 `SPEECH …` 交给回调）；组件未就绪或调用失败得到 `null`，**不报错阻断扫描**。
- 临时目录放在 `ctx.paths.temp/qingjian-organize-…`，任务结束后清理。
- 跳过 0 字节文件与飞剪 `tidy_scanner.dart` 一致（`stat.size == 0` 不进入批次），避免把尚未写完的空文件
  当成素材。
- 扫描缓存键 `organizeCacheKey(path, size, mtimeMs) = path|size|round(mtimeMs)`；识别组件就绪时再拼
  `|vad:<模型路径>`（`organizeVadKey`），因此先扫描后装组件、或更换模型版本后会按当前模型重算说话占比；
  命中缓存则跳过重复探测。旧版基础键已带说话占比的条目可直接迁移继续用；组件暂时不可用时仍沿用此前算好
  的带模型键条目，不丢已算结果。缓存存 `ctx.store` 键 `organize.cache.v1`，扫描完成后清理本次未用到的
  条目；上次目录存 `organize.lastRoot`（`{ root, name }`）。

### 移动与结果（`move.ts`）

- 「整理」文件夹固定放在源根目录下：`<root>/整理/<清理后的方案文件夹>`，待删在 `<root>/整理/待删`。
- `tidyMoves` 先算出全部目标路径；目标已被占用或同一批里大小写不敏感撞名时，由 `tidyFreePath` 在扩展名
  前依次加 ` 2`、` 3`…；`exists` 用大小写不敏感的 `fileExistsSync` 检查。
- 逐项移动：优先 `rename`；遇到 `EXDEV`（跨卷）改为 `copyFile(COPYFILE_EXCL)` 后 `unlink` 源文件；
  目标占用时最多重试 4 次换名；每项失败记录 `{ name, message }`（结论文案）并继续处理剩余文件，
  不因单项失败中断。
- 进待删前核对：重复文件确认保留份内容仍相同；配对放弃的文件确认保留份还在且不是同一个文件；
  否则该项不动并记录「要留的那份不见了或改过了，这份没动」。
- 取消：在每项开始前检查 `AbortSignal`，已移动的文件保留在目标位置，结果标记 `canceled:true`；
  只移动不删除，未处理项留在原处。
- 返回路径按实际结果收敛：`folderPath` / `folderName` 仅在有非待删文件移动成功且对应整理目录真实存在
  时给出；`trashPath` 仅在有文件进入待删且待删目录真实存在时给出；只进待删、全部失败或开始前取消时
  不伪造未创建的路径。`revealOrganizePath` 同样只接受结果中的非空路径，并校验目录目标确实是目录、
  已移动目标确实是文件。
- 成功后从内存扫描结果中移除已移动文件并刷新批次列表（若同一根目录）；方案失效并清理缓存。

### 作业、状态与 AI 复核

- 作业列表 `jobs` 含 `scan` / `review` / `move`，状态 `pending → running → done / failed / canceled`，
  支持取消单项、取消全部与清空已完成；`qj:organize` 事件非强制节流 120ms，阶段切换与终态强制发射。
- 扫描：校验根目录必须在已选 / 记住的允许根目录集合内；扫描中重入报「正在查看文件，请稍等。」；
  失败给出结论并保留「重新查看」。
- 复核：API 启动后台作业后立即返回，不等待 AI（避免超过宿主 API 30 秒超时）；结果与失败经
  `qj:organize` 推终态，窗口 store 等对应作业终态再更新提示。将 `tidyReviewPrompt(plan)` 生成的纯文字
  摘要（批次时间与目录名、逐文件的文件名 / 类型 / 媒体 / 时长 / 尺寸 / 说话占比 / 拍摄时间 / 机型，以及
  配对与重复文件名）发给 `ctx.ai.chat`；不发送图片、文件字节或绝对路径。此阶段若用户手改过文件夹名且
  非 AI 设置，复核后保留用户值。
- AI 失败、无输出或返回无法解析：保留原方案，`reviewMessage` 为结论（如「智能复核暂时用不了，先用这版
  方案。」「智能复核没有看明白，先用这版方案。」「智能复核没成功，先用这版方案。」），不阻断整理。
- 宿主没有 `ctx.ai.chat` 或 `models()` 不可用：`aiAvailable = false`，窗口不显示智能复核按钮，只显示
  「这次先按本地规则排好，也可以自己逐项改。」；`reviewPlan` 若被调用会立即建失败的复核作业并更新
  `plan.review / reviewMessage`（API 本身不抛错），方案内容不变。
- 移动：API 启动后台作业后立即返回，跨卷复制等长耗时不会触发 API 超时；`onProgress` 节流推进度，
  终态（完成 / 部分失败 / 全部失败 / 取消）经 `qj:organize` 推送。执行抛出异常或全部失败时保留当前方案
  与失败结论，窗口 store 收到终态后转为页面错误提示，便于重试。

## 外部能力、权限与真实状态

- **VAD（说话占比）**：随包 `qingjian-separate` 新增 `vad <pcm> <model.onnx>` 子命令（`sidecar/src/vad.rs`），
  用 `sherpa-onnx-sys` 2.0.4 的 silero VAD C API 读 16k、16-bit 单声道 PCM，按 512 窗口送入、
  统计人声时长占比，stdout 按随包程序行协议输出 `LOG SPEECH <ratio>`，退出码 0。真实 release 二进制已与
  `src-dashou/binaries/qingjian-separate-macos-arm64` 同步（SHA-256 `e2bcdc7c…`，大小 17,740,672 字节）。
- **VAD 模型**：`ModelManager` 新增 `vad` 包（界面名「识别组件」），文件 `vad/silero_vad.onnx`
  （643,854 字节，SHA-256 `9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6`），
  镜像顺序 `gh-proxy.com` → `ghproxy.net` → `github.com`。官方 Release 曾出现 589,437 字节损坏模型
  （protobuf 解析失败），已放弃该条大小，只接受已验证的 643,854 字节文件。下载与校验详见 `model.md`。
- **VAD 降级**：识别组件未就绪时说话占比为空，页面显示 `VadNotice` 提示并可下载 / 取消 / 重试；扫描
  照常完成，类型判定退化到名称、相机、屏幕尺寸与时长规则；`state.vadReady` 与 `app.models.vad.ready`
  共同决定是否显示提示。下载完成后重新扫描才会补上说话占比。
- **AI 复核真实状态**：使用宿主 `ctx.ai.chat`，`plugin.json` 的 `core-base` 已声明
  `ai:allow-chat` 与 `ai:allow-models`（最小权限，窗口不直接调用 AI）。运行时先做能力探测，没有 AI 或
  模型未配置时自然降级为本地规则；真实 AI 输出质量取决于用户配置的默认模型，单测 / mock 不覆盖真实
  模型调用与网络。
- 其他权限沿用：`core:event:allow-emit`、`core:event:allow-listen`、`log:allow-log`、
  `dialog:allow-open`、`opener:allow-reveal-item-in-dir`、`shell:allow-spawn`、`shell:allow-kill`；
  窗口 `core:event:allow-listen`、`core:window:allow-theme`、`ffmpeg:default`。
  未新增二进制，`externalBin` 仍是 `binaries/qingjian-separate`。

## 与飞剪 / 对齐计划的偏差与已知差距

- **不做后台监听**：飞剪可监听「下载、桌面」的新文件；轻剪按计划改为显式选择 / 记住上次目录，进入页面
  不自动扫描，由用户点「查看上一次」或重新选择；每次选择的根目录加入允许集合，扫描只接受该集合中的目录。
- **「其他处」范围**：内容去重比较本次扫描到的所选目录内文件（根目录 loose + 深度 ≤3 的子目录媒体，
  最多 1500 个 others），不遍历全盘或其他目录。
- **AI 去重与配对**：AI 建议仅在方案层应用，`tidyApplyAdvice` 不会采纳 AI 的 `keep`；若用户手动改过
  文件夹名，复核不会覆盖。AI 无法区分或输出无效时保留本地规则方案。
- **VAD 模型不随包**：宿主当前拒绝非空 `bundle.resources`，与其余模型一样运行时下载；模型来源是社区
  镜像的 silero VAD（与飞剪随包文件字节一致），需联网首次下载。
- **重名并发竞态**：`moveOne` 在检查目标不存在后再 `rename`；POSIX `rename` 本身不是独占创建，若外部
  程序恰好在检查与改名之间创建同名目标，可能被覆盖；同一次整理内部以及跨卷 `COPYFILE_EXCL` 路径已做
  大小写不敏感避让。正常无并发写入的场景满足「不覆盖已有文件」。
- **未验证项**：真实语音长音频的 VAD 占比准确率、真实 AI 服务输出、跨卷（U 盘）真实移动、实机 30+ 文件
  扫描耗时与完整 UI 交互验收尚未在自动化测试中覆盖。

## 验证与测试

- `pnpm test`：75 项通过（密音 15 + 转换 33 + 整理 27）。整理 27 项分布在
  `features/organize/rules.test.ts`（7 项）、`rules-plan.test.ts`（8 项）、`view.test.ts`（3 项）、
  `scanner.test.ts`（5 项）、`move.test.ts`（3 项）、`job-wait.test.ts`（1 项），覆盖类型判定各分支、
  批次 1 小时切批与最新在前、指纹 / 距离 34 阈值 / 时长接近、标题清洗与 24 字截断、时段与文件夹清理、
  探针参数、方案重复（批内 / 其他处 / 副本优先）、相似配对不重叠、按类型编号（含标题覆盖与改分类）、
  `tidyMoves` 已有文件与大小写重名 / 待删冲突、`parseTidyAdvice` 容错、`tidyApplyAdvice` 不改 `keepPath`、
  路径类断言用 `node:path.join` 生成期望（Windows 反斜杠路径与大小写不敏感避让同样通过）、
  复核摘要不含路径、方案编辑校验与视图、缓存键与 VAD 模型键 / 装上组件补算与未就绪沿用缓存、探测日志
  解析、列目录忽略与深度规则、哈希 / raw 读取 / 重复确认、只进待删与取消时的结果路径收敛、整理目录
  存在校验、显示路径目录 / 文件类型校验、只认本次新作业终态与失败 / 取消结论筛选。
- `sidecar`：`cargo test --release` 7 项通过（含 `vad` 的 4 项单测）；release 二进制与仓库内变体哈希一致。
- `pnpm typecheck` 与 `pnpm build` 均通过；真实 ffmpeg 扫描、移动与宿主 AI 调用不包含在单测内，需实机验证。
