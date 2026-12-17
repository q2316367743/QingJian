# 密音 · 人声分离

## 用户流程

1. 首页添加一个或多个视频（或选择文件夹），点击「密音」tile / 「下一步 · 人声分离」进入 `/sound`。
2. 在「保留什么」里选一种输出：
   - 只保留人声（`vocals`）
   - 只保留环境音（`accompaniment`）
   - 两份都导出（`both`）
3. 首次使用先下载模型（`ModelBar`）；模型就绪后点底部「开始分离」。
4. 视频按队列顺序逐个处理；进度条实时更新，可取消单个、取消全部或清空已完成条目。
5. 完成后点结果条目「在文件夹中显示」。

`SoundMenu` 顶部是文件信息卡（首个文件名、数量、总大小）与 4 张工具卡；只有「人声分离」可用，
其余 3 张（提取音频 / 音量统一 / 降噪）点击提示还在准备中。

## 状态机

任务状态：`pending → decoding → separating → encoding → done`，异常分支 `failed` / `canceled`。

- `decoding`：ffmpeg 解码为 44.1kHz 双声道小端 float32 PCM（`input.f32`）。
- `separating`：Rust sidecar 按模型输出写出选中 stem 的 float32 PCM（`stems/vocals.f32` 等）。
- `encoding`：ffmpeg 把每个选中的 stem 编码为 WAV（`pcm_s16le`，`-rf64 auto`）。
- 进度映射：解码 `0.04`，分离 `0.08 → 0.90`（按侧车进度 `0.08 + p * 0.82`），编码 `0.92 → 1.0`。

## 调用的 ffmpeg 参数

解码（`decodeArgs`）：

```text
-y -i <input> -vn -sn -dn -af aresample=async=1:first_pts=0 -ac 2 -ar 44100
-f f32le -c:a pcm_f32le <input.f32>
```

编码（`encodeArgs`）：

```text
-y -f f32le -ar 44100 -ac 2 -i <stem.f32>
-c:a pcm_s16le -rf64 auto <output.wav>
```

## sidecar 调用

```text
binaries/qingjian-separate <input.f32> <model.onnx> <stemsDir> <vocals|accompaniment|both> <threads>
```

- 线程数：`clamp(availableParallelism() - 2, 2, 12)`。
- 进度：sidecar 在 stdout 逐行打印 `PROGRESS <0..1>`，由 `SidecarRunner` 解析并回调。
- 启动 / 运行失败由 `SidecarRunner` 写入日志，任务收敛为「人声分离失败，请重试。」或
  「分离组件不可用，请重新安装轻剪。」。

## 输出命名与防覆盖

- 输出目录：源视频所在文件夹。
- 标签：`vocals → 人声`、`accompaniment → 环境音`。
- 候选名：`<原名>_<标签>.wav`，冲突时 `<原名>_<标签>_1.wav`、`_2`……最多尝试 1000 个；
  跳过等于源文件的路径和已存在文件，不覆盖已有结果。
- 「两份都导出」依次编码人声、环境音；若第二份失败，会删除第二份的半成品并把任务标为失败，
  第一份已生成的结果保留在 `job.outputs`（界面仍可显示）。

## 临时目录与清理

每个任务使用 `ctx.paths.temp/qingjian-<jobId>/`，解码文件 `input.f32`、中间结果 `stems/` 都在里面；
任务成功、失败或取消后 `finally` 递归删除整个目录。

## 取消与退出

- 取消等待中的任务：直接把 `pending` 置为 `canceled`。
- 取消当前任务：`AbortController.abort()`；`FfmpegBridge` 立即向窗口发 `qj:ffmpeg-cancel` 并 reject，
  `SidecarRunner` 调 `ctx.shell.kill(pid, { force: true })`。已编码出的当前结果会被删除，
  之前已完成任务的结果保留。
- 取消全部：等待任务全部置为 `canceled`，当前任务中止。
- `onBeforeQuit` → `JobQueue.shutdown()`：取消全部、取消所有 ffmpeg、结束全部 sidecar 进程，
  最多等待队列 3 秒后收尾。

## 文件与职责

- `src-dashou/jobs.ts`：队列、阶段推进、进度节流（120ms）、输出路径去重。
- `src-dashou/ffmpeg.ts`：`run(args, signal, timeout)`（超时 15 分钟）与 `complete`。
- `src-dashou/sidecar.ts`：按 pid 收集 stdout / stderr / exit。
- 窗口 `src/pages/sound/`：`SoundPage` 只做编排；`SoundMenu`、`ModePicker`、`JobList` 各自负责展示与交互。
- 窗口错误提示统一走 `format.messageOf`，只展示结论（RL-08 / RL-12）。

## 后续占位

- 提取音频 / 音量统一 / 降噪：目前只有 UI 占位与「这个功能还在准备中」提示。
- 拖动文件进窗口直接取真实路径受沙箱限制，当前统一走系统选择框；首页两张卡片中的第一张
  实际按钮是「添加视频」。
