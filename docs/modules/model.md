# 模型管理

模型放在插件私有数据目录：`ctx.paths.data/models/UVR-MDX-NET-Voc_FT.onnx`（不在安装包内，
也不写进 `bundle.resources`——宿主目前会拒绝非空 `resources`）。

## 固定参数

| 项 | 值 |
|---|---|
| 文件名 | `UVR-MDX-NET-Voc_FT.onnx` |
| 大小 | `66_762_795` 字节（约 63.7 MiB） |
| SHA-256 | `e411182ce2c53541fefdcc99a8f46f2fe03978eb22038b9497c1d9d99...`（完整值见 `src-dashou/model.ts`） |

模型必须带 sherpa-onnx 需要的 ONNX metadata；hf-mirror 上部分无元数据的裸模型大小相近但不可用，
因此大小和摘要都要匹配。

## 镜像顺序

`src-dashou/model.ts` 的 `MIRRORS`：

1. ModelScope：`k2-fsa/sherpa-onnx-models` → `source-separation-models/UVR-MDX-NET-Voc_FT.onnx`
2. hf-mirror：`k2-fsa/sherpa-onnx-models` 同路径（`main` 分支）
3. GitHub Release：`k2-fsa/sherpa-onnx` 的 `source-separation-models` 资产

请求带桌面浏览器 User-Agent、跟随重定向；hf-mirror 的 masszhou 镜像会返回 429，不采用。

## 下载生命周期

- `init()`：启动时只检查文件存在且大小等于 `MODEL_SIZE`（不重读全文件做哈希）。
- `startDownload()`：已就绪或正在下载时幂等返回当前状态；否则重置状态为 downloading、立即 emit
  `qj:model`，后台按镜像顺序下载。
- 单个镜像：流式读取 → 写 `<model>.onnx.part`，边写边算 SHA-256；超过预期大小立即报错；
  结束时校验长度与摘要，成功后 `rename` 为正式文件，状态置 `ready: true / progress: 1` 并 emit。
- 单镜像失败：删除 `.part`，记录 warn 日志（含 host 与失败原因），继续下一个镜像；全部失败后
  状态给出「模型下载失败，请检查网络后重试。」并 emit。
- `cancelDownload()`：`AbortController.abort()`，立即置 `downloading:false` 并 emit；
  下载循环检测到中止会删除 `.part` 并退出。
- 进度节流：非强制 emit 间隔 140ms；状态切换（开始 / 成功 / 失败 / 取消）强制 emit。

## 界面

`src/components/common/ModelBar.vue`（密音页与设置页共用）展示：

- 未就绪：标题「需要下载人声分离模型」、说明「首次使用需要下载约 64 MB…」与「下载模型」按钮；
  失败时显示结论并提供「重新下载」。
- 下载中：百分比 / 已下载与总量、`t-progress`、「取消下载」按钮。
- 已就绪：`已就绪` 标签与说明。

首页右上角的模型状态胶囊显示「模型下载 N% / 模型已就绪 / 模型未下载」，点击进入设置页。
模型下载状态通过 `qj:model` 事件推送到所有窗口，store 里 `downloadModel` / `cancelDownloadModel`
也会用接口返回值即时更新一次状态。
