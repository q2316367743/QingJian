# 轻剪文档

## 模块

- [核心与外壳](modules/core.md)：工程结构、页面路由、core API / 事件、权限清单、ffmpeg 窗口桥、随包程序启动、排障。
- [密音](modules/sound.md)：四项动作（提取音频 / 音量统一 / 降噪 / 人声分离，各分离模式均可选自动合成视频）、任务队列、各动作流程与参数、输出命名与容器矩阵、取消与清理、错误处理、与飞剪的差异。
- [整理](modules/organize.md)：按上传时间分批、内容重复与画面相似配对、类型与序号命名、方案编辑、智能复核（AI 不可用降级）、只移动不删除与待删、VAD 说话占比与降级、重名避让与跨卷移动。
- [转换](modules/convert.md)：视频改尺寸与转格式（可选 H.264 / H.265 编码）/ GIF（10MB 逐档与截短兜底）、音频八种格式转换、图片转格式 / 压缩 / ICO / 合成 PDF、PDF 转图 / 拆页 / 合并（窗口动态加载 pdf.js / pdf-lib）、命名与批量目录、能力探测、队列与手动任务协议、暴露给窗口的 API。
- [过滤](modules/filter.md)：三模式去停顿、已有 WAV 补录（替换/插入）、去口误、批量输出目录与命名、窗口、`filter*` API 与 `qj:filter` 事件。
- [分割](modules/split.md)：按时长随机切分与按镜头检测切分、时长区间校验、镜头灵敏度、随机变速、片段命名与结果目录、硬件编码器探测与 CPU 回退、取消清理、`split*` API 与 `qj:split` 事件。
- [混剪](modules/mix.md)：穿插与首尾相接两种方式、节奏与废片段跳过、镜头与黑场 / 定格分析、可用范围与穿插规划、分辨率与填充、长滤镜脚本兼容、片段上限拆条、取消清理、`mix*` API 与 `qj:mix` 事件。
- [合并](modules/merge.md)：多个视频按顺序首尾相接拼成一个（拖入 / 选择、sortablejs 拖拽排序、整条保留声音与画面、复用混剪渲染管线与 CPU 回退、默认桌面与重名避让、取消清理）、`merge*` API 与 `qj:merge` 事件。
- [快剪](modules/quick.md)：单个视频在窗口内预览播放、看音轨波形、时间线缩放与横向滚动、切点与分块删除 / 恢复，保留段按原顺序拼成一条（声明式路由 `/quick/preview` 播放数据目录硬链 / 复制副本、复用混剪渲染管线与 CPU 回退、默认桌面与重名避让、取消清理）、`quick*` API 与 `qj:quick` 事件。
- [机位](modules/camera.md)：同一场多路视频 / 录音按声音对齐、拿不准片段试听与改选 / 弃用、设备分行与输出命名、对齐检查拼屏与字体降级、`camera*` API 与 `qj:camera` 事件。
- [水印](modules/watermark.md)：文字 / 图片水印、随机 / 固定九宫格 / 平铺三种摆法、样式与节奏、无需 `drawtext` 的窗口 Canvas 文字水印图、预览「换一帧 / 看原大小」、预设持久化、单文件与批量命名、`watermark*` API 与 `qj:watermark` 事件。
- [字幕](modules/subtitle.md)：本地音视频识别（复用 `asr` 模型包与 sidecar）、口播稿对齐与常用词纠正、可选 AI 智能校对（只发文字、失败降级）、SRT/TXT 与校对记录导出、自动复制文案与显示、`subtitle*` API 与 `qj:subtitle` 事件。
- [加壳](modules/frame.md)：17 款手机外框与配色、窗口 Canvas 壳图绘制与 core 缓存校验、视频流时长补测、单个 / 批量 / 图片与视频拼贴、压缩选项、透明视频编码与 HDR 转换、选择源路径重做缓存、批量目录结果卡、`frame*` API 与 `qj:frame` 事件。
- [运镜](modules/motion.md)：截图 / 录屏做成 3D 运镜视频、10 种样式 / 幅度 / 节奏曲线 / 外观、截图点重点与重排、6fps 取景器小图按需取帧、macOS 随包 Swift（SceneKit + AVAssetWriter，H.264 mp4 / 透明 ProRes 4444 mov）与 Windows 随包 C++17（Direct3D 11 + WIC + 外部 ffmpeg/ffprobe）、`motion*` API 与 `qj:motion` 事件。
- [审片](modules/review.md)：拖入视频 / 音频查声音、开头结尾画面与文件信息、口播敏感说法与忽略词、勾选一键修正（切段 / 调音量 / 压峰值 / HDR 转普通 / 清元数据 / 换容器）与自动复查、保存位置白名单与结果展示、`review*` API 与 `qj:review` 事件。
- [去口误识别（ASR）](modules/asr.md)：`asr` 模型包（5 文件/镜像/校验）、sidecar `asr` 子命令流程、共享 ASR 客户端（过滤与字幕共用）、构建与单测、未验证项与降级。
- [模型管理](modules/model.md)：四个模型包（人声分离 / 降噪 / 整理识别组件 / 去口误组件）的文件、镜像顺序、下载与校验、取消与重试、界面展示。
- [随包音频程序（sidecar）](modules/sidecar.md)：统一程序 `qingjian-separate` 的人声分离、降噪、`vad` 与 `asr` 子命令协议、FFI 与算法、构建与打包变体。

## 工程资料

- [功能对齐与实施规划](parity-plan.md)：轻剪 × 飞剪 12 模块对照、各模块方案、共享基础设施、实施阶段与风险清单。
- 使用与开发说明见工程根目录 `README.md`。
