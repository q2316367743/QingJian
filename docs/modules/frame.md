# 加壳

加壳页把图片或视频装进手机外框里展示：单个 / 批量套壳、把多张图片或多段视频拼贴到同一部手机外框，支持 17 款机型与配色、竖放 / 横放、透明视频输出与结果清单。入口为首页「包装」分组里的「加壳」tile，路由 `/frame`。

## 入口与文件

- 窗口页面：
  - `src/pages/frame/FramePage.vue`：外框预览展台（Canvas 2D、拖放、单个 / 拼贴切换、进度与停止 / 按这个再出一张）、机型与素材选择区、保存位置、提示与结果列表；拖入文件用 `@dashou/api` 的 `getPathForFile` 取真实磁盘路径（Electron 32 起 `File.path` 已移除，取不到时回退旧 `path` 字段）；预览区用浅色渐变展台，模式切换居中放在展台顶部，机型名与提示放在预览下方；组件 `ModelPicker.vue`（品牌文字标签、机型胶囊、配色圆点与当前配色名）、`ModeSwitch.vue`、`CollageDialog.vue`（压缩询问）、`ResultList.vue`。
  - `src/pages/frame/useFramePage.ts` / `lib.ts` / `frame.css`：页面逻辑、结论文案与样式；`lib/phoneSpec.ts` 重导出共享机型表。
  - `src/pages/frame/lib/framePainter.ts`：Canvas 2D 绘制壳图（`renderPhoneFrame` / `renderPhoneFrameCanvas` / `canvasToPngBase64`），按 pxPerMm 标定、金属渐变、黑边、挖孔 / 药丸、侧键、天线线，屏幕区透明，横放整体逆时针 90°（摄像头在左）；预览模式下先在屏幕内画示例壁纸（渐变、时间与底部横条）再叠壳，导出壳图（`renderPhoneFrameCanvas`）仍保持屏幕透明。
  - `src/stores/frame.ts`：订阅 `qj:frame`、bootstrap、选文件 / 拖入 / 运行 `frameRun(compress)`、取消 / 清结果 / 保存位置 / 显示；`ensureFrames(modelKey)` 在开跑前用 Canvas 画竖 / 横两张壳图并经 `frameSaveFrame` 上传 core；维护 `preparing`、`canRedo`、`headerProgress` 与本次拖入缓存。
- core：
  - `src-dashou/contracts/frame-phone-base.ts` / `frame-phone-specs.ts` / `frame-phone.ts`：17 款机型、配色与按钮数据，`phoneLayoutOf`、`PhoneModel`（`standard` / `parse` / `orientedFor` / `key` / `frameKey`）、`phoneModelByFrameKey`、`argbToCss`。窗口 Canvas 与 core 共用同一份机型表。
  - `src-dashou/contracts/frame.ts`：共享类型、`FRAME_EVENT = 'qj:frame'`、`FrameBootstrap`、默认模式、`updateFrameRedoCache` / `frameCanRedo`（选择源路径重做缓存）与 `frameResultTitle`（结果卡标题）。
  - `src-dashou/features/frame/rules.ts`：图片 / 视频扩展名、圆角蒙版 `roundedMaskArgs`、`screenChain`、`framedImageArgs`、`framedVideoArgs`、透明编码参数与候选、HDR 识别与转 SDR 滤镜 / 试编参数。
  - `src-dashou/features/frame/rules-collage.ts`：图片拼贴布局 / 参数 / 缩放、视频拼贴布局 / 参数、体积压缩比例、像素上限、输出命名、帧率解析与 PNG 尺寸读取。
  - `src-dashou/features/frame/probe.ts` / `prepare.ts` / `collect.ts` / `output.ts` / `settings.ts` / `reveal.ts` / `run-util.ts`：视频探测与流时长补测、截断终点 / 拼贴时长纯函数、壳图校验保存与运行前检查、透明编码与 HDR 探测缓存、圆角遮罩缓存；文件收集与选择源路径；默认保存位置与白名单；`protect.phone` 记忆；显示白名单；冲突编号 `_1`…、批量结果文件夹判定（按 `pathKey` 归一匹配本次新建目录，兼容 Windows 路径分隔符）与 ffmpeg 调用封装。
  - `src-dashou/features/shared/videoDuration.ts`：`parseVideoOnlyDuration` / `measureVideoDuration`（转换 GIF 截短与加壳视频探测共用，`features/convert/probe.ts` 重导出保持原引用）。
  - `src-dashou/features/frame/run.ts` / `run-images.ts`：一次任务的图片 / 视频流程、进度、失败跳过说明、取消清理。
  - `src-dashou/features/frame/service.ts` / `ipc.ts` / `module.ts`：`FrameService` 状态、锁定、事件节流、`frame*` API 转调与 `FrameModule` 装配。
- 首页入口与公共改动：`src/router/index.ts` 增加 `/frame`；`HomePage.vue` / `ModuleGrid.vue` 开放第 10 个模块「加壳」；`types.ts` / `index.ts` / `center.ts` 注册 `frame*` API、`FrameBootstrap`、`EVENTS.FRAME`；`center.ts` 经 `FrameModule` 装配，保持 ≤ 500 行；不新增权限、命令或关键词，版本保持 `1.1.1`。

## 行为与默认值

### 机型与壳缓存

- 机型表共 17 款（苹果 9、小米 2、华为 2、vivo / OPPO / 荣耀 / 一加 各 1），每款 3–5 个配色；品牌顺序固定 `苹果 / 小米 / 华为 / vivo / OPPO / 荣耀 / 一加`。默认 `PhoneModel.standard()`（清单首机型首配色）。
- 选择记忆在 core 存储 `protect.phone`，存 `PhoneModel.key`（`机型 id/配色名`），读取时按机型表校验回退。
- 壳图 key 为 `<机型 id>_<配色序号>[_横]`（如 `iphone16pro_1_横`），只接受清单机型与有效配色序号；文件存 `ctx.paths.data/frames/<key>.png`。
- 窗口在 Canvas 上画出壳图并转 PNG base64，调用 `frameSaveFrame({ key, data })`；core 校验 key、PNG 头与尺寸必须等于当前机型的 `frameWidth × frameHeight`（base64 ≤ 32MB、字节 ≤ 24MB），先写同目录独占临时文件再改名覆盖；运行前 `requirePhoneFrame` 再确认文件存在且尺寸正确，缺失 / 损坏给中文结论。
- 每张图片或每段视频先用媒体探测读取显示宽高，按 `orientedFor(displayWidth, displayHeight)` 决定竖放 / 横放（竖屏点坐标逆时针转 90°，屏幕与圆角一致）；图片拼贴按全部图片是否都横放决定外框方向，视频拼贴固定竖放外框作为画布。

### 模式与输出

- 单个（默认）/ 拼贴。拖入或选择图片、视频、文件夹后按扩展名自动分类（文件夹递归最多 3 层、500 个文件，按文件名自然排序，跳过隐藏项；文件夹内不支持的项静默忽略、不计入 `skipped`，仅顶层不支持的路径、不存在的路径与不可读目录计入 `skipped`，与参考一致）。图片支持常见图片格式（不含 HEIC），视频支持常见视频格式。
- 单个图片：按屏幕宽高等比放大裁切铺满 + 圆角遮罩 + 透明底叠壳，输出 PNG；生成后若文件 ≥ 约 1.95MB（`kFramedImageTargetBytes`）最多循环缩小 8 次：首轮比例 `√(目标/当前字节)×0.9`（无下限），后续固定 `0.8`，直到小于目标或次数用尽；超 8 次仍大不报错。命名 `已加壳_原名_YYYYMMDDHHMMSS.png`，写入保存位置（默认桌面，桌面不存在时用户目录；可自选文件夹或改回默认），冲突自动补 `_1`、`_2`…。
- 多个图片（单个模式）：保存位置下新建 `非丨已处理完毕_YYYYMMDDHHMMSS/`，逐张输出 `已加壳_原名_时间.png`（批内重名 `_1`…）；单张失败跳过并在结果中说明，全部失败时清理空文件夹。
- 单个视频：逐帧经圆角遮罩与壳图叠合，输出透明 `.mov`；透明编码优先 `hevcQuality`（HEVC VideoToolbox、`bgra`、`alpha_quality 0.9`、`q:v 60`、`tag hvc1`），其次 `hevcBitrate`（`b:v 8M`），否则回退 `prores_ks 4444`（首轮长边不超过 1280、`q:v 24`、`alpha_bits 8`），能力在一次运行会话内探测一次并缓存；音轨优先 `-c:a copy`，失败自动改用 AAC 128k 重试；按探测到的视频流时长与起点偏移用 `-t` 截断（`videoDuration` 先取 `-i` 日志的视频流级 `DURATION`，常见 MP4 / MOV 缺失时补跑 `-map 0:V:0 -c copy -f null -` 测流时长，失败再回退容器时长；`videoStartOffset` 仅来自流级 `start` 元数据，常见 MP4 缺省为 0，属于已知限制）；命名 `已加壳_原名_时间.mov`，写入保存位置。
- 多个视频（单个模式）：新建 `视频丨已处理完毕_YYYYMMDDHHMMSS/`，逐条输出 `已加壳_原名_时间.mov`（批内重名 `_1`…）；读不了 / 没有画面的视频跳过并写入提示与失败说明。
- HDR：探测到输入为 HLG / PQ 时，先用 `hdrToSdrTestArgs` 试编一次（会话内缓存）；可用则对每路视频在滤镜链前转 SDR（`zscale` + `tonemap` 等），不可用则不转色（按普通画面处理，可能偏色）。单个视频与视频拼贴共用这条判断。
- 图片拼贴（2 张起）：先给每张图套上同一部手机外框，再按布局拼成一张 PNG；2–3 张且外框竖放时横排、横放时上下排，≥4 张按 `ceil(√n)` 网格，间隔 50px。原尺寸拼出像素超过 `kCollageMaxPixels`（2e8）时直接报结论，提示选“压缩”或分几批；选择压缩时先按 `kCollageCompressPixels`（1.6e7）等比缩小重拼，若仍超过 `kCollageTargetBytes`（2MB×0.95）最多缩小 6 次（`collageShrink` 首轮 `max(√(目标/当前字节)×0.9, 0.5)` 带 0.5 下限，后续按目标计算无下限），仍超 2MB 时在结果提示中说明。命名 `已加壳_组合_时间.png`，直接写入保存位置（冲突 `_1`…）。
- 压缩询问：拼贴模式下拖入 / 选择 ≥2 张图片时，窗口先弹出「压缩组合图片？」对话框（不压缩为默认焦点，关闭 / 遮罩不开始），选择后带 `compress` 开始运行；单图与视频不询问。
- 视频拼贴（2–4 个）：按数量与画面比例布局（2 个上下居中、3 个上一 下二、4 个田字格，间隔 10px，宽高偶数，屏幕偏移内加壳并逐格圆角），同一背景尺寸渲染一路合成输出，无音轨（`-an`）；时长取输入视频中最长一路，帧率取输入中最大有效帧率（clamp 1–120 且 ≤60，缺省 30）；非 2–4 个报错含「视频拼贴功能支持 2–4 个视频」与当前数量；命名 `视频拼贴_时间.mov`，直接写入保存位置（冲突 `_1`…）；透明编码与 HDR 规则同单个视频。
- 结果：`FrameResult` 含结果文件夹 `folder` / `folderName`（仅当全部成品位于本次新建的批量目录时才回填，直接写入保存根目录的单图 / 单视频 / 拼贴留空）、输出清单（图片 / 视频）、失败项（名称 + 结论，页面最多展示前 3 条并显示剩余数量）、提示（跳过项、压缩仍超 2MB 等）；结果卡在无批量目录时标题用单个成品文件名或「已加壳」，每个成品仍可在访达中显示；取消后不保留本次已写出的成品与新建空文件夹，页面提示「已停止」；运行期间拒绝其他修改（含机型与模式修改，均不改变状态，提示「正在加壳，请稍等。」）。
- 交互：拖入自动处理（按类型分流，无法取路径时提示改走选择按钮）；开始后窗口显示「正在准备外框…」并在运行前确保当前机型的竖 / 横壳图已上传；发起运行后窗口保持忙状态直到收到 core 的 `running` / 终态事件（事件迟到时兜底刷新一次状态并解除，异常 / 取消 / 完成 / 卸载均复位），core 进度 `progress` 为 0..1，页面换算百分比；运行中可停止；结束后出现结果卡与「按这个再出一张」（沿用上次拖入或选择按钮选中的源路径与设置重跑，选择按钮成功后写入源路径缓存，取消、空文件夹或无可用文件保留上次缓存；当前机型 / 模式与缓存不同时显示）；结果文件可在访达中显示（`revealFramePath` 只允许本次结果内路径）。

## API 与事件

- 事件 `qj:frame`：`FrameState`（`modelKey`、`mode`、`outputName`、`pending` 计数摘要、`running`、`progress` 0..1、`message`、`result`；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `FrameBootstrap`：`{ state: FrameState }`。
- 12 个 `frame*` API：`frameBootstrap`、`framePick`（`images` / `videos` / `folder`）、`frameCollectPaths`、`frameSetModel`、`frameSetMode`、`frameSaveFrame`（`{ key, data }`，壳图 PNG base64）、`framePickOutput`、`frameSetOutput`、`frameRun`（`{ compress? }`）、`frameCancel`、`frameClearResult`、`frameRevealPath`。
- 共享类型见 `src-dashou/contracts/frame.ts`（`FrameMode`、`FramePickKind`、`FrameSaveFrameInput`、`FrameCollectResult`（含源 `paths`）、`FrameResultOutput`、`FrameResultError`、`FrameResult`、`FramePendingView`、`FrameState`、`FrameBootstrap` 等）；窗口侧 `useApi` 不传 `_ctx`。`FrameService` 挂载在 `Center.frame`，方法经 `features/frame/ipc.ts` 暴露给 `center.ts`，不改 `pick.ts`。

## 与飞剪 / parity-plan 的差异

- 壳绘制在轻剪由窗口 Canvas 2D 完成并上传给 core 校验落盘（飞剪在应用内直接现画并经缓存给 ffmpeg），缓存的 key、路径与临时文件原子改名方式一致；窗口 Canvas 还需在视频任务开始前上传对应竖 / 横壳图。
- 视频拼贴总时长按飞剪源码取输入视频中最长的（`videoDuration ?? duration` 的最大值），与 `parity-plan.md` 验收文字里的「总时长=最短」不一致，按参考工程行为实现；轻剪在流级 `DURATION` 缺失时补测视频流自身时长，比仅读 `-i` 日志更贴近飞剪的探测结果，补测失败回退容器时长；`videoStartOffset` 仍只解析日志流级 `start` 元数据（常见 MP4 缺省 0，已知限制）。
- 错误文案按 parity-plan 为「视频拼贴功能支持 2–4 个视频」（飞剪原文为无空格的 `2-4`），运行时在本条后补充「当前选了 N 个。」。
- 取消时清理本次已写出的成品与新建空文件夹（飞剪保留已完成项），与 parity-plan「取消无残留」一致。
- 不复制文案到剪贴板，因此窗口不新增剪贴板权限；`plugin.json` 保持版本 `1.1.1` 与原有权限 / 命令 / 关键词。
- 机型数据放在共享契约 `src-dashou/contracts/frame-phone*.ts`（窗口 `pages/frame/lib/phoneSpec.ts` 只做重导出），避免 Canvas 绘制与 core 校验各维护一份；测试与规则均针对共享表。

## 测试与未验证项

- 单测（`node --test`，新增 21 项）：
  - `src-dashou/features/frame/rules.test.ts`（16 项）
  - `src-dashou/features/frame/probe.test.ts`（2 项）：`rules.test.ts` 覆盖机型数据与布局合法（iPhone 16 Pro 1326×2742、屏幕 (58,58,1210,2626)、圆角 188；所有机型 / 配色竖横合法）、横放坐标换算、机型清单唯一性与品牌顺序 / key 解析、壳图 key 校验与颜色换算；图片 / 视频扩展名判断；图片拼贴布局与参数（含缩小分支）、视频拼贴布局（2 / 3 / 4 与越界报错）与参数（圆角贴格、`eof_action=pass`、HDR 逐路、无音轨、fps clamp）；输出命名（单图 / 单视频 / 批量文件夹 / 组合 / 视频拼贴）；体积压缩比例（单图 1.95MB 目标、拼贴 2MB×0.95 目标与首轮下限）；圆角蒙版 `geq` 表达式与单图滤镜链、单视频参数（ProRes / HEVC、音频拷贝与 AAC 回退、时长截断）；透明编码参数与试编（无 faststart）、HDR 识别与滤镜 / 试编、帧率解析与 PNG 尺寸校验、探测日志解析（时长 / 尺寸 / HDR / 分数帧率）。`probe.test.ts` 覆盖容器日志缺流级 `DURATION` 时补测视频流时长、已有流级时长不重复测、补测失败回退容器时长、单视频 `-t` 截断参数与视频拼贴背景时长取最长一路。
  - `src-dashou/features/frame/collect.test.ts`（3 项）：文件收集（顶层不支持 / 不存在计入 `skipped`，文件夹内不支持与隐藏项忽略、自然排序、选择源路径返回所选文件夹本身）；选择 / 拖入重做缓存（成功写源路径与机型 / 模式 key，取消、空文件夹与仅跳过时保留上次缓存，`frameCanRedo` 判定）；结果文件夹与标题（仅本次新建批量目录回填 `folder`，直接输出留空，标题按文件名或「已加壳」）。
- 尚未验证：
  - 宿主 ffmpeg 对透明视频编码的真实支持：HEVC VideoToolbox `bgra` 透明通道与 ProRes 4444 回退的成功率、输出 `.mov` 在 QuickTime / Finder / 剪辑软件中的透明识别，以及探测试编在当前机器的实际结果。
  - HDR 转 SDR（`zscale` / `tonemap`）在当前宿主 ffmpeg 上是否可用及降级后的实际画面。
  - 窗口 Canvas 2D 壳图绘制的真实观感（金属渐变、挖孔 / 药丸、侧键、天线、透明屏幕与横放摄像头朝左）、PNG 尺寸 / 透明通道与核心校验的实机联动。
  - 真实 ffmpeg 套壳流程：单图圆角裁切对齐、无白边 / 错位、相册方向（EXIF）识别、视频套壳逐帧、视频拼贴时长 / 同步 / 透明背景与 20 分钟超时、音轨拷贝失败回退 AAC、各失败路径的中文结论。
  - 视频流时长补测在常见 MP4 / MOV 上依赖宿主 ffmpeg 执行 `-map 0:V:0 -c copy -f null -`（60 秒超时，失败回退容器时长）；非 0 `videoStartOffset` 仅覆盖日志带流级 `start` 的容器，常见 MP4 仍按 0 处理。
  - 浏览器 mock 仅覆盖页面状态、预览、压缩询问与结果展示，不含真实 Canvas 壳上传与 ffmpeg。
