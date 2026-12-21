# 轻剪 · 合并

把多个视频按用户排好的顺序首尾相接拼成一个视频。手选素材、手动排序、整条拼接，不拆条也不建结果文件夹；复用混剪的
`renderMontageOutput` 渲染管线（滤镜脚本兼容、原子写、硬件编码失败自动回退 CPU）。

## 入口与交互

- 首页「剪」组「合并」tile（`/merge`），说明文案「多个视频按顺序拼成一个」，图标 `layers`；首页任务列表通过
  `qj:merge` 汇总合并任务，点击进入 `/merge`。
- 页面顶部 `WindowHeader`（标题「合并」、返回、进度条、设置入口）与 `ModuleIntro`（「把多个视频按顺序首尾相接拼成一个。」）。
- 空态为虚线拖放区（`pages/merge/components/ClipList.vue`）：「把视频拖进来」+「选择视频」；整页支持拖入文件或文件夹，
  拖入时显示遮罩「松开就添加视频」。`dropFilePaths` 取得真实路径后调 `mergeCollectPaths`，core 校验并逐个探测。
- 有待合并视频时显示列表卡：标题、数量与总时长、添加视频 / 清空、添加进度（`正在读取视频信息 done/total`）或添加结论、
  排序提示、逐行序号 / 文件名 / 时长 / 移除按钮。拖拽排序用 `sortablejs`（`handle: '.mg-clip-handle'`，仅按住左侧
  `more` 图标拖动），`onEnd` 先还原 Sortable 挪动的 DOM，再把路径新顺序交给 store 乐观更新并调 `mergeReorder`，
  失败回滚并弹轻提示。
- 保存位置卡：默认桌面（桌面不存在时用户主目录），占位提示「不选就存到桌面，重名时会自动换个名字」；可选文件夹或改回默认。
- 合并进度横幅（`MergeProgress.vue`）：运行中显示阶段文案与进度条；结束后若无结果则按最近一条任务显示「已停止合并」或
  「合并没有成功」及结论。
- 底部操作区：等待中显示「开始合并」（至少 2 个且未在读取 / 运行）；运行中显示「停止合并」；有结果且未运行时显示「查看结果」。
- 非取消结果从无到有自动弹出一次结果弹窗（`MergeResultDialog.vue`）：保存位置、输出文件、总时长、处理结果，可打开文件夹；
  关闭后仍可点「查看结果」。

## 规则（`features/merge/rules.ts`）

- 数量上限：`MERGE_MIN_CLIPS = 2`、`MERGE_MAX_CLIPS` 复用混剪单条上限（60）。`mergeStartError(count)` 返回
  「至少选择两个视频才能合并。」「一次最多合并 60 个视频。」或 `null`。
- 输出命名：`合并视频_YYYYMMDD_HHMMSS.mp4`（`mergeFileName`，日期时间补零）；重名避让 `mergeNameCandidate(base, index)`：
  `index <= 0` 保持原名，否则在扩展名前插 `_2`、`_3`…（无扩展名直接追加）；最多尝试 1000 个，仍冲突则报
  「同名文件太多，请换一个保存位置再试。」。
- 片段：`mergeClipsToPieces(clips)` 按用户顺序逐条映射为 `MontagePiece`（`start: 0`、`duration: 探测时长`，保留 `hasAudio` /
  `startOffset` / 显示宽高）。
- 画布：`mergeResolution(clips)` 用补零序号当 `relativePath` 复用混剪 `montageResolution`——取总时长最长的显示尺寸并偶数化，
  并列取用户顺序靠前者，全未知回退 1080×1920。

## 服务与执行（`features/merge/service.ts` / `run.ts` / `reveal.ts`）

- `MergeService`：维护待合并列表、添加进度与结论、保存位置、任务列表、结果与运行 / 添加互斥；状态克隆返回，
  `bootstrap()` 返回 `{ state }`；`emit(force)` 非强制节流 120ms，阶段切换、终态与列表变更强制 emit `qj:merge`。
- 添加（`pick` / `collectPaths` → `addPaths`）：只接受存在的文件且扩展名属于分割视频集合（`isSplitVideo`），不支持的计入
  跳过；按 `pathKey` 去重；超出剩余名额的部分截断并提示「一次最多合并 60 个视频，多出来的已跳过。」；逐个经
  `probeSplitMedia` 读取时长，无画面或读不出的计入 `unreadable` 并跳过；有效项写入列表并登记 `PathAllowlist` 来源；
  添加阶段用 `addController` 与 `addToken` 支持中止（`clear` / 重新添加时静默取消旧批次）。结论文案：
  「有 N 个视频读不出来，已跳过。」「有 N 个文件不支持或读不出来，已跳过。」「有 N 个视频已经在列表里了。」
  「这些视频已经在列表里了。」。
- 列表操作：`reorder` 要求传入路径集合与当前列表同长度同集合（不匹配抛「顺序没有同步好，请重试。」）；`remove` 找不到抛
  「找不到要移除的视频。」；`clear` 清空列表、提示与结果；运行中或读取中拒绝列表操作（「正在合并，请稍等。」
  「正在读取视频信息，请稍候。」）。
- 保存位置：`pickExport` 校验目录并登记 `PathAllowlist` 输出目录；`setExport({ path: null })` 改回默认；非法路径报
  「请选择有效的文件夹！」「请重新选择保存位置。」。
- 运行（`run` → `runScheduled` → `executeMergeRun`）：先校验数量、来源白名单（「有视频需要重新添加，请重新选择。」）、
  文件存在（`找不到「名」了，请移除后重新添加。`）、保存目录存在（「保存位置不存在了，请重新选择。」），随后建任务、
  `running = true`、清空旧结果并取能力快照里的 ffmpeg 版本（`capabilities.ensure().catch(() => capabilities.current())`）。
  执行阶段：临时目录 `ctx.paths.temp/qingjian-merge-run-<jobId>`（建不了报「写不了临时文件，请检查磁盘空间。」）→
  `chooseMixEncoder` 探测编码器 → `mergeResolution` / `mergeClipsToPieces` → `renderMontageOutput`（`mute: false`、
  `blurFill: true`、进度映射到 0..0.98，滤镜脚本兼容与原子写沿用混剪）→ 硬件编码回退时写日志
  `合并硬件编码失败，已改用 CPU（文件名）`；成功后任务 `done`、消息「已把 N 个视频合并成一个视频。」、返回结果
  `{ output, name, folder, folderName, durationSeconds, clipCount, cpuFallback }`。取消或失败会删除已生成文件并清理临时目录；
  取消任务 `canceled`、消息「已取消，生成的文件已清理。」；失败任务 `failed`，结论经 `conclusionText` 映射，日志写
  `合并任务失败：…`。失败默认文案「合并没有成功，请稍后再试。」、片段过多文案「一次合并的视频太多，可以分几次试试。」
  （经 `renderMontageOutput` 的可选文案参数传入，不影响混剪默认文案）。
- 取消与关停：`cancelJob` / `cancelAll` 中止对应 `AbortController`；`shutdown` 取消全部并对在途任务最多等 3 秒。
- 显示（`revealMergePath`）：只允许显示本次结果文件或保存目录；结果为空报「没有可以显示的结果。」，不匹配报
  「找不到要显示的文件。」，文件系统错误经 `fsConclusion` 映射，类型不符给出中文结论后调 `ctx.opener.revealItemInDir`。

## API 与事件

事件：`qj:merge` 载荷为 `MergeState`（`clips` / `totalSeconds` / `adding` / `addDone` / `addTotal` / `addNotice` /
`exportDir` / `exportName` / `running` / `jobs` / `result`）。`MERGE_EVENT = 'qj:merge'`。

| 方法 | 参数 | 返回 / 说明 |
|---|---|---|
| `mergeBootstrap` | — | `{ state: MergeState }` |
| `mergePick` | — | 弹多选视频框（扩展名取分割视频集合），校验并开始添加，返回是否选中了文件 |
| `mergeCollectPaths` | `{ paths: string[] }` | 拖入 / 收集的路径，校验后开始添加 |
| `mergeReorder` | `{ paths: string[] }` | 按新顺序重排；路径集合不一致时抛错 |
| `mergeRemove` | `{ path: string }` | 移除一项 |
| `mergeClear` | — | 清空列表、提示与结果（中止正在读取的添加） |
| `mergePickExport` | — | 弹目录选择框，校验并登记白名单，返回目录或 `null` |
| `mergeSetExport` | `{ path: string \| null }` | 设置保存目录（须在白名单内且为目录）或 `null` 改回默认 |
| `mergeRun` | — | 校验后启动合并，立即返回 |
| `mergeCancelJob` | `id` | 取消指定等待 / 进行中任务 |
| `mergeCancelAll` | — | 取消全部 |
| `mergeClearFinished` | — | 清空已完成 / 失败 / 已取消的任务记录 |
| `mergeRevealPath` | `path` | 只显示本次结果文件或保存目录 |

未新增权限、命令、关键词或模型，`plugin.json` 未改，版本保持。

## 窗口结构

- `src/stores/merge.ts`：订阅 `qj:merge`、`mergeBootstrap` 懒加载（`ensureReady` 在 `pick` 与页面挂载时调用），对状态做防御性
  归一化；维护 `clips` / `totalSeconds` / `adding` / `addDone` / `addTotal` / `addNotice` / `exportDir` / `exportName` /
  `running` / `jobs` / `result` 与 `busy` / `activeJob` / `headerProgress` / `headerBusy`；提供 `pick` / `collectPaths` /
  `reorder`（乐观更新 + 失败回滚）/ `remove` / `clear` / `pickExport` / `resetExport` / `run` / `cancelJob` / `cancelAll` /
  `clearFinished` / `reveal` / `unlistenAll`。
- `src/pages/merge/`：`MergePage.vue`（拖放、保存位置卡、进度、操作区、结果弹窗与拖放遮罩）、
  `components/ClipList.vue`（空态拖放区、列表、sortablejs 排序、添加进度与提示）、`components/MergeProgress.vue`、
  `components/MergeResultDialog.vue`、`lib.ts`（`safeMessage` / `formatDuration`）、`merge.css`（只用 `--fj-*` 变量，深色可用）。
- 首页接入：`pages/home/lib/modules.ts`（`HomeModuleId` 加 `merge`、`HOME_MODULES.merge`、「剪」组五项）、
  `components/common/ModuleIntro.vue`（`merge` 文案）、`pages/home/lib/tasks.ts`（`mergeTasks` 按 jobs 展开，
  标题「合并 N 个视频」/「视频合并」）、`pages/home/composables/useTaskFeed.ts`（订阅 `qj:merge` 调 `mergeBootstrap`）。
- 其他改动：`src-dashou/features/mix/render.ts` 的 `RenderMontageOptions` 新增可选 `failureMessage` / `tooComplexMessage`；
  `src-dashou/pick.ts` 新增 `pickMergeVideos` / `pickMergeExportDir`；`src-dashou/center.ts` 装配 `merge` 与 `mergeIpc`
  （经 `features/merge/ipc.ts` 转调 13 个方法，`center.ts` 保持 ≤ 500 行）；`types.ts` 增加 `BootstrapState.merge`、
  `EVENTS.MERGE` 与 13 个 `Api.merge*` 签名。

## 测试与未验证项

- `src-dashou/features/merge/rules.test.ts`（6 项）：数量上下限文案、默认文件名与补零、同名 `_2` 避让（含无扩展名）、
  片段按用户顺序映射与字段保留、画布取最长显示尺寸并偶数化、并列取靠前与全未知回退。
- 合并真机 ffmpeg 出片（含硬件编码回退、无音轨视频、不同分辨率 / 旋转素材、`-/filter_complex` 回退）、取消后成品清理、
  保存位置与显示权限的真实宿主交互、拖拽排序在真机窗口的手感与滚动表现均待真机验证。
