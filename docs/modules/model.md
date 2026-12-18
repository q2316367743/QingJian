# 模型管理

模型不随插件安装包分发，运行时下载到插件私有数据目录 `ctx.paths.data/models/sound-v1/`（宿主当前
拒绝非空 `bundle.resources`；模型文件不写进安装包）。当前有四个独立模型包：

| `ModelPackId` | 名称 | 相对路径 | 大小（`total`） |
|---|---|---|---|
| `separate` | 人声分离模型 | `separate/UVR-MDX-NET-Voc_FT.onnx` | `66_762_795` 字节（约 63.7 MiB） |
| `denoise` | 降噪模型 | `denoise/dpdfnet2_48khz_hr.onnx` | `10_596_848` 字节（约 10.1 MiB） |
| `vad` | 识别组件 | `vad/silero_vad.onnx` | `643_854` 字节（约 630 KB） |
| `asr` | 去口误组件 | `asr-v1/` 下 5 个文件（Paraformer int8、tokens、标点 int8/原版、tokens.json、VAD） | `323_817_506` 字节（约 310 MB） |

`MODEL_PACK_IDS = ['separate', 'denoise', 'vad', 'asr']`；每个包的状态见「状态与事件」。ASR 包逐文件校验与
镜像清单详见 [asr.md](asr.md)，当前尚未实际下载模型或实机推理。

## 文件清单与校验

每个包可接受若干「文件大小 → SHA-256」组合（`sizes`），下载完成后按实际大小查表并比对摘要。启动时的
就绪校验也会实算 SHA-256：`verifyModelFile` 先要求文件为普通文件且大小命中 `sizes`，再查
`ctx.paths.data/models/verify-cache.json`（按绝对路径记录 `size / mtimeMs / sha256`）；缓存缺失、大小或
修改时间变化时重新读取全文件计算 SHA-256 并回写缓存，缓存命中才复用摘要。首次启动会为已下载的模型
实算一次，之后启动按大小 + 修改时间复用；同大小但内容损坏的包会判为未就绪并允许重新下载，缓存文件
损坏时忽略并按空缓存重新校验。

### 人声分离模型（`separate`，`VOC_FT`）

- 可接受：大小 `66_762_795` → SHA-256
  `e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d95a00fad4`。
- 裸模型（`bare`）：官方原版大小 `66_762_490`、SHA-256
  `534b2070fcc7df514b13ef660dc8cbb328679c2374d04354a5c42bb14ecce111`。若下载到该版本，先补上
  sherpa-onnx 需要的 ONNX `metadata_props` 字节再复算大小与摘要，与转好的版本一致。
- 补写的 metadata 条目（`onnxMetadata`，键值均须短于 128 字节）：

  | 键 | 值 |
  |---|---|
  | `model_type` | `UVR` |
  | `model_name` | `UVR-MDX-NET-Voc_FT` |
  | `sample_rate` | `44100` |
  | `comment` | `This model is downloaded from https://github.com/TRvlvr/model_repo/releases` |
  | `n_fft` | `6144` |
  | `center` | `1` |
  | `window_type` | `hann` |
  | `win_length` | `6144` |
  | `hop_length` | `1024` |
  | `dim_t` | `256` |
  | `dim_f` | `3072` |
  | `dim_c` | `4` |
  | `stems` | `2` |

- 镜像顺序（`urls`，依次重试）：
  1. `https://modelscope.cn/models/k2-fsa/sherpa-onnx-models/resolve/master/source-separation-models/UVR-MDX-NET-Voc_FT.onnx`
  2. `https://hf-mirror.com/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx`
  3. `https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR-MDX-NET-Voc_FT.onnx`
  4. `https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/UVR-MDX-NET-Voc_FT.onnx`
  5. `https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/UVR-MDX-NET-Voc_FT.onnx`
- v1 兼容路径（`legacyPath`）：`ctx.paths.data/models/UVR-MDX-NET-Voc_FT.onnx`。启动时若新路径无效
  但旧路径大小有效，直接复用旧文件，不重复占磁盘。

### 降噪模型（`denoise`，`DPDFNET`）

- 可接受两种大小与摘要：
  - `10_493_337` → `7f0575a5cec0ba4ffd8f8bd657e06d007e4ccdd955d76faab922b9d3291dc14b`
  - `10_596_848` → `0b399f8a58dc4d70d8cd97541f5c39869406145193b957d00a03b66070944928`
- 镜像顺序：
  1. `https://hf-mirror.com/Ceva-IP/DPDFNet/resolve/main/onnx/dpdfnet2_48khz_hr.onnx`
  2. `https://huggingface.co/Ceva-IP/DPDFNet/resolve/main/onnx/dpdfnet2_48khz_hr.onnx`
  3. `https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/dpdfnet2_48khz_hr.onnx`
- 无裸模型补丁、无兼容旧路径。

### 识别组件（`vad`，`SILERO_VAD`）

整理判断口播 / 成片时用到的 silero VAD（与飞剪随包文件字节一致）。

- 可接受：大小 `643_854` → SHA-256
  `9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6`。
- 只接受该大小与摘要：官方 Release 当前返回的 589,437 字节文件 protobuf 解析失败，已放弃，不列入
  `sizes`；下载到大小不符的文件会在写入阶段直接按「文件大小不符」失败。
- 镜像顺序（`urls`，依次重试）：
  1. `https://gh-proxy.com/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx`
  2. `https://ghproxy.net/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx`
  3. `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx`
- 无裸模型补丁、无兼容旧路径；模型不进安装包，首次使用需联网下载，下载事件仍为 `qj:model`。

## 状态与事件

`ModelState`：`ready`、`downloading`、`progress`（0..1）、`received`、`total`、`error`、
`notice`（普通提示，不表示失败；运行中的包状态始终为空，只在排队冲突返回值里带出）。

- 事件 `qj:model`（`EVENTS.MODEL`）：payload 为 `ModelEventPayload = { packId, ...ModelState }`。
- 非强制 emit 节流 140ms（下载进度按块刷新）；状态切换（开始 / 取消 / 成功 / 失败）强制 emit；
  排队冲突不修改包状态、不 emit，仅通过返回值带出 `notice`。
- `bootstrap()` 返回 `models: { separate, denoise, vad, asr }`，同时保留 `model = models.separate` 兼容旧字段。

## 下载生命周期

- `init()`（core 启动时）：先读 `verify-cache.json`，再对每个包调用 `verifyModelFile(targetPath)`——校验
  文件存在、为普通文件、大小命中 `sizes` 表，并按大小 + 修改时间缓存实算 SHA-256；摘要不匹配视为未就绪
  （不会误把同大小损坏文件当就绪）。全部有效则 `ready: true / progress: 1 / received: total`；否则对
  有人声分离旧路径的包再检查 `legacyPath`，有效则以旧路径为 `activePath` 并置就绪。
- `startDownload(pack)`：
  - `pack` 非法时回退为 `separate` 的当前状态（core `Center.packOf` 也会先回退）。
  - 已就绪或正在下载：直接返回当前状态副本，不重新下载。
  - 已有另一个包在下载（单一下载归属）：不改本包状态、不 emit，返回
    `{ ...当前状态, error:'', notice:'先等当前模型下载完成。' }`；窗口以普通提示展示，不进入失败态，
    按钮仍是「下载模型」。
  - 否则新建 `AbortController` 与本次尝试独占的临时路径 `<目标文件>.part-<8位随机>`（经
    `lib/downloadLease.ts` 取得归属），状态重置为 `ready:false / downloading:true / progress:0 / received:0 /
    error:'' / notice:''` 并强制 emit，后台开始下载，立即返回当前状态；整个下载主体（含 `mkdir`）包在
    try/catch/finally 内，失败会释放归属并置 `downloading:false`。
- 单个镜像（`fetchUrl`）：
  - 使用桌面浏览器 `User-Agent`（Chrome UA）、`redirect: 'follow'`。
  - HTTP 非 2xx 或没有响应体：抛 `HTTP <status>`。
  - 流式读取并写入本次尝试的 `.part-<随机>`，边写边算 SHA-256；已收字节超过最大可接受大小立即取消
    读取并抛「文件大小不符」。
  - 每块更新 `progress = min(1, received / total)`、`received` 并节流 emit。
  - 若下载到裸模型（大小与摘要命中 `bare`）：在本次 `.part-<随机>` 末尾追加 `onnxMetadata`，重新读大
    小并计算摘要。
  - 按最终「大小 → SHA-256」表校验，未命中或摘要不一致抛「文件校验没通过」。
  - 通过后、改名之前再检查中止与归属；`rename` 为正式文件后若取消 / 被新任务取代，则删除刚改名的
    成品并不再改写状态；仍归属本次尝试时记录该文件的 `size / mtimeMs / sha256` 到校验缓存，
    `activePath = 目标路径`、状态置
    `ready:true / downloading:false / progress:1 / received:<文件大小> / total / error:'' / notice:''` 并强制 emit。
  - 单镜像任一失败：只删除本次尝试的 `.part-<随机>`（不碰重下任务的临时文件），记录 warn 日志
    `<模型名>下载地址不可用：<host>（<原因>）`（host 解析失败时保留原地址），继续下一个镜像。
  - 全部失败：记录 error 日志 `<模型名>全部下载地址失败：<最后错误>`，状态置 `ready:false /
    downloading:false / progress:0 / received:0 / error:'模型下载失败，请检查网络后重试。' /
    notice:''` 并强制 emit。
- `cancelDownload(pack)`：
  - `pack` 非法回退 `separate`；没有匹配的进行中下载则返回当前状态副本。
  - 匹配时：释放归属、`abort.abort()` 并尝试删除本次 `.part-<随机>`，状态置
    `downloading:false / progress:0 / received:0 / error:'' / notice:''`（仍 `ready:false`）并强制 emit；下载循环
    检测到中止 / 失去归属后清理自己的临时文件并退出，不再改写状态。取消后立即重下会创建新的独立
    临时文件，两次尝试互不误删。
  - `finally` 兜底删除本次尝试的临时文件（改名成功后该路径已不存在）。
- 下载异常（`mkdir`、网络层等未预期错误）：若仍归属本次尝试，释放归属、置 `downloading:false` 与结论
  「模型下载失败，请检查网络后重试。」，详情记 error 日志 `<模型名>下载异常：<原因>`。
- 下载归属由 `lib/downloadLease.ts` 的 `createDownloadLease()` 管理：全局同一时间只存在一个
  `DownloadOwner { pack, abort, partPath }`；`acquire` 已有归属时返回 `null`，`owns` 按对象身份判断，
  `release` 仅释放同一 owner，`cancel(pack)` 仅回收匹配 `pack` 的 owner；`attemptPartPath` 生成
  `<目标文件>.part-<8位随机>`。同一时间只允许一个模型包下载；下载中在另一包点下载会得到普通提示，
  不写 `error`、不改包状态。

## 界面

### `ModelBar.vue`（密音页、设置页与整理页识别组件提示共用）

props `pack: ModelPackId`（默认 `separate`），读取 `app.models[pack]`：

| 状态 | 标题 | 说明 | 操作 |
|---|---|---|---|
| 下载中 | `正在下载<名称>` | `N% · 已下载 / 总量` + 进度条 | 「取消下载」 |
| 已就绪 | `<名称>` | 模型已保存在本机，随时可以开始处理。 | 「已就绪」标签 |
| 未就绪且有 error | `需要下载<名称>` | 显示 `state.error` | 「重新下载」 |
| 未就绪 | `需要下载<名称>` | `首次使用需要下载<约 64 MB / 约 10 MB / 约 630 KB / 约 310 MB>的模型文件，之后无需再次下载。` | 「下载模型」 |

- 排队冲突：`downloadModel` 返回值 `notice` 非空时用 `MessagePlugin.info` 作为普通提示展示
  「先等当前模型下载完成。」；store 覆盖状态时清空 `notice`，`error` 保持为空，说明与按钮文案维持
  未就绪默认样式（「下载模型」）。
- 名称：`separate` →「人声分离模型」，`denoise` →「降噪模型」，`vad` →「识别组件」，`asr` →「去口误组件」；
  大小提示分别约 64 MB / 约 10 MB / 约 630 KB / 约 310 MB。
- 设置页「模型与组件」分区并列展示 `pack="separate"`、`pack="denoise"`、`pack="vad"` 与 `pack="asr"` 四条；密音页只
  显示当前动作对应的模型条（`separate` / `denoise`）；整理页用 `VadNotice` 显示识别组件状态（文案
  「分成口播和成片需要先准备好识别组件」），支持下载 / 取消 / 重试。

### 首页模型状态胶囊

- 任一包下载中：`模型下载 N%`（取正在下载的包）；四个包都就绪：`模型已就绪`；部分就绪：`模型部分就绪`；
  都未就绪：`模型未下载`；圆点颜色随下载中 / 全就绪变化；点击进入设置页。
- 窗口 store：`models` 初始 total 分别为 `66_762_795` / `10_596_848` / `643_854` / `323_817_506`，空状态 `notice` 为 `''`；
  `bootstrap` 优先读 `state.models`，`model` 计算属性等同 `models.separate`；`qj:model` 事件按
  `packId` 更新对应包；`downloadModel(pack)` / `cancelDownloadModel(pack)` 用接口返回值立即覆盖对应包
  状态（默认 `pack` 为 `separate`）；`downloadModel` 返回 `ModelState` 供 `ModelBar` 读取 `notice`
  提示，写入 store 时把 `notice` 清空。
