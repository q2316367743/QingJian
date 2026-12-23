# 轻剪 · 核心与外壳

## 工程结构

```text
QingJian/
├── src/                             窗口代码（沙箱页面，无 Node）
│   ├── components/common/           AppIcon（TDesign 图标本地映射）、ModelBar（按 pack 展示模型包）
│   ├── components/shell/            WindowHeader（首页无标题时显示品牌 / 有标题显示标题 / 返回 / 中央进度 / 右上置顶按钮与右侧插槽）
│   ├── lib/                         backend（useApi 单例）、theme、format、hostFfmpeg、ffmpegBridge、dropPaths（拖入文件经 getPathForFile 取真实路径）
│   ├── pages/
│   │   ├── home/                    HomePage + ModuleGrid / TaskList，lib/{modules,tasks}.ts、composables/useTaskFeed.ts
│   │   ├── sound/                   SoundPage + VideoPicker / SoundMenu / ModePicker / JobList
│   │   ├── convert/                 ConvertPage + FileBar / KindTabs / 各面板 / OutputPlace / ResultList / ResultItem 与 lib/{pdfRun,pdfBytes,pdfRender,pdfEdit}
│   │   ├── organize/                OrganizePage + SourcePicker / ScanStatus / VadNotice / BatchList / PlanCard / PlanFiles / PairList / ResultList
│   │   ├── filter/                  FilterPage + FileBar / ModeCards / RetakePanel / PatchPanel / PatchDialog / RunDialog / ResultList
│   │   ├── split/                   SplitPage + ImportDialog / DurationForm / ShotForm / SegmentList / SplitResultDialog，lib.ts、split.css
│   │   ├── mix/                     MixPage + SourcePanel / ParamsDialog / MixProgress / MixResultDialog，lib.ts、mix.css
│   │   ├── merge/                   MergePage + ClipList / MergeProgress / MergeResultDialog，lib.ts、merge.css
│   │   ├── quick/                   QuickPage + QuickStage / QuickTimeline / QuickProgress / QuickResultDialog，composables/useTimelineView.ts、lib.ts、quick.css
│   │   ├── camera/                  CameraPage + LaneList / SyncSheet / ResultOverlay，useCameraPage.ts、lib.ts、camera.css
│   │   ├── watermark/               WatermarkPage + PreviewStage / StylePanel（Look/Adjust/Place/Pace）/ PresetsDialog / ResultDialog / FileList，useWatermarkPage.ts、useWatermarkPreview.ts、lib.ts、lib/textWatermarkPng.ts、watermark.css
│   │   ├── subtitle/                SubtitlePage + SubtitleOptions / ProofreadDialog / ResultCard，useSubtitlePage.ts、lib.ts、subtitle.css
│   │   ├── frame/                   FramePage + ModelPicker / ModeSwitch / CollageDialog / ResultList，useFramePage.ts、lib.ts、lib/{phoneSpec,framePainter}.ts、frame.css
│   │   ├── motion/                  MotionPage + ViewerStage / StyleBar / FocusOverlay / MotionResult，useMotionPage.ts、lib.ts、motion.css
│   │   ├── review/                  ReviewPage + ReviewListView / ReviewDetail / ReviewWordsCard / ReviewResultCard / ReviewModelCard / FixDialog / WordSettingsDialog，useReviewPage.ts、lib.ts、review.css
│   │   └── settings/                SettingsPage（外观 / 模型与组件 / 关于，右侧首页按钮）
│   ├── router/                      hash 路由：/、/sound、/convert、/organize、/filter、/split、/mix、/merge、/quick、/camera、/watermark、/subtitle、/frame、/motion、/review、/settings
│   ├── stores/                      app（bootstrap / 模型包 / 任务 / 事件 / 转换）、work（已选文件 / 动作 / 模式）、convert（转换页选择状态）、organize（整理页状态）、filter（过滤页状态）、split（分割页状态）、mix（混剪页状态）、merge（合并页状态）、quick（快剪页状态）、camera（机位页状态）、watermark（水印页状态）、subtitle（字幕页状态）、frame（加壳页状态）、motion（运镜页状态）、review（审片页状态）
│   └── styles/                      tokens.css（设计变量）、glass.css（卡片/拖放区）、main.css（全局与按钮）
├── src-dashou/                      插件根（开发者工具选中的就是这一层）
│   ├── plugin.json                  唯一清单
│   ├── index.ts                     core 入口（definePluginApi）
│   ├── center.ts                    Center：装配 model / bridge / queue 与 API 校验
│   ├── islandProgress.ts            灵动岛进度桥接：聚合各模块任务事件、发布 / 更新 / 结果卡 / 清理
│   ├── islandTasks.ts               队列类模块状态 → 灵动岛任务快照（密音 / 转换 / 整理 / 过滤 / 分割 / 混剪 / 合并 / 快剪）
│   ├── islandSingleTasks.ts         单任务类模块状态 → 灵动岛任务快照（机位 / 水印 / 字幕 / 加壳 / 运镜 / 审片）
│   ├── islandTaskShared.ts          灵动岛任务快照类型与百分比 / 标题 / 失败任务公共函数
│   ├── jobs.ts                      JobQueue：顺序队列、批次、输出文件夹、取消与清理
│   ├── contracts/convert.ts         转换共享类型、选项表、扩展名归类与 PDF 尺寸纯函数
│   ├── contracts/organize.ts        整理共享类型、分类表、状态 / 方案视图 / 结果契约
│   ├── contracts/filter.ts          过滤共享类型、模式表、状态 / 结果契约与 `qj:filter`
│   ├── contracts/split.ts           分割共享类型、模式 / 灵敏度表、时长校验与状态 / 结果契约
│   ├── contracts/mix.ts             混剪共享类型、默认参数与选项表、时长校验与状态 / 结果契约
│   ├── contracts/merge.ts           合并共享类型、数量上下限、状态 / 任务 / 结果契约与 `qj:merge`
│   ├── contracts/quick.ts           快剪共享类型、切点 / 片段上限、波形常量、状态 / 任务 / 结果契约与 `qj:quick`
│   ├── contracts/camera.ts          机位共享类型、状态 / 扫描 / 结果契约与 `qj:camera`
│   ├── contracts/watermark.ts       水印调用契约与共享类型重导（样式 / 预设 / 尺寸 / 命名等规则在 watermark-style.ts）
│   ├── contracts/subtitle.ts        字幕共享类型、选项默认值与 JSON 归一化、`qj:subtitle` 契约
│   ├── contracts/frame.ts           加壳共享类型、`FrameBootstrap` / `FrameState` 与 `qj:frame` 契约
│   ├── contracts/frame-phone*.ts    17 款机型 / 配色 / 布局表与 `PhoneModel`（`frame-phone.ts` 聚合，窗口 Canvas 与 core 共用）
│   ├── contracts/motion.ts          运镜共享类型、进度行解析、预览帧序号映射、`MotionBootstrap` / `MotionState` 与 `qj:motion` 契约
│   ├── contracts/review.ts          审片共享类型（阶段 / 条目 / 问题 / 敏感词命中 / 输入结果契约）、`ReviewBootstrap` / `ReviewState` 与 `qj:review` 契约
│   ├── contracts/media.ts           窗口与 core 共用的音频扩展名集合与文件名判断（字幕图标与密音 / 转换后台同源）
│   ├── model-defs.ts                模型包定义（含 asr 去口误 5 文件清单与镜像顺序）
│   ├── model.ts                     ModelManager：四个模型包（separate / denoise / vad / asr）的检查、下载与校验
│   ├── sidecar.ts                   SidecarRunner：具名包装随包程序
│   ├── ffmpeg.ts                    FfmpegBridge：向窗口派发 ffmpeg 并等待回传
│   ├── pick.ts                      视频 / 音频 / 可转换文件 / 整理源目录 / 过滤文件 / 分割输入与输出 / 混剪素材与导出目录 / 合并视频与导出目录 / 机位文件、文件夹与导出目录 / 字幕音视频源、口播稿与输出目录选择
│   ├── types.ts                     窗口与 core 共享契约（重导出 contracts/ 下的共享类型）
│   ├── features/sound/
│   │   ├── rules.ts                 密音纯规则（动作信息、扩展名、容器矩阵、命名、响度、降噪、分离）
│   │   ├── rules-extract.ts         提取音频与 8 种音频格式规则（无 I/O）
│   │   ├── probe.ts                 ffmpeg 探针日志解析
│   │   ├── service.ts               四个动作的任务流程、进度与错误文案
│   │   └── rules.test.ts            node --test 规则测试（15 项）
│   ├── features/convert/            转换规则与流程（详见 convert.md）
│   │   ├── rules-media.ts / rules-video.ts / rules-gif.ts / rules-audio.ts / rules-image.ts / rules-pdf.ts   纯规则
│   │   ├── capabilities.ts / probe.ts   ffmpeg 能力探测与媒体 / 图片探测
│   │   ├── safety.ts   路径白名单、文件名净化、输出边界与取消丢弃判定
│   │   ├── plan.ts / queue.ts / runtime.ts / service.ts / gif.ts / image.ts / pdfIO.ts   计划、队列、执行与 PDF 读写
│   │   └── rules.test.ts / rules-image.test.ts / rules-gif-pdf.test.ts / capabilities-probe.test.ts / safety.test.ts   规则测试（33 项）
│   ├── features/organize/           整理规则与流程（详见 organize.md）
│   │   ├── rules.ts / rules-plan.ts  纯规则（类型判定、批次、指纹、方案、命名、移动路径、AI 建议解析）
│   │   ├── scanner.ts / scan-run.ts  列目录、取帧 / PCM、元数据、VAD 占比、缓存与扫描编排
│   │   ├── view.ts / move.ts        方案编辑视图、移动执行（整理 / 待删 / 跨卷 / 失败记录）
│   │   ├── ai.ts / reveal.ts        宿主 AI 能力探测、整理结果目录显示
│   │   ├── service.ts               OrganizeService：状态、作业、扫描 / 方案 / 复核 / 移动、事件
│   │   └── rules.test.ts / rules-plan.test.ts / view.test.ts / scanner.test.ts / move.test.ts / job-wait.test.ts   规则测试（27 项）
│   ├── features/shared/             可复用帧流 / 帧分析 / 镜头检测（分割与混剪共用）与 ASR 客户端（过滤与字幕共用）
│   │   ├── frameStream.ts           ffmpeg 小图 rawvideo 分块（≤8MB / ≤60 秒）临时文件读取与清理
│   │   ├── frameAnalysis.ts         把分块帧流喂给 ShotDetector 产出切点
│   │   ├── shotDetector.ts          ShotDetector、检测小图尺寸与检测帧率（分割 shot.ts 重导出）
│   │   ├── asrClient.ts             AsrPaths、转写 JSON 解析、16k 单声道 PCM 抽取与调 sidecar `asr`
│   │   └── asrArgs.ts               asrAudioArgs（取第一音轨抽 16k 单声道 s16le PCM）
│   ├── features/split/              分割规则与流程（详见 split.md）
│   │   ├── rules.ts / shot.ts       时长与镜头规则、编码参数与 subclipArgs；shot.ts 重导出共享镜头检测
│   │   ├── media.ts / render.ts     探测解析与文件列表、编码器探测 / 片段编码 / CPU 回退
│   │   ├── run.ts / service.ts      批量执行与取消清理、SplitService 状态 / 事件 / API
│   │   ├── reveal.ts                结果目录 / 片段显示白名单
│   │   └── rules.test.ts / shot.test.ts / media.test.ts   规则测试（25 项）
│   ├── features/mix/               混剪规则与流程（详见 mix.md）
│   │   ├── rules.ts / rules-smart.ts  montage.dart / smart_montage.dart 规则、滤镜参数与片段上限拆条
│   │   ├── render.ts / reveal.ts    单条滤镜脚本兼容 / 编码器回退与显示白名单
│   │   ├── run.ts / service.ts      扫描、镜头与废片分析、规划、逐条编码与取消清理；MixService 状态 / 事件 / API
│   │   └── rules.test.ts / rules-smart.test.ts / rules-sar.test.ts  规则测试（30 项：14 + 15 + 1）
│   ├── features/merge/             合并规则与流程（详见 merge.md）
│   │   ├── rules.ts                 数量校验、输出命名与重名避让、按用户顺序生成拼接片段与画布复用
│   │   ├── run.ts / reveal.ts       单次合并（复用混剪渲染管线、CPU 回退、取消清理）与显示白名单
│   │   ├── service.ts / ipc.ts      MergeService 状态 / 添加 / 排序 / 任务 / 事件；`merge*` API 转调
│   │   └── rules.test.ts            规则测试（6 项）
│   ├── features/quick/             快剪规则与流程（详见 quick.md）
│   │   ├── rules.ts                 切点校验、插入 / 移除与分块删除规则、保留段、输出命名与重名避让、片段映射、波形参数与 PCM 峰值
│   │   ├── media.ts / open.ts       数据目录会话副本（硬链 / 复制回退）与路由路径、波形解码；打开视频与探测、选择器与默认目录
│   │   ├── run.ts / reveal.ts       单次快剪导出（复用混剪渲染管线、CPU 回退、取消清理）与显示白名单
│   │   ├── service.ts / ipc.ts / module.ts  QuickService 状态 / 切点 / 任务 / 事件、`quick*` API 转调与 QuickModule 装配
│   │   └── rules.test.ts            规则测试（10 项）
│   ├── features/camera/            机位规则与流程（详见 camera.md）
│   │   ├── math.ts / rules.ts       FFT、起伏曲线、相似度与 GCC-PHAT；细对、布局与投票
│   │   ├── naming.ts / filters.ts   设备分组 / 分行 / 输出命名 / 解码参数；滤镜图、拼屏与试听参数
│   │   ├── collect.ts / probe.ts / pcm.ts  文件收集、媒体探测、PCM 起伏曲线读取
│   │   ├── analyze.ts              读声音、两两比对与排时间线
│   │   ├── render.ts / run.ts / reveal.ts  行与拼屏渲染 / 滤镜脚本兼容 / 取消清理与显示白名单
│   │   ├── preview.ts / output.ts / scan.ts / service.ts  试听、导出目录、扫描视图与 CameraService
│   │   ├── ipc.ts                   `camera*` API 转调（`Center` 装配后挂在 `cameraIpc`，保持 center.ts ≤500 行）
│   │   └── math.test.ts / rules.test.ts  规则测试（20 项：7 + 13）
│   ├── features/watermark/         水印规则与流程（详见 watermark.md）
│   │   ├── rules.ts / render.ts     类型 / 命名 / 位置表达式 / 滤镜图与编码参数 / 预览与裁切；单文件渲染与编码回退
│   │   ├── run.ts / prepare.ts / execute.ts  批量渲染（并发 1、命名、取消清理）、开跑校验与执行收尾
│   │   ├── probe.ts / scan.ts / image.ts / overlay.ts / preview.ts / settings.ts / output.ts / reveal.ts / view.ts  探测扫描、图片 / 覆盖图、预览与设置持久化、导出与显示白名单、状态视图
│   │   ├── service.ts / ipc.ts      WatermarkService 状态 / 编排与 `watermark*` API 转调
│   │   └── rules.test.ts / render.test.ts  规则测试（22 项：12 + 10）
│   ├── features/asr/                识别结果纯规则（去口误与字幕共用）
│   │   ├── word.ts / numberFormat.ts / wordTable.ts  逐字与拼音相似、汉字数字规范化、常用词表与整词替换
│   │   ├── splitLines.ts / transcript.ts  断句、识别结果转逐字稿与字幕行
│   │   ├── subtitle.ts              SRT / TXT、导出目录名与标题清理、音视频 / 口播稿格式判定
│   │   ├── align.ts / proofread.ts  口播稿清理与对齐；AI 校对消息 / 解析 / 校验 / 应用 / 记录
│   │   ├── rules.ts                 规则重导出
│   │   └── rules.test.ts / align.test.ts / proofread.test.ts  规则测试（22 项：10 + 5 + 7）
│   ├── features/subtitle/           字幕流程（详见 subtitle.md）
│   │   ├── prepare.ts / run.ts      ffmpeg 探测与抽 PCM；识别 → 规则整理 → 可选 AI 校对 → 导出
│   │   ├── export.ts / output.ts / reveal.ts  独占目录原子写出与取消清理、保存位置、显示白名单
│   │   ├── ai.ts / script.ts / settings.ts / view.ts  宿主 AI 适配、口播稿读取、选项持久化、状态视图
│   │   ├── service.ts / ipc.ts      SubtitleService 状态 / 任务 / 取消 / 事件与 `subtitle*` API 转调
│   │   └── export.test.ts / files.test.ts  导出写入与取消清理、口播稿读取 / 拖入归类 / 音频扩展名一致测试（5 项：2 + 3）
│   ├── features/frame/              加壳规则与流程（详见 frame.md）
│   │   ├── rules.ts / rules-collage.ts  圆角蒙版与滤镜链、单图 / 单视频 / 拼贴参数、透明编码与 HDR、体积压缩比例、布局与命名
│   │   ├── probe.ts / prepare.ts    视频探测与流时长补测、壳图校验保存 / 运行前检查、透明编码与 HDR 试编缓存、圆角遮罩缓存
│   │   ├── collect.ts / output.ts / settings.ts / reveal.ts / run-util.ts  文件收集与选择源路径、保存位置与白名单、`protect.phone` 记忆、显示白名单、冲突编号与批量结果文件夹判定
│   │   ├── run.ts / run-images.ts   单次任务图片 / 视频流程、进度、失败跳过说明与取消清理
│   │   ├── service.ts / ipc.ts / module.ts  FrameService 状态 / 锁定 / 事件、`frame*` API 转调与 `FrameModule` 装配
│   │   └── rules.test.ts / probe.test.ts / collect.test.ts  规则测试（16 项）、探测与时长（2 项）、收集 / 重做缓存 / 结果标题（3 项）
│   ├── features/motion/             运镜规则与流程（详见 motion.md）
│   │   ├── rules.ts                 样式 / 幅度 / 曲线 / 外观表与默认值、点重点与重排、命名与冲突、时长 / 进度 / 错误结论、preview JSON 解析、小图帧序号
│   │   ├── sidecar.ts / prepare.ts  `MotionSidecar` 启动 `binaries/yunjing`（按 pid 收事件、进度行、取消 kill；Windows 运行前经宿主 `ctx.ffmpeg.paths()` 注入工具路径环境变量）；预览流水线（plan / preview / 6fps 小图抽取 / 按需取单帧 / 过期临时目录清理）
│   │   ├── output.ts / settings.ts / reveal.ts  保存位置白名单、选项持久化、结果白名单与访达显示
│   │   ├── service.ts / ipc.ts / module.ts  MotionService 状态 / 锁定 / 事件节流、`motion*` API 转调与 `MotionModule` 装配
│   │   └── rules.test.ts            规则测试（11 项）
│   ├── features/review/             审片规则与流程（详见 review.md）
│   │   ├── probe.ts                 `ffmpeg -i` 日志探测（时长、显示宽高旋转取偶、fps、码率、编码、color_transfer、Metadata 标签）
│   │   ├── rules-signals.ts / rules.ts / rules-words.ts / rules-fix.ts / rules-output.ts / hdr.ts   检查参数与日志解析、问题规则与阈值、敏感词与例外/忽略词、`ReviewFix` 与成品命名、HDR 转普通画面
│   │   ├── analyze.ts / listen.ts / listen-task.ts   探测与并发声音/开头/结尾测量、问题重算、复查；转写行与 ASR 听口播（noModel / 失败 / 取消处理）
│   │   ├── fix.ts / fix-task.ts / output.ts / reveal.ts / settings.ts   单次 FFmpeg 修正与滤镜脚本回退、逐条修正 + 自动复查 + 取消清理；保存位置白名单、结果显示白名单、敏感词设置持久化
│   │   ├── state.ts / service.ts / ipc.ts / module.ts   ReviewService 状态 / 锁定 / 进度 / 取消、`review*` API 转调与 `ReviewModule` 装配
│   │   └── rules.test.ts / rules-media.test.ts / rules-words.test.ts / rules-fix.test.ts / probe.test.ts / service.test.ts   规则、探测与服务层测试（27 项）
│   ├── lib/
│   │   ├── fsUtil.ts                原子写、复制、唯一文件夹、空目录清理、pathKey
│   │   ├── sidecarTool.ts           随包程序通用启动器（按 pid 收集事件、行协议解析）
│   │   └── util.ts                  CanceledError / canceledError / errorText
│   ├── binaries/                    qingjian-separate-* 与 yunjing-* 变体（gitignore）
│   └── ui/、dashou-dist/            生成物，不手改
├── sidecar/                         Rust 随包程序：src/main.rs（人声分离）、src/denoise.rs（降噪）、src/vad.rs（说话占比）、src/asr.rs（去口误与字幕识别）
├── sidecar-yunjing/                 macOS SwiftPM 随包程序 yunjing（swift-tools-version 5.9 工具链，本机 Swift 6 编译，AVAssetWriter 编码，详见 motion.md）
│   ├── Package.swift
│   └── Sources/yunjing/             Analyze / Choreo / Focus / Media / Motion / Plan / Stage / Render / main.swift
├── sidecar-yunjing-win/             Windows C++17 随包程序 yunjing（CMake + MSVC，Direct3D 11 + WIC 渲染，外部 ffmpeg/ffprobe，media_probe 日志兜底，详见 motion.md）
│   ├── CMakeLists.txt
│   └── src/                         main / analyze / focus / json / media / media_probe / motion / plan / process / render / resample / stage
└── docs/
```

## 页面与路由

| 路由 | 页面 | 说明 |
|------|------|------|
| `/` | `pages/home/HomePage.vue` | 模块网格、底部任务列表、设置入口；标题栏不显示总进度条；各模块的功能介绍统一下沉到二级页顶部 `ModuleIntro`；点击模块或任务进入对应二级页 |
| `/sound` | `pages/sound/SoundPage.vue` | 添加视频或音频、导出位置提示与已选列表，密音四项动作、人声分离模式选择与「自动合成视频」开关、对应模型条、任务队列、开始 / 取消 |
| `/convert` | `pages/convert/ConvertPage.vue` | 转换：视频改尺寸 / 转格式（含 H.264/H.265 编码与 GIF）、音频转格式、图片转格式 / 压缩 / ICO / 合成 PDF、PDF 转图 / 拆页 / 合并（详见 [convert.md](convert.md)） |
| `/organize` | `pages/organize/OrganizePage.vue` | 整理：选目录扫描、批次列表、方案编辑（文件夹 / 备注 / 分类 / 标题 / 相似配对）、智能复核、确认移动、结果与显示（详见 [organize.md](organize.md)） |
| `/filter` | `pages/filter/FilterPage.vue` | 过滤：三模式去停顿、去口误、已有 WAV 补录、预估执行、批量结果（详见 [filter.md](filter.md)） |
| `/split` | `pages/split/SplitPage.vue` | 分割：选择视频 / 文件夹（拖放或选择）、保存位置、按时长 / 按镜头分割、灵敏度与随机变速、结果区与完成弹窗（详见 [split.md](split.md)） |
| `/mix` | `pages/mix/MixPage.vue` | 混剪：选择素材目录与保存位置、单个成片时长、合成参数、穿插镜头 / 废片分析与首尾相接、进度与结果弹窗（详见 [mix.md](mix.md)） |
| `/merge` | `pages/merge/MergePage.vue` | 合并：拖入或选择多个视频、拖拽调整顺序、保存位置、首尾相接合并成一个视频、进度与结果弹窗（详见 [merge.md](merge.md)） |
| `/quick` | `pages/quick/QuickPage.vue` | 快剪：拖入或选择单个视频、预览播放、音轨波形与时间线、切点与分块删除 / 恢复、保存位置、导出保留段并弹出结果弹窗（详见 [quick.md](quick.md)） |
| `/camera` | `pages/camera/CameraPage.vue` | 机位：拖入 / 选择同一场的视频与录音、声音对齐进度、设备分行时间线与黄色拿不准片段、试听确认弹窗、保存位置、出对齐文件与结果弹窗（详见 [camera.md](camera.md)） |
| `/watermark` | `pages/watermark/WatermarkPage.vue` | 水印：选择 / 拖入视频与文件夹、文字或图片水印、实时预览与换一帧 / 看原大小、样式面板与预设、保存位置、逐文件出片与结果弹窗（详见 [watermark.md](watermark.md)） |
| `/subtitle` | `pages/subtitle/SubtitlePage.vue` | 字幕：拖入 / 选择音视频与口播稿、识别组件引导、常用词与智能校对、保存位置、识别进度、结果卡（复制文案 / 查看智能校对改动 / 显示）（详见 [subtitle.md](subtitle.md)） |
| `/frame` | `pages/frame/FramePage.vue` | 加壳：外框预览展台、单个 / 拼贴切换与压缩询问、拖放或选择图片 / 视频 / 文件夹、品牌与机型配色选择、保存位置、运行进度与结果清单（详见 [frame.md](frame.md)） |
| `/motion` | `pages/motion/MotionPage.vue` | 运镜：拖入或选择截图 / 录屏、6fps 取景器回放与点击重点、样式 / 幅度 / 节奏曲线 / 外观、保存位置、按快门出片与结果卡（详见 [motion.md](motion.md)） |
| `/review` | `pages/review/ReviewPage.vue` | 审片：拖入或选择视频 / 音频、检查声音与开头结尾画面 / 文件信息 / 口播敏感说法、勾选一键修正与自动复查、保存位置与结果展示（详见 [review.md](review.md)） |
| `/settings` | `pages/settings/SettingsPage.vue` | 外观三选、模型与组件（人声分离 / 降噪 / 整理识别组件 / 去口误组件）、关于与版本；右上角首页按钮返回首页，标题栏不显示返回按钮与品牌，只显示「设置」 |

页面私有组件放各自 `pages/<page>/components/`（RL-07）；`ModelBar` 被密音页与设置页共用，放
`src/components/common/`。`App.vue` 负责启动态（bootstrap 中 / 失败重试）；`main.ts` 在
`app.mount()` 前调用 `initTheme()` 并安装 ffmpeg 窗口桥（`installFfmpegBridge`，`pagehide` 时清理），
挂载后订阅事件（`store.subscribe`）并拉取状态（`store.bootstrap`），避免启动探测在窗口监听就绪前发出。

标题栏右上角在右侧插槽之前固定一个置顶按钮（所有页面共用 `WindowHeader`），点击切换
`getCurrentWindow().setAlwaysOnTop()`，选中后图标变实心并切为主色，再次点击取消置顶；置顶状态放在模块级，
路由切换重建标题栏时保留，并在挂载时用 `isAlwaysOnTop()` 对齐窗口真实状态；浏览器 mock（`hasInternals()`
为假）只切换按钮状态。首页标题栏不再显示顶部总进度条，各模块页仍保留。

首页底部 `TaskList` 通过 `useTaskFeed` 汇总所有模块的任务：密音与转换直接读 `app.jobs` /
`app.convertJobs`；其余十三个模块只监听各自 `qj:<module>` 事件并调对应 `*Bootstrap`，不实例化各模块
store（避免触发它们的初始化副作用）。`lib/tasks.ts` 把各模块状态统一为 `HomeTask`（等待 / 进行中 /
已完成 / 处理失败 / 已取消）：密音、转换、分割、快剪、混剪、合并、过滤、整理按各自作业列表展开，机位、水印、字幕、
加壳、运镜、审片按当前运行或最近一次结果生成单条任务；失败与取消只在有结论文案时显示，运行中带
进度条，进行中 / 等待排在最前、已结束在后，点击任务行进入对应模块页，没有任何任务时显示空提示。
`lib/modules.ts` 是十四个模块名称、说明、图标、路由的唯一来源，`ModuleGrid` 与首页任务跳转共用。

## 窗口与样式

主窗口 `main` 在 `src-dashou/plugin.json` 中为 `width: 520`、`height: 590`、`minWidth: 480`、
`minHeight: 520`，`titleBarStyle: "hiddenInset"`、`hiddenTitle: true`，背景 `#f0f0f0`（深色由页面
底色 `--fj-window` 接管）。`backgroundColor` 是清单里的静态值且只能填一个颜色，当前保留浅色
`#f0f0f0`（与浅色窗口底、`meta theme-color` 一致）；因此深色模式下宿主创建窗口到页面样式生效前
会短暂闪一下浅色底，这是当前宿主清单的限制，若后续支持动态背景再调整。`WindowHeader` 固定高
`--fj-header-h`（36px），内容行垂直居中于 y=18px，与系统绘制在 `hiddenInset` 标题栏里的交通灯中线
对齐；左右内边距为红绿灯留位（左 78px）；标题栏整体与中部进度条（仅模块页显示）均 `drag` 可拖拽，仅左右按钮区
`no-drag`；左侧标题区可收缩并省略。窗口标题栏高度与右侧圆形按钮统一采用小尺寸以适配 36px 高度，
520×590 与放大后的 940×640 下布局均自然。页面内容都在 `.page-scroll` 内纵向滚动，横向隐藏，最小
窗口下首页 / 密音可纵向滚动、设置页不溢出。

视觉参照 feijian：主色紫 `#6200EE`（深色实心紫 `#7C3AED`、强调文字 `#9D7BF5`），窗口底 `#F0F0F0` /
深色 `#16161A`，白色圆角卡片，浅灰按钮与细描边，模块页顶部进度条为紫色填充 + 白字（首页不显示）。样式分三层：

- `src/styles/tokens.css`：`--fj-*` 变量（主色及浅底、`--fj-accent` 强调文字/图标/描边与
  `--fj-accent-solid` 实心紫底、窗口/卡片/按钮/填充/描边、拖放区、文本层级、成功/警告/危险、
  圆角 `6/8/12/18px`、阴影、字号与动效，以及预览底色 `--fj-preview-bg`），并把 `--td-brand-color-*`、背景、文本、描边、圆角、
  状态色映射到 TDesign。深色值写在 `html[theme-mode='dark'][data-theme='dark']`（权重高于 TDesign
  的 `:root[theme-mode='dark']`，否则映射会被盖掉），业务样式只用变量，不写裸色值。说明文字
  `--fj-text-faint` 在浅色 / 深色各表面均按 ≥ 4.5:1 取色，实心紫底配白字也 ≥ 4.5:1。
- `src/styles/glass.css`：`.fj-card` / `.fj-card-flat` 卡片、`.fj-drop` 虚线拖放区（hover 淡紫）、
  `.drag-region` / `.no-drag` 窗口拖动区。
- `src/styles/main.css`：全局基础（字体、滚动条）、TDesign 按钮统一外观（圆形按钮不改圆角，白字
  只用于实心 primary）、`.page` / `.page-scroll`、`.app-header` 与空状态；全局减少动态效果兜底。

`ModuleGrid` 的分组（剪 / 包装 / 文件）与顺序对齐 feijian，「密音」对应 feijian 的「觅音」并保留
轻剪现有产品名与搜索关键词，密音说明为「提取音频、统一音量、降噪、分离」；开放「整理」「转换」「过滤」「密音」「分割」「快剪」「合并」「混剪」「机位」「水印」「字幕」「加壳」「运镜」与「审片」
十四个 tile（分别进入 `/organize`、`/convert`、`/filter`、`/sound`、`/split`、`/quick`、`/merge`、`/mix`、`/camera`、`/watermark`、`/subtitle`、`/frame`、`/motion`、`/review`），首页占位清零且不预选任何模块（`active`
可选且默认为空），点击任一模块直接进入其二级页。首页底部 `TaskList` 的任务行同样可点击进入对应模块。
模块页顶部进度条的流光只在处理中且进度在 0–100% 之间显示，到 100% 停止，`prefers-reduced-motion: reduce` 时关闭流光与过渡。`theme.ts` 同步把
`meta theme-color` 切到 `#f0f0f0` / `#16161a`。

## 共享契约（`src-dashou/types.ts`）

窗口通过 `useApi<Api>()` 调 core；`types.ts` 的 `Api` 与 `definePluginApi` 的 `api` 表同形（每个方法
首参是 `ctx`），`useApi` 会裁掉首参，所以窗口侧调用不传 `ctx`。窗口不能嵌套命名空间，每个能力都是
平铺方法。

### 类型

| 类型 | 定义 |
|---|---|
| `ThemeMode` | `'system' \| 'light' \| 'dark'` |
| `SoundAction` | `'extract' \| 'loudness' \| 'denoise' \| 'separate'` |
| `SeparateMode` | `'vocals' \| 'music' \| 'both'`（传给 sidecar 时 `music` 映射为 `accompaniment`） |
| `ModelPackId` | `'separate' \| 'denoise' \| 'vad' \| 'asr'` |
| `JobStatus` | `'pending' \| 'measuring' \| 'decoding' \| 'adjusting' \| 'denoising' \| 'separating' \| 'extracting' \| 'encoding' \| 'done' \| 'failed' \| 'canceled'` |
| `JobItem` | `{ id, path, name, action, mode, status, progress, message, outputs: string[] }` |
| `JobState` | `{ jobs: JobItem[], running: boolean, currentId: string \| null }` |
| `ModelState` | `{ ready, downloading, progress, received, total, error, notice }`（`notice` 为普通提示，不表示失败） |
| `ModelEventPayload` | `ModelState & { packId: ModelPackId }` |
| `PickedVideo` | `{ path, name, size }` |
| `PickedResult` | `{ files: PickedVideo[], skipped: number, canceled: boolean }` |
| `StartJobsInput` | `{ files: string[], action: SoundAction, mode: SeparateMode }` |
| `StartJobsResult` | `{ jobIds: string[], modelReady: boolean }` |
| `BootstrapState` | `{ version, platform, model: ModelState, models: Record<ModelPackId, ModelState>, jobs: JobState, filter: FilterBootstrap, split: SplitBootstrap, mix: MixBootstrap, merge: MergeBootstrap, quick: QuickBootstrap, camera: CameraBootstrap, watermark: WatermarkBootstrap, subtitle: SubtitleBootstrap, frame: FrameBootstrap, motion: MotionBootstrap, review: ReviewBootstrap }`（`model` 兼容旧字段，等于 `models.separate`；字幕契约见 `contracts/subtitle.ts`，合并契约见 `contracts/merge.ts`，快剪契约见 `contracts/quick.ts`，加壳契约见 `contracts/frame.ts`，运镜契约见 `contracts/motion.ts`，审片契约见 `contracts/review.ts`） |
| `FfmpegResult` | `{ code: number, logs: string }` |
| `FfmpegProgressInput` | `{ runId: string, percent: number }` |
| `FfmpegRunPayload` | `{ runId: string, args: string[], durationSeconds?: number, maxLogBytes?: number }` |
| `CompleteFfmpegInput` | `{ runId: string, code: number, logs: string }` |

`EVENTS = { MODEL: 'qj:model', JOB: 'qj:job', ORGANIZE: 'qj:organize', FILTER: 'qj:filter', SPLIT: 'qj:split', MIX: 'qj:mix', MERGE: 'qj:merge', QUICK: 'qj:quick', CAMERA: 'qj:camera', WATERMARK: 'qj:watermark', SUBTITLE: 'qj:subtitle', FRAME: 'qj:frame', MOTION: 'qj:motion', REVIEW: 'qj:review', FFMPEG_RUN: 'qj:ffmpeg-run', FFMPEG_CANCEL: 'qj:ffmpeg-cancel' }`。

### core API

| 方法 | 参数 | 返回 | 说明 |
|------|------|------|------|
| `bootstrap` | — | `BootstrapState` | 版本、平台、模型状态（`model` + `models`，含 `vad` / `asr`）、密音任务队列快照、`convert`（转换任务 + 能力快照）、`organize`（整理状态与上次目录）、`filter`（过滤初始状态）、`split`（分割初始状态）、`mix`（混剪初始状态）、`merge`（合并初始状态）、`quick`（快剪初始状态）、`camera`（机位初始状态）、`watermark`（水印状态与预设）、`subtitle`（字幕初始状态）、`frame`（加壳机型 / 模式 / 进度与结果）、`motion`（运镜状态与预览，含加载态）、`review`（审片阶段 / 进度 / 条目与修正复查结果） |
| `pickVideos` | `kind: 'files' \| 'folder'` | `PickedResult` | 弹系统选择框并过滤视频 / 音频；文件夹递归最多 3 层、500 个，跳过 `.` 开头项目；文件多选时非声音文件计入 `skipped` |
| `startJobs` | `StartJobsInput` | `StartJobsResult` | 校验 `action`（非法抛「请选择要做的事。」）与 `mode`（非法回退 `both`），过滤非字符串、非视频 / 音频扩展名或磁盘上不存在的路径；需要的模型包未就绪时返回 `modelReady:false` 且不入队 |
| `cancelJob` | `id` | `void` | 取消等待或当前任务 |
| `cancelAll` | — | `void` | 取消全部等待任务并中止当前任务 |
| `clearFinished` | — | `void` | 删除已完成 / 失败 / 已取消的条目（保留当前任务） |
| `revealPath` | `path` | `void` | 在系统文件管理器中显示；仅允许本队列已知输出路径或磁盘上存在的普通文件，非法入参抛「找不到要显示的文件。」 |
| `downloadModel` | `pack: ModelPackId` | `ModelState` | 开始下载对应模型包（幂等，立即返回当前状态；非法 pack 回退 `separate`；另一包下载中时返回 `error:''` 且 `notice:'先等当前模型下载完成。'`，不改包状态、不 emit） |
| `cancelDownloadModel` | `pack: ModelPackId` | `ModelState` | 取消对应模型包下载（非法 pack 回退 `separate`） |
| `reportFfmpegProgress` | `FfmpegProgressInput` | `void` | 窗口回传一次宿主 ffmpeg 运行进度（0..1） |
| `completeFfmpeg` | `CompleteFfmpegInput` | `void` | 窗口回传一次宿主 ffmpeg 运行结果（`code` 非数字按 `-1`，`logs` 非字符串按 `''`） |

转换专属的类型、选项表与 15 个 `convert*` 方法（`convertBootstrap`、`convertProbeCapabilities`、`convertPick`、
`convertPickOutput`、`convertStart`、`convertCancelJob`、`convertCancelAll`、`convertClearFinished`、
`convertRevealPath`、`convertReadSource`、`convertReadChunk`、`convertWritePage`、`convertWritePdf`、
`convertPrepareImage`、`convertFinishJob`）及事件 `qj:convert` / `qj:convert-capabilities` 见
[convert.md](convert.md)。

整理专属类型与 11 个 `organize*` 方法（`organizeBootstrap`、`organizePickSource`、`organizeScan`、
`organizePlan`、`organizeUpdatePlan`、`organizeReview`、`organizeExecute`、`organizeCancelJob`、
`organizeCancelAll`、`organizeClearFinished`、`organizeRevealPath`）、事件 `qj:organize` 见
[organize.md](organize.md)。

过滤专属类型与 13 个 `filter*` 方法（`filterBootstrap`、`filterPick`、`filterScan`、`filterListen`、
`filterPickPatch`、`filterSetPatch`、`filterRemovePatch`、`filterPreview`、`filterRun`、`filterCancelJob`、
`filterCancelAll`、`filterClearFinished`、`filterRevealPath`）、事件 `qj:filter` 见
[filter.md](filter.md)；去口误识别见 [asr.md](asr.md)。

分割专属类型与 10 个 `split*` 方法（`splitBootstrap`、`splitPickInput`、`splitSetInput`、`splitPickOutput`、
`splitSetOutput`、`splitRun`、`splitCancelJob`、`splitCancelAll`、`splitClearFinished`、`splitRevealPath`）、
事件 `qj:split` 见 [split.md](split.md)；未新增权限、命令或关键词，版本保持 `1.1.1`。

混剪专属类型与 10 个 `mix*` 方法（`mixBootstrap`、`mixPickSource`、`mixPickExport`、`mixSetExport`、`mixSetOptions`、`mixRun`、
`mixCancelJob`、`mixCancelAll`、`mixClearFinished`、`mixRevealPath`）、事件 `qj:mix` 见 [mix.md](mix.md)；
同样未新增权限、命令或关键词，版本保持 `1.1.1`。

合并专属类型与 13 个 `merge*` 方法（`mergeBootstrap`、`mergePick`、`mergeCollectPaths`、`mergeReorder`、`mergeRemove`、`mergeClear`、`mergePickExport`、`mergeSetExport`、`mergeRun`、`mergeCancelJob`、`mergeCancelAll`、`mergeClearFinished`、`mergeRevealPath`）、事件 `qj:merge` 见 [merge.md](merge.md)；未新增权限、命令或关键词，版本保持 `1.1.1`。

快剪专属类型与 14 个 `quick*` 方法（`quickBootstrap`、`quickPick`、`quickCollectPaths`、`quickAddCut`、`quickRemoveCut`、`quickToggleBlock`、`quickClearCuts`、`quickPickExport`、`quickSetExport`、`quickRun`、`quickCancelJob`、`quickCancelAll`、`quickClearFinished`、`quickRevealPath`）、事件 `qj:quick` 见 [quick.md](quick.md)；预览通过声明式路由 `/quick/preview` 回传 `ctx.paths.data/qingjian-quick/<uuid>/source<ext>`（`src-dashou/index.ts` 的 `routes` 转 `QuickModule.previewRoute()`，宿主按 Range 流式返回），未新增权限、CSP、命令或关键词，版本保持 `1.4.1`。

机位专属类型与 14 个 `camera*` 方法（`cameraBootstrap`、`cameraPick`、`cameraCollectPaths`、`cameraAnalyze`、`cameraChoose`、
`cameraDrop`、`cameraPreview`、`cameraPickOutput`、`cameraSetOutput`、`cameraRun`、`cameraCancel`、`cameraClearResult`、
`cameraRevealPath`、`cameraOpenCheck`）、事件 `qj:camera` 见 [camera.md](camera.md)；为试听与打开检查视频在 `core-base` 新增
`opener:allow-open-path`（未写 scope），未新增命令或关键词，版本保持 `1.1.1`。

水印专属类型与 20 个 `watermark*` 方法（`watermarkBootstrap`、`watermarkPick`、`watermarkCollectPaths`、
`watermarkClearFiles`、`watermarkSetMode`、`watermarkSetText`、`watermarkSetStyle`、`watermarkSavePreset`、
`watermarkApplyPreset`、`watermarkDeletePreset`、`watermarkPickImage`、`watermarkImage`、`watermarkPutOverlay`、
`watermarkPreview`、`watermarkPickOutput`、`watermarkSetOutput`、`watermarkRun`、`watermarkCancel`、
`watermarkClearResult`、`watermarkRevealPath`）、事件 `qj:watermark` 见 [watermark.md](watermark.md)；
未新增权限、命令或关键词，版本保持 `1.1.1`。

字幕专属类型与 14 个 `subtitle*` 方法（`subtitleBootstrap`、`subtitlePick`、`subtitleCollectPaths`、
`subtitleClearFile`、`subtitlePickScript`、`subtitleClearScript`、`subtitleSetScript`、`subtitleSetOptions`、
`subtitlePickOutput`、`subtitleSetOutput`、`subtitleRun`、`subtitleCancel`、`subtitleClearResult`、
`subtitleRevealPath`）、事件 `qj:subtitle` 见 [subtitle.md](subtitle.md)；为识别后自动复制文案在 `main-ui`
新增 `clipboard-manager:allow-write-text`，并补充描述与「字幕 / 口播稿」关键词（关键词上限 20 个，替换掉「GIF」「补录」）。

加壳专属类型与 12 个 `frame*` 方法（`frameBootstrap`、`framePick`、`frameCollectPaths`、`frameSetModel`、`frameSetMode`、`frameSaveFrame`、`framePickOutput`、`frameSetOutput`、`frameRun`、`frameCancel`、`frameClearResult`、`frameRevealPath`）、事件 `qj:frame` 见 [frame.md](frame.md)；未新增权限、命令或关键词，版本保持 `1.1.1`。

运镜专属类型与 14 个 `motion*` 方法（`motionBootstrap`、`motionPick`、`motionCollectPaths`、`motionClearFiles`、`motionSetOptions`、`motionToggleFocus`、`motionFrame`、`motionPickOutput`、`motionSetOutput`、`motionRun`、`motionCancel`、`motionClearResult`、`motionOpenPath`、`motionRevealPath`）、事件 `qj:motion` 见 [motion.md](motion.md)；`motionFrame` 按需返回单帧 JPEG base64，不整包传小图；未新增权限、命令或关键词，`plugin.json` 仅在 `bundle.externalBin` 增加 `binaries/yunjing`，版本保持 `1.1.1`。

审片专属类型与 13 个 `review*` 方法（`reviewBootstrap`、`reviewPick`、`reviewCollectPaths`、`reviewRun`、`reviewCancel`、`reviewClear`、`reviewToggle`、`reviewSetWords`、`reviewListenAgain`、`reviewPickOutput`、`reviewSetOutput`、`reviewFix`、`reviewReveal`）、事件 `qj:review` 见 [review.md](review.md)；`ReviewItemView` 不暴露真实路径；未新增权限、命令、关键词或模型，`plugin.json` 未改，版本保持 `1.1.1`。

### core 事件（core emit → 窗口 listen）

- `qj:model`：`ModelEventPayload`（`{ packId, ...ModelState }`，非强制 emit 节流 140ms；`notice` 为空）。
- `qj:job`：`JobState`（非强制 emit 节流 120ms；阶段切换与终态强制发）。
- `qj:organize`：`OrganizeState`（非强制 emit 节流 120ms；阶段切换与终态强制发）。
- `qj:filter`：`FilterState`（扫描 / 听口误 / 过滤进度与结果；非强制 emit 节流 120ms，终态强制发）。
- `qj:split`：`SplitState`（输入 / 导出位置 / 运行中任务 / 结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:mix`：`MixState`（素材目录与扫描 / 导出位置 / 参数 / 运行中任务 / 结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:merge`：`MergeState`（待合并视频列表与总时长 / 添加进度与提示 / 保存位置 / 运行中任务 / 结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:quick`：`QuickState`（当前源视频与预览路径 / 打开状态与文案 / 波形加载与峰值 / 切点与分块删除 / 保存位置 / 运行中任务 / 结果 / 提示；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:camera`：`CameraState`（分析阶段与进度、文件列表、扫描视图与拿不准片段、导出位置、运行进度与结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:watermark`：`WatermarkState`（文件列表、扫描进度与提示、文字 / 模式 / 样式 / 预设、图片信息与版本、导出位置、运行进度与结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:subtitle`：`SubtitleState`（文件、口播稿、选项、保存位置名、运行状态、进度、提示与结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:frame`：`FrameState`（机型、模式、保存位置名、待处理摘要、运行状态、进度 0..1、提示与结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:motion`：`MotionState`（可用性、样式 / 幅度 / 曲线 / 外观、保存位置名、文件列表、预览可用与预览序号、分析进度、运行状态、进度 0..1、提示与结果；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:review`：`ReviewState`（阶段 `idle/reviewing/reviewed/fixing/fixed`、后台运行标记、进度 0..1、提示、保存位置名、口播敏感词开关、忽略词列表、条目视图列表（检查阶段 / 听口播进度 / 问题与修后复查 / 勾选 / 修正状态与成品名）；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `qj:ffmpeg-run`：`FfmpegRunPayload`（`{ runId, args, durationSeconds?, maxLogBytes }`）→ 窗口启动宿主 ffmpeg。
- `qj:ffmpeg-cancel`：`{ runId }` → 窗口结束对应 ffmpeg。

窗口拿到进度调用 `reportFfmpegProgress`，结束后调用 `completeFfmpeg`，core 在 `FfmpegBridge` 里按
`runId` 收尾。

### 灵动岛进度（`islandProgress.ts` / `islandTasks.ts` / `islandSingleTasks.ts`）

- `Center` 构造里的 `emit` 出口先调用 `IslandProgress.observe(name, payload)`，再 `ctx.event.emit` 向窗口广播；
  只识别 14 个模块状态事件（`qj:model`、`qj:ffmpeg-run` / `qj:ffmpeg-cancel` 等不参与），窗口代码与各模块
  服务无需感知灵动岛。
- 事件映射：`islandTasks.ts` 处理密音 / 转换 / 整理 / 过滤 / 分割 / 混剪 / 合并 / 快剪的作业列表，其余
  机位 / 水印 / 字幕 / 加壳 / 运镜 / 审片转交 `islandSingleTasks.ts`；标题、说明与百分比规则对齐首页
  `lib/tasks.ts` / `lib/resultTasks.ts`。
- 聚合方式：每个事件频道独立记录任务已知状态与当前活动任务（`key` 为 `job.id`，单任务类用 `current`），
  仅把「上次活动 → 本次 `done` / `failed`」的终态收进结果缓冲，取消或活动任务消失静默丢弃。所有频道
  合并为单个宿主进度活动 `qingjian-task`：有活动任务时展示主任务（保留当前主任务，否则优先 running）
  并在多任务时追加 `另有 N 个任务`，进度取主任务百分比；全部结束且有结果时发成功 / 失败结果卡（单任务
  沿用标题与说明，多任务汇总完成 / 失败数量）；取消且没有结果时 `clear` 收起运行中活动。
- 同步：宿主已是 running 时用 `ctx.island.update`（宿主按约 4 次/秒节流合并），首次发布、转结果卡或活动
  不存在时回落到 `ctx.island.publish`（固定 id 覆盖旧活动）；结果卡为终态不主动清除，由宿主定时收起。
  内容相同不发；任何异常只写 `warn` 日志，不影响窗口事件。
- 权限：`core-base` 声明 `island:allow-publish`；宿主未开启灵动岛或未接管通知时由宿主忽略。

### 窗口 store（`src/stores/app.ts` / `work.ts`）

- `app`：`models`（`Record<ModelPackId, ModelState>`，初始 `total` 分别 66,762,795 / 10,596,848 / 643,854 / 323,817,506）、
  `model`（等于 `models.separate`）、`jobs`、`running`、`currentId`、`overallProgress`（全部任务按完成
  1、其它按 progress 的均值）、`activeCount`、`finishedCount`、`hasRunning`；`bootstrap` 读
  `state.models`（缺失时回退 `state.model` 与空状态）；`qj:model` 按 `packId` 更新对应包；
  `downloadModel` / `cancelDownloadModel` 默认 `pack = 'separate'`，并用返回值覆盖该包状态；`downloadModel` 返回 `ModelState`，`ModelBar` 读取 `next.notice` 用普通信息提示展示，写入 store 时清空 `notice`。
- `work`：`files`、`action`（默认 `'separate'`）、`mode`（默认 `'both'`）、`totalSize`、`count`；
  `addFiles` 按 path 去重并返回新增数量；`setAction` / `setMode` / `removeFile` / `clearFiles`。
- `convert`（`src/stores/convert.ts`）：`files`、`activeKind`、`outputDir`、`preErrors`、`manualBusy` 与各面板
  选项（`videoTask` / `videoRatio` / `videoFormat` / `audioFormat` / `imageTask` / `imageFormat` / `pdfTask`）；
  `app` store 另有 `convertJobs` / `convertRunning` / `convertCurrentId` / `convertCapabilities` 及
  `convert*` 桥接方法，详见 [convert.md](convert.md)。
- `filter`（`src/stores/filter.ts`）：`state`、`items`、`selectedPath`、`mode`（localStorage `filter.mode`，
  首次无保存默认 `steady` / 稳健）、`dropRetakes`（localStorage `filter.dropRetakes`，默认关，`'on'`/`'off'`）、`asrReady`；
  订阅 `qj:filter` 调 `filterBootstrap`，提供 `pick` / `scan` / `listen` / `pickPatch` / `setPatch` /
  `removePatch` / `preview` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal`，
  详见 [filter.md](filter.md)。
- `split`（`src/stores/split.ts`）：订阅 `qj:split` 调 `splitBootstrap`，维护 `input` / `exportDir` / `exportName` /
  `running` / `jobs` / `result`、`activeJob` / `headerProgress` / `headerBusy`；`sensitivity` 从
  localStorage `split.shotSensitivity` 读取（默认 `medium`）；提供 `pickInput` / `setInput` / `pickOutput` /
  `setOutput` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal` / `unlistenAll`，详见
  [split.md](split.md)。
- `mix`（`src/stores/mix.ts`）：订阅 `qj:mix` 调 `mixBootstrap`，维护 `state`（素材目录与扫描 / 导出位置 / 任务 / 结果）、
  `options`（localStorage `mix.options`，默认飞剪参数）、`targetText`、`activeJob` / `analyzing` / `headerProgress` / `headerBusy`；
  对状态做防御性归一化，但 `qj:mix` 不覆盖本地 `options`；bootstrap 后与 core 参数不一致时用 `mixSetOptions` 同步本地记忆，
  `updateOptions` 本地落盘后串行同步 core；`pickSource` 先 `ensureReady`（订阅 + bootstrap）再调用 API，扫描状态完全由 core
  事件驱动（不再在响应后无条件清空）；提供 `pickSource` / `pickExport` / `resetExport` / `run` / `cancelJob` / `cancelAll` /
  `clearFinished` / `reveal` / `unlistenAll`，详见 [mix.md](mix.md)。
- `merge`（`src/stores/merge.ts`）：订阅 `qj:merge` 调 `mergeBootstrap`，维护待合并列表与顺序、添加进度与提示、保存位置、任务、结果与 `activeJob` / `headerProgress` / `headerBusy`；
  对状态做防御性归一化；`pick` 先 `ensureReady`，`reorder` 乐观更新并失败回滚，提供 `collectPaths` / `remove` / `clear` / `pickExport` / `resetExport` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal` / `unlistenAll`，详见 [merge.md](merge.md)。
- `quick`（`src/stores/quick.ts`）：订阅 `qj:quick` 调 `quickBootstrap`，维护当前源视频、打开状态与文案、波形、切点与分块删除、保存位置、任务、结果与 `busy` / `blocks` / `keptSegments` / `keptCount` / `keptSeconds` / `removedCount` / `activeJob` / `headerProgress` / `headerBusy`；
  对状态做防御性归一化（切点排序去重、`removed` 长度随切点对齐）；提供 `ensureReady` / `pick` / `collectPaths` / `addCut` / `removeCut` / `toggleBlock` / `clearCuts` / `pickExport` / `resetExport` / `run` / `cancelJob` / `cancelAll` / `clearFinished` / `reveal` / `unlistenAll`，详见 [quick.md](quick.md)。
- `camera`（`src/stores/camera.ts`）：订阅 `qj:camera` 调 `cameraBootstrap`，维护分析状态、文件列表、扫描视图、导出位置、运行进度与结果；
  对状态做防御性归一化，提供 `pick` / `collect` / `analyze` / `choose` / `drop` / `preview` / `pickExport` / `resetExport` / `run` /
  `cancel` / `clearResult` / `reveal` / `openCheck` / `unlistenAll`，详见 [camera.md](camera.md)。
- `watermark`（`src/stores/watermark.ts`）：订阅 `qj:watermark` 调 `watermarkBootstrap`，维护 `state`（文件、扫描、文字 / 模式 / 样式 / 预设、图片版本、导出位置、进度与结果）、
  `preparing`（窗口生成叠加图阶段）与窗口侧 `imageData` 缓存；文字与样式改动防抖同步 core（`flushPending` 在开跑 / 卸载前刷出），
  提供 `pick` / `collect` / `clearFiles` / `setMode` / `setText` / `setStyle` / `savePreset` / `applyPreset` / `deletePreset` / `pickImage` /
  `ensureImage` / `putOverlay` / `preview` / `pickOutput` / `setOutput` / `run` / `cancel` / `clearResult` / `reveal` / `unlistenAll`，
  详见 [watermark.md](watermark.md)。
- `motion`（`src/stores/motion.ts`）：订阅 `qj:motion` 调 `motionBootstrap`，维护 `state`（可用性、样式 / 幅度 / 曲线 / 外观、保存位置名、文件列表、预览可用与序号、分析进度、运行状态、进度、提示、结果）、`view`（预览数据与 `generation`）、`viewError` 与按需读取的预览帧缓存（最多 48 帧，`generation` 变化清空）；选项乐观更新并失败回滚；
  提供 `ensureReady` / `pick` / `collect` / `clearFiles` / `setOptions` / `toggleFocus` / `loadFrame` / `pickOutput` / `setOutput` / `run` / `cancel` / `clearResult` / `reveal` / `open` / `unlistenAll`，详见 [motion.md](motion.md)。
- `review`（`src/stores/review.ts`）：订阅 `qj:review` 调 `reviewBootstrap`，维护 `state`（阶段、运行、进度、提示、保存位置名、口播开关、忽略词与条目视图）并对事件数据做归一化；提供 `pick` / `collect` / `run` / `cancel` / `clear` / `toggle` / `setWords` / `listenAgain` / `pickOutput` / `setOutput` / `fix` / `reveal` / `unlistenAll`（页面另有选择、弹窗与表单本地状态），详见 [review.md](review.md)。
- `frame`（`src/stores/frame.ts`）：订阅 `qj:frame` 调 `frameBootstrap`，维护 `state`（机型、模式、保存位置名、待处理摘要、运行状态、进度、提示、结果）、`preparing`（窗口画壳图并上传阶段，并保持到运行 / 终态事件或兜底刷新）、`canRedo` 与源路径重做缓存（选择 / 拖入成功写入，取消或无可用文件保留旧缓存，取消 / 完成 / 卸载均复位忙标记）；
  提供 `ensureReady` / `pick` / `collect` / `setModel` / `setMode` / `ensureFrames` / `run` / `redo` / `cancel` / `clearResult` / `pickOutput` / `setOutput` / `reveal` / `unlistenAll`，开跑前用 Canvas 生成竖 / 横壳图并调 `frameSaveFrame` 上传，详见 [frame.md](frame.md)。
- `subtitle`（`src/stores/subtitle.ts`）：订阅 `qj:subtitle` 调 `subtitleBootstrap`，维护 `file` / `script` / `outputName` / `running` / `progress` / `message` / `result` 与口播稿、常用词、AI 开关本地草稿，
  对状态做防御性归一化并合并未同步草稿；口播稿 160ms、常用词 240ms 防抖同步 core，口播稿写入串联排队，`pickScript` / `collect` 与清空口播稿前先刷出待发草稿，AI 开关排队写入避免旧值覆盖新值；`headerProgress` 归一化为 0..1；`flushPending` 在开跑 / 卸载前刷出，
  提供 `ensureReady` / `pick` / `collect` / `clearFile` / `pickScript` / `clearScript` / `setScriptText` / `sendScript` / `setWords` / `sendWords` /
  `setAiProofread` / `pickOutput` / `setOutput` / `run` / `cancel` / `clearResult` / `reveal` / `unlistenAll`，详见 [subtitle.md](subtitle.md)。
- `organize`（`src/stores/organize.ts`）：`state`、`sourceRoot` / `sourceName`、`lastRoot` / `lastRootName`、
  `updating` / `opening`、`aiConsented`（localStorage `qingjian.organize.aiConsent`）；订阅 `qj:organize`，
  调 `organize*` API，提供 `pickSource` / `scan` / `scanLast` / `openPlan` / `updatePlan` / `closePlan` /
  `review` / `execute` / `cancelScan` / `cancelActive` / `clearFinished` / `reveal` / `rememberAiConsent`；
  `review` / `execute` 启动后台作业后等待 `qj:organize` 中对应作业的终态事件；`vadReady` 合并
  `app.models.vad.ready` 与 state，详见 [organize.md](organize.md)。

## Core 模块（`src-dashou/`）

- `index.ts`：`definePluginApi({ onReady, onBeforeQuit, onError, api })`；`onReady` 创建 `Center` 并
  `init()`（模型检查），记信息日志「轻剪已启动」；`onBeforeQuit` → `center.shutdown()`；`onError`
  写日志。`api` 各方法转调 `center`。
- `center.ts`：`Center` 装配 `ModelManager`、`FfmpegBridge`（warn 日志回调）、`JobQueue`、`ConvertQueue`、
  `OrganizeService`（独立 `SidecarRunner`）、`FilterService`、`SplitService`、`MixService`、`MergeService`、`QuickModule`、`CameraService`、`WatermarkService`、`SubtitleService`、`FrameModule`、`MotionModule`、`ReviewModule` 与能力探测；负责参数校验与类型守卫（`startJobs`、
  `reportFfmpegProgress`、`completeFfmpeg`、`revealPath`、`packOf`、各 `convert*`、`organize*`、`filter*`、`split*`、`mix*`）；
  `merge*` 转调 `features/merge/ipc.ts` 的 `mergeCenter(this.merge)`（挂在 `mergeIpc`）；快剪由 `QuickModule`（`features/quick/module.ts`，内部经 `ipc.ts` 提供 14 个 `quick*` 方法）装配在 `Center.quick`；`camera*`、`watermark*` 与 `subtitle*` 分别转调 `features/camera/ipc.ts` 的 `cameraCenter(camera)`、`features/watermark/ipc.ts` 的 `watermarkCenter(this.watermark)`
  与 `features/subtitle/ipc.ts` 的 `subtitleCenter(this.subtitle)`，挂在 `cameraIpc` / `watermarkIpc` / `subtitleIpc` 上由 `index.ts` 注册；加壳由 `FrameModule`（`features/frame/module.ts`，内部经 `ipc.ts` 提供 `frame*` 方法）装配在 `Center.frame`；运镜由 `MotionModule`（`features/motion/module.ts`，内部经 `ipc.ts` 提供 14 个 `motion*` 方法）装配在 `Center.motion`；审片由 `ReviewModule`（`features/review/module.ts`，内部经 `ipc.ts` 提供 13 个 `review*` 方法）装配在 `Center.review`；
  构造内的 `emit` 出口先经 `IslandProgress.observe` 推送灵动岛进度，再向窗口广播；`center.ts` 500 行（≤ 500）。
- `pick.ts`：`pickVideos`（函数名沿用，支持视频与音频）：`folder` 弹目录选择框后递归收集声音文件；
  `files` 弹文件多选框，过滤器扩展名由 `VIDEO_EXTENSIONS + AUDIO_EXTENSIONS` 得到，不支持的选中项
  计入 `skipped`；取消返回 `canceled:true`。`pickConvertFiles` 与 `pickConvertOutputDir` 供转换页选择
  可转换文件（视频 / 音频 / 图片 / PDF，文件夹递归最多 3 层、500 个，跳过 `.` 开头项）与输出文件夹；
  `Center` 把所选来源文件与输出目录登记进 `ConvertQueue` 白名单；`pickOrganizeSource` 弹目录选择框供整理页选源目录（取消返回 `canceled:true`），`Center` 把选中的根目录交给 `OrganizeService.rememberSource`；
  `pickSplitVideo` / `pickSplitFolder` / `pickSplitOutputDir` 供分割页选择单个视频（视频扩展名过滤）、含视频的文件夹与输出文件夹，结果目录可进入 `PathAllowlist` 白名单；
  `pickMixSourceDir` / `pickMixExportDir` 供混剪页选择素材目录与导出文件夹，两者都经 `PathAllowlist` 校验；
  `pickMergeVideos` / `pickMergeExportDir` 供合并页多选视频（视频扩展名过滤）与选择保存位置，所选文件与目录经 `PathAllowlist` 登记；快剪的选择不走 `pick.ts`，由 `features/quick/open.ts` 经 core 自己的 `dialog.open` 选择单个视频与保存目录（默认桌面）；
  `pickCamera`（文件多选或文件夹递归收集，跳过 `.` 开头项、非视频 / 音频与旧成品目录，最多 4 层 / 500 个）与 `pickCameraExportDir`
  供机位页选择输入与导出文件夹，所选来源与导出目录经 `PathAllowlist` 校验；`pickWatermarkVideos` / `pickWatermarkImage` / `pickWatermarkExportDir`
  供水印页选择视频（文件 / 文件夹）、水印图片与导出目录，所选文件与目录同样经 PathAllowlist 登记；
  `pickSubtitleSource` / `pickSubtitleScript` / `pickSubtitleExportDir` 与 `collectSubtitlePaths` 供字幕页选择单个音视频、口播稿（`.txt` / `.md` / `.srt`）与输出目录，
  拖入路径按扩展名分为音视频源与口播稿，其余计入 `skipped`。加壳的文件选择与拖入收集在 `features/frame/collect.ts`（图片 / 视频 / 文件夹递归最多 3 层、500 个，从未改动 `pick.ts`）。运镜的选择同样不走 `pick.ts`：窗口多选走 core 自己的 `dialog.open`（`motionPick`），拖入路径走 `motionCollectPaths`。审片同理：多选走 `reviewPick` 的 `dialog.open`（只过滤视频 / 音频扩展名），拖入路径走 `reviewCollectPaths`（服务内校验并跳过不支持 / 读不了与 `_审过` 成品）。
- `jobs.ts`：队列、批次、输出文件夹（`非丨觅音导出_YYYYMMDD_HHMMSS`）、文件预留与防重、取消、清理、
  `qj:job` 节流；详见 `sound.md`。
- `features/sound/service.ts` 与 `rules.ts` / `rules-extract.ts` / `probe.ts`：四个动作的规则与流程；
  详见 `sound.md`。
- `features/convert/` 与 `contracts/convert.ts`：转换规则（文件归类、视频 / GIF / 音频 / 图片 / PDF）、
  ffmpeg 能力探测与媒体 / 图片探测、`safety.ts` 路径白名单与净化、`plan.ts` 计划、`queue.ts` 队列（含手
  动任务协议与批次 / 冲突 / 取消 / 写入后状态复查）、`pdfIO.ts` 手动写入提交后清理、`service.ts` / `gif.ts` / `image.ts` 执行与
  `pdfIO.ts` 安全读写；详见 [convert.md](convert.md)。
- `features/organize/` 与 `contracts/organize.ts`：整理规则（类型判定、1 小时分批、256 位指纹与相似阈值、
  方案重复 / 相似配对、序号命名、移动路径冲突）、扫描（ffmpeg 取帧 / PCM、元数据、VAD 说话占比、缓存）、
  `OrganizeService`（作业、方案编辑、AI 复核、移动、取消与事件）；详见 [organize.md](organize.md)。
- `features/filter/` 与 `contracts/filter.ts`：过滤规则（三模式分段、RMS、时长预估、滤镜图、补录片段与
  WAV 校验/转码白名单、局部语音电平对齐、去口误匹配/剪除）、扫描（PCM 分析）、ASR（抽 16k PCM 调 sidecar）、
  `FilterService`（听口误/补录/预览/执行、补录互斥锁与原子提交、独立临时拷贝、显示结果白名单、进度与取消、
  `-/filter_complex` 回退）；详见 [filter.md](filter.md) 与 [asr.md](asr.md)。
- `features/split/`、`contracts/split.ts` 与 `features/shared/{frameStream,frameAnalysis,shotDetector}.ts`：分割规则（随机时长、
  固定间隔兜底、镜头切点合并、随机变速、片段命名与冲突编号、编码器候选 / 探测 / 编码参数、`subclipArgs`）、
  `ShotDetector` 纯 TS 镜头检测、共享小图 rawvideo 分块流（≤8MB / ≤60 秒临时文件、读后即删）、共享视频流时长测量
  `features/shared/videoDuration.ts`（转换 GIF 截短与加壳视频探测共用）、媒体探测与第一层视频列表、
  硬件编码器探测与 CPU 回退、`SplitService`（输入 / 输出 / 异步任务 / 取消清理 / 显示白名单 / `qj:split`）；详见
  [split.md](split.md)。
- `features/mix/` 与 `contracts/mix.ts`：混剪规则（素材收集、按显示宽高取分辨率、首尾相接、穿插规划、废片检测、可用范围、`montageArgs` 与滤镜脚本兼容、60 段拆条）、
  扫描探测（显示宽高来自 `parseConvertProbe` 的 SAR 还原）、镜头与废片共用共享帧流分析、逐条串行渲染与硬件编码 CPU 回退、
  成功成片素材去重计 `sourceCount`、取消清理与显示白名单、`MixService`（状态 / 参数设参同步 / 任务 / 事件 / `qj:mix`）；
  详见 [mix.md](mix.md)。
- `features/merge/` 与 `contracts/merge.ts`：合并规则（2–60 个视频、`合并视频_YYYYMMDD_HHMMSS.mp4` 与 `_2` 避让、按用户顺序生成整条片段、画布取最长显示尺寸并偶数化）、
  单次执行（`run.ts` 复用混剪 `chooseMixEncoder` / `renderMontageOutput`，取消清理临时目录与成品，硬件编码失败自动 CPU 回退）、
  显示白名单（`reveal.ts`）、`MergeService`（状态 / 添加与探测 / 排序 / 移除 / 清空 / 保存位置 / 任务 / 取消 / `qj:merge`）与 `ipc.ts` 转调；详见 [merge.md](merge.md)。
- `features/quick/` 与 `contracts/quick.ts`：快剪规则（切点边界与 0.1 秒间距、插入切点继承删除、移除切点两侧合并、分块 / 保留段、60 段上限、`快剪视频_YYYYMMDD_HHMMSS.mp4` 与 `_2` 避让、片段映射与偶数化画布、
  波形参数与 PCM 峰值）、声明式路由预览（`open.ts` / `media.ts`：`ctx.paths.data/qingjian-quick/<uuid>/` 硬链副本、跨卷 / 不支持时复制回退、`previewRouteFile` 转为相对数据目录的路径、探测复用 `probeSplitMedia`、ffmpeg 写临时 PCM 后即删）、
  单次执行（`run.ts` 复用混剪 `chooseMixEncoder` / `renderMontageOutput`，取消清理临时目录与成品，硬件编码失败自动 CPU 回退）、
  显示白名单（`reveal.ts`）、`QuickService`（状态 / 打开 / 切点与分块 / 保存位置 / 任务 / 取消 / `qj:quick`）与 `QuickModule` / `ipc.ts` 转调；详见 [quick.md](quick.md)。
- `features/camera/` 与 `contracts/camera.ts`：机位声音数学（FFT、起伏曲线、部分重叠相似度、GCC-PHAT 细对与时钟比）、
  布局与投票（骨架、短片段聚类、拿不准两处与改选）、设备分组 / 分行与输出命名、滤镜图与拼屏 / 试听参数、
  收集与读声音（8000 Hz 单声道 PCM 临时文件、分块起伏、两两比对与排时间线）、逐行与拼屏渲染（滤镜脚本兼容、硬件编码 CPU 回退、
  字体降级、能力未知按缺 `drawtext` 保守不画字）、取消不保留结果与显示白名单、`CameraService`（状态 / 分析 / 改选 / 试听 / 任务 / 事件 / `qj:camera`）与 `ipc.ts` 转调；
  详见 [camera.md](camera.md)。
- `features/watermark/` 与 `contracts/watermark.ts` / `contracts/watermark-style.ts`：水印规则（视频 / 图片类型、命名与冲突、随机与固定九宫格位置、
  滤镜图与编码参数、预览抽帧 / PNG 尺寸 / 看原大小裁切、字号 12..400 / 图片尺寸 / 周期、样式与预设序列化容错）、探测扫描、
  单文件渲染（滤镜脚本兼容、硬件编码 CPU 回退、音轨拷贝 AAC 回退）、批量运行（并发 1、取消清理）、`WatermarkService`（状态 / 预览 / 覆盖图 / 任务 / 事件）与 `ipc.ts` 转调；
  详见 [watermark.md](watermark.md)。
- `features/asr/` 与 `contracts/subtitle.ts`：识别结果纯规则（逐字与拼音相似、汉字数字规范化、常用词表、断句（默认目标 10 / 上限 14 / 最小 4 与禁用行首 / 行尾字）、识别结果转逐字稿与字幕行、SRT/TXT 与命名、口播稿清理与对齐、
  智能校对消息 / 解析 / 确定性校验 / 应用 / 校对记录），`features/filter/asr.ts` 与字幕流程共用；`features/subtitle/` 为字幕探测与抽 PCM、sidecar 识别、规则整理、可选 AI 校对（记录标题只写「AI 校对」）、
  独占目录导出与取消清理、严格 UTF-8 口播稿读取、运行快照与异步状态复查、`contracts/media.ts` 共享音频扩展名、设置持久化、状态视图与 `ipc.ts` 转调，详见 [subtitle.md](subtitle.md)。
- `features/frame/`、`contracts/frame.ts` 与 `contracts/frame-phone*.ts`：加壳规则（17 款机型 / 配色 / 布局、横放换算、圆角蒙版与单图 / 单视频 / 图片拼贴 / 视频拼贴滤镜与编码参数、透明编码探测与 ProRes 4444 回退、HDR 识别与转 SDR 试编、压缩循环、布局 / 像素上限 / 命名 / 冲突编号）、壳图校验保存与运行前检查、圆角遮罩缓存、视频探测与流时长补测（复用 `features/shared/videoDuration.ts`）、保存位置与显示白名单、`protect.phone` 记忆、源路径重做缓存与结果标题纯逻辑、`FrameService`（状态 / 锁定 / 进度 / 取消清理 / `qj:frame`）与 `FrameModule` / `ipc.ts` 转调；详见 [frame.md](frame.md)。
- `features/motion/` 与 `contracts/motion.ts`：运镜规则（10 种样式 / 3 档幅度 / 6 种曲线与自动映射 / 3 种外观、默认侧滑 / 轻 / 自动 / 深色、截图时长、截图点重点与最多 6 处 / 框与 zoom 夹取、命名 `原名_运镜_样式.mp4`（透明 `.mov`）与冲突 `_1`…、总进度折算、错误结论映射（含尺寸不支持与写盘失败）、`preview` JSON 严格解析、按需小图帧序号（preview 帧号换算成片帧号后查 `timeMap`）、取景器浮起层按原 focus 索引配对、`probe` 判定与截图标尺）、`MotionSidecar` 启动 `binaries/yunjing`（`ctx.shell.spawn`，按 pid 收事件、`分析` / `进度` 行解析与取消 kill；Windows 运行前经宿主 `ctx.ffmpeg.paths()` 注入 `YUNJING_FFMPEG` / `YUNJING_FFPROBE`）、预览流水线（录屏 `plan` + 宿主 ffmpeg 抽 6fps 960 宽小图 + `preview`；截图 `--still` 摆正与读回，未产出摆正 PNG 时统一 ffmpeg 抽首帧缩到最长边 1600；改选项 / 点重点 `--plan` / `--retime` 重排并在失败时回滚方案；单帧按需读取；1 天前临时目录清理）、保存位置白名单与结果显示白名单、选项持久化、`MotionService`（可用性探测、冻结设置逐条 `render`、临时名写盘后原子改名、进度事件节流、取消与 `qj:motion`）与 `MotionModule` / `ipc.ts` 转调；详见 [motion.md](motion.md)。
- `features/review/` 与 `contracts/review.ts`：审片规则（日志解析与片段合并、声音 / 开头 / 停顿 / 结尾 / 文件信息 / 画面问题与阈值分组、5 类敏感词 + 例外 + 效果承诺正则 + 忽略词、`ReviewFix` 切段 / 声音滤镜 / HDR 转 BT.709 / 编码与拷贝白名单 / 元数据清理 / 多段滤镜脚本 / `-/filter_complex` 及回退、命名 `原名_审过.ext` 与冲突 `_1`…）、探测（显示宽高旋转取偶、帧率 / 码率 / 色彩 / 说明信息，缺失留 null）、并发声音与开头结尾测量（没查成记 `missed`）、口播 ASR（`noModel` / 失败 / 补听）、修正流水线（原子写、失败与取消清理、修后复查保留口播与低画质）、保存位置白名单（默认桌面）、结果显示白名单（单条文件 / 多条文件夹）、敏感词设置持久化、`ReviewService`（状态 / 锁定 / 进度 / 取消 / 清空 / `qj:review`）与 `ReviewModule` / `ipc.ts` 转调；详见 [review.md](review.md)。
- `features/shared/asrClient.ts` / `asrArgs.ts`：过滤与字幕共用的 ASR 客户端（解析转写 JSON、抽 16k 单声道 PCM、调 sidecar `asr`）与音频参数，详见 [asr.md](asr.md)。
- `model.ts` / `model-cache.ts` / `model-defs.ts`：四个模型包（`separate` / `denoise` / `vad` / `asr`）的
  状态机、多镜像顺序重试、裸模型 metadata 补写、逐文件大小 + SHA-256 校验（启动就绪校验也实算摘要，
  按大小 + 修改时间缓存于 `models/verify-cache.json`）、取消、v1 旧路径兼容；`vad` 为整理识别组件
  （643,854 字节 silero VAD），`asr` 为去口误组件（5 文件、首选合计 323,817,506 字节，去口误与字幕共用，详见
  [asr.md](asr.md)）；每次下载尝试用独占 `.part-<随机>` 临时文件并由 `lib/downloadLease.ts` 管理归属，
  详见 `model.md`。
- `lib/fsUtil.ts`：`WRITING_PREFIX = '非剪写入中_'`；`pathKey = resolve(path).toLowerCase()`；
  `writeOutput(finalPath, writeTemp, signal?)` 原子写（同目录独占临时文件 → 优先 `link` 落成品不覆盖；
  文件系统不支持硬链接（`ENOTSUP/EOPNOTSUPP/ENOSYS/EINVAL/EXDEV/EPERM`）时回退 `copyFile(COPYFILE_EXCL)`；
  始终删本次临时文件；`commitOutput` 完成后若取消已置位会删掉刚提交的最终文件并抛取消错误；失败 / 取消映射受控结论文案）、`copyOutput`、`createUniqueFolder(base, name)`
  （`名字`、`名字_2`…`_1001`）、`removeIfEmpty`、`fileExistsSync`；详见 `sound.md`。
- `lib/sidecarTool.ts` 与 `sidecar.ts`：`SidecarTool` 通用随包程序启动器与 `SidecarRunner` 具名包装；
  详见 `sidecar.md`。

## ffmpeg 桥

core 通过宿主只读接口 `plugin:ffmpeg|paths`（宿主 `ctx.ffmpeg.paths()`，超时 10 分钟）取得已配置 / 已下载的
`ffmpeg` 与可选 `ffprobe` 路径（复用现有 ffmpeg 下载会话，不执行进程、不触发下载），当前仅用于 Windows 运镜
随包程序的 `YUNJING_FFMPEG` / `YUNJING_FFPROBE` 环境变量注入；实际 ffmpeg 执行仍通过宿主
`plugin:ffmpeg|run` / `plugin:ffmpeg|kill` 在窗口侧完成。旧宿主没有 `ctx.ffmpeg` 时运镜按空环境继续，
依赖随包程序自身同目录 / PATH 查找。

### core 侧 `FfmpegBridge`（`src-dashou/ffmpeg.ts`）

- `run(args, signal, options?)`：`options = { timeoutMs?, durationSeconds?, maxLogBytes?, onProgress? }`；
  默认超时 `15 * 60_000`，默认日志上限 `64 * 1024`。`signal` 已 abort 直接 reject `canceledError()`；
  生成 `runId` 后 emit `qj:ffmpeg-run`，payload 为 `{ runId, args, durationSeconds, maxLogBytes }`。
- abort：清理 pending、emit `qj:ffmpeg-cancel { runId }`、reject `canceledError()`；超时同样发 cancel
  并 reject `new Error('处理超时，请重试。')`。
- `progress({ runId, percent })`：仅有 pending 且配置了 `onProgress`、`percent` 有限时，clamp 到 0..1
  后回调。
- `complete({ runId, code, logs })`：清理 pending；`code !== 0` 时通过日志回调写
  `ffmpeg 退出码 <code>：<logs 末 1500 字>`（warn）；**resolve `{ code, logs }`，非零退出不抛错**，
  由调用方按动作判断。
- `cancelAll()`：清理全部 pending、逐个 emit cancel、全部 reject `canceledError()`。

### 窗口侧（`src/lib/hostFfmpeg.ts` / `ffmpegBridge.ts`）

- `hostFfmpeg.ts` 的 `runFfmpegInWindow(args, options, onExit)`：`invoke('plugin:ffmpeg|run', { args, cwd: '' })`；
  监听 `ffmpeg:progress` / `ffmpeg:log` / `ffmpeg:exit`，缓存拿到 `runId` 之前的事件并按 `runId` 过滤；
  `ffmpeg:log` 的 `text` 按 `maxLogBytes` 滚动保留最近尾部（失败时也能看到末尾报错）；`ffmpeg:progress` 中 `progress === 'end'` 强制上报 1，
  其它按 `durationSeconds` 把 `time`（`hh:mm:ss(.mmm)`）换算成 0..1，节流 180ms 且只接受单调增长
  （> 上次 + 0.001）；`ffmpeg:exit` 回调 `(code（非数字按 -1）, logs)`；`plugin:ffmpeg|run` 失败时
  `onExit(-1, <错误信息>)`；`kill()` 调 `plugin:ffmpeg|kill { runId }`。
- `ffmpegBridge.ts` 的 `installFfmpegBridge()`：监听 `qj:ffmpeg-run` → `runFfmpegInWindow`，进度回调里
  调 `api.reportFfmpegProgress({ runId, percent })`，结束回调调
  `api.completeFfmpeg({ runId, code, logs })`；监听 `qj:ffmpeg-cancel` → kill 对应句柄；返回清理函数
  （取消监听并 kill 全部未完成句柄，`pagehide` 时调用）。

## Sidecar 运行方式

core 通过 `ctx.shell.spawn('binaries/qingjian-separate', args, {})` 启动随包程序（人声分离与降噪共用
同一程序，降噪加 `denoise` 子命令），事件为 `shell:stdout` / `shell:stderr` / `shell:exit`。宿主给
core 起进程时事件里的 `runId` 是空串，因此 `SidecarTool` 一律按 `pid` 匹配，并缓存 `spawn` 返回 pid
之前早到的事件（最多 64 条）；stdout 解析 `PROGRESS <0..1>` 与预留的 `LOG <文本>` 行；stderr 逐行累积，
按 UTF-8 字节上限 8 KB 保留尾部（裁掉开头时跳过残缺多字节字符）。`spawn` 失败时向日志写真实错误，向界面抛出「音频组件不可用，请重新安装轻剪。」（RL-08 /
RL-12）。协议与算法见 `sidecar.md`。运镜使用另一个随包程序 `binaries/yunjing`（macOS 为 Swift `sidecar-yunjing/`，Windows 为 C++17 `sidecar-yunjing-win/`）：`MotionSidecar` 同样按 pid 匹配事件并缓存早到事件，stdout 按行识别 `分析 0.x` / `进度 0.x`，其余行作为 JSON 或日志返回；`probe()` 启动时跑 `--help`（6 秒超时，退出码 2 且 stderr 含「运镜」「用法」判可用，取消 / 超时 / 输出不符判不可用，不查询宿主工具路径也不触发下载）；Windows 正式运行前动态读取 `ctx.ffmpeg`（当前 SDK 类型未含该成员）调 `paths()` 注入工具环境变量，失败给纯中文结论。构建与编码差异见 [motion.md](motion.md)。

## 权限清单（`plugin.json`）

版本号为 `1.4.1`；整理阶段在 `core-base` 新增 AI 复核所需的最小权限 `ai:allow-chat` 与
`ai:allow-models`（窗口不直接调用 AI），并补充描述与「整理 / 素材整理 / 去重 / 归档」等关键词；机位阶段新增系统播放器所需
`opener:allow-open-path`（未写 scope，用于试听与打开对齐检查）；水印模块不新增权限、命令或关键词；字幕阶段在 `main-ui` 新增
`clipboard-manager:allow-write-text`（识别后自动复制文案，手动复制也走同一权限），并补充描述、命令说明与「字幕 / 口播稿」关键词（宿主 schema 限制关键词最多 20 个，因此移除原有「GIF」「补录」以及新增的「字幕识别」「SRT」）；加壳、运镜、审片与合并模块不新增插件权限、命令或关键词（运镜在 `bundle.externalBin` 声明 `binaries/yunjing`，Windows 通过宿主 `ctx.ffmpeg.paths()` 取得工具路径，复用宿主 ffmpeg 配置 / 下载会话且不新增权限；审片复用 ffmpeg 桥与 `asr` sidecar / 模型）；快剪的预览改用声明式路由 `/quick/preview`（预览副本存于 `ctx.paths.data/qingjian-quick/`，路由不进 `plugin.json`），不新增插件权限、CSP、命令或关键词；标题栏置顶按钮在 `main-ui` 新增 `core:window:allow-is-always-on-top` 与 `core:window:allow-set-always-on-top`；其余复用已有权限：

- `main-ui`（窗口 `main`）：`core:event:allow-listen`、`core:window:allow-theme`、`core:window:allow-is-always-on-top`、`core:window:allow-set-always-on-top`、`ffmpeg:default`、`clipboard-manager:allow-write-text`（置顶按钮使用两项窗口层级权限）。
- `core-base`（`core`）：`core:event:allow-emit`、`core:event:allow-listen`、`log:allow-log`、
  `dialog:allow-open`、`opener:allow-open-path`、`opener:allow-reveal-item-in-dir`、`shell:allow-spawn`、`shell:allow-kill`、
  `ai:allow-chat`、`ai:allow-models`、`island:allow-publish`（灵动岛进度发布 / 更新 / 清理）。
- core-base 不写 capability 的 `shell` 白名单：core 侧 `ctx.shell.spawn` 不受该白名单约束，
  随包程序名称命中 `bundle.externalBin` 即按随包程序解析；当前 SDK 校验能力声明时也未传入
  `bundle.externalBin`，写了反而会被误判为未声明。
- `bundle.externalBin` 声明 `binaries/qingjian-separate` 与 `binaries/yunjing`（前者同一个二进制含 `denoise`、`vad` 与 `asr` 子命令，无需新增条目；后者是运镜随包程序，macOS 产物 `yunjing-macos-arm64` / Windows 产物 `yunjing-windows-x64.exe` 均由开发机在对应平台编译，见 [motion.md](motion.md)）；模型不进包，运行时下载到 `ctx.paths.data/models/sound-v1/`。
- `csp`：`img-src 'self' plugin: data: blob:; worker-src blob:`（转换的 pdf.js worker 以 Blob URL 启动，
  已由 `worker-src blob:` 满足；快剪预览走声明式路由即 `plugin:` 协议，宿主基线 `media-src` 已允许，无需追加；转换模块不新增权限）。

## 构建与测试

- `package.json` scripts：`dev`（vite）、`build`（`vue-tsc -b && vite build`）、`typecheck`
  （`vue-tsc -b`）、`test`（`node --test` 依次跑密音、转换、整理、过滤、分割、合并、快剪、混剪、机位、水印、字幕、加壳、运镜、审片与模型缓存 43 个测试文件）、
  `preview`、`plugin:dev`、`build:sidecar`、`build:yunjing`、`build:sidecars`、`build:sidecars:win`、`plugin:build:mac`、`plugin:build:win`（原通用 `plugin:build` 已移除；Windows 随包程序由 `build:sidecars:win` 在 Windows 上构建）。依赖新增窗口侧动态加载的 `pdfjs-dist` 与 `pdf-lib`。
- `tsconfig.dashou.json`：`composite`、`emitDeclarationOnly`，`rootDir` 为 `src-dashou`、输出到
  `node_modules/.cache/tsbuild/dashou`，开启 `allowImportingTsExtensions`（配合 `node --test` 直接
  运行带 `.ts` 后缀导入的 TS 规则文件），`exclude` 掉 `dashou-dist` / `ui` 生成物。
- `pnpm test`：297 项测试通过（原 287 项 + 快剪 10 项；分布：密音 16 项 + 转换 33 项 + 整理 27 项 + 过滤 14 项 + 补录 3 项 +
  过滤运行时 3 项 + 分割 25 项 + 合并 6 项 + 快剪 10 项 + 混剪 30 项 + 机位 20 项 + 水印 22 项 + 字幕规则 22 项 + 字幕导出 2 项 + 字幕文件 3 项 + 加壳 21 项 + 运镜 11 项 + 审片 27 项 + 模型缓存 2 项）；整理覆盖类型判定各分支、1 小时切批、指纹距离阈值与时长接近、标题清洗、时段与文件夹清理、
  探针参数、重复与相似配对、按类型编号、`tidyMoves` 碰撞与大小写避让、`parseTidyAdvice` 容错、AI 建议
  不改留哪份、方案编辑视图、缓存键与 VAD 模型键 / 补算 / 沿用缓存、探测日志解析 / 列目录忽略与深度规则 /
  哈希确认、待删与取消路径收敛、显示路径目录 / 文件类型校验、作业等待终态筛选；过滤覆盖三模式、去口误、
  补录切口/局部语音电平对齐/pan 立体声测量、picker 白名单、补录互斥/原子提交/独立拷贝、显示白名单与
  默认稳健模式；分割覆盖随机时长区间与总和不变量、随机变速、片段命名与冲突编号、自然排序 / 帧率解析、
  镜头切点合并与固定间隔兜底、旧版 scene 解析、表单校验文案、模式灵敏度契约、编码器候选 / 探测 / 编码参数矩阵、
  `subclipArgs` 预卷 / 帧精确 / 变速 / 无音轨 / 偏移 / HEVC、`ShotDetector` 合成帧序列（硬切 / 闪光过滤 / 叠化中点 /
  静止与缓慢平移不切 / 坏帧）、探测日志解析、文件夹第一层视频列表与显示白名单；混剪覆盖素材收集与隐藏项跳过、可合成数量、
  目录 / 文件名与默认参数、时长校验与参数合并、首尾相接顺序 / 乱序 / 零头与音轨、分辨率偶数化与缺省、非方形像素 SAR 还原显示宽高、`montageArgs` 预卷 /
  滤镜图 / 累计帧与采样分配 / 极短片段只留声音 / 偏移 / 静音 / 硬件参数 / 模糊与黑边 / 60 段拆条、`subtractRanges`、
  `shotsFromCuts`、`usableRanges`、`WasteDetector` 黑场 / 定格与边界序列、`planSmartMontage` 时长 / 不重复 / 不连用 / 可用范围 /
  单素材 / 条数与可复现（详见 [mix.md](mix.md)）；合并覆盖至少两个 / 最多 60 个的数量文案、默认文件名与日期补零、同名 `_2` 避让与无扩展名、按用户顺序映射片段与字段保留、画布取最长显示尺寸并偶数化、并列取靠前与全未知回退（详见 [merge.md](merge.md)）；快剪覆盖切点边界 / 0.1 秒间距 / 过短视频 / 毫秒归一化、插入切点继承删除、移除切点两侧合并、分块切换与越界、分块与保留段过滤、无保留段 / 60 段上限校验、默认文件名与 `_2` 避让、片段映射与偶数化分辨率 / 未知回退、波形解码参数、PCM 峰值分桶归一化与静音（详见 [quick.md](quick.md)）；机位覆盖 FFT 与直接计算、起伏曲线找位置与 1 毫秒细对、部分重叠正反向、
  别的场声音 `null`、同一段两遍给出 `alternative`、GCC-PHAT 亚采样、合成四路参考选择与拿不准投票聚类 / 改选、复杂多文件布局与录音时钟快慢 /
  弃用 / 无关最长视频 / 换第二处、设备分组与分行逻辑、输出文件名与目录 / 解码参数 / 时长文案、段数与总帧采样数、
  视频与录音滤镜、拼屏检查与单路 / 无字体降级、试听参数、能力未知或已知缺 `drawtext` 时不画字；水印覆盖随机 / 固定 / 平铺位置与定时显示、底图偶数化与滤镜图（含 HDR 转 SDR）、
  编码与音轨拷贝规则、预览抽帧 / PNG 尺寸 / 看原大小裁切、字号 12..400 / 周期 / 图片大小、输出扩展名与命名冲突、样式默认与预设容错上限；字幕覆盖 SRT 时间戳与 TXT、导出目录与标题清理、来源与口播稿格式、显示宽度、汉字数字规范化、常用词表与整词替换、断句（长度约束与禁用行首 / 行尾字）、识别结果转逐字稿与字幕行、口播稿清理与同音改字 / 异音保留 / 英文写法 / coverage 门槛 / 重排时间、AI 校对消息 / 解析容错 / 确定性校验 / 拒绝与应用 / 批量重问 / 分批与取消 / 校对记录（含模型名为空）、独占目录写入与取消清理、口播稿严格 UTF-8 读取与非 UTF-8 / 空稿结论、拖入归类与音频扩展名一致；加壳覆盖机型尺寸 / 屏幕出血与全机型横竖合法、横放换算、机型清单与壳 key 校验、图片 / 视频扩展名、图片与视频拼贴布局（含越界）、拼贴与单视频参数、透明编码 / HDR 参数、命名、压缩比例、圆角蒙版 `geq` 与滤镜链、帧率解析 / PNG 尺寸校验与探测日志解析、容器时长日志缺流级 DURATION 时补测流时长与拼贴取最长、顶部跳过语义与选择源路径、重做缓存保留与失效、结果批量文件夹判定与标题（详见 [frame.md](frame.md)）；运镜覆盖输入类型与默认值、选项非法回退与自动曲线映射、截图时长 6–10 秒、点重点加 / 删 / 最多 6 处 / 框与 zoom 夹取、命名与透明 `.mov` / 冲突大小写不敏感加序号、进度行解析与总进度折算、错误结论映射（显卡 / 读图 / 尺寸 / 写盘 / 去路径 / 英文与空）、`preview` JSON 严格解析、录屏小图帧序号（换算后查 `timeMap` / 1:1 / 夹紧 / 空数组）与小图路径、探测判定与截图标尺、取景器浮起层按原 focus 索引配对（详见 [motion.md](motion.md)）；审片覆盖声音 / 画面日志解析、片段合并与检查参数、声音问题、开头与停顿、结尾问题、文件信息与画面问题、问题排序与结论计数、成品命名与识别、5 类敏感词与例外 / 效果承诺正则 / 忽略词 / 同句同种去重、`ReviewFix` 保留段 / 声音滤镜 / 编码与元数据参数 / 多段滤镜脚本、探测日志与转写行解析、服务层重审换批与口播开关收起 / 补听（详见 [review.md](review.md)）；模型缓存覆盖大小 + 修改时间命中、
  同大小损坏判无效与修改后重算；不启动 ffmpeg、sidecar、宿主 AI、Canvas 字体或 PDF 运行时。
  密音 15 项含文件类型识别、输出格式矩阵、音量统一 / 降噪 / 人声分离命名与防重、提取参数与批量目录前缀、
  响度解析与达标边界与滤镜参数、分离解码编码参数、降噪声道与参数、sidecar 参数、探针解析、错误映射、
  下载归属、原子写；详见 `sound.md`、[convert.md](convert.md)、[organize.md](organize.md) 与 [split.md](split.md)。
- 浏览器 mock 验证：`pnpm exec dashou-plugin dev --mock`（默认 `http://localhost:5227`），UI 在浏览器
  预览、core 的 Node 照常执行；真实 ffmpeg / sidecar / 宿主 AI / 剪贴板写入流程以真机为准（字幕尚未做真实 ASR 推理、宿主 AI 与剪贴板权限验证，见 [subtitle.md](subtitle.md)；加壳的 Canvas 壳图绘制 / 上传与透明编码、HDR 转换尚未做真机验证，见 [frame.md](frame.md)；运镜的 macOS Swift sidecar 已用命令行验证 `--help`/`--ffmpeg`/`plan`/`preview`/`render` 与透明 alpha、只读目录错误映射，但真机宿主交互、无 Metal 提示、10 种样式全量出片与打包收集尚未验证；Windows C++ 版尚未在 Windows 编译与验证，见 [motion.md](motion.md)；审片的真机 ffmpeg 日志样本、真实 ASR 推理 / 补听、多段 `concat` / HDR / 音量滤镜出片、`-/filter_complex` 兼容回退与取消清理尚未验证，见 [review.md](review.md)）。

## 排障

| 现象 | 先查 |
|------|------|
| 启动失败提示「还没有准备好」 | `onReady` 是否抛错；`ctx.paths.temp` / `data` 是否可写 |
| 任务失败「无法读取这个文件，可能已损坏。」 | core 日志里 `ffmpeg 退出码 ...` 与日志末段；窗口桥是否收到 `qj:ffmpeg-run` |
| 降噪 / 分离失败 | core 日志里 `降噪组件输出：…` / `分离组件输出：…`（sidecar stderr）；模型文件大小与 SHA-256 |
| 音频组件不可用 | `src-dashou/binaries/qingjian-separate-macos-arm64` 是否存在且有执行位；开发版按变体解析，打包后为 base 名 |
| 模型下载失败 | 日志里每个地址的失败原因（`…下载地址不可用：host（原因）`）与最后错误；同时只允许下载一个模型包 |
| 模型已存在但仍提示未就绪 | `init` 只核对大小是否在 `sizes` 表内；检查文件名与路径（新路径或 v1 旧路径） |
| 窗口收不到事件 | `main-ui` 是否声明 `core:event:allow-listen`；core 是否声明 `core:event:allow-emit` |
| mock 下起不到 sidecar | `binaries/qingjian-separate-macos-arm64` 变体是否存在，以及 `bundle.externalBin` 是否声明 |
| 转换选项缺失或任务失败 | 能力探测日志与 `qj:convert-capabilities`；core 日志 `转换失败 <文件名>：…`；PDF 密码 / 损坏文案见 `convert.md` |
| 整理扫描 / 移动 / 复核失败 | core 日志 `整理扫描失败：…`、`整理移动失败 …`、`整理智能复核失败：…`；识别组件是否就绪（`vad` 模型路径与 sidecar `vad` 子命令）；错误结论与降级见 `organize.md` |
| 分割失败 / 片段没生成 / 回退缓慢 | core 日志 `分割任务失败：…`、`分割硬件编码失败，已改用 CPU（…）`；`qj:ffmpeg-run` 是否到达窗口（硬件探测、分块帧流与片段编码都走宿主 ffmpeg）；结果区失败项与提示；细节见 `split.md` |
| 混剪分析 / 出片失败或跳过素材 | core 日志 `镜头分析失败（…）`、`混剪成片失败（第 N 条）：…`、`混剪失败：…`；`qj:ffmpeg-run` 是否到达窗口（镜头与废片分析、逐条编码都走宿主 ffmpeg）；结果弹窗失败项与页面横幅；滤镜脚本兼容与降级细节见 `mix.md` |
| 合并读不了视频 / 出片失败 | core 日志 `读取视频失败（…）`（`ctx.log` warn）、`合并任务失败：…`、`合并硬件编码失败，已改用 CPU（…）`；`qj:ffmpeg-run` 是否到达窗口（探测与合并编码都走宿主 ffmpeg）；添加提示与页面横幅；保存位置白名单与细节见 `merge.md` |
| 快剪预览黑屏 / 没声音 / 波形空 / 出片失败 | `src-dashou/index.ts` 是否注册 `routes['/quick/preview']`、`QuickModule.previewRoute()` 是否返回相对 `ctx.paths.data` 的文件路径（会话副本在 `ctx.paths.data/qingjian-quick/<uuid>/`）；窗口是否用 `routeUrl('/quick/preview')` 而非 `convertFileSrc`（开发版媒体请求无 Referer，会触发宿主日志「读取文件被拒绝：来源不是本插件页面」）；宿主日志里的路由 404 / 403；core 日志 `打开快剪视频失败：…`、`读取波形失败（…）`、`快剪任务失败：…`、`快剪导出硬件编码失败，已改用 CPU（…）`；`qj:ffmpeg-run` 是否到达窗口（探测、波形解码与导出都走宿主 ffmpeg）；保存位置与细节见 `quick.md` |
| 机位读声音 / 出片 / 试听失败 | core 日志 `机位探测失败：…`、`机位读声音失败（…）`、`机位渲染失败（…）`、`机位拼屏失败：…`、`机位出文件失败（准备 / 存放位置 / 出文件 / 行名）：…`、`机位试听失败：…`；`qj:ffmpeg-run` 是否到达窗口（探测、解码、逐行渲染与拼屏都走宿主 ffmpeg）；结果弹窗失败项与页面横幅；字体 / `xstack` / 试听打开权限与降级细节见 `camera.md` |
| 字幕识别 / 校对 / 导入失败或没生成文件 | core 日志 `字幕识别失败：…`、`字幕智能校对失败：…`、`字幕导入口播稿失败：…`、`读取字幕设置失败：…`、`保存字幕设置失败：…`；`qj:ffmpeg-run` 是否到达窗口（探测与抽 PCM 走宿主 ffmpeg）；`asr` 模型包是否就绪与 sidecar `asr` 子命令；窗口是否声明 `clipboard-manager:allow-write-text`（自动复制失败不阻断导出，结果卡仍可点复制）；`ctx.ai.chat` 仅发送文字，未配置 / 失败按识别结果导出并提示；细节见 `subtitle.md` |
| 水印预览 / 出片失败 | core 日志 `水印任务失败：…`、日志回调里的 `ffmpeg 退出码 …`；`qj:ffmpeg-run` 是否到达窗口（探测、预览抽帧与成片渲染走宿主 ffmpeg）；窗口生成的覆盖图是否通过 `watermarkPutOverlay` 写入并带正确 key；结果弹窗失败项与页面横幅；HDR / 编码回退 / 预设持久化细节见 `watermark.md` |
| 运镜不可用 / 预览或出片失败 | macOS：`src-dashou/binaries/yunjing-macos-arm64` 是否存在且有执行位（开发机需在 `sidecar-yunjing` 下 `swift build -c release` 编译并复制）；Windows：`src-dashou/binaries/yunjing-windows-x64.exe` 是否由 `pnpm build:sidecars:win` 产出、宿主 `ctx.ffmpeg.paths()` 是否返回有效 `ffmpeg`（`ffprobe` 可为空并走 `ffmpeg -i` 日志兜底）；core 日志 `运镜预览失败：…`、`运镜出片失败（…）`、`运镜任务失败：…`、`获取视频处理组件路径失败：…`、`运镜组件启动失败：…`；`bundle.externalBin` 是否声明 `binaries/yunjing`；`qj:motion` 是否到达窗口（预览小图 / 分析进度 / 出片进度）；`plan` 是否可读输入与截图的 `--still` 摆正文件；详见 [motion.md](motion.md) |
| 加壳预览 / 出片失败 | core 日志 `加壳失败：…`、`保存壳图失败：…`、`图片加壳失败（…）`、`视频加壳失败（…）`；`qj:ffmpeg-run` 是否到达窗口（壳校验、圆角遮罩、单图 / 单视频 / 拼贴都走宿主 ffmpeg）；窗口 Canvas 壳图是否通过 `frameSaveFrame` 上传且尺寸匹配 `frames/<key>.png`；透明编码 / HDR 试编日志与回退、壳数据 `contracts/frame.ts`、细节见 `frame.md` |
| 审片读不了 / 听口播失败 / 修正失败 | core 日志 `审片失败：…`、`审片听口播失败（…）`、`审片修正失败（…）`、`审片修正没有成功：…`、`审片修正任务失败：…`、`审片听口播失败：…`；`qj:ffmpeg-run` 是否到达窗口（探测、声音 / 画面检查与修正都走宿主 ffmpeg）；`asr` 模型包是否就绪与 sidecar `asr` 子命令；`ffmpeg -i` 日志能否解析出时长与音视频流；`qj:review` 是否到达窗口（阶段 / 进度 / 条目）；保存位置与显示白名单、复查与回退细节见 [review.md](review.md) |
