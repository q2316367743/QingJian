# 过滤

「文件 · 过滤」模块（路由 `/filter`）对应飞剪的过滤功能：按三档节奏剪掉说话之间的停顿，可选用已有
录音 WAV 补录（替换某句或两句之间插一句），并可在去口误组件就绪后找出说错重来的段落，只保留最后一遍。
原文件从不改动，结果另存一份；新建模块遵守原红线：只做实现、测试与文档，不提交生成物。

## 行为

### 三模式去停顿

- 模式常量（`src-dashou/features/filter/rules.ts`，对齐飞剪 `filter.dart`）：
  - 稳健（`steady`）：静音线 −29dB、最短停顿 0.80s、头尾留白 0.06/0.14s、段间保留 0.02s、淡入淡出 8ms；
  - 精炼（`refined`）：−32dB、0.25s、0.04/0.12s、0.01s、6ms；
  - 紧凑（`compact`）：−29dB、0.15s、0.03/0.08s、0.005s、4ms。
- 扫描：ffmpeg 抽 44.1kHz 双声道 16-bit PCM（`filterDetectAudioArgs`）→ Node 端 RMS 20ms 窗 / 8ms 步
  （双声道能量平均防反相）→ 95/5 百分位 `FilterLevels` → 自适应阈值
  `silenceDb + clamp(speechDb + 16, -30, 10)` → 断点吸附 40ms 最安静帧、最小段 0.1s、最短保留 0.03s。
- 每个文件按三种模式分别 `detectVoiceSegments`、`estimateFilteredDuration`、`countRemovedSegments`；
  「值得剪」：剪掉 ≥0.5s 且（≥1% 或 ≥3s）；没停顿的只有补录/去口误才值得处理；分不出停顿（一直在说话
  或背景声太大）标记 `noPauses`，不剪停顿也不应用去口误，只能补录。
- 输出：`原名_稳健 / _精炼 / _紧凑.ext`，冲突加 `_1`、`_2`…；有补录时为 `原名_已补录.ext`。视频保持
  mp4/mov/mkv/m4v 容器，否则转 mp4（H.264 crf20 veryfast + AAC 192k 44.1k，mp4/mov/m4v 加 faststart）；
  音频按扩展名矩阵（wav/flac/mp3 -q:a 2/ogg -q:a 5/opus 128k/wma 192k/默认 aac 192k，白名单外 m4a）。
- 批量：单文件就地命名；多文件新建 `非丨过滤导出_YYYYMMDD_HHMMSS`（重名加 `_2`…，保留子目录）；
  几乎没停顿且未带入补录的文件在多文件批次里原样复制、计为 `untouched`；取消清理本次结果与新建文件夹。
- `isFilterOutput` 跳过已生成产物，`filterBasePath` 找共同目录；`filterOutputPath` 与源文件的同路径判断用
  `resolve` 归一，`filterBasePath` 按首项路径识别分隔符并兼容反斜杠 / 斜杠混用。

### 补录（导入已有 WAV）

- 补录只支持「选择已有录音 WAV」；不提供录音入口、不写「录一段」。
- `filterPickPatch` 只接受 picker 选中的 WAV（校验 RIFF/WAVE 与 PCM 头），随即转成 48kHz 单声道
  16-bit 临时拷贝（`qingjian-filter-patch-<随机>.wav`）再探测时长；原录音路径不进入白名单，窗口不能
  用任意路径调用 `filterSetPatch` 或 `filterPreview`（只接受本次 picker 的临时拷贝与当前列表/补录临时
  文件）。转码、校验或探测失败返回中文结论；临时拷贝在移除补录、重新扫描与关闭时清理。
- 补录选择、设置与移除都经 `FilterPatchStore.exclusive` 同步锁串行：进行中再发起补录操作，或发起
  扫描/听口误/过滤，都会得到「正在处理补录，请稍等。」（或原忙碌结论），不改动共享状态。
  `filterSetPatch` 用 `commit` 原子领取 picker 临时路径（同一路径只能提交一次，双击确认只有一个成功），
  每提交一份补录就复制出独立的临时文件，「移除补录」只删这一份，不会影响其他补录仍在使用的文件；
  时间校验忽略窗口传入的时长，用 `patchNeighbors` 取邻近原片边界，再经 `resolvePatchSpan` 调
  `patchCut`（替换）或 `insertCut`（插入）确定最终切口。
- `PatchSpan` / `CutPiece = SourcePiece | PatchPiece`：`patchCut`/`insertCut` 在前后 0.25s 内找最安静
  剪口（插入 0.2s），`patchedPieces` 合并替换/插入并扣掉被替换区间；`buildPatchedFilterComplex` 原片
  重采样 48k，补录输入为 `[1:patch:a:0]`（双声道 `pan=stereo|c0=c0|c1=c0`），替换段画面 trim 变速、
  插入段冻结末帧 `tpad`；出片前按飞剪 `take.dart` 的 `referenceLevels`/`matchGainDb` 对齐响度：
  原片用 `item.rms` 取补录区间前后各 15 秒的局部 `speechDb`（附近没人说话退回整条；单声道原片
  检测时转双声道会少 3dB，补回 3.01dB），补录用 `measurePatchLevels` 按 `patchDetectAudioArgs` 先
  `pan=stereo|c0=c0|c1=c0` 复制到最终双声道、抽 48k s16le PCM 求 RMS `filterLevels.speechDb`，
  这样立体声补录不会再按单声道量出来偏响 3dB；两边任一方低于 −60dB 或无效按 0dB，否则差值限幅
  ±24dB、四舍五入 0.1dB（`patchGainDb`）写入 `volume=...dB`，增益为正时追加
  `alimiter=limit=0.841:attack=2:release=60:level=false`；测量失败按 0dB 不阻断出片。
- 有补录时按模式过滤把停顿与补录一起换进去；多文件或补录文件可点「只换补录」，此时不剪停顿也不去口误。
- 补录时长从补录前 3 秒试听、原片上下文 3 秒试听；窗口通过 `filterPreview` 取得 `audio/wav` 字节用
  `HTMLAudioElement` 播放。

### 去口误

- 默认关闭；开关状态记 `localStorage['filter.dropRetakes']`（`'on'`/`'off'`，兼容旧 `'1'`）。
  `filterRun` 省略 `dropRetakes` 时按关闭处理（仅 `true` 应用）。
- 模型未就绪：页面引导准备「去口误组件」（约 310 MB），不阻断三模式与补录；ASR 失败或取消时降级为
  原样过滤并提示，已找出的重说保留，不阻塞出片。
- 就绪后窗口/服务调用 `filterListen`：ffmpeg 抽 16kHz 单声道 16-bit PCM → 随包 `qingjian-separate asr ...`
  → 读 JSON 逐字稿 → `findRetakes`（宽松拼音；停顿处 run≥3、否则 run≥7；共享 LCS 占比 ≥0.72 或
  ≥0.5 且 run≥4 且长度≥8；非停顿 ≥0.8；按 score 取不重叠）→ `dropRetakes` 按 RMS 最静处切缝
  （`max(prev+0.08, start-0.25)..start+0.04`，残片 0.12s 并入）。
- 「说错重来的」列表可逐处关掉（两遍都留）。

## 窗口

`src/pages/filter/FilterPage.vue`（默认 520×590、单列滚动、暗色适配只走 `--fj-*` / `--td-*`）+ 私有组件：

- `FileBar.vue`：选择文件/文件夹、拖入、展开列表（显示相对路径与状态，不露绝对路径）。
- `ModeCards.vue`：三模式大卡（剪后时长、少了多少、剪掉几处；几乎没停顿灰显）；记住 `filter.mode`
  （首次无保存默认 `steady` / 稳健）。
- `RetakePanel.vue`：去口误开关、模型准备/取消/进度、找口误与状态；分不出停顿的文件说明口误不参与。
- `PatchPanel.vue`、`PatchDialog.vue`：选择已有录音 WAV、替换/插入时间（`01:23.5` 或 `83.5`）、试听、
  移除补录。
- `RunDialog.vue`：「预估与执行」弹窗（`t-dialog placement="center"`），展示原长/预计、不处理文件数、
  「只换补录」开关，确认后 `filterRun`。
- `ResultList.vue`：汇总、逐条显示结果与「在访达显示」、失败原因、「已取消，生成的文件已清理」。

## 对外接口

- core API（`src-dashou/index.ts` 平铺导出；`types.ts` 与 `contracts/filter.ts`）：`filterBootstrap`、
  `filterPick(kind)`、`filterScan({ files })`、`filterListen`、`filterPickPatch`、`filterSetPatch`、
  `filterRemovePatch`、`filterPreview`、`filterRun({ mode, dropRetakes? })`（`dropRetakes` 省略按关闭）、
  `filterCancelJob`、`filterCancelAll`、`filterClearFinished`、`filterRevealPath`；`filterSetPatch` /
  `filterRemovePatch` 返回 Promise。
- 扫描、听口误、过滤、选择/设置/移除补录互斥：进行中再发起会得到「正在看文件 / 正在找口误 / 正在过滤 /
  正在处理补录，请稍等。」结论，不改动共享状态；补录的互斥由 `FilterPatchStore.exclusive` 同步锁贯穿
  pick/set/remove 全程，`commit` 的临时路径领取是原子操作。
- 事件：`qj:filter`（`FilterState`，非强制 emit 节流 120ms，终态强制发）；模型包事件沿用 `qj:model`
  （`packId: 'asr'`）。窗口 store：`src/stores/filter.ts`。
- `filterRevealPath` 只允许本次 `FilterResult` 里的成品路径或结果目录（未取消、实际存在且类型匹配），
  其他路径拒绝并给中文结论；读取失败复用 `fsPolicy.fsConclusion` 的中文映射，见 `features/filter/reveal.ts`。
- 执行编排（`service.ts` 491 行、`run.ts`、`execute.ts`、`scan.ts`、`asr.ts`、`reveal.ts`）：`FilterService` 复用
  `FfmpegBridge`、`SidecarRunner`、`ModelManager` 与 `FfmpegCapabilities.ensure()`；滤镜脚本按 ffmpeg
  版本优先 `-/filter_complex <file>`（≥7），失败回退 `-filter_complex_script <file>`；两者均不支持且
  脚本 ≤8000 字符时退行内 `-filter_complex`，超长拒绝并给结论。临时目录、取消、输出写入复用
  `writeOutput` / `copyOutput` 原子与不覆盖策略。
- 选择目录/文件：`pickFilterFiles`（`src-dashou/pick.ts`），文件夹递归 3 层、最多 500 个，跳过隐藏与
  `isFilterOutput`。

## 偏差与未验证项

- 输出位置沿用轻剪约定（单文件源目录；多文件在源公共目录新建 `非丨过滤导出_时间`），未照搬飞剪默认
  写入系统桌面的 `ConvertOutput.base`。
- 补录只选已有 WAV，没有应用内录音采集（宿主无麦克风 API）；补录 WAV 头校验、picker 白名单、
  `patchCut`/`insertCut`、局部语音电平对齐、互斥/原子提交/独立拷贝与显示白名单已有单测，但真实
  ffmpeg 转码、pan 立体声响度测量与 `volume`/`alimiter` 效果尚未实机验证。
- 去口误组件当前仅完成模型清单、下载/校验骨架与随包 ASR Rust 实现；**尚未实际下载 5 个 ASR 模型
  文件，也未在真机跑过 Paraformer/标点推理**，镜像仅做过可达性探测（见 `asr.md`）。降级路径与中文
  结论已实现：模型未就绪引导准备且不阻断；ASR 失败/取消返回可过滤的降级提示。
- 规则单测覆盖三模式分段/吸附、时长预估、滤镜字符串、命名/容器矩阵、冲突与批量目录、去口误匹配、
  补录替换/插入/删除、补录切口 `patchCut`/`insertCut`、`referenceLevels` 局部语音电平与单声道补偿、
  `matchGainDb`/`patchGainDb` 限幅、pan 立体声测量参数与 `volume`/`alimiter`、WAV 头校验与 picker 白名单
  （白名单按 `resolve` 归一）、跨平台公共目录计算与命名路径（测试期望用 `node:path.join`）、
  补录互斥锁/原子提交/独立拷贝/显示白名单、默认稳健模式、计划语义（分不出停顿只换补录）与批量目录跳过；
  未覆盖真实 ffmpeg 转码/响度测量/编码差异、真实 WAV 转码与长素材性能。
