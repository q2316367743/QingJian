# 轻剪 · 快剪

在一个窗口里把单个视频快速切段：预览播放、看音轨波形、在时间线上切几刀、点掉不要的分块，剩下的片段按原顺序拼成一条新视频。不建结果文件夹，也不改动原视频；导出复用混剪的 `renderMontageOutput` 渲染管线（滤镜脚本兼容、原子写、硬件编码失败自动回退 CPU）。

## 入口与交互

- 首页「剪」组「快剪」tile（`/quick`），说明文案「切开删段，拼成一条」，图标 `edit`；首页任务列表通过 `qj:quick` 汇总快剪任务，点击进入 `/quick`。
- 页面顶部 `WindowHeader`（标题「快剪」、返回、进度条、设置入口）与 `ModuleIntro`（「在时间线上把视频切开，删掉不要的段落，剩下的拼成一条。」）。
- 空态：引导拖入视频或点「选择视频」，读取中显示 `loadingText`（「正在准备视频…」「正在读取视频信息…」）；整页支持拖入文件，拖入时显示遮罩「松开就打开视频」/「松开就换这个视频」。一次只剪一个视频，多选时只用第一个有效视频并提示「一次只剪一个视频，已使用「文件名」。」。
- 有源后：
  - 源信息卡：文件名、时长与有无声音、「换一个」。
  - `QuickStage`：上部 `<video>` 预览，下部播放 / 暂停按钮、当前时间 / 总时长、有切点时出现「清空切点」、主按钮「切一刀」。
  - `QuickTimeline`：顶部时间刻度；音轨波形区可点击 / 拖拽定位（`pointerdown/move/up/cancel`），双击加切点；切点标记点击移除；播放头随时间移动并显示时间气泡；分块按钮显示「第 N 段 / 保留 / 已删除」，点击切换删除或恢复。
  - 时间线缩放与横向滚动（`composables/useTimelineView.ts`）：触控板双指捏合或按住 Ctrl 滚轮缩放（1–24 倍，以指针位置为锚点）；放大后支持触控板横向双指滑动、Shift + 滚轮横向滚动、拖动顶部刻度尺平移、拖动底部横向滚动条（点击轨道跳转），双击刻度尺恢复整段适应；刻度密度随可见时长自适应（不足 1 秒显示一位小数），只渲染可见范围内的刻度；播放或定位走出视野时播放头自动跟随居中，切换视频时恢复 1 倍并回到开头。
  - 保存位置卡：默认桌面（桌面不存在时用户主目录），提示「不选就存到桌面，重名时会自动换个名字」；可选文件夹或改回默认。
  - `QuickProgress`：运行中显示阶段文案与进度条；无结果时按最近一条任务显示「已停止导出」或「导出没有成功」。
  - 操作区：摘要（运行中 / 正在准备 / 无保留段 / 无切点 / 保留 N 段共时长）、「查看结果」/「停止导出」/「导出视频」；下方提示「原视频不会改动，导出的视频会另存为新文件。」。
- 结果弹窗（`QuickResultDialog`）：非取消结果从无到有自动弹出一次，显示保存位置、输出文件、总时长、保留片段（`N 段`，有去掉时长时补充 `，去掉 X`）、处理结果（`已导出快剪视频`，CPU 回退时显示 `已导出快剪视频，已用兼容方式导出`）； footer「好的」「打开文件夹」。

## 预览与波形（声明式路由，`features/quick/open.ts` / `media.ts`）

- 打开视频时在 `ctx.paths.data/qingjian-quick/<uuid>/` 建会话目录，把源视频硬链为 `source<原扩展名>`（`preparePreviewLink`：`link` 成功即同卷零拷贝）；跨卷或文件系统不支持硬链（`EXDEV / ENOTSUP / EOPNOTSUPP / ENOSYS / EINVAL / EPERM`）时回退 `copyFile`，失败清理后用 `fsConclusion` 给出中文结论。会话目录放在插件数据目录内，不需要申请原视频路径权限、不会弹授权框。
- 窗口不直接读磁盘：core 在 `definePluginApi` 注册声明式路由 `routes['/quick/preview']`（转 `QuickModule.previewRoute()`），按当前会话返回相对 `ctx.paths.data` 的 `{ file }`；宿主 `plugin://<id>/__dashou__/route/quick/preview` 按 Range 流式回传，窗口用 `routeUrl('/quick/preview')` 配上 `v=previewPath` 查询防缓存挂给 `<video>`。开发版页面的媒体请求不带 Referer，会被宿主 asset 来源校验拒绝（日志「读取文件被拒绝：来源不是本插件页面」）；声明式路由只校验本插件页面且允许空 Referer，开发版与安装版都能播放，也不需要窗口 `fs:default` 与额外 `media-src` CSP。
- 视频信息复用 `probeSplitMedia`（`features/split/media.ts`）与 `isSplitVideo` / `SPLIT_VIDEO_EXTENSIONS`：时长取视频流时长优先，其次容器时长；保留 `startOffset`、显示宽高与 `hasAudio`。读不出、无画面或时长 ≤ 0 报「读不出这个视频，请换一个再试。」。
- 打开过程每一步都检查取消信号；取消或令牌过期时清理会话目录。切换视频会清理上一个会话目录（如果已被更新打开流程替换则清理新产生的过期目录）。
- 波形（`extractWaveform`）：通过 `FfmpegBridge.run` 让 ffmpeg 写同目录下临时 `wave.pcm`（`-vn -ac 1 -ar 4000 -f s16le -acodec pcm_s16le`，按 `startOffset` / `duration` 对齐时间线），core 读取后由 `pcmPeaks` 分 600 桶取峰值并相对最大值归一化为 0..1，读完即删 PCM。无音轨跳过；读取失败记日志 `读取波形失败（文件名）：…` 并把波形置空，不阻断切割和导出。

## 规则（`features/quick/rules.ts`）

- 切点：`normalizeQuickTime` 四舍五入到毫秒；`quickCutError` 校验有限数、视频过短（`<= 2 × 0.1s`）、不能在 0 / 时长处切、离边缘不足 `QUICK_MIN_GAP = 0.1s`、离已有切点不足 `0.1s`，分别返回中文结论或 `null`。
- 插入切点（`withQuickCut`）：按时间升序插入 `cuts`，`removed` 长度始终为 `cuts.length + 1`；切开的原分块若已删除，切出的两段都保持删除。
- 移除切点（`withoutQuickCut`）：合并两侧分块；只有两侧都删除时合并后的分块才继续是删除，否则恢复为保留；越界报「找不到要移除的切点。」。
- 分块（`quickBlocks`）：按 `cuts` 与 `duration` 切出区间列表 `{ index, start, end, removed }`；`quickKeptSegments` 过滤删除与零长度区间。
- 导出校验：保留段数上限 `QUICK_MAX_SEGMENTS` 复用混剪单条上限（60），无保留段报「至少要保留一段视频。」，过多报「保留的片段太多，可以少切几刀再试。」。
- 片段与画布：`quickSegmentsToPieces` 按保留段映射为 `MontagePiece`（源路径、起始、时长、音轨、`startOffset`、显示宽高）；`quickResolution` 用显示宽高偶数化，未知回退 1080×1920。
- 命名：`quickFileName` 生成 `快剪视频_YYYYMMDD_HHMMSS.mp4`；`quickNameCandidate` 重名时在扩展名前插 `_2`、`_3`…（无扩展名直接追加）；最多尝试 1000 个，仍冲突报「同名文件太多，请换一个保存位置再试。」。

## 服务与执行（`features/quick/service.ts` / `open.ts` / `run.ts` / `reveal.ts`）

- `QuickService`：维护当前源视频（数据目录预览副本、探测信息）、打开中状态与文案、波形加载与峰值、切点与分块删除、保存位置、运行状态、任务列表、结果与提示；`state()` 克隆返回，`bootstrap()` 返回 `{ state }`；`emit(force)` 非强制节流 120ms，打开 / 读取 / 切点变更、阶段切换与终态强制 emit `qj:quick`。`open.ts` 拆出打开视频、路由预览路径转换（`previewRouteFile`）、文件选择与默认目录逻辑，避免 `service.ts` 超过 500 行。
- 打开与选择：`pick` 弹单个视频选择框（扩展名取分割视频集合），`collectPaths` 接收拖入路径，二者都只同步启动异步打开并立即返回，结果经 `qj:quick` 的 `loading / loadingText / notice` 回传；运行中拒绝打开与切点操作，打开中拒绝再次打开（「正在打开视频，请稍候。」）。
- 切点 / 分块操作：`addCut` / `removeCut` / `toggleBlock` / `clearCuts` 在运行中拒绝（「正在导出，请稍等。」），要求已有源视频（「先选择一个视频。」）。
- 保存位置：`pickExport` 弹目录选择框，校验为目录并登记 `PathAllowlist` 输出目录；`setExport({ path })` 只接受白名单内目录，`null` / 空串改回默认；非法报「请选择有效的文件夹！」「请重新选择保存位置。」。
- 运行（`run` → `runScheduled` → `executeQuickRun`）：校验来源白名单（「原视频需要重新选择。」）、源文件存在（「原视频找不到了，请重新选择。」）、保留段与导出校验、保存目录存在（「保存位置不存在了，请重新选择。」），建任务、`running = true`、清空旧结果，并取能力快照里的 ffmpeg 版本（`capabilities.ensure().catch(() => capabilities.current())`）。
  执行阶段：临时目录 `ctx.paths.temp/qingjian-quick-run-<jobId>`（建不了报「写不了临时文件，请检查磁盘空间。」）→ `chooseMixEncoder` 探测编码器 → `quickResolution` / `quickSegmentsToPieces`（导出读取原始源路径）→ `renderMontageOutput`（`mute: false`、`blurFill: true`、进度映射到 0..0.98，滤镜脚本兼容与原子写沿用混剪）→ 硬件编码回退时写日志 `快剪导出硬件编码失败，已改用 CPU（文件名）`；成功后任务 `done`、消息「已导出快剪视频。」、结果 `{ output, name, folder, folderName, durationSeconds, segmentCount, removedSeconds, cpuFallback }`。取消或失败会删除已生成文件并清理临时目录；取消任务 `canceled`、消息「已取消，生成的文件已清理。」；失败任务 `failed`，结论经 `conclusionText` 映射，日志写 `快剪任务失败：…`。默认失败文案「快剪导出没有成功，请稍后再试。」、片段过多文案「保留的片段太多，可以少切几刀再试。」（经 `renderMontageOutput` 的可选文案参数传入）。
- 取消与关停：`cancelJob` / `cancelAll` 中止对应 `AbortController`；`shutdown` 中止打开与波形、取消全部任务、对在途任务最多等 3 秒，并清理数据目录下的 `qingjian-quick` 会话根目录（`init` 启动时也会清理残留）。
- 显示（`revealQuickPath`）：只允许显示本次结果文件或保存目录；结果为空报「没有可以显示的结果。」，不匹配报「找不到要显示的文件。」，文件系统错误经 `fsConclusion` 映射，类型不符给出中文结论后调 `ctx.opener.revealItemInDir`。

## API 与事件

事件：`qj:quick` 载荷为 `QuickState`（`source`（文件名 / 时长 / 音轨 / 预览路径 / `startOffset`）/ `loading` / `loadingText` / `waveLoading` / `waveform` / `cuts` / `removed` / `exportDir` / `exportName` / `running` / `jobs` / `result` / `notice`）。`QUICK_EVENT = 'qj:quick'`。

| 方法 | 参数 | 返回 / 说明 |
|---|---|---|
| `quickBootstrap` | — | `{ state: QuickState }` |
| `quickPick` | — | 弹单视频选择框，校验并开始打开，返回是否选中了文件 |
| `quickCollectPaths` | `{ paths: string[] }` | 拖入 / 收集的路径，校验并开始打开（只取第一个有效视频） |
| `quickAddCut` | `{ time: number }` | 在指定时间加切点 |
| `quickRemoveCut` | `{ index: number }` | 移除指定切点并合并两侧分块 |
| `quickToggleBlock` | `{ index: number }` | 切换指定分块的删除 / 保留 |
| `quickClearCuts` | — | 清空切点并恢复为单段保留 |
| `quickPickExport` | — | 弹目录选择框，校验并登记白名单，返回目录或 `null` |
| `quickSetExport` | `{ path: string \| null }` | 设置保存目录（须在白名单内且为目录）或 `null` 改回默认 |
| `quickRun` | — | 校验后启动导出，立即返回 |
| `quickCancelJob` | `id` | 取消指定等待 / 进行中任务 |
| `quickCancelAll` | — | 取消全部任务 |
| `quickClearFinished` | — | 清空已完成 / 失败 / 已取消的任务记录 |
| `quickRevealPath` | `path` | 只显示本次结果文件或保存目录 |

未新增命令、关键词、模型、窗口权限或 CSP；预览走声明式路由 `/quick/preview`（无需额外授权，不进 `plugin.json`），版本保持 `1.4.1`。

## 窗口结构

- `src/stores/quick.ts`：订阅 `qj:quick`、`quickBootstrap` 懒加载（`ensureReady` 在页面挂载与 `pick` 时调用），对状态做防御性归一化；维护 `source` / `loading` / `loadingText` / `waveLoading` / `waveform` / `cuts` / `removed` / `exportDir` / `exportName` / `running` / `jobs` / `result` / `notice` 与 `busy` / `blocks` / `keptSegments` / `keptCount` / `keptSeconds` / `removedCount` / `activeJob` / `headerProgress` / `headerBusy`；提供 `pick` / `collectPaths` / `addCut` / `removeCut` / `toggleBlock` / `clearCuts` / `pickExport` / `resetExport` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal` / `unlistenAll`。
- `src/pages/quick/`：`QuickPage.vue`（拖放、源信息卡、保存位置卡、进度、操作区、结果弹窗与拖放遮罩）、`components/QuickStage.vue`（经 `routeUrl('/quick/preview')` 播放 `<video>` 预览、播放控制、`startOffset` 时间映射与 rAF 播放头同步、切一刀 / 清空切点）、`components/QuickTimeline.vue`（刻度、波形与拖拽定位、切点标记、播放头、分块切换、缩放与底部横向滚动条）、`composables/useTimelineView.ts`（缩放锚点、横向滚动、刻度尺拖动、滚动条拖动、播放头跟随与 ResizeObserver）、`components/QuickProgress.vue`、`components/QuickResultDialog.vue`、`lib.ts`（`safeMessage` / `formatDuration` / `formatClock`）、`quick.css`（只用 `--fj-*` 变量，深色可用）。
- 首页接入：`pages/home/lib/modules.ts`（`HomeModuleId` 加 `quick`、`HOME_MODULES.quick`、「剪」组六项 `[split, quick, merge, mix, filter, camera]`）、`components/common/ModuleIntro.vue`（`quick` 文案）、`pages/home/lib/tasks.ts`（`quickTasks` 按 jobs 展开，标题取当前源文件名或「快剪」）、`pages/home/composables/useTaskFeed.ts`（订阅 `qj:quick` 调 `quickBootstrap`）。
- 其他改动：`src/components/common/AppIcon.vue` 增加 `pause` 图标映射；`src-dashou/index.ts` 注册 `routes['/quick/preview']` 转 `QuickModule.previewRoute()`；`center.ts` 装配 `quick` 与 `features/quick/ipc.ts` 的 `quickCenter`（14 个方法）；`types.ts` 增加 `BootstrapState.quick`、`EVENTS.QUICK` 与 14 个 `Api.quick*` 签名。

## 测试与未验证项

- `src-dashou/features/quick/rules.test.ts`（10 项）：切点校验（边界 / 距离 / 已有切点 / 过短视频 / 毫秒归一化）、插入切点继承删除、移除切点两侧合并规则、切换分块与越界、分块与保留段过滤、导出校验（无保留段 / 60 段上限）、默认文件名与 `_2` 避让（含无扩展名）、片段映射与偶数化分辨率及未知回退、波形解码参数（偏移 / 时长 / 单声道 4000Hz）、PCM 峰值分桶归一化与静音。
- 快剪真机 ffmpeg 出片（含硬件编码回退、无音轨视频、不同分辨率 / 旋转素材、`-/filter_complex` 回退）、跨卷 / 不支持硬链时的复制回退、取消后成品与临时目录清理、声明式路由 `/quick/preview` 在开发版与安装版真实宿主的预览播放与 Range 拖动、会话目录清理、拖入路径与多选取首个提示、时间线拖拽定位 / 双击切点 / 分块切换手感、触控板捏合与 Ctrl 滚轮缩放锚点、横向滚动条 / 刻度尺拖动 / Shift 滚轮 / 触控板横向滑动、播放头自动跟随、缩放时刻度与切点 / 分块对齐、波形与 `startOffset` 时间线对齐、保存位置与打开文件夹权限均待真机验证。
