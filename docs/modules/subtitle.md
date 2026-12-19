# 字幕

字幕页把本地视频或音频里的说话转成带时间的字幕（`.srt`）与纯文案（`.txt`），支持口播稿对稿、常用词纠正表与可选的 AI 智能校对。入口为首页「包装」分组里的「字幕」tile，路由 `/subtitle`。

## 入口与文件

- 窗口页面：
  - `src/pages/subtitle/SubtitlePage.vue`：拖放 / 选择音视频、识别组件引导、选项、保存位置、执行区与结果卡（`SubtitleOptions` / `ProofreadDialog` / `ResultCard`）。
  - `src/pages/subtitle/useSubtitlePage.ts` / `lib.ts` / `subtitle.css`：页面逻辑、结论文案与样式。
  - `src/stores/subtitle.ts`：订阅 `qj:subtitle`、bootstrap、输入防抖同步 core（口播稿 160ms、常用词 240ms、AI 开关排队）；口播稿写入串联排队，`pickScript` / `collect` 与清空口播稿前先刷出待发草稿，避免旧输入覆盖后端刚导入的稿子；`headerProgress` 归一化到 0..1 供顶部进度条使用。
- core：
  - `src-dashou/contracts/subtitle.ts`：共享类型、选项默认值与 JSON 归一化。
  - `src-dashou/features/asr/{word,numberFormat,wordTable,splitLines,transcript,subtitle,align,proofread,rules}.ts`：纯规则（数字规范化、常用词纠正、断句、转写、对稿、AI 校对解析与校验、SRT/TXT 与命名）。
  - `src-dashou/features/shared/asrClient.ts` / `asrArgs.ts`：从过滤页抽出的共享 ASR 客户端（解析转写 JSON、抽 16k 单声道 PCM、调 sidecar）与音频参数。
  - `src-dashou/features/subtitle/`：`prepare.ts`（探测与抽 PCM）、`run.ts`（识别 → 规则整理 → 可选 AI 校对 → 导出）、`service.ts`（状态、锁定、进度、取消、临时目录清理；异步读取后复查运行状态，运行快照固定保存位置与口播稿）、`settings.ts`（选项持久化）、`export.ts`（原子写出与取消清理）、`ai.ts`（宿主 AI 适配）、`script.ts`（口播稿文件严格 UTF-8 读取）、`output.ts`（保存位置，默认桌面判断同步完成）、`reveal.ts`（显示白名单）、`view.ts`（状态快照）、`ipc.ts`（`subtitle*` API 转调）。
- 共享契约：`src-dashou/contracts/media.ts` 定义音频扩展名集合与文件名判断，窗口字幕页文件图标与 core 密音 / 转换后台的 `AUDIO_EXTENSIONS` 同源（含 `.wma` / `.aiff` / `.caf` / `.oga` 等）。
- 首页入口与公共改动：`src/router/index.ts` 增加 `/subtitle`；`HomePage.vue` / `ModuleGrid.vue` 开放第 9 个模块「字幕」；`pick.ts` 增加字幕后缀选择与拖入收集；`types.ts` / `index.ts` / `center.ts` 注册 `subtitle*` API、`SubtitleBootstrap`、`qj:subtitle` 事件；`plugin.json` 的 `main-ui` 增加 `clipboard-manager:allow-write-text`。

## 行为与默认值

### 输入

- 识别源支持常见视频与音频（`isSubtitleSource`），每次一个；选择文件与拖入都校验格式，不支持的格式跳过并提示（`skipped`）；可选拖入或导入口播稿（`.txt` / `.md` / `.srt`），只按 UTF-8 解码，读不出（如 GBK）给结论「读不出这份文字稿，请换一份再试。」且原因写 core 日志，空稿给「这个文件里没有文字。」；口播稿可在文本域粘贴、改、移除。
- 拖入时先按扩展名分为音视频源与口播稿，其余（含文件夹）跳过并提示；一次只采用第一个源与第一份稿子，多余项计入 `skipped`。
- 没有链接 / 剪贴板下载、图集与 yt-dlp 入口；页面不放对应假按钮。

### 流程

1. 校验未在运行、文件存在且 `asr` 模型包就绪；未就绪时页面显示识别组件引导与下载按钮（约 310 MB），不开始识别。
2. 准备（`prepare.ts`）：探测输入是否可读、是否有声音；`asrAudioArgs` 用宿主 ffmpeg 取第一音轨（`-map 0:a:0`）抽 16k 单声道 s16le PCM，保留原时间轴，时长取 PCM 实际长度与探测时长的较大值；没有声音 / 读取失败 / 抽取失败给中文结论。
3. 识别（`runAsrSidecar`）：调随包 sidecar `asr` 子命令，输出 `transcript.json`；进度在 30–85% 段（开启 AI 时识别占 30–68.5%，智能校对 68.5–85%，写文件 85–100%）；core 状态与事件仍为 0–100，窗口顶部进度条按 0..1 归一化显示，页内进度条按 0–100 显示，识别中保持流光。
4. 规则整理（`transcriptFromAsr`）：拼词与标点回挂、中文数字保守规范化、常用词纠正表替换、可选口播稿对齐（`alignScript`：同音 / 平翘舌 / 前后鼻音以稿为准，英文数字写法按稿改，读音不同保留识别，coverage < 0.5 不使用并记录 `scriptMismatch`）、按目标 10 / 上限 14 / 最小 4 的显示宽度断句。
5. 可选 AI 校对（`ctx.ai.chat`）：开启后把字幕文字、口播稿与常用词交给宿主配置的模型，只发送文字不发送声音与画面；提示文案说明会发给用户配置的模型。模型未配置、调用失败均不阻断导出，给结论「智能校对没做成，字幕已按识别结果导出。」并写入 `aiError`；答非所问时单批重问一次仍失败则跳过该批、其余照常，同样不阻断导出；改动写入 `aiFixes`。改动经确定性校验（句子存在、原文包含、不删字、不改数字、不改字数、不改写）后应用；取消会中止后续批次，但宿主 `chat` 调用本身没有 `AbortSignal`，只能检查调用前后是否已取消。宿主未提供真实模型名，校对记录标题只写「AI 校对」，不虚构模型名（`aiModel: null`）。
6. 生成字幕行（保持到下一句，停顿超过 1 秒则只多留 0.3 秒；末句 +0.3 秒）并导出。

### 导出

- 每次在保存位置下新建独占目录 `非丨已提取_YYYYMMDD_HHMMSS/`（重名自动加 `_2`…）。
- 写入 `<标题>.srt`、`<标题>.txt`，有任一改动时另写 `<标题>-校对记录.txt`（按常用词纠正表、口播稿、AI 校对分段列出时间与改动）。
- 标题 `subtitleTitleFileName`：去控制字符、`\/:*?"<>|#` 替换为 `_`、最多 100 字、去掉末尾 `.` 与空格、Windows 保留名后加 `_`、空标题回到 `video`。
- SRT 时间戳 `HH:MM:SS,mmm`；TXT 每句一行。
- 保存位置默认桌面（桌面不存在时用户目录），可自选文件夹（`PathAllowlist` 验证）或改回默认。
- 文件通过 `writeOutput` 原子落入（`非剪写入中_` 临时文件）；失败或取消清掉本次已写文件与新建空目录。
- 识别成功后页面自动把文案复制到剪贴板（一次结果一次），也可点「复制文案」；结果卡显示 SRT / TXT / 校对记录与文件夹，可在访达显示（`reveal.ts` 只允许本次结果内路径）。

### 选项持久化

- `subtitle.options`：`{ aiProofread: boolean, words: string }`，默认 `{ aiProofread: false, words: '' }`；写入排队避免旧值覆盖新值。
- 常用词表一行一条：`错写法=正确写法`，可用 `、,，|/` 分隔多种错法；只写一个词表示常说的词，不做替换，供 AI 校对参考（`parseWordTable`）。
- 识别成功且使用了口播稿后，仅当页面里的口播稿仍与开始时快照一致才清掉，避免清掉期间新导入的稿子。

### 失败与取消

- 运行中拒绝其他状态修改（`正在识别，请稍等。`），同一时间只跑一个识别任务；重复启动、选文件、改选项、改保存位置等都被拦截；窗口异步等待（选择 / 读取 / 读取保存位置）后也会复查运行状态，被拒绝的调用不改变状态或结果。运行开始时快照输入、口播稿、选项、模型路径与保存位置，准备期间再改保存位置不会改变本次导出目标。
- 取消（`subtitleCancel`）后中止 ffmpeg / sidecar、清理临时工作目录，结果清空、进度归零，页面提示「已停止」；退出时 `shutdown` 取消任务、最多等 3 秒、刷出设置并清理字幕临时目录。
- 模型未就绪：页面不启用「开始识别」，core 返回「识别组件还没准备好，请先下载。」；模型下载沿用 `ModelManager` 与 `app` store 的 `asr` 包状态。

## API 与事件

- 事件 `qj:subtitle`：`SubtitleState`（文件、口播稿、选项、保存位置名、运行状态、进度（0–100）、提示与结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `SubtitleBootstrap`：`{ state: SubtitleState }`。
- 14 个 `subtitle*` API：`subtitleBootstrap`、`subtitlePick`、`subtitleCollectPaths`、`subtitleClearFile`、`subtitlePickScript`、`subtitleClearScript`、`subtitleSetScript`、`subtitleSetOptions`、`subtitlePickOutput`、`subtitleSetOutput`、`subtitleRun`、`subtitleCancel`、`subtitleClearResult`、`subtitleRevealPath`。
- 共享类型见 `src-dashou/contracts/subtitle.ts`（`SubtitleOptions`、`SubtitleFileView`、`SubtitleScriptView`、`SubtitleAiFixView`、`SubtitleResult`、`SubtitleState` 与各输入 / 返回类型）；窗口侧 `useApi` 不传 `_ctx`。
- `SubtitleService` 挂载在 `Center.subtitle`，`subtitle*` 方法经 `features/subtitle/ipc.ts` 挂到 `subtitleIpc`，保持 `center.ts` ≤ 500 行。

## 与飞剪的差异

- 不做链接 / 剪贴板链接下载、图集直接下图片与 yt-dlp 入口（无随包 yt-dlp，平台解析依赖网页脚本）；本页只做本地音视频识别。
- 飞剪的校对入口是「常用词 + AI 开关」设置弹窗，AI 校对自动应用后直接导出；轻剪把常用词与 AI 开关直接放在页面，结果卡提供「查看智能校对改动」只读弹窗（`ProofreadDialog`），逐条查看已写入字幕文件的前后对照与说明，弹窗文案为「这些改动已经写入字幕文件，可逐条查看」，只有「关闭」按钮，没有「接受 / 全收」等确认操作，也不会重新改写或回滚文件（与飞剪「识别完自动改、校对记录可查」的行为一致）。
- 口播稿支持直接粘贴、导入 `.txt` / `.md` / `.srt` 与拖入；导入时严格按 UTF-8 解码（`new TextDecoder('utf-8', { fatal: true })`，非 UTF-8 如 GBK 拒绝并给结论，原因留给 core 日志），再用 `cleanScript` 去掉 Markdown 记号、SRT 序号 / 时间行与画面说明。
- 模型包沿用已有的 `asr`（5 文件、首选合计 323,817,506 字节，界面约 310 MB）；设置页 / 过滤页仍叫「去口误组件」，字幕页按用途显示为「识别组件」。
- 取消会清掉本次已写文件与空目录（飞剪保留已完成项）；默认保存位置为桌面，可自选。
- 拖入多个文件时只采用第一个音视频源与第一份口播稿，其余提示已跳过；窗口文件图标用共享 `contracts/media.ts` 的音频扩展名集合，与后台 `AUDIO_EXTENSIONS` 同一集合。

## 测试与未验证项

- 单测（`node --test`，共 27 项）：
  - `src-dashou/features/asr/rules.test.ts`（10 项）：SRT 时间戳与 TXT、导出目录与标题清理、来源 / 口播稿格式、显示宽度、数字规范化、常用词表与整词替换、断句（长停顿、默认目标 10 / 上限 14 / 最小 4、禁用行首 / 行尾字）、转写与字幕行。
  - `src-dashou/features/asr/align.test.ts`（5 项）：口播稿清理、同音错字按稿改且时间不动、读音不同 / coverage 不足不改、英文写法相近按稿改、重排时间与标点沿用。
  - `src-dashou/features/asr/proofread.test.ts`（7 项）：校对消息、解析容错与坏格式、确定性校验拦截、应用与拒绝、批量答错重问与跳过、超过 150 行分批与取消、校对记录（含模型名为空时标题只写「AI 校对」）。
  - `src-dashou/features/subtitle/export.test.ts`（2 项）：独占目录写出 SRT / TXT / 校对记录；取消时清理本次文件与空目录。
  - `src-dashou/features/subtitle/files.test.ts`（3 项）：口播稿严格 UTF-8 解码与非 UTF-8 / 空稿结论；拖入分类与不支持格式跳过；窗口与后台音频扩展名同一集合。
- 尚未验证：
  - 真实 ASR 模型下载与 sidecar 识别推理（模型文件未实际下载，识别准确率 / 耗时 / >30 分钟长音频分块待真机验证，详见 [asr.md](asr.md)）。
  - 宿主 `ctx.ai.chat` 在未配置模型、断网、超时、返回非 JSON 时的真实表现；当前只有适配层与规则单测，真实调用与取消（无法中止进行中的请求）以真机为准。
  - 宿主剪贴板写入权限 `clipboard-manager:allow-write-text` 的真实放行、自动复制成功 / 失败提示与访达显示在真机上的效果；mock 仅验证流程。
  - 真实 ffmpeg 对无音轨、损坏文件、多音轨选择第一音轨的探测 / 抽取结论未做真机验证。
  - 浏览器 mock 仅覆盖页面状态、进度、复制反馈，不含真实 ffmpeg / sidecar / AI。
