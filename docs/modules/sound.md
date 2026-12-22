# 密音

`/sound` 页面：提取音频、音量统一、降噪、人声分离四个动作共用同一条任务队列。规则移植自飞剪
`packages/core/lib/src/miyin/{sound,miyin}.dart`，输出命名、容器选择与判定条件一一对应；文件遍历、
ffmpeg 执行与队列在 service / jobs 层。

## 入口与界面

1. 首页点击「密音」tile 直接进入 `/sound`；在页面顶部添加视频或音频（单个 / 多个文件，或选择
   整个文件夹：递归 3 层、最多 500 个、跳过 `.` 开头项目与不支持的扩展名）。`VideoPicker` 同时
   给出导出位置说明与已选文件列表（单个移除、清空）。
2. `SoundMenu`：四张工具卡（`SOUND_ACTION_INFO`，与窗口 `SoundMenu` 的 `TABS` 一致）与用途提示：

   | 动作 | 名称 | 说明 | 用途提示 |
   |---|---|---|---|
   | `extract` | 提取音频 | 视频的声音存成 WAV | 剪辑、配音用 |
   | `loudness` | 音量统一 | 忽大忽小调成一样响 | 多条素材、合集 |
   | `denoise` | 降噪 | 去掉底噪、电流声 | 口播、录屏、网课 |
   | `separate` | 人声分离 | 人声、配乐各存一份 | 去背景音乐、要伴奏 |

3. 选中「人声分离」时显示 `ModePicker`（默认 `both`）：
   - `vocals`：只要人声 / 去掉背景音乐
   - `music`：只要配乐 / 去掉说话声
   - `both`：两份都要 / 各存一个 WAV
   - 三种模式下都显示「自动合成视频」开关（`work.mergeVideo`，默认关）。勾选后视频输入会按所选模式
     额外合成对应成片：`vocals` 多存保留人声的成片，`music` 多存配乐成片，`both` 两份成片都存；
     音频文件仍按所选模式导出；不勾选只导出音频。
4. 选中「人声分离」或「降噪」时显示对应模型条 `ModelBar`（`pack="separate"` / `pack="denoise"`）；
   提取音频与音量统一不需要模型。
5. 底部开始按钮文案为动作名 + 已选数量（如「人声分离（3）」）。未选文件点开始提示「先添加要处理的
   视频或音频。」；对应模型未就绪时提示「先下载人声分离模型。」/「先下载降噪模型。」。开始时把
   已选文件提交给 core，成功后清空已选并提示「已加入处理队列。」；有任务运行时显示「取消全部」。
6. `JobList` 显示队列条目：动作 / 模式标签、状态文案与百分比、进度条、失败 / 完成提示、结果
   chip（点击在文件夹中显示：人声 / 伴奏 / 人声视频 / 配乐视频 / 音量统一 / 降噪 / 音频）、取消按钮，以及「清空已完成」。
7. 窗口 store 默认 `work.action = 'separate'`、`work.mode = 'both'`。

## 队列与通用流程

- `JobQueue.start(files, action, mode, mergeVideo)`：动作必须是 `SOUND_ACTIONS` 之一（否则 core 抛
  「请选择要做的事。」）；mode 非法回退 `both`；`mergeVideo` 仅在 `action === 'separate'` 时记入任务
  （缺省 `false`），与模式无关。`separate` 需要 `separate` 模型包、`denoise` 需要 `denoise` 模型包，
  未就绪时返回 `{ jobIds: [], modelReady: false }` 且不入队。
- 文件按 `resolve(path).toLowerCase()` 去重；全部无效时抛「没有可以处理的视频或音频。」。
- 队列串行：一次只处理一个文件，同一批（同一次提交）共用一个输出文件夹。
- 每个任务先进入 `decoding`（进度 0.01），调用 `probeMedia` 读取 ffmpeg `-hide_banner -i` 输出
  （30 秒超时、日志上限 32 KB；非零退出码照常解析）：时长、是否有音频流、声道数、采样率、位深。
  解析不出（无时长、无音频流且无 `Input #`）→「无法读取这个文件，可能已损坏。」；没有音频流 →
  「这个文件里没有声音，无法处理。」。
- ffmpeg 运行时长由 `FfmpegBridge` 默认 15 分钟超时（超时 →「处理超时，请重试。」）；已知媒体时长
  时，窗口把宿主 `progress.time` 换算为 0..1 回传，service 映射到各阶段进度。非零退出码不抛错，
  由 service 按动作判断；core 记录 `ffmpeg 退出码 <code>：<日志末 1500 字>`（warn）。
- 任务成功后，core 校验每个输出文件存在且大小 > 0；有不存在的输出或 0 字节输出时删除此次任务的全部
  输出并报「文件没有保存成功，请重试。」。任务失败 / 取消时释放本任务预留的输出序号，不占用后续任务
  的命名；界面只显示受控结论文案（带系统错误码或英文的异常统一降级为「处理失败，请重试。」），详情由
  core 记录 `处理失败 <文件名>：<原因>`（error）。
- 临时文件写入见「取消与清理」。

## 提取音频（`extract`）

- 输出：固定 WAV 16-bit / 44.1kHz / 双声道，`-rf64 auto`（超过 4GB 自动 RF64）。
- 路径：`extractOutputPath`：`<原名>.wav`；与源文件同路径、已存在或本批已占用时，依次尝试
  `<原名> [1].wav`、`<原名> [2].wav`……最多 1001 次，超出抛「同一目录下同名文件太多，无法保存结果。」。
- 流程：`writeOutput` 内状态 `extracting`（进度 0.02）→ ffmpeg：

  ```text
  -y -i <input> -vn -sn -dn -af aresample=async=1:first_pts=0 -acodec pcm_s16le -ar 44100 -ac 2 -rf64 auto <output>
  ```

  实际参数由 `extractAudioArgs` 生成；进度 `0.02 + p * 0.97`。非零退出码 →「无法读取这个文件，
  可能已损坏。」。
- `rules-extract.ts` 同时移植了 8 种 `AudioFormat`（mp3 / aac / m4a / flac / wav / alac / ogg / opus）
  的扩展名与编码参数（`audioFormatCodecArgs`，含高清位深 `s24/pcm_s24le/s32` 分支），供「转换」模块
  复用；当前窗口与 service 未提供格式选择，只走默认 WAV 分支。

## 音量统一（`loudness`）

- 目标：`LOUDNESS_TARGET = -16` LUFS，`LOUDNESS_PEAK = -1.5` dBTP，LRA 11（测量）/ 7..50（应用）。
- 第一遍只测量（状态 `measuring`，进度 0.03，日志上限 128 KB）：

  ```text
  -hide_banner -nostats -i <input> -vn -sn -dn -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json -f null -
  ```

  进度 `0.03 + p * 0.42`。`parseLoudness` 取日志中最后一对 `{…}` 的 JSON，读取 `input_i`、
  `input_tp`、`input_lra`、`input_thresh`、`target_offset`（`-inf` 视为 −∞；缺项或解析失败为
  `null`）。非零退出码或解析失败 →「量不出音量（文件可能已损坏）」。
- 判定：
  - 静音（`integrated` 非有限值或 < −69）：跳过，`message` 为「没有声音，已跳过。」，无输出。
  - 已达标（`|integrated + 16| < 0.5` 且 `truePeak ≤ -1.4`）：
    - 单文件：跳过，`message` 为「已经够标准，没有重新处理。」，无输出。
    - 批量：原样复制源文件到 `soundOutputPath(action='loudness', extension=源扩展名)`，输出该副本。
- 第二遍调整（状态 `adjusting`，进度 0.45）：
  - 输出格式由 `soundOutputFor(input, { bits })` 决定（见「输出格式矩阵」），文件名
    `<原名>_音量统一<扩展名>`（冲突或等于源文件时加 `_1`、`_2`…）。
  - 滤镜：`loudnorm=I=-16:TP=-1.5:LRA=<clamp(range,7,50) 两位小数>:measured_I=…:measured_TP=…:measured_LRA=…:measured_thresh=…:offset=…:linear=true`。
  - 采样率：`.opus` → 48000；源采样率缺失或 < 8000 → 48000；> 96000 → 96000；其余保留源采样率。
  - 参数：

    ```text
    -y -i <input> [-map 0:v:0 -map 0:a:0 -c:v copy | -vn] -sn -dn -af <loudnorm 滤镜> -ar <采样率> <format.audioArgs> <output>
    ```

    视频输入保留原画面轨（`-c:v copy`），只替换音轨；进度 `0.45 + p * 0.55`。非零退出码 →
    「音量调整失败，请重试。」。

## 降噪（`denoise`）

- 需要 `denoise` 模型包就绪，否则「缺少降噪模型，请先下载。」。
- 声道：`(sourceChannels ?? 2) <= 1 ? 1 : 2`（单声道保持单声道，其余按双声道）；采样率固定
  48 kHz；输出容器与编码由 `soundOutputFor` 决定（见矩阵）。
- 临时目录 `ctx.paths.temp/qingjian-denoise-<jobId>/`：`in.f32`（解码 PCM）、`out.f32`（降噪结果）。
- 步骤：
  1. `decoding`（0.01 → 0.05）：ffmpeg 解码为交错 float32 PCM：

     ```text
     -y -i <input> -vn -sn -dn -af aresample=async=1:first_pts=0 -ac <channels> -ar 48000 -f f32le -c:a pcm_f32le <in.f32>
     ```

     非零退出码 →「无法读取这个文件，可能已损坏。」；`in.f32` 不存在或为空 →「这个文件里没有声音，
     无法处理。」。
  2. `denoising`（0.05 → 0.90，按 sidecar 进度 `0.05 + p * 0.85`）：调用 sidecar

     ```text
     binaries/qingjian-separate denoise <in.f32> <denoise 模型路径> <out.f32> <threads> <channels>
     ```

     线程数 `workerThreads() = clamp(availableParallelism() - 2, 2, 12)`。stderr 非空时记 warn 日志
     `降噪组件输出：…`（截取前 800 字）；非零退出码 →「降噪失败，请重试。」；`out.f32` 缺失或为空
     同样报该文案。
  3. `encoding`（0.90 → 1.0）：文件名 `<原名>_降噪<扩展名>`（冲突加 `_1`…）。视频保留画面轨，音频
     只换音轨：

     ```text
     -y -f f32le -ar 48000 -ac <channels> -i <out.f32> [-i <source> -map 1:v:0 -map 0:a:0 -c:v copy] -sn -dn <format.audioArgs> <output>
     ```

     非零退出码 →「降噪失败，请重试。」。
  4. `finally` 删除整个临时目录。

## 人声分离（`separate`）

- 需要 `separate` 模型包就绪，否则「缺少人声分离模型，请先下载。」。
- 输出固定 WAV 16-bit / 44.1kHz / 双声道（`-rf64 auto`）。
- 路径：`separateOutputPaths` 返回 `{ vocals, music, videoVocals, videoMusic }`：音频为
  `<原名>_人声.wav`、`<原名>_伴奏.wav`；只检查本次保留的份，若与源文件同路径、已存在或本批已占用，
  则本次保留的输出一起改用 `<原名>_1_人声.wav` / `<原名>_1_伴奏.wav`（再 `_2`…最多 1001 次），超出抛
  「同一目录下同名文件太多，无法保存结果。」。保留的音频与成片先在本批预留。`job.mergeVideo` 为真且
  输入为视频时，按模式额外规划成片：`vocals` 规划 `<原名>_人声<视频扩展名>`，`music` 规划
  `<原名>_伴奏<视频扩展名>`，`both` 两者都规划（扩展名由 `soundOutputFor` 决定：`.mp4` / `.m4v` /
  `.mov` 保持原扩展名，其余视频为 `.mkv`）；成片与音频一起参与撞名判断与序号（同一 `base` 一起 `_1`…）。
- 临时目录 `ctx.paths.temp/qingjian-separate-<jobId>/`：`in.f32`、`stems/`。
- 步骤：
  1. `decoding`（0.01 → 0.02）：

     ```text
     -y -i <input> -vn -sn -dn -af aresample=async=1:first_pts=0 -ac 2 -ar 44100 -f f32le -c:a pcm_f32le <in.f32>
     ```

     非零退出码 →「无法读取这个文件，可能已损坏。」；`in.f32` 缺失或为空 →「这个文件里没有声音，
     无法处理。」。
  2. `separating`（0.02 → 0.96，按 sidecar 进度 `0.02 + p * 0.94`）：

     ```text
     binaries/qingjian-separate <in.f32> <separate 模型路径> <stemsDir> <vocals|accompaniment|both> <threads>
     ```

     界面值 `music` 传给 sidecar 时映射为 `accompaniment`，`both` 原样传递。stderr 非空记 warn 日志
     `分离组件输出：…`（截取前 800 字）；非零退出码或保留的 stem 文件缺失 / 小于 8 字节 →
     「人声分离失败，请重试。」。
  3. `encoding`（0.96 → 1.0）：依次把保留的 stem 编码为 WAV：

     ```text
     -y -f f32le -ar 44100 -ac 2 -i <stems/xxx.f32> -c:a pcm_s16le -rf64 auto <output>
     ```

     需要自动合成视频时，再按模式把对应 WAV（人声 / 配乐）合回原视频（画面直接复制，音轨按
     `soundOutputFor(source)` 重新编码为 AAC 256k，mp4 系加 `-movflags +faststart`）：

     ```text
     -y -loglevel error -i <source> -i <人声或配乐.wav> -map 0:v:0 -map 1:a:0 -c:v copy -sn -dn <format.audioArgs> <output>
     ```

     进度按总步数（保留的音频份数 + 需要合成的成片数，`both` 勾选时为 4 步）以
     `0.96 + ((step + p) * 0.04) / 步数` 推进；任一编码或合成非零退出码 →「人声分离失败，请重试。」。
     成品输出顺序：先音频（人声、伴奏），再成片（人声成片、配乐成片）。
  4. `finally`：未全部成功时删除已生成的成品（含已写出的配乐音频与成片）；无论成败都删除临时目录。

## 输出位置

- 单文件（本次提交只有 1 个文件）：输出到源文件所在目录 `dirname(source)`。
- 多文件（同一次提交 ≥ 2 个文件）：在第一个源文件所在目录下新建文件夹
  `非丨觅音导出_YYYYMMDD_HHMMSS`（`timestampedFolderName`；同名时 `_2`、`_3`…），整批共用；目录
  创建失败或超过 1000 次同名时给出对应错误（写权限 / 磁盘问题 →「写不了文件，请检查磁盘空间或
  权限。」；同名过多 →「同一目录下同名文件夹太多，无法保存结果。」）。
- 不保留源文件的子目录结构，整批统一写入该输出文件夹。
- 一批任务全部结束（完成 / 失败 / 取消）后，若批量文件夹为空则自动删除（`removeIfEmpty`）。

## 输出格式矩阵（`soundOutputFor`）

视频输入（`soundOutputFor` 判断 `video: true`）：

| 源容器 | 输出容器 | 音轨编码 |
|---|---|---|
| `.mp4` / `.m4v` / `.mov` | 保持原扩展名（`-movflags +faststart`） | AAC 256k |
| 其它视频扩展名 | `.mkv` | AAC 256k |

音频输入（`hiRes = (sourceBits ?? 16) > 16`）：

| 源扩展名 | 输出容器 | 编码 / 参数 |
|---|---|---|
| `.flac` | `.flac` | `flac`，`-sample_fmt s16`（hiRes 时 `s32`） |
| `.mp3` | `.mp3` | `libmp3lame -b:a 320k` |
| `.m4a` / `.aac` / `.m4b` | `.m4a` | `aac -b:a 256k -movflags +faststart` |
| `.ogg` / `.oga` | `.ogg` | `libvorbis -b:a 320k` |
| `.opus` | `.opus` | `libopus -b:a 128k` |
| 其它（含 `.wav`） | `.wav` | `pcm_s16le`（hiRes 时 `pcm_s24le`），`-rf64 auto` |

识别为声音文件的扩展名（大小写不敏感）：视频 18 种（`.mp4 .mov .avi .3gp .mkv .flv .wmv .mpeg
.mpg .webm .h264 .rm .rmvb .vob .ts .m4v .mts .m2ts`）、音频 21 种（`.mp3 .wav .flac .m4a .aac .ogg
.wma .aiff .alac .ac3 .amr .ape .au .mka .opus .ra .wv .aif .caf .m4b .oga`）。

## 状态机与进度

`JobStatus`：`pending` | `measuring` | `decoding` | `adjusting` | `denoising` | `separating` |
`extracting` | `encoding` | `done` | `failed` | `canceled`。

| 动作 | 状态流转 | 进度区间（job.progress） |
|---|---|---|
| 提取音频 | `pending → decoding → extracting → done` | 探针 0.01；提取 `0.02 + p×0.97` |
| 音量统一 | `pending → decoding → measuring → adjusting → done`（静音 / 已达标单文件直接 `done` 且无输出；批量已达标复制后 `done`） | 探针 0.01；测量 `0.03 + p×0.42`；调整 `0.45 + p×0.55` |
| 降噪 | `pending → decoding → denoising → encoding → done` | 探针 0.01；解码 `0.01 + p×0.04`；降噪 `0.05 + p×0.85`；编码 `0.9 + p×0.1` |
| 人声分离 | `pending → decoding → separating → encoding → done` | 探针 0.01；解码 `0.01 + p×0.01`；分离 `0.02 + p×0.94`；编码 `0.96 + ((i + p)×0.04)/步数`（保留的音频份数 + 成片数） |

- `done` 时 `progress = 1`、`message` 为 `result.message`（大多数为空，静音 / 已达标有提示文案）。
- 异常分支：`failed`（`message` 为结论文案）或 `canceled`（`message = '已取消'`）。
- 窗口状态文案（`format.statusLabel`）：等待处理 / 正在读取文件 / 正在量音量 / 正在调整音量 / 正在降噪 /
  正在分离人声与配乐 / 正在提取音频 / 正在保存结果 / 已完成 / 处理失败 / 已取消；进行中显示
  `状态 · N%`。任务标签：人声分离显示模式（只要人声 / 只要配乐 / 两份都要），其余显示动作名。
  `jobProgressOf` 对 `done` 固定返回 100。
- `qj:job` 节流 120ms；阶段切换与终态强制发；整体进度取全部任务（已完成按 1、其余按 progress）均值。

## 取消、原子写与清理

- 取消等待中的任务：直接置 `canceled`（`已取消`）并释放批次计数。
- 取消当前任务：`AbortController.abort()` → `FfmpegBridge` 向窗口发 `qj:ffmpeg-cancel { runId }` 并
  reject；`SidecarTool` 标记 `aborted` 并 `ctx.shell.kill(pid, { force: true })`。service 检测到中止后
  删除本次已产出的结果（含编码中的当前文件），任务标记 `canceled`；之前完成的任务结果保留。
- 取消全部：所有 `pending` 置 `canceled`，当前任务中止。
- `clearFinished`：移除 `done` / `failed` / `canceled` 条目（保留当前任务）。
- `onBeforeQuit` → `JobQueue.shutdown()`：取消全部、`bridge.cancelAll()` 取消所有 ffmpeg、
  `sidecar.killAll()` 结束全部随包进程，最多等待队列循环 3 秒后收尾。
- 原子写：成品先写入同目录同扩展名的独占临时文件 `非剪写入中_<uuid><ext>`，成功后优先用硬链接落到
  最终路径（目标已存在会失败，不覆盖），再删临时文件；文件系统不支持硬链接时（`ENOTSUP` /
  `EOPNOTSUPP` / `ENOSYS` / `EINVAL` / `EXDEV` / `EPERM`，如 exFAT/SMB）回退 `copyFile(temp, final,
  COPYFILE_EXCL)`，同样不覆盖已有文件；复制失败清理本次成品与临时文件；失败、取消或悬空时删除本次
  临时文件。错误映射（`lib/fsPolicy.ts`，只输出中文结论，不露路径、错误码与英文）：`EEXIST` /
  `ENOTEMPTY` →「同名文件已存在，请换一个位置或重试。」；`ENOENT` →「找不到相关文件，请确认文件还在
  后重试。」；`EACCES` / `EPERM` →「没有写入权限，请检查文件夹权限后重试。」；`EROFS` →「当前位置
  不能写入，请换一个文件夹。」；`ENOSPC` / `EDQUOT` →「磁盘空间不足，请清理后重试。」；`EIO` →
  「读写文件失败，请检查磁盘后重试。」；`ENOTSUP` 等不支持 →「当前文件夹不支持这样保存，请换一个文
  件夹。」；`EMFILE` / `ENFILE` →「文件打开太多，请稍后重试。」；其它 →「写不了文件，请检查磁盘空
  间或权限。」；取消保留「已取消」。
- 临时目录：`ctx.paths.temp/qingjian-<action>-<jobId>/`（仅降噪与人声分离创建），任务结束后递归删除；
  创建失败 →「写不了文件，请检查磁盘空间或权限。」。人声分离的 `stems/` 创建也放在 `try` 内，失败时
  同样清理整个临时目录。
- 防覆盖：输出路径生成时同时检查文件是否已存在、本批是否已预留、以及是否与源文件同路径
  （`resolve` 比较）。

## 错误文案

| 场景 | 文案 |
|---|---|
| 无动作 / 非法动作 | 请选择要做的事。 |
| 提交文件为空 | 没有可以处理的视频或音频。 |
| 模型缺失（任务内） | 缺少人声分离模型，请先下载。 / 缺少降噪模型，请先下载。 |
| 探针无法解析或解码失败 | 无法读取这个文件，可能已损坏。 |
| 无音频流 / 中间 PCM 为空 | 这个文件里没有声音，无法处理。 |
| 响度测量失败 | 量不出音量（文件可能已损坏） |
| 音量调整失败 | 音量调整失败，请重试。 |
| 降噪失败（sidecar / 编码 / 中间文件缺失） | 降噪失败，请重试。 |
| 人声分离失败（sidecar / 编码 / stem 缺失） | 人声分离失败，请重试。 |
| 随包程序启动失败 | 音频组件不可用，请重新安装轻剪。（细节写 core 日志 `随包程序启动失败（program）：…`） |
| ffmpeg 超时（15 分钟） | 处理超时，请重试。 |
| 成品校验未通过 | 文件没有保存成功，请重试。 |
| 同名文件过多 | 同一目录下同名文件太多，无法保存结果。 |
| 写文件失败 | 按 `fsPolicy` 映射的中文结论（同名已存在 / 找不到文件 / 没有权限 / 磁盘不足 / 读写失败等，见「取消、原子写与清理」） |
| 显示结果文件 | 找不到要显示的文件。 |
| 取消 | 已取消 |
| 音量统一跳过 | 没有声音，已跳过。 / 已经够标准，没有重新处理。 |

界面错误统一走 `format.messageOf`（只显示结论，RL-08）；失败细节在 core 日志（`ffmpeg 退出码…`、
`分离组件输出：…`、`降噪组件输出：…`、`处理失败 <文件名>：…`）。

## 录音缺口与飞剪差异

- **录音（`miyin/take.dart`）未实现**：飞剪密音包含从麦克风采集音频，搭手宿主当前没有麦克风采集
  API，本阶段不做，界面上也没有录音入口。
- **提取音频只输出 WAV**：8 种音频格式规则已移植在 `rules-extract.ts`（供「转换」模块复用），但
  `extract` 动作固定 `audioFormatExtension(null) = '.wav'`，不做格式选择。
- **不保留源目录结构**：飞剪按源目录规划输出；轻剪统一写入源目录（单文件）或新建的
  `非丨觅音导出_YYYYMMDD_HHMMSS` 文件夹（批量）。
- **批量已达标素材**：音量统一在批量任务中对已达标素材原样复制（单文件直接跳过）。
- **解析失败直接判定「无法读取」**：以 ffmpeg 探针输出判定媒体信息，没有额外播放器探测。
- **自动合成视频**：仅在输入为视频且勾选开关时生效，三种模式都支持（`both` 分别合成人声成片和配乐成片）；
  按源视频容器策略输出成片（画面流复制，不重新编码视频；源为 mp4/m4v/mov 保持扩展名，其余为 `.mkv`），
  音轨为 AAC 256k。界面结果标签区分「人声视频」「配乐视频」与音频「人声」「伴奏」。
- 术语统一为「配乐 / 伴奏」（旧文档中的「环境音」即模型输出的伴奏轨）。

## 文件与职责

- `src-dashou/features/sound/rules.ts`：密音纯规则与统一再导出（动作信息、扩展名表、输出容器矩阵、
  命名与防重、响度、降噪、分离参数与模式、自动合成视频的命名与合成参数 `separateMergeArgs`）；
  `rules-extract.ts`：提取音频与格式参数；两者均无 I/O。
- `src-dashou/features/sound/service.ts`：`processSoundJob` 四个动作的流程、进度与错误文案；
  `probe.ts` / `probeParse.ts`：ffmpeg 探针执行与纯日志解析。
- `src-dashou/features/sound/rules.test.ts`：`pnpm test` 运行的 15 项测试（规则、sidecar 参数、探针解析、
  错误映射、下载归属、原子写）；`rules-merge.test.ts`：自动合成视频按模式命名与合成参数 2 项测试。
  命名类断言统一用 `node:path.join` 生成期望路径，兼容 Windows 反斜杠与 POSIX 斜杠。
- `src-dashou/jobs.ts`：队列、批次与输出文件夹、预留路径、取消与清理、`qj:job` 节流 120ms。
- `src-dashou/ffmpeg.ts`：`FfmpegBridge`（15 分钟超时、日志上限 64 KB 默认、按 runId 收尾并返回
  `{ code, logs }`、转发 `qj:ffmpeg-run` / `qj:ffmpeg-cancel`）。
- `src-dashou/lib/fsUtil.ts` / `fsPolicy.ts` / `downloadLease.ts`：原子写与硬链接回退、错误结论映射、
  唯一文件夹、空目录清理、`pathKey`。
- `src-dashou/lib/sidecarTool.ts` 与 `sidecar.ts`：随包程序启动、按 pid 收集事件与行协议解析。
- 窗口 `src/pages/sound/`：`SoundPage` 编排；`SoundMenu`、`ModePicker`、`JobList` 展示与交互；
  `src/components/common/ModelBar.vue` 展示模型包。
