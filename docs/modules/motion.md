# 运镜

运镜页把截图或录屏做成带镜头运动的 3D 视频：看哪里、怎么动都按规则判断（截图找字块，录屏追鼠标与画面变化），不调用 AI。截图可点选重点位置并改样式 / 幅度 / 节奏 / 外观，取景器实时回放 6fps 小图与镜头轨迹，按快门逐条出片。入口为首页「包装」分组里的「运镜」tile，路由 `/motion`。

## 入口与文件

- 窗口页面：
  - `src/pages/motion/MotionPage.vue`：运镜相机式卡片（顶部工具条、取景器、风格拨盘、底部控制栏）、提示与结果；组件 `ViewerStage.vue`（CSS 3D 取景器：对齐小图序列回放、截图浮起重点块、点击加 / 删重点、取景器内滚轮切样式与上下拖动切幅度）、`ViewerOverlay.vue`（取景器空态 / 分析进度 / 准备中 / 错误 / 操作提示）、`AmpMeter.vue`（取景器右侧竖排「强 / 中 / 轻」幅度条）、`StyleDial.vue`（水平风格拨盘：居中当前样式与圆点、点击 / 滚轮 / 拖动切换）、`StyleBar.vue`（底部：外观圆点、圆形快门、文件名 + 清空、保存位置菜单）、`SelectChip.vue`（通用下拉胶囊，用于节奏与保存位置）、`FocusOverlay.vue`（重点框、序号与点击光圈）、`MotionResult.vue`（结果卡、打开文件夹 / 打开 / 访达显示）。
  - `src/pages/motion/useMotionPage.ts` / `lib.ts` / `motion.css`：页面逻辑与结论文案、取景器投影与反算数学（与随包程序取景几何对齐）、样式。
  - `src/stores/motion.ts`：订阅 `qj:motion`（事件里 `hasPreview` 就绪或分析结束且无预览时拉 `motionBootstrap` 同步后台结果，`viewSyncing` 期间保持 busy）、bootstrap、预览帧按需缓存（最多 48 帧）、乐观更新与失败回滚、选择 / 拖入 / 清空 / 改选项 / 点重点 / 保存位置 / 出片 / 停止 / 清结果 / 显示。
- core：
  - `src-dashou/contracts/motion.ts`：共享类型（`MotionState`、选项 / 计划 / 预览 / 结果 / 事件 `qj:motion` 契约）、进度行解析 `parseMotionProgressLine`、预览帧序号映射 `motionFrameIndex`（preview 帧号先换算成片帧号再查 `timeMap`）、取景器浮起层配对 `matchMotionViewerLayers`。
  - `src-dashou/features/motion/rules.ts`：样式 / 幅度 / 曲线 / 外观表与默认值、样式→自动曲线映射、输入类型与扩展名、选项归一化、截图时长 `min(10, max(6, 3.2 + 2.2 * blocks))`、点重点（框 0.28 宽、zoom clamp 1.15–2.4、最多 6 处、命中删除）、命名 `原名_运镜_样式.ext` 与冲突 `_1`…、总进度折算、错误结论映射（含尺寸不支持结论）、preview JSON 严格解析、小图路径与帧序号、探测判定 `motionProbeOk`（退出码 2 + 中文用法，取消 / 超时不可用）与截图标尺 `motionStillSize` / `motionStillScaleFilter`（最长边 1600）。
  - `src-dashou/features/motion/sidecar.ts`：`MotionSidecar` 用 `ctx.shell.spawn('binaries/yunjing', ...)` 启动随包程序（macOS Swift / Windows C++），按 `pid` 收 `shell:stdout/stderr/exit`，逐行解析 `分析 0.x` / `进度 0.x`，取消时 kill 进程；探测按 `--help` 约定判定（退出码 2 且 stderr 含「运镜」「用法」，超 6 秒 / 取消 / 输出不符即不可用），探测不查询宿主工具路径、不触发 ffmpeg 下载；Windows 正式运行前动态读取宿主 `ctx.ffmpeg` 并调用 `paths()`（宿主 `plugin:ffmpeg|paths`），把 `ffmpeg` 与非空 `ffprobe` 路径经 `YUNJING_FFMPEG` / `YUNJING_FFPROBE` 注入子进程环境，失败给中文结论「视频处理组件不可用，请在设置里指定或重新下载。」；旧宿主无该成员时按空环境继续（依赖自身同目录 / PATH 查找），启动失败给中文结论。
  - `src-dashou/features/motion/prepare.ts`：`MotionPreparer` 负责预览流水线——录屏并行做 `plan` 分析与宿主 ffmpeg 抽 6fps 960 宽小图，再 `preview --fps 6`；截图走 `preview --still` 摆正并读回摆正画面，未产出摆正 PNG 时所有图片格式（含 png/jpg/webp）统一由宿主 ffmpeg 抽首帧并缩到最长边 1600（取消信号传入读图与 ffmpeg）；`open` 只同步准备排在前面的截图，遇到录屏转 `prepareRemaining` 在后台继续（`openToken` 作废旧批次，`clear` / `abort` 时递增）；改选项 / 点重点后写 `--plan` 重出预览（点重点带 `--retime yes`，重出失败时方案回滚到取景器当前显示的那份）；按 `generation` + 帧序号从临时目录按需读单帧 JPEG；清理 1 天前临时目录。
  - `src-dashou/features/motion/service.ts` / `output.ts` / `settings.ts` / `reveal.ts` / `ipc.ts` / `module.ts`：`MotionService` 状态、可用性探测、文件收集与拖入、选项持久化（`motion.style` / `motion.amp` / `motion.curve` / `motion.look`）、按快门冻结设置与输出目录逐条 `render`、临时名写盘后原子改名、进度事件节流 120ms、取消与结果白名单；`output.ts` 保存位置白名单；`MotionModule` 经 `ipc.ts` 暴露 14 个 `motion*` 方法挂在 `Center.motion`。
- 随包 macOS Swift 程序 `sidecar-yunjing/`（SwiftPM 包名 `yunjing`，与 `sidecar/` 同级，不进 git 的构建产物）：
  - `Package.swift`、`Sources/yunjing/{Analyze,Choreo,Focus,Media,Motion,Plan,Stage}.swift`：原样复用飞剪 `native/yunjing` 的分析、焦点、运镜编排与 SceneKit 舞台（含景深 / 运动模糊多采样平均）。
  - `Sources/yunjing/Render.swift`：`Renderer` 保留 SceneKit + Metal；`Encoder` 由外部 ffmpeg 改为 AVFoundation `AVAssetWriter`（初始化写盘 / 创建 writer 失败统一包装为「编码失败：…」，尺寸不被编码器接受给尺寸结论）。
  - `Sources/yunjing/main.swift`：同一 CLI 协议（`plan | preview | render` 与选项；已移除 `--ffmpeg`，传入报「不认识的选项 --ffmpeg」并以退出码 2 退出）。
- 随包 Windows C++ 程序 `sidecar-yunjing-win/`（移植自飞剪 `native/yunjing_win`，CMake C++17）：
  - `CMakeLists.txt`、`src/{main,analyze,focus,json,media,media_probe,motion,plan,process,render,resample,stage}.{h,cpp}`：Direct3D 11 + WIC 加载与渲染，外部 ffmpeg 编码；`/MT /O2` 编入运行库，`resample.cpp` 放开 `/fp:fast`，链接 `d3d11 dxgi d3dcompiler windowscodecs ole32 shell32`。
  - `src/process.cpp` 的 `findTool`：ffmpeg 依次查 `YUNJING_FFMPEG` → `yunjing.exe` 同目录 → PATH；ffprobe 依次查 `YUNJING_FFPROBE` → `YUNJING_FFMPEG` 同目录的 `ffprobe.exe` → `yunjing.exe` 同目录 → PATH；ffmpeg 缺失报纯中文，ffprobe 缺失返回空串。`Child` 子进程继承当前环境（不另传环境块），使用 Job Object 让随包程序退出时一并关闭工具子进程。
  - `src/media_probe.cpp`：没有 ffprobe 时用 `ffmpeg -i` 日志解析首个视频流的宽高、fps、全色度像素格式、颜色矩阵与 90° 旋转，读取容器时长写入 `fileDuration`，`duration` 仍留 0 交由分析阶段按最后帧补全；无视频流按「没有画面 / 读不了」报中文结论。
  - `src/main.cpp`：与 macOS 版同一 CLI 协议（`--help` 退出码 2 且含「运镜」「用法」；`--ffmpeg` 按未知选项退出 2；`plan | preview | render` 与各选项一致）。
- 首页入口与公共改动：`src/router/index.ts` 增加 `/motion`；`HomePage.vue` / `ModuleGrid.vue` 开放第 11 个模块「运镜」（此时第 12 个「审片」尚为占位）；`types.ts` / `index.ts` / `center.ts` 注册 `motion*` API、`MotionBootstrap`、`EVENTS.MOTION`；`plugin.json` 在 `bundle.externalBin` 声明 `"binaries/yunjing"`，版本保持 `1.1.1`，不动命令 / 关键词 / 权限；`center.ts` 经 `MotionModule` 装配，当时保持 499 行（后续加入审片后为 492 行，仍 ≤ 500）。

## 行为与默认值

### 输入与取景器

- 支持图片：`png/jpg/jpeg/webp/heic/bmp/tif/tiff`；录屏：`mp4/mov/m4v`（大小写不敏感）。拖入或系统选择（可多选）后按类型分流；顶层不支持 / 不存在 / 非文件计入 `skipped`，全不可用给「这些文件不支持或读不了，请换截图或录屏再试。」；多个文件依次尝试预览，取景器显示第一个可读文件，其余只在出片时逐条处理。读不了给结论（如「读不了这张图，可能坏了；别的软件打得开的话，转成 PNG 再拖进来」），不露路径与英文错误。
- 选择 / 拖入接口不等录屏分析：排在前面的截图同步准备（很快），一旦遇到录屏立即返回（`view` 为 null、`failed` 为 0），`plan` 分析、6fps 抽帧与 `preview` 在后台继续，避免超过宿主 `plugin:api` 调用的 30 秒超时；进度经 `qj:motion` 的 `analyzing` 0..1 回传。后台准备好或失败后 core 强制发一次状态事件，窗口订阅到 `hasPreview` 就绪（或 `analyzing` 从非空变 null 且无预览）再调 `motionBootstrap` 拉取新 `view` / `viewError`；同步期间 `busy` 保持为真，界面不闪空态。`motionClearFiles` / `shutdown` 会中止后台准备（`openToken` 失效 + 终止当前进程）。
- 启动时 `init()` 探测随包程序是否可用（`--help`，6 秒超时；按 CLI 约定退出码 2 且 stderr 含「运镜」「用法」才算可用，超时 / 取消 / 其他输出均判不可用），探测结束前页面显示加载卡片，不可用显示「运镜组件不可用，请重新安装轻剪。」与不可用卡片。
- 取景器数据：截图由 `preview --still` 摆正并读回画面；未产出摆正 PNG 时所有图片格式（含 png/jpg/jpeg/webp/bmp/tif）统一用宿主 ffmpeg 抽首帧并缩到最长边 1600（`scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease`），取消信号同时终止读图与 ffmpeg；录屏并行 `plan` 分析（进度回传 `analyzing` 0..1）与抽 6fps、960 宽 JPEG 小图，再由 `preview --fps 6` 给出每帧镜头动作 `[u,v,Z,yaw,pitch,roll,bob]`（`layers` 时每块再带 `[lift,scale,pull,dim]`）。
- 取景器播放：与飞剪同一套几何（画板宽 2.0、半视角 0.36、原距 3.25、前移 0.009；投影到容器，循环时长 `duration + 0.8` 秒），按 6fps 帧号向 core 调 `motionFrame({ index, generation })` 取当前小图（核心按需读临时目录单帧，base64 JPEG，不整包传大文件）；截图模式用摆正画面叠重点框与点击光圈。
- 重点交互（仅截图）：点画面添加一处重点（框宽 0.28、高度按画面比例 `clamp(w*aspect*9/16, 0.12, 0.5)`，`u/v` 夹在框内，zoom = `clamp(1/(w*1.35), 1.15, 2.4)`），点已有重点框内删除；最多 6 处。修改后带 `--plan` 与 `--retime yes` 让 sidecar 按新顺序重排时间并重出预览；重出失败时把方案回滚到取景器当前显示的那份。点空白 / 无效坐标不改。

### 运镜页界面与交互

- 顶部工具条：左侧「选择截图或录屏」按钮（打开系统多选，忙时禁用），右侧「节奏 自动」胶囊菜单（纵向展开在右下方，列出六种曲线，当前项带对勾，点外部或按 Esc 关闭）。
- 取景器：圆角卡片，底色跟随外观（深色深色渐变、浅色浅灰、透明棋盘格）；空态提示拖入或选文件，录屏分析显示进度条与百分比，准备预览时显示「正在准备画面…」，读图失败显示结论与重试提示；有画面时底部显示操作提示。取景器内滚轮按 160ms 节流逐条切换样式（闪一下当前样式名，1.1s 动画），上下拖动按 36px 一档切换幅度（轻 / 中 / 强）；运行中左上角显示「● 正在出片 N%」，拖入文件时显示松手遮罩。
- 右侧幅度条：竖排「强 / 中 / 轻」（自上而下越来越轻），当前项实心圆；平时半透明，鼠标进入取景器或拖入时提亮；点击切换幅度。
- 风格拨盘：取景器下方水平排列 10 种样式，当前样式居中且为强调色加粗，下方带小圆点，两侧渐隐；点击、滚轮（160ms 节流）或左右拖动（42px 一档）切换，切换带 280ms 平移动画。忙时整体禁用。
- 底部控制栏：左侧三枚外观圆点（深色 / 浅色 / 透明，当前项带强调色圆环），中间圆形快门（外圈显示进度，可出片时按快门出片，运行中变红色停止块并显示进度环，无预览时禁用），右侧上方为当前文件名与清空按钮（运行中隐藏清空），下方为保存位置胶囊菜单（「桌面」或所选文件夹名，菜单向上展开，含「桌面」与「选择其他文件夹…」）。
- 所有下拉、菜单与状态提示只用结论式中文，不暴露技术细节；外观与深浅色 token 均走 `--fj-*` 变量，同时适配浅色 / 深色模式。

### 默认值与选项

| 项目 | 取值 | 说明 |
|---|---|---|
| 样式 | 平推、侧滑、立起、悬浮、拉远揭示、聚光、放大镜、分层浮起、甩镜、跳切 | 默认 `侧滑` |
| 幅度 | 轻、中、强 | 默认 `轻`；对应 tilt / push / zmax 参数 |
| 节奏曲线 | 自动、柔和、利落、弹性、匀速、甩 | 默认 `自动`，按样式映射：平推 / 侧滑 / 悬浮 / 拉远揭示 / 放大镜 / 跳切→柔和，立起 / 聚光→利落，分层浮起→弹性，甩镜→甩 |
| 外观 | 深色、浅色、透明 | 默认 `深色`；浅色底带影、深色渐变底出 `.mp4`，透明底出 ProRes 4444 `.mov` |
| 截图时长 | `min(10, max(6, 3.2 + 2.2 * blocks.count))` | 按找到的字块数定，与 CLI 默认一致（修改重点后重排） |
| 成片尺寸 / 采样 | 1920×1080 / `--samples 16` | CLI 默认；每帧叠多次偏移采样做景深与运动模糊 |

- 选项改动保存到 core 存储并在已有预览时重出 `preview`（外观改动只影响渲染，不重出预览）；出片时冻结样式 / 幅度 / 曲线 / 外观与保存位置，运行中拒绝其它修改（「正在出片，请稍等。」）。
- 保存位置默认桌面（不存在时用户主目录），可自选文件夹（白名单）或改回默认；结果保存位置名显示在页面。

### 出片、进度与结果

- 按快门后逐条处理：第一个可读文件若与当前预览对应则把取景器改过的方案写为 `--plan` 传入 `render`，其余用文件自身分析；参数还带 `--style/--amp/--curve/--look`。
- 输出先写同目录 `非剪写入中_` 临时文件再原子改名（`writeOutput`），命名 `原名_运镜_样式.mp4`（`透明` 为 `.mov`），冲突自动 `_1`、`_2`…（大小写不敏感、避开本批已预留名字）。
- 进度：分析阶段 `分析` 占总进度 30%，渲染阶段 `进度` 对录屏占余下 70%、对截图占 100%（单条内归一后按批次均分）；core `progress` 0..1，非强制事件节流 120ms，阶段切换与终态强制发；页面标题栏与快门显示进度，运行中快门变停止。
- 取消：abort 当前 `render` 进程（kill 并清临时目录），结果标记 `canceled`，保留已出成品；结果卡显示「已停止」（单条为「已停止：成品名」）或「已出片 N 条」并提示先出了几条（多文件只出 1 条也按「已出片 1 条」）；临时目录 `ctx.paths.temp/qingjian-yunjing/<uuid>/` 在启动清理 1 天前旧目录、卸载时删除本次工作目录。
- 单条失败不中断其它文件，结果记录错误项（页面最多展示前 3 条与剩余数量）；错误结论映射：显卡 / Metal 不支持→「这台电脑的显卡不支持 3D 运镜。」，读图失败→对应截图提示，尺寸不被接受→「这个尺寸出不了片，请换小一点再试。」，写盘失败（含编码器初始化 / 权限错误）→「成片没有存下来，请检查磁盘空间后重试。」，其余英文 / 路径错误统一转中文结论。
- 结果卡：单条用成品名（取消时为「已停止：成品名」），多文件即使取消只出 1 条也显示「已出片 1 条」；无成品显示「已停止」或「这次没有生成成品」；输出项可「打开」或「在访达中显示」，「打开文件夹」真正打开本次结果目录（结果白名单仅允许本次 `outputs` 与本次结果目录，路径经 `fsConclusion` 映射中文结论）；取消时若已出若干条仍可打开。

## 随包运镜程序（`sidecar-yunjing` / `sidecar-yunjing-win`）

### CLI 协议

```text
yunjing plan <录屏或截图> [选项] [--out 方案.json]
yunjing preview <录屏或截图 | 方案.json> [选项] [--fps 30] [--out 预览.json]
yunjing render <录屏或截图 | 方案.json> --out 成片.mp4|.mov [选项]
```

选项：`--style`（默认侧滑）、`--amp`（默认轻）、`--curve`（默认自动）、`--look`（默认深色；透明出 `.mov`）、`--sec`、`--size`（默认 `1920x1080`，各边 ≥64）、`--samples`（默认 16）、`--plan`、`--fps`、`--retime`、`--still`（截图方向标记时另存摆正 PNG）。`--ffmpeg` 已移除且不再兼容：按选项形式传入（带值，如 `--ffmpeg <路径>`）会按未知选项退出，退出码 2，提示「不认识的选项 --ffmpeg」；写在末尾没带值时先报「--ffmpeg 后面要跟一个值」，退出码同样是 2。

Windows 版工具查找不经过 CLI 选项：宿主 core 在正式 `plan` / `preview` / `render` 前通过 `ctx.ffmpeg.paths()`（宿主 `plugin:ffmpeg|paths`）取得宿主已配置 / 已下载的 `ffmpeg` 与可选 `ffprobe` 路径并注入 `YUNJING_FFMPEG` / `YUNJING_FFPROBE` 环境变量，再按环境变量 → 程序同目录 → PATH 查找；宿主未提供路径时仍可按自身同目录 / PATH 找到，找不到 ffmpeg 报「视频处理组件不可用，请在设置里指定或重新下载。」（纯中文，界面只展示结论）。ffprobe 缺失不报错，改由 `ffmpeg -i` 日志解析视频信息兜底（分辨率、fps、像素格式 / 颜色矩阵、旋转与容器时长；`duration` 由分析阶段补全）。`probe()` 的 `--help` 不查询宿主路径、不触发 ffmpeg 下载。

- `plan`：输出漂亮格式（prettyPrinted、键排序、不转义斜杠）的方案 JSON，含 `source/kind/width/height/duration/fps/timeMap?/focus/clicks?/style/amp/curve/look`；对同一输入两次输出字节一致（spike 已验证）。
- `preview`：输出 `{ plan, fps, layers, frames }`，每帧为镜头与各层动作数字数组；不渲染、很快，直接写到 stdout 或 `--out`。
- `render`：逐帧输出 `进度 0.xxx`（百分比 0..1），录屏分析输出 `分析 0.xxx`（`plan` / `preview` 未给 `--out` 时进度写 stderr，避免混入 JSON）；`--out` 为必填。
- 退出码：参数 / 用法错误与已归类的可预期失败（`UsageError`）都写中文提示到 stderr 并退出 2，例如 `--help` 首行「运镜：…」含「用法」、未知选项（如 `--ffmpeg`）、`--size` 格式不对、读不了图 / 录屏没有画面、无 Metal（「这台电脑的显卡用不了 Metal，没法渲染 3D」）、尺寸编码器不接受、以及编码失败（`Render.swift` 把初始化写盘 / `AVAssetWriter` / 写帧 / `finishWriting` 错误统一包成「编码失败：…」，同样按退出码 2 退出）；其余未归类的意外错误走顶层兜底，stderr 写「出错了：…」并退出 1（cold path：如参数之外的系统级异常未包装成 `UsageError` 时）。`probe()` 以退出码 2 + stderr 含「运镜」「用法」判可用，6 秒超时 / 取消 / 输出不符判不可用；core 将 stderr 末行转成结论式中文文案，界面不出现 Metal 等技术词。

### 编码方案与差异（macOS Swift）

- `Render.swift` 保留 SceneKit + Metal 渲染与多次偏移采样平均（RGBA 不预乘输出），`Encoder` 改为 `AVAssetWriter`：
  - 不透明：`AVVideoCodecType.h264` + `.mp4`，写入 bt709 色彩属性（primaries / transfer / matrix），码率 `max(2 Mbps, 宽×高×fps/3)`，Profile High，关键帧间隔 `fps×2`。
  - 透明（`look=透明`）：`AVVideoCodecType.proRes4444` + `.mov`，不设压缩属性（ProRes 4444 不支持码率等属性），由编码器按质量处理；场景背景透明时输出带 alpha 的成片。
  - 像素缓冲统一 `kCVPixelFormatType_32BGRA` + `AVAssetWriterInputPixelBufferAdaptor`，用 vImage 通道置换把 RGBA 转 BGRA；`finishWriting` 用信号量同步收尾；创建输出目录 / 创建 `AVAssetWriter` / 写盘等初始化错误统一捕获并包成「编码失败：…」（其余 NSError 不直漏到界面），`canAdd` 不接受时给「这个尺寸出不了片，请换小一点再试。」。
- 与飞剪原 Encoder 的差异：不再起外部 ffmpeg，也不再接受 `--ffmpeg` 选项（传入按未知选项退出，属不兼容变更；不查 PATH / 常见路径）；H.264 由 ffmpeg `crf 18` 改为固定码率公式；ProRes 4444 由 `prores_ks` 参数改为 AVAssetWriter 自带编码器；无音轨（与飞剪运镜成片一致）；没有 ffmpeg 的 faststart / 色彩转换细节，改为 AVAssetWriter 的 mp4 / mov 封装与 H264 bt709 标签；ProRes 4444 输出体积明显更大（spike 640×360 7.6 秒约 13 MB），适合后期叠画面而非分发。
- 实际 spike 与 CLI 复验（本机 Apple Silicon，Metal 可用，SwiftPM 5.9 声明 / 本机 Swift 6 编译）：PNG 3200×2000 → `plan` 两次输出 `cmp` 一致（duration 7.6、2 个 focus、1920×1080 输入、fps 30、默认侧滑 / 轻 / 自动 / 深色）；`preview --style 侧滑 --amp 轻 --fps 6` 正常产出 JSON；`render --look 深色 --size 640x360 --samples 1` 约 0.78 秒输出 mp4，ffprobe 核对 H.264 / yuv420p / bt709 / 30fps / 7.6s / 228 帧 / 640×360；`render --style 聚光 --amp 中 --look 透明` 约 0.81 秒输出 `.mov`，ffprobe 为 ProRes 4444（yuva444p12le）/ 30fps / 7.6s / 228 帧 / 640×360，抽帧像素 (0,0) alpha 0、画面中心不透明（alpha 255），确认透明有效。测试录屏 960×600（源 4.0 秒 / 10fps / 40 帧）→ `plan` 打印 41 行 `分析` 进度并产出 `kind=video`：成片 `duration` 1.33 秒（分析对无重点片段快进后的输出时长），`timeMap` 40 项覆盖原片 0～3.857 秒，`preview --fps 6` 产出 8 帧正常 JSON。复验：`yunjing --help` 退出码 2、stderr 含「运镜」与「用法」且无 ffmpeg 字样；`yunjing plan <图> --ffmpeg <路径>` 退出码 2、stderr「不认识的选项 --ffmpeg」；同输入两次 `plan` 输出 `cmp` 一致；只读目录 `render` 因编码初始化失败包装为 `UsageError`，退出码 2、stderr 末行「编码失败：The file couldn’t be saved because you don’t have permission.」，经错误映射转为磁盘结论。

### Windows 版实现（`sidecar-yunjing-win`）

- 移植自飞剪 `native/yunjing_win`，渲染在 Direct3D 11 上完成（含着色器 / 景深与运动模糊采样、缩图重采样用 WIC 读图与自写数值循环），成片编码调用外部 ffmpeg；源文件清单与编译选项见 `sidecar-yunjing-win/CMakeLists.txt`。
- 与 macOS 版一致：同一 CLI 协议、样式 / 幅度 / 曲线 / 外观枚举与命名；无音轨；透明出 `.mov`（ProRes 4444）；进度行 `分析 x` / `进度 x` 与 `plan` / `preview` JSON 结构相同。
- 与 macOS 版的差异：编码与探测依赖外部 ffmpeg / ffprobe（由宿主路径接口注入或程序同目录 / PATH 获取）；无 ffprobe 时用 `ffmpeg -i` 日志兜底判定颜色矩阵、全色度与旋转；因此视频分析多一次 ffmpeg 启动，`plan` / `preview` 也会读取工具路径。
- 构建：需 Windows + Visual Studio MSVC 工具链 + CMake，执行 `pnpm build:sidecars:win`（脚本调用 `cargo build --target x86_64-pc-windows-msvc` 与 `cmake` 并在非 Windows 上报错），产物为 `src-dashou/binaries/qingjian-separate-windows-x64.exe` 与 `src-dashou/binaries/yunjing-windows-x64.exe`。**本机为 macOS，Windows 编译、D3D/WIC 渲染、宿主路径注入与实机出片均尚未验证。**

## API 与事件

- 事件 `qj:motion`：`MotionState`（`available` / `unavailable`、`style/amp/curve/look`、`outputName`、`files`、`previewIndex`、`hasPreview`、`analyzing`、`running`、`progress` 0..1、`message`、`result`；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `MotionBootstrap`：`{ state, view, viewError }`；`view` 为 `MotionPreviewView`（`preview`、`frameFps`=6、`frameCount`、`still` base64、`video`、`generation`）。
- 14 个 `motion*` API：
  - `motionBootstrap()` → `MotionBootstrap`
  - `motionPick()` → `MotionCollectResult`（系统多选截图 / 录屏；录屏预览在后台准备，返回时 `view` 可能为 null）
  - `motionCollectPaths({ paths })` → `MotionCollectResult`（拖入路径，同上）
  - `motionClearFiles()` → `void`（清空文件与预览）
  - `motionSetOptions({ style?, amp?, curve?, look? })` → `MotionViewResult`（`changed` 表示是否生效）
  - `motionToggleFocus({ u, v })` → `MotionViewResult`（截图点重点 / 删除）
  - `motionFrame({ index, generation? })` → `MotionFrameData | null`（取单帧 JPEG base64；`generation` 不匹配或越界返回 null）
  - `motionPickOutput()` → `string | null`、`motionSetOutput({ path? })` → `void`（保存位置）
  - `motionRun()` → `void`、`motionCancel()` → `void`、`motionClearResult()` → `void`
  - `motionOpenPath(path)` / `motionRevealPath(path)` → `void`（结果白名单内打开（含本次结果文件夹目录）/ 访达显示）
- 共享类型见 `src-dashou/contracts/motion.ts`；窗口 `useApi` 不传 `_ctx`。`MotionService` 挂载在 `Center.motion`，经 `features/motion/ipc.ts` 暴露，不改 `pick.ts`，预览选图走核心自己的 `dialog.open`。

## 权限与打包

- `src-dashou/plugin.json`：`platforms` 为 `["macos", "windows"]`，`bundle.externalBin` 为 `["binaries/qingjian-separate", "binaries/yunjing"]`；版本 `1.1.1`、命令、关键词、权限、CSP、窗口配置均未改。core 已有 `shell:allow-spawn` / `shell:allow-kill`、`dialog:allow-open`、`opener:allow-open-path` / `opener:allow-reveal-item-in-dir` 足够；窗口用已有 `img-src 'self' plugin: data: blob:` 显示 base64 画面，无需新权限；Windows 工具路径由 core 经宿主 `ctx.ffmpeg.paths()` 获取（宿主 `plugin:ffmpeg|paths` 复用 `ffmpeg:allow-run`，不执行进程、不触发下载），不新增插件权限。
- macOS 编译（仅开发机需要 Xcode 命令行工具，用户运行期不需要编译）：

```bash
pnpm build:yunjing
```

等价于：

```bash
swift build -c release --package-path sidecar-yunjing
cp sidecar-yunjing/.build/release/yunjing src-dashou/binaries/yunjing-macos-arm64
```

`pnpm plugin:build:mac` 会自动先执行 `pnpm build:sidecars`（Rust sidecar + 运镜 Swift）再构建前端并生成安装包；
原 `pnpm plugin:build` 已移除。

- Windows 编译（只能在 Windows 上用 MSVC + CMake 与 Rust `x86_64-pc-windows-msvc` 目标构建）：

```bash
pnpm plugin:build:win
```

该命令会先执行 `pnpm build:sidecars:win`（`node scripts/build-sidecars.mjs`）：
`cargo build --release --manifest-path sidecar/Cargo.toml --locked --target x86_64-pc-windows-msvc`
复制为 `qingjian-separate-windows-x64.exe`，再 `cmake -S sidecar-yunjing-win -B sidecar-yunjing-win/build -A x64`
与 `cmake --build ... --config Release --target yunjing` 复制为 `yunjing-windows-x64.exe`；随后
`dashou-plugin build --target windows-x64` 打包。脚本在非 Windows 平台直接报错。

- `Package.swift` 声明 `swift-tools-version:5.9`（SwiftPM 5.9 工具链即可，本机 Swift 6 编译通过）；
  Windows 工程为 C++17，`/MT` 静态编入运行库，D3D11 + WIC 渲染、外部 ffmpeg 编码。
- `src-dashou/binaries/yunjing-*`、`sidecar-yunjing/.build/` 与 `sidecar-yunjing-win/build/` 已在 `.gitignore`，
  不提交；插件加载器将 `binaries/yunjing` 解析为当前平台 / 架构变体，打包时按 `bundle.externalBin` 收集为 base 名。
  macOS 与 Windows 的实机打包收集均尚未验证（Windows 版另需先在 Windows 编译）。

## 测试与未验证项

- 单测：`src-dashou/features/motion/rules.test.ts`（11 项；当时并入 `pnpm test` 后共 35 个文件、253 项，加入审片与服务层测试后共 41 个文件、281 项）：输入类型与默认值、选项非法回退与自动曲线映射、截图时长 6–10 秒、点重点加 / 删 / 最多 6 处 / 框与 zoom 夹取、命名与透明 `.mov` / 冲突大小写不敏感加序号、进度行解析与总进度折算（含非法行）、错误结论映射（显卡 / 读图 / 尺寸 / 写盘 / 去路径 / 英文与空）、preview JSON 严格解析、录屏小图帧序号（preview 帧号换算成成片帧号后查 timeMap 不夹紧 / 超长夹紧 / 空数组回退 1:1 / 1:1 与边界）与小图路径、探测判定（退出码 2 + 中文用法；取消 / 超时 / 其他输出不可用）与截图标尺（最长边 1600 与 ffmpeg 缩放参数）、取景器浮起层按原 focus 索引配对（跳过无框项不压缩后续层）；命名与小图路径断言统一用 `node:path.join` 生成，Windows 反斜杠路径下同样通过。
- Swift 侧以命令行验证替代单元测试：`--help` 退出码 2 与用法、`--ffmpeg` 报未知选项、`plan` 同输入输出稳定 JSON、`preview` 产出合法 JSON、`render` 出片后 ffprobe 校验分辨率 / 时长 / 帧率 / 编码与透明 alpha、只读目录编码失败的 stderr 结论（见上节 spike 与复验结果）。
- 尚未验证：
  - 无 Metal 环境的真实提示路径（仅验证错误映射与代码分支；当前开发机 Metal 可用）。
  - 真机宿主内完整交互：拖入 / 系统选择、取景器连续回放、点重点后的取景器重排观感与重出失败回滚、按快门冻结、取消 kill 进程（含出片与预览读取取消）、打开结果文件夹 / 访达显示及权限放行。
  - 10 种样式各出成片的实际观感与耗时（spike 只抽查默认侧滑与聚光两种；`--samples 16` 默认采样下 1920×1080 的渲染耗时与内存占用未测）。
  - `.mov` 透明成片在剪辑软件中的实际导入与透明叠加效果（ffprobe 与抽帧 alpha 已验证，未在 NLE 试用）；浅色外观的成片效果未单独抽检。
  - 录屏完整流程（分析 → 预览 → 逐条渲染）在统一 UI 中的时间轴对齐、鼠标追踪 / 点击光圈表现与 5 秒成片验收。
  - 多文件混合输入时取景器只显示第一个可读文件，其余文件靠 render 自身分析（与飞剪一致）；HEIC / BMP / TIFF 截图的真实读取与摆正未逐一验。
  - CSS 3D 取景器是飞剪 SceneKit 场景的简化对齐投影（无真实景深 / 运动模糊与多层遮挡光影），仅用于预览镜头轨迹与叠加重点框，不代表成片逐像素效果；取景器循环节奏与点击光圈表现需真机确认。
  - 打包流程是否正确收集 `binaries/yunjing` 并重命名 / 补执行位尚未实机验证（macOS 与 Windows 均未实测）。
- Windows 版：C++ 工程尚未在 Windows / MSVC 编译；Direct3D 11 + WIC 渲染、外部 ffmpeg 编码、ffprobe 缺失时 `ffmpeg -i` 日志兜底解析、宿主 `plugin:ffmpeg|paths` / `ctx.ffmpeg.paths()` 路径注入、缺失工具的中文提示与 `plugin:build:win` 打包均未实机验证。
