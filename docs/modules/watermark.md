# 水印

第 8 个开放模块（路由 `/watermark`），把文字或图片水印叠到视频上：随机 / 固定九宫格 / 平铺三种摆法，可调颜色、边缘、加粗、不透明度、大小、倾角与显示节奏，带实时预览、样式预设与批量出片。

## 入口与文件

- 首页「包装」组「水印」tile（`soon: false`）→ `/watermark`；`HomePage` 的 `MODULE_ROUTES` 已加入 `watermark: '/watermark'`，首页 tip 展示水印；首页没有独立搜索关键词，本次改动不动 `plugin.json` 的关键词字段，也未新增宿主关键词。
- 窗口（`src/`）：
  - `pages/watermark/WatermarkPage.vue`：拖放 / 选择视频与文件夹、已选文件列表、文字与图片切换、预览、样式面板、保存位置、开始 / 停止 / 查看结果。
  - `pages/watermark/useWatermarkPage.ts`：页面状态与动作编排（拖放、导出位置、生成叠加图后开跑）。
  - `pages/watermark/useWatermarkPreview.ts`、`components/PreviewStage.vue`：抽帧预览，实时重绘，支持「换一帧」「看原大小 / 看全图」「恢复默认」。
  - `pages/watermark/components/StylePanel.vue` 与 `StyleLook.vue` / `StyleAdjust.vue` / `StylePlace.vue` / `StylePace.vue`：外观、调节、位置、节奏四个页签。
  - `pages/watermark/components/PresetsDialog.vue`、`ResultDialog.vue`、`FileList.vue`：样式预设、结果弹窗、文件列表。
  - `pages/watermark/lib.ts`：窗口侧工具（文件名 / 尺寸 / 时长展示、覆盖图 key、叠加图准备、`prepareOverlays`、导出位置说明等）。
  - `pages/watermark/lib/textWatermarkPng.ts`：Canvas 2D 文字水印渲染（无 `drawtext` 依赖），预览与成片共用同一套排版算法。
  - `pages/watermark/watermark.css`：页面与弹窗样式（只用设计令牌）。
  - `stores/watermark.ts`：水印 Pinia store，桥接 `qj:watermark` 与 `watermark*` API。
- core（`src-dashou/`）：
  - `contracts/watermark-style.ts`：样式 / 预设类型、默认值、选项表、校验收拢、字号 / 图片尺寸 / 周期 / 命名等纯规则（共享，无 Node 依赖）。
  - `contracts/watermark.ts`：窗口与 core 调用契约及共享类型重导出。
  - `features/watermark/rules.ts`：视频与图片类型、覆盖图 key 校验、命名与冲突、随机 / 固定位置表达式、滤镜图与编码参数、预览抽帧参数、PNG 尺寸读取、「看原大小」裁切、音频拷贝判定。
  - `features/watermark/render.ts`：单文件渲染（滤镜脚本兼容、硬件编码回退 CPU、音频拷贝失败回退 AAC、原子写入）。
  - `features/watermark/run.ts`：批量渲染流程（并发 1、进度、命名、取消清理）。
  - `features/watermark/prepare.ts`、`execute.ts`：开跑前校验与执行收尾。
  - `features/watermark/service.ts`：`WatermarkService` 状态、视频收集 / 扫描、样式 / 文本 / 预设、图片、覆盖图、预览、运行 / 取消 / 结果 / 显示。
  - `features/watermark/ipc.ts`：`watermark*` API 转调（`Center` 装配为 `watermarkIpc`，保持 `center.ts` ≤ 500 行）。
  - `features/watermark/probe.ts` / `scan.ts` / `image.ts` / `overlay.ts` / `preview.ts` / `settings.ts` / `output.ts` / `reveal.ts` / `view.ts`：媒体探测、自然排序并发扫描、图片读取、临时水印图存储（同 key 原子替换、写入失败转中文结论）、预览、设置持久化、导出目录与路径白名单、显示白名单、状态视图。
  - `features/watermark/rules.test.ts`、`render.test.ts`：22 项单测（12 + 10）。

## 功能与规则

- **输入**：视频 15 种扩展名（mp4 avi mov mkv wmv flv webm m4v mpeg mpg 3gp rmvb ts mts m2ts）；水印图片 png / jpg / jpeg / webp。文件或文件夹选择、拖入（拖入全为图片时给引导提示，不直接设置水印图）；扫描按文件名自然排序、并发 4，读不了 / 没有画面的视频跳过并在页面提示。
- **两种水印**：文字（窗口 Canvas 2D 渲染透明 PNG，不依赖 ffmpeg `drawtext`）或图片；切到图片保留文字配置，可换图或切回文字。
- **样式默认值**（与飞剪一致）：颜色 `#FFFFFF`、边缘阴影（无 / 描边 / 阴影）、不透明度 0.5（0.1–1）、大小 1（0.5–2.5）、倾角 21°（−45..45）、加粗否；摆法随机（右下为固定默认）、平铺密度适中（疏 5.0 / 适中 3.0 / 密 1.6 格距系数）；不常显否，浮现 2 秒（1–60）、隐去 3 秒（1–120）、周期 5 秒（不常显时为显示 + 隐藏）。越界值在读取 / 更新时收拢到合法区间。
- **位置**：
  - 固定九宫格：边距 `min(W,H) * 0.04`，贴边处 `clip` 在画面内；正中居中。
  - 随机：每周期按周期序号哈希（`st/ld/sin/floor/mod`）在两个方向独立取 0..1，落点限制在画面中间一带并 `clip`；随机位置固定时也给预览带回两个随机数。
  - 平铺：从左上角铺满，格距按密度系数，奇偶行半格错位，整帧水印图由窗口生成。
- **文字字号**：面积约画面 1/150，汉字宽按 1、其它字符按 0.55，行高 1.25；字号夹取 **12..400**（按飞剪 `watermark.dart` 源码实际范围；`docs/parity-plan.md` §2.8 的「12–120：400」为笔误，单测按 12..400 覆盖）。平铺时字号系数 ×0.6（`watermarkStyledFontSize`），旋转后包围盒不超过画面 90%；编排时按未旋转尺寸生成，旋转由 core 滤镜完成。
- **图片水印尺寸**：面积约画面 1/60 × 大小倍数（平铺 ×0.6），长边不超过短边 90%（平铺 45%），至少 1 像素；单独摆放由 core 缩放用户原图，平铺由窗口生成整帧 PNG。
- **滤镜链**：底图按显示比例还原并偶数化 `scale + setsar`；HDR 在能力已知且宿主带 `zscale` + `tonemap` 时转 SDR（否则不转色，可能有颜色偏差）；叠加滤镜做定时 `enable='lt(mod(t,cycle),show)'`、旋转（`rotate` 带透明包围盒 `rotw/roth`）、透明度（`colorchannelmixer=aa=…`）、平铺 `scale2ref` 与随机位置表达式；视频编码 `h264EncodeArgs(encoder, crf: 20)`（CPU 为 libx264 veryfast CRF 20，硬件编码器固定 5M / 8M / 10M 并自动回退 CPU）；音轨可拷贝（mp4 / mov 族且编解码允许）否则 AAC 192k；无音轨不带音频；mp4 族加 faststart；输出扩展名保留 mp4 / mov / mkv，其它一律 mp4。
- **命名与保存位置**：
  - 单文件：`名_水印_YYYYMMDD_HHMMSS.ext`，直接写入保存位置；重名追加 `_1`、`_2`…。
  - 批量：在保存位置下新建 `水印视频_YYYYMMDD_HHMMSS/`，每个文件为 `名_水印.ext`；批内重名（含大小写）追加 `_1`、`_2`…。
  - 保存位置默认桌面（桌面不存在时用户主目录），可自选（经 `PathAllowlist` 白名单）或改回默认；成品经原子写入，不覆盖已有文件与源视频，失败或取消清理本次产物与空文件夹。
- **预设与持久化**：最多 12 套、名称最多 12 个可见字符（空白折叠、trim、不拆半表情），同名替换、满额拒新但可换同名；只存样式，不存文字与图片。上次样式、预设与图片存于 `ctx.store`（键 `watermark.style` / `watermark.presets` / `watermark.image`）；图片持久化为 `{ path, width, height }` 元数据（兼容旧版的纯路径字符串），启动 `init` 不发起任何依赖窗口的 ffmpeg 探测，旧版纯路径在窗口就绪后的首次图片读取 / 预览 / 运行中按需补齐宽高并回写元数据；样式与预设写操作串行排队；读取容错并去重，坏项跳过。
- **预览**：core 从视频随机抽一帧（长边 ≤ 1280，看原大小时保留原尺寸），返回 JPEG base64 与原始显示尺寸、裁切块与随机位置；能力探测与成片共用同一份探测快照（首次预览会先等探测完成）；窗口转 `ImageBitmap` 后用与成片共用的 Canvas 排版函数即时重绘，样式改动 / 模式切换 / 图片版本变化自动重画；「看原大小」下切换摆法或固定九宫格锚点会重新抽帧重算裁切块，其余外观滑杆只重绘；「换一帧」重新抽帧，「看原大小 / 看全图」切换 1:1 裁切与等比适配，「恢复默认」回到默认样式。预览请求会中止上一次，不干扰运行任务。运行开始即进入锁定状态（并发 1，延迟图片探测与开跑校验也受保护），提前失败或取消都会清理本次覆盖图 / 临时目录并复位进度与状态；取消运行显示「已停止」，取消预览显示「已停止预览」。
- **界面文案**：只给结论（不含 ffmpeg / 滤镜 / 参数 / 路径 / 错误码等技术词）；错误提示统一用中文结论。无原生 alert / confirm / select，使用 TDesign 按钮、开关、输入框、进度条、滑杆（`t-slider`）与居中弹窗；颜色点、九宫格、密度、滑杆可键盘聚焦与操作。

## 窗口与 core 的 API 契约

共 20 个平铺 `watermark*` 方法（`src-dashou/types.ts` 的 `Api` 与 `features/watermark/ipc.ts` 同形）：

| 方法 | 说明 |
|---|---|
| `watermarkBootstrap` | 返回 `WatermarkBootstrap`（`{ state: WatermarkState }`），含文件列表、扫描进度、文字 / 模式 / 样式 / 预设、图片信息与版本、导出位置、运行进度与结果 |
| `watermarkPick` | 弹系统选择框选视频或文件夹（`files` / `folder`），后台开始扫描 |
| `watermarkCollectPaths` | 接收拖入路径，筛选目录与视频后开始扫描 |
| `watermarkClearFiles` | 清空已选文件与结果（运行中拒绝） |
| `watermarkSetMode` | 切换 `text` / `image`（切图片保留文字配置） |
| `watermarkSetText` | 记录文字 |
| `watermarkSetStyle` | 校验并保存样式（同时持久化），返回 `void` |
| `watermarkSavePreset` / `watermarkApplyPreset` / `watermarkDeletePreset` | 保存 / 应用 / 删除样式预设（名称规整，上限 12，中文结论报错） |
| `watermarkPickImage` | 选择水印图片，返回 `{ canceled, image }`（base64 + MIME + 宽高） |
| `watermarkImage` | 读回当前水印图片数据（窗口按版本缓存） |
| `watermarkPutOverlay` | 接收窗口生成的 PNG base64 与安全 key，写入 `ctx.paths.temp/qingjian-watermark/overlays/`；运行中拒绝 |
| `watermarkPreview` | 抽帧预览，返回 `WatermarkPreview`（JPEG base64、显示尺寸、随机数、裁切块） |
| `watermarkPickOutput` / `watermarkSetOutput` | 选择 / 设置导出目录（纳入白名单）或清空改回默认 |
| `watermarkRun` | 带每个文件的覆盖图引用 `{ file, key }` 开跑（校验覆盖图与白名单，运行中拒绝） |
| `watermarkCancel` | 中止本次运行并清理产物 |
| `watermarkClearResult` | 清除上次结果视图 |
| `watermarkRevealPath` | 在系统文件管理器中显示成品或结果目录（白名单校验） |

- 事件：`EVENTS.WATERMARK = 'qj:watermark'`，payload 为 `WatermarkState`；阶段切换与终态强制发，其余节流 120ms。窗口 store 订阅事件、以 `watermarkBootstrap` 初始化。
- 覆盖图契约：文字水印与平铺总是需要窗口生成的 PNG（非平铺文字为未旋转、不预乘透明度的单枚图；平铺为整帧图）；图片水印单独摆放可 `key` 为空，直接用用户图片。
- 临时文件：`ctx.paths.temp/qingjian-watermark/`（预览帧、滤镜脚本、覆盖图）；覆盖图写入先落临时文件再原子替换目标，同 key 重复写入不报冲突；每次运行结束（成功 / 失败 / 取消）与退出时清理临时目录与覆盖图；覆盖图 key 限制 `^[A-Za-z0-9_-]{1,80}$`。
- 契约、选项表与共享类型由 `contracts/watermark-style.ts` 与 `contracts/watermark.ts` 统一提供；`types.ts` 的 `BootstrapState.watermark` 与 `EVENTS.WATERMARK` 已接入。

## 权限与清单

- 复用已有 `core-base` / `main-ui` 权限（`dialog:allow-open`、`opener:allow-reveal-item-in-dir`、`core:event:*`、`ffmpeg:default` 等）；水印模块**不新增**宿主权限、命令或关键词；`plugin.json` 未改动，版本保持 `1.1.1`。
- 窗口侧使用宿主 ffmpeg 桥执行探测、预览抽帧与成片渲染；窗口不直接访问文件系统，也不使用 `drawtext`。

## 已知差异与未实机验证

- **字号范围**：按飞剪源码实现 12..400，文档照此记录（计划文档中的「12–120：400」视为笔误）。
- **文字水印排版**：窗口 Canvas 2D 使用系统字体回退（PingFang SC / 微软雅黑占位符 / Noto Sans CJK SC / sans-serif）；未在真实宿主与多平台逐一验证系统字体效果，实际字形、描边与阴影以真机为准。
- **HDR**：能力已知且宿主 ffmpeg 支持 `zscale` + `tonemap` 时转 SDR；能力未知或不支持时不转色，也不保留 10 位输出（`keepHdr` 固定 false），HDR 素材可能有颜色偏差，与飞剪的 HDR 链路不完全等价。
- **帧率档位**：未实现飞剪的 `sampled` / `VideoRate` 档位；编码参数沿用现有 h264 规则（CPU CRF 20，硬件固定码率 5M / 8M / 10M）。
- **拖入图片**：飞剪「拖入仅含图片且仅一张时自动设为水印图」的行为 v1 未自动设置，改为引导提示用户点「图片」按钮；多张提示一次只能用一张图片。
- **结果与打开文件夹**：成片完成后自动弹出一次结果对话框（成功 / 部分完成 / 失败条目可折叠），提供「打开文件夹」按钮；不自动打开文件夹；取消不弹结果窗，只在页面状态提示并清理本次产物。
- **批量重名**：`dedupeWatermarkNames` 按完整文件名（含扩展名）大小写不敏感判重，批内追加 `_1`、`_2`…；单文件成品重名由 `watermarkUniqueName` 在保存位置取空位追加 `_1`、`_2`…。
- **未实机验证项**：真实 ffmpeg 渲染（含硬件编码回退、音轨拷贝、HDR 转 SDR、滤镜脚本兼容）、宿主窗口中的 Canvas 系统字体渲染、TDesign `t-input` 的 `enter` 事件与 `maxlength` 运行时行为、`t-slider` 在宿主中的交互样式与事件、打包后插件运行；单测仅覆盖规则、参数构建、覆盖图存储与写入错误结论映射（22 项），不启动 ffmpeg / 浏览器。

## 测试

`pnpm test` 已包含 `src-dashou/features/watermark/rules.test.ts`（12 项）与 `render.test.ts`（10 项），共 22 项；全量 194 项全部通过（原 172 项 + 水印 22 项）。覆盖：

- 随机位置按周期伪随机、落在中间一带并 clamp、按节奏定时显示；固定九宫格边距与居中；平铺与一直显示。
- 滤镜图（底图偶数化、非平铺缩放旋转透明度、平铺 `scale2ref`、HDR 转 SDR、10 位格式）；成片参数（编码段、音频拷贝 / AAC、无音轨、mp4 族 faststart）；音频拷贝规则矩阵。
- 预览抽帧（长边 1280、看原大小不缩小、时间三位小数）、PNG 尺寸读取、看原大小裁切（各摆法与小画面不出界）。
- 水印字号（中文 / 非中文宽、面积约 1/150、12..400）、周期、图片水印大小（面积约 1/60、长边 90% / 45%、倍数与 1 像素兜底）。
- 输出扩展名与命名（保留 mp4/mov/mkv，单文件与批量时间戳）、批量重名 `_1` / `_2`（大小写不敏感）、单文件空位命名。
- 视频 15 种 / 图片 4 种扩展名、叠图 key 安全字符；样式默认值、序列化容错与越界收拢；`watermarkLooksSameAs`；预设名称规整 / 截断 / 同名替换 / 上限 12 / 坏项跳过；文件大小文案；覆盖图同 key 重复写入原子替换最新内容与清理后临时目录移除，覆盖图写入失败映射为中文结论且不透传路径 / 系统错误消息。

未包含在单测内的真实 ffmpeg、Canvas 字体与宿主窗口交互需真机确认。
