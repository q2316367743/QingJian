# 审片

审片页把视频或音频拖进来，发出去前先查一遍：声音大小与起伏、开头几秒与结尾的画面 / 声音、文件里的平台编号 / 地点 / HDR、画质帧率横屏，以及口播里的敏感说法。按规则判定，不调用 AI；能修的问题默认勾上，一次 FFmpeg 另存成 `名字_审过.ext`，源文件不动，修完自动复查。入口为首页「文件」分组里的「审片」tile，路由 `/review`。

## 入口与文件

- 窗口页面：
  - `src/pages/review/ReviewPage.vue`：标题栏与进度、空态拖放区、文件列表 / 详情切换、保存位置与底部操作区（修好 N 处 / 停止 / 清空 / 在文件夹中显示）、修正确认与敏感词设置弹窗；组件 `ReviewListView.vue`、`ReviewDetail.vue`、`ReviewWordsCard.vue`、`ReviewResultCard.vue`、`ReviewModelCard.vue`、`FixDialog.vue`、`WordSettingsDialog.vue`。
  - `src/pages/review/useReviewPage.ts` / `lib.ts` / `review.css`：页面编排与结论式文案（列表标题 / 进度 / 小签 / 行状态 / 通过行 / 原话引用 / 保存位置说明）、样式。
  - `src/stores/review.ts`：订阅 `qj:review`、bootstrap、状态与条目归一化、列表选择与弹窗状态、选择 / 拖入 / 审片 / 勾选 / 忽略词 / 敏感词开关与忽略词同步 / 补听 / 保存位置 / 修正 / 停止 / 清空 / 显示。
- core：
  - `src-dashou/contracts/review.ts`：共享类型（`ReviewItemView`、`ReviewState`、`ReviewIssue`、`ReviewWordHit`、`ReviewBootstrap`、各输入 / 结果契约与 `qj:review` 事件名 `REVIEW_EVENT`；敏感词 5 类顺序与中文标签）。
  - `src-dashou/features/review/probe.ts`：探测 `ffmpeg -hide_banner -i` 日志——`Duration`、音视频流、显示宽高（旋转转正、取偶）、fps、码率、编码、`color_transfer`、`Metadata:` 说明信息（键名小写，跳过 `duration` / `start` / `bitrate` / `stream` / `input` / `output` / `encoder` / `handler_name`；同名多行合并）；缺失留 `null` 不猜，没有视频行或宽高时视频字段全为 `null`；复用 `convert/probe.ts` 的 `parseConvertProbe` 处理旋转显示尺寸。
  - `src-dashou/features/review/rules-signals.ts`：检查参数与日志解析、片段合并。`reviewSoundArgs`（`ebur128=peak=true:framelog=quiet,silencedetect=n=-45dB:d=0.4`）、`reviewPictureArgs`（缩到 240 宽后 `blackdetect=d=0.2:pix_th=0.10,freezedetect=n=0.003:d=1`，可带 `-ss/-t` 查结尾）、`parseReviewSound`（`silencedetect` 开闭合并、结束一直没声音补到时长、`Summary` 的 I / LRA / Peak，`-inf` / `inf` 与 `I <= -69` 视为没有）、`parseReviewPicture`（黑屏 / 静帧段，带偏移与段尾，未闭合静帧补到段尾）、`joinReviewSpans`（排序，间隔 `< 0.05` 合并，丢弃空段）；阈值常量：开头结尾各看 12 秒、目标响度 -16 LUFS、峰值上限 -1.5 dBTP、偏小 < -19、太响 > -11、峰值风险 > -0.5、起伏 > 15 LU、前 8 秒停顿 ≥ 1.5 秒、剪边留 0.15 秒。
  - `src-dashou/features/review/rules.ts`：问题规则 `reviewIssues`（按 `fix / look / info` 排序）、`reviewPlatformMark`（`comment` / `description` 以 `vid:v` + 至少 10 位字母数字开头判「抖音」编号）、`reviewHasLocation`（含 `location` 且不含 `accuracy` 的键）、`reviewLowQuality`（短边 < 720 或码率低于 720p 1.5 Mbps / 1080p 2.5 Mbps，H.265 / HEVC / AV1 / VP9 按六成算，缺码率不判；界面文案只给结论，如 `1280×720，画面像是被平台压过，有原片就用原片` / `640×480，尺寸太小，发出去会糊；有原片就用原片`，不出现码率数值或 Mbps）、`reviewCounts`（能修 / 要你看 / clear）、`reviewMediaView`；重导出词表、命名、HDR 与信号规则。
  - `src-dashou/features/review/rules-words.ts`：5 类敏感词表（极限用语 / 效果承诺 / 引流 / 粗口 / 诱导互动）与 `REVIEW_WORD_EXCEPTIONS`（如「第一步」「最好是」「绝对值」「微信公众号」）；`findReviewWords` 用全角占位替换例外，支持效果承诺正则 `/(提高|提升|增长|增加|涨|翻)了?\d+(\.\d+)?(%|倍)(以上)?/g`；大小写 / 空格归一化匹配但保留原句写法；同一句同一种只报最先出现的词，一句里有几种分别报；忽略词按归一化比对。
  - `src-dashou/features/review/hdr.ts`：HDR 传输特性表（`HDR_HLG` 为 `arib-std-b67`，`HDR_PQ` 为 `smpte2084`）、`hdrTransferOf`、`hdrTagFilter`、`hdrToSdrFilter`（补 BT.2020 标记 → zscale + `tonemap=mobius` 转 BT.709 8 位 → yuv420p → 删 HDR 元数据 side data）。
  - `src-dashou/features/review/rules-fix.ts`：`ReviewFix` 把勾上的能修项合成一次 FFmpeg——`keep` 保留段（剪掉合并后的切段，间隙 > 0.05 才留，去空；单段用 trim / atrim，多段 trim 各段 `concat`）；`soundFilter`（忽大忽小 `loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000`，调音量 `volume=<gain>dB,alimiter=limit=...`，压峰值 `alimiter`）；`encodeVideo` / `encodeAudio`（要剪、转 HDR、换容器或声音要处理时重编码；视频 `libx264 -preset medium -crf 18 -pix_fmt yuv420p`，声音 `aac -b:a 192k -ar 48000`；否则拷贝）；拷贝白名单 `_copyable = {h264, hevc, mpeg4, av1}`；`stripInfo` 用 `-map_metadata -1`（去平台编号 / 地点），否则 `-map_metadata 0`；`filterScript()` 产出滤镜脚本文本，`args()` 带 `-/filter_complex` 脚本（另含 `-map_chapters -1`、`-avoid_negative_ts make_zero`、`-max_muxing_queue_size 1024`，mp4 / mov / m4v 加 `-movflags +faststart`）。
  - `src-dashou/features/review/rules-output.ts`：成品命名 `名字_审过.ext`（输入为 `.mp4/.mov/.m4v` 保留小写扩展名，其它容器存 `.mp4`），重名 `_1`、`_2`…（大小写不敏感、跳过源文件本身、最多 10000 个后给「同一目录下同名文件太多」），`isReviewOutput` 识别 `_审过(_数字)?` 成品（再次拖入时跳过）。
  - `src-dashou/features/review/probe.ts`：`parseReviewProbe`、`probeToMedia` 与 `probeReviewMedia`（`ffmpeg -hide_banner -i`，30 秒超时、64 KB 日志，取消抛 `CanceledError`）。
  - `src-dashou/features/review/analyze.ts`：`measureReviewMedia` 并发跑整条声音 + 开头 / 结尾画面（短片头尾同一段只查一次；没跑成的检查记 `missed`，不当成没问题）、`refreshReviewItem`（忽略词 / 口播开关 / 勾选变化后重算问题与复查结果）、`checkReviewItem`（探测 → 量声音与画面 → 定问题 → 准备听口播；读不了统一给结论）、`recheckReviewItem`（修好的文件再探测与量声音画面，保留口播敏感说法与原片画质结论，原片未重编码时码率说法照原样带过来）。
  - `src-dashou/features/review/listen.ts` / `listen-task.ts`：`reviewTranscriptLines` 把转写行转成（开始时间，整句）——优先行级 `text`，为空时用 words 文本拼接，时间取首词 `start`（无飞剪 `punctuated` 与行级 start）；`runListenTask` 逐条抽 PCM → sidecar `asr` → 写 `item.lines` 并刷新问题；ASR 模型未就绪（`asrPaths() === null`）记 `words: 'noModel'` 不阻断别的检查；单条失败记 `failed` 并记日志；取消时清掉未完成的 `pending` 为 `failed`。
  - `src-dashou/features/review/fix.ts` / `fix-task.ts`：`runReviewFix` 写临时滤镜脚本，经 `writeOutput` 原子写（临时名落盘后改名，失败 / 取消不留半成品）；`-/filter_complex` 不受支持时依次回退 `-filter_complex_script` 与（脚本 ≤ 8000 字的）内联 `-filter_complex`；进度回调、末 3 行日志；`runReviewFixTask` 逐条处理勾选项（占用已预留名与已存在文件），成功后 `recheckReviewItem` 自动复查，失败按条记录结论不中断其它文件；取消时删掉本次已生成成品并重置修正状态与 `after`；之前已修好的文件保留。
  - `src-dashou/features/review/output.ts` / `reveal.ts` / `settings.ts`：保存位置选择与白名单校验（默认桌面，桌面不存在回用户目录；`setOutput(null)` 改回默认）、`revealReviewOutput`（只允许本次成品：指定条目显示文件、只有一条成品显示文件、多条打开所在文件夹；路径经 `fsPolicy` 转结论）、设置持久化（`wordsOn` 与忽略词列表，读取 / 保存失败只记日志不阻断）。
  - `src-dashou/features/review/state.ts` / `service.ts` / `ipc.ts` / `module.ts`：后台条目与对外视图（`chosenKinds` 去重、`publishable` 判定、未查成的检查项、`itemView` 不暴露真实路径）；`ReviewService` 状态 / 锁（运行中拒绝选择、勾选、改设置、改位置，提示「正在审片，请稍等。」）/ 拖入与选择后自动开审 / 并发任务追踪 / 取消 / 清空（清掉条目回到 `idle`，保留保存位置、口播开关与忽略词）/ 进度事件 120ms 节流 / 修正与补听 / `qj:review` 状态 emit；`reviewCenter` 转调 13 个 `review*` 方法；`ReviewModule` 装配在 `Center.review`。
- 首页入口与公共改动：`src/router/index.ts` 增加 `/review`；`HomePage.vue` / `ModuleGrid.vue` 开放第 12 个模块「审片」（占位清零）；`types.ts` / `index.ts` / `center.ts` 注册 13 个 `review*` API、`ReviewBootstrap`、`EVENTS.REVIEW`；`plugin.json` 未改（版本保持 `1.1.1`，不新增权限 / 命令 / 关键词 / 模型），复用已有 ffmpeg 桥与 `asr` 模型包 / sidecar。

## 问题与规则

### 检查内容

- 探测：`ffmpeg -hide_banner -i` 解析时长、音视频流、显示宽高（旋转转正并取偶）、fps、码率、编码、`color_transfer` 与文件说明信息；缺失留 `null` 不猜；读不了或没有时长 / 音视频流的文件记失败结论「读不了，可能不是视频或文件坏了」。
- 检查并发跑三项：整条声音（`ebur128` + `silencedetect`）、开头 12 秒画面（仅视频）、结尾 12 秒画面（仅视频且比开头段晚）；短于 12 秒的头尾同段只查一次；某项命令失败记入 `missed`，界面显示「没查全」而不是当成没问题。
- 口播：有声音且未被判「整条没声音」且开关打开时，按需调 ASR sidecar 听口播找敏感说法；模型未就绪显示「口播没查」并引导去模型下载 / 准备好后自动补听；单条听失败给「口播没听成」；关闭口播开关时把历史 `noModel` / `failed` 归为 `none` 并刷新视图与事件，「口播没查 / 口播没听成」与下载引导随之收起；重新打开开关后对已审过且未听的有声条目补听（`listenAgain` 在开关关闭时直接返回，不触发补听）。

### 问题等级与判定（按 `fix` → `look` → `info` 排序）

| 级别 | 类别 | 判定与处理 |
|---|---|---|
| 能修 `fix` | `uneven` / `loud` / `quiet` / `peak` | 声音有数据时：范围 > 15 LU 优先判忽大忽小；否则响度 > -11 太响、< -19 偏小（给增益）；否则峰值 > -0.5 判爆音风险；四者互斥，`uneven` 优先 |
| 能修 `fix` | `headBlack` / `headFreeze` | 从 0 秒起连续黑屏 ≥ 0.2 秒 / 定格 ≥ 1.0 秒且结束早于片尾 1 秒；黑屏优先，剪掉到结束 |
| 能修 `fix` | `headSilence` | 声音有数据时从 0 秒起静音 ≥ 0.8 秒；黑屏 / 定格已剪到更晚时不单独报；剪到静音结束留 0.15 秒气口 |
| 能修 `fix` | `earlyPause` | 声音有数据时，起点在 0.1～8 秒之间、长度 ≥ 1.5 秒且结束早于片尾 1 秒的长停顿只报第一处；剪中间两边各留 0.15 秒 |
| 能修 `fix` | `tailBlack` / `tailFreeze` | 结束到片尾 0.15 秒内、长度 ≥ 0.2 秒的黑屏（优先）或 ≥ 1.5 秒的定格（起点 > 1 秒）；定格仅在该段也静音或文件无声音时才剪 |
| 能修 `fix` | `platformMark` / `location` | `comment` / `description` 里带 `vid:v…` 抖音视频编号、或带 `location`（不含 `accuracy`）拍摄地点；修时清掉全部元数据 |
| 能修 `fix` | `hdr` | `color_transfer` 为 `arib-std-b67`（HLG）或 `smpte2084`（PQ），修时转 BT.709 8 位普通画面 |
| 要你看 `look` | `noSound` | 无音轨，或有音轨但整条没有声音（`loudness` 为 null 且声音检查跑成了） |
| 要你看 `look` | `lowQuality` | 短边 < 720，或码率低于 720p 1.5 Mbps / 1080p 2.5 Mbps 阈值（HEVC / H.265 / AV1 / VP9 按六成）；缺尺寸 / 码率不判；文案 `宽×高，画面像是被平台压过，有原片就用原片` / `宽×高，尺寸太小，发出去会糊；有原片就用原片` |
| 要你看 `look` | `lowFps` | `1 < fps < 23`；缺 fps 不判；文案「画面太卡」/「画面动起来一顿一顿的，看着不连贯」 |
| 要你看 `look` | `words` | 口播有敏感说法，列表带 hits（时间、原词、类别、原句）；勾选或「不算」后实时重算 |
| 知道就行 `info` | `landscape` | 视频宽 ≥ 高且宽 > 0（方屏也提示上下留黑边），不算问题、不参与计数 |

- 结论计数：`fixCount` / `lookCount`、`clean = fixCount === 0 && lookCount === 0`（只有信息级不算问题）。
- 敏感词：5 类词表 + 例外词 + 效果承诺正则；命中按归一化文本查，原句保留写法并去首尾空白；同一句同种只报最先出现的词，不同种类分别报。用户点「不算」的词写入忽略列表并持久化；设置弹窗可关掉口播敏感词检查、增删忽略词；关闭开关时历史 `noModel` / `failed` 归为 `none`（`wordsChecked` 视为已查），打开开关后，已审过但没监听口播（`words === 'none'`）的有声条目会补听。

## 修正、命名与复查

- 勾选：每个能修项默认勾上；可在详情或确认弹窗里取消 / 重新勾选（按类别去重，只对能修项生效）；勾选与忽略词改动立即重算问题并推送给窗口。
- 一键修：点「修好 N 处」→ 确认弹窗列出每条将修项 → 确认后后台逐条调用一次 FFmpeg：
  - 切段：合并所有切段后取滞留区间（间隙 > 0.05 秒才保留），单段用 `trim / atrim`，多段各段去时间戳后 `concat`。
  - 声音：忽大忽小用 `loudnorm`；太响 / 偏小用 `volume=<gain>dB` + `alimiter`；仅爆音风险只加 `alimiter`；不处理时拷贝音轨。
  - 画面：要剪 / HDR 转普通 / 换容器且原编码不在拷贝白名单 `h264/hevc/mpeg4/av1` 时重编码 H.264 `medium` `crf 18` `yuv420p`；否则拷贝视频流。
  - 元数据：带平台编号或地点时 `-map_metadata -1`（清掉全部信息），否则保持原样；始终 `-map_chapters -1`、`-avoid_negative_ts make_zero`、`-max_muxing_queue_size 1024`；mp4 / mov / m4v 加 `+faststart`。
  - 滤镜脚本写临时文件用 `-/filter_complex`；ffmpeg 不认该选项时回退 `-filter_complex_script`，脚本 ≤ 8000 字再回退内联参数。
  - 成品命名：`原名_审过.ext`（`.mp4/.mov/.m4v` 保留小写否则 `.mp4`），重名 `_1`、`_2`…；源文件不动；写入经 `writeOutput` 临时名落盘再改名，失败 / 取消不留半成品（`writeOutput` 在 `commitOutput` 完成后若取消已置位，会删掉刚提交的最终文件并抛取消错误）。
  - 修完自动复查：重新探测与量声音 / 开头结尾 / 画面，保留口播敏感说法与原片低画质结论（未重编码画面时说法照原样），带出「没查成哪几项」与「修好了没复查」。
- 取消修正：中止当前 ffmpeg，删除本次已生成的成品，修正状态与复查结果回滚，之前已修好的条目保留；`fix-task` 先登记成品再判断是否已取消，避免取消恰好落在单条修正返回后时成品漏清理。
- 清空：审完或修完后点「清空」清掉本批条目与结果，回到空态可直接选择 / 拖入下一个；保留保存位置、口播开关与忽略词，不删除已生成文件；运行中拒绝清空。
- 结果展示：列表 / 详情行状态显示「已修好 → 文件名」或「已修好 N 处 · 还剩 M 处」「没修成…」；顶部标题「修好了 N 条」、副标题统计「N 条可以发 / 还有没修的 / 要你看 / 修好了没复查 / 没查全」等；「在文件夹中显示」按结果白名单打开文件或所在文件夹（单条成品显示文件，多条打开文件夹）。
- 文案与交互：界面只给结论，不露路径、英文错误、ffmpeg 参数或错误码；无原生 `alert/confirm/prompt/select`，确认与设置都走页面内弹窗；图标仅用 `AppIcon` 映射名；深色模式只用 token。

## API 与事件

- 事件 `qj:review`：`ReviewState`（`phase`：`idle / reviewing / reviewed / fixing / fixed`、`running`、`progress` 0..1、`message`、`outputName`（空串为默认桌面）、`wordsOn`、`ignored`、`items`；非强制 emit 节流 120ms，阶段切换与终态强制发）。
- `ReviewItemView`：`id`、`name`、`stage`（`waiting/checking/listening/done/failed`）、`progress`（听口播 0..1）、`error`、`media`（时长 / 音视频 / 宽高 / fps）、`words`（`pending/done/noModel/none/failed`）、`issues`（初次问题）、`after`（修后复查问题，未修为 null）、`off`、`chosenKinds`、`unchecked`、`recheckMissing`、`wordsChecked`、`publishable`、`fixStage`、`fixProgress`、`fixError`、`outputName`、`fixedCount`；不包含真实路径。
- `ReviewBootstrap`：`{ state }`。
- 13 个 `review*` API：
  - `reviewBootstrap()` → `ReviewBootstrap`
  - `reviewPick()` → `ReviewCollectResult`（系统多选视频 / 音频，收起后自动开审）
  - `reviewCollectPaths({ paths })` → `ReviewCollectResult`（拖入路径，自动开审）
  - `reviewRun()` → `void`（审当前这批，空批报错）
  - `reviewCancel()` → `void`（停止审片 / 听口播 / 修正）
  - `reviewClear()` → `void`（清空当前审片条目回到空态，保留保存位置、口播开关与忽略词；运行中拒绝）
  - `reviewToggle({ id, kind })` → `void`（勾选或取消能修项）
  - `reviewSetWords({ enabled?, ignored? })` → `void`（口播敏感词开关与忽略词；打开时补听未听条目）
  - `reviewListenAgain()` → `void`（模型就绪后给 `noModel` 条目补听）
  - `reviewPickOutput()` → `string | null`、`reviewSetOutput({ path? })` → `void`（保存位置；`null` 改回默认桌面）
  - `reviewFix()` → `void`（修勾选项并复查）
  - `reviewReveal({ id? })` → `void`（显示指定成品 / 唯一成品，或打开全部成品所在文件夹）
- 共享类型见 `src-dashou/contracts/review.ts`；窗口 `useApi` 不传 `_ctx`；`ReviewModule` 挂载在 `Center.review`，`ipc.ts` 转调。
- 文件收集：拖入 / 选择只收视频与音频扩展名、存在且是文件、去重后的路径，跳过 `_审过` 成品与不支持 / 读不了项并计数；全不可用给「这些文件不支持或读不了，请换成视频或音频再试。」；新一批文件开始时清掉旧结果与修正状态。

## 权限与打包

- `src-dashou/plugin.json` 未改：版本 `1.1.1`、权限、命令、关键词、CSP、窗口配置与 `bundle.externalBin` 均保持原样；复用已有 `shell:allow-spawn/allow-kill`、`dialog:allow-open`、`opener:allow-open-path/allow-reveal-item-in-dir`、宿主 ffmpeg 桥与 `asr` 模型包 / sidecar，不新增模型包。
- 窗口不需要新权限；`pnpm plugin:build` 打包配置不变。

## 测试与未验证项

- 单测（6 个文件、27 项，追加进 `package.json` 的 `test` 脚本后共 41 个文件、281 项；另在 `sound/rules.test.ts` 新增 1 项「延迟 commit 后 abort 删除成品」）：
  - `rules.test.ts`（6 项）：声音日志解析、画面日志解析、片段合并与检查参数（含阈值常量）、声音问题、开头与停顿、结尾问题。
  - `rules-media.test.ts`（3 项）：文件信息与画面问题（平台编号 / 地点 / HDR / 低画质 / 低帧率 / 横屏 / 敏感词）、问题排序与结论计数、成品命名与识别（路径期望用 `node:path.join` 生成，Windows 同样通过）。
  - `rules-words.test.ts`（5 项）：5 类词表匹配、例外词、效果承诺正则、同句同种去重与多类排序、忽略词与原句保留。
  - `rules-fix.test.ts`（5 项）：保留段与多段合并、声音滤镜、编码 / 拷贝 / 元数据 / 容器与 faststart 参数、`-/filter_complex` 多段脚本、命名冲突与上限。
  - `probe.test.ts`（4 项）：探测日志解析（时长 / 显示尺寸 / 帧率 / 码率 / 编码 / 色彩 / 说明信息 / 同名合并）、转角取偶 / 分数帧率 / 显式字段与 HDR 识别、缺失与纯音频留 null、探测执行参数 / 非零退出照常解析 / 取消错误与转写行格式。
  - `service.test.ts`（4 项）：服务重审 `run()` 换上新条目并推进；清空回到空态、保留口播设置并能审下一批；口播开关关闭收起「口播没查 / 没听成」、重开补听；`listenAgain` 在关闭时不补听。
- 与飞剪差异：
  - ASR 转写行使用 `line.text` 或 words 拼接、时间取首词 `start`（飞剪使用 `punctuated` 与行级 start）。
  - 审片取消时清空本次条目回到空态（飞剪保留已审条目仅把阶段重置；这里取消正在审的批次后条目清空，修正或补听取消不清空条目）。
  - 跳过项 / 单击时间预览（跳转音频时间轴）未实现（P2，不阻塞主流程）；敏感词设置、修正确认均为页面内弹窗。
  - 口播敏感词命中范围按飞剪 5.36.0 词表与例外移植；不同句按转写行粒度判断。
  - HDR 在实现中按参考 Dart 归为能修级（`hdr` 为 `fix`，默认勾选可一键转普通画面）；只有信息级问题（如横屏）时按钮显示「清空」而非禁用修正按钮（与 `docs/parity-plan.md` §2.12 文案口径差异）。
- 尚未验证：
  - 真机 ffmpeg 日志样本（不同编码器 / 封装 / 手机 HDR / 旋转视频 / 平台下载文件的 `comment` 与 `location` 标签）与探测字段缺失时的真实表现。
  - 真实 ASR 推理与 `noModel → 下载后补听` 真机流程、转写句切分对敏感词命中的影响。
  - 真机端到端：拖入 / 系统选择、并发声音与画面检查取消、多段 `concat` / HDR `zscale` / `alimiter` / `loudnorm` 实际出片、`-/filter_complex` 兼容回退分支、取消删除本次成品与复查表现、结果文件夹显示与权限放行。
  - 大批量文件并发数 / 耗时与进度观感、原型后的界面视觉与深色模式实机检查。
