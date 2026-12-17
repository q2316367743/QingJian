# 轻剪 · 核心与外壳

## 工程结构

```text
QingJian/
├── src/                     窗口代码（沙箱页面，无 Node）
│   ├── components/common/   AppIcon（TDesign 图标本地映射）、ModelBar
│   ├── components/shell/    WindowHeader（品牌 / 返回 / 中央进度 / 右侧插槽）
│   ├── lib/                 backend（useApi 单例）、theme、format、hostFfmpeg、ffmpegBridge
│   ├── pages/
│   │   ├── home/            HomePage + ModuleGrid / VideoPicker
│   │   ├── sound/           SoundPage + SoundMenu / ModePicker / JobList
│   │   └── settings/        SettingsPage
│   ├── router/              hash 路由：/、/sound、/settings
│   ├── stores/              app（bootstrap / 模型 / 任务 / 事件）、work（已选文件 / 模式）
│   └── styles/              tokens.css、glass.css、main.css
├── src-dashou/              插件根（开发者工具选中的就是这一层）
│   ├── plugin.json          唯一清单
│   ├── index.ts             core 入口（definePluginApi）
│   ├── center.ts            Center：装配 model / bridge / queue
│   ├── jobs.ts              JobQueue：顺序队列与 ffmpeg / sidecar / 输出编码
│   ├── model.ts             ModelManager：模型检查与下载
│   ├── sidecar.ts           SidecarRunner：按 pid 收集子进程事件
│   ├── ffmpeg.ts            FfmpegBridge：向窗口派发 ffmpeg 并等待回传
│   ├── pick.ts              视频文件 / 文件夹选择
│   ├── types.ts             窗口与 core 共享契约
│   └── binaries/            qingjian-separate-* 变体（gitignore）
├── sidecar/                 Rust 人声分离程序
└── docs/
```

## 页面与路由

| 路由 | 页面 | 说明 |
|------|------|------|
| `/` | `pages/home/HomePage.vue` | 模块网格、添加视频、进入密音 |
| `/sound` | `pages/sound/SoundPage.vue` | 密音二级菜单、模式、模型、队列、开始 / 取消 |
| `/settings` | `pages/settings/SettingsPage.vue` | 外观、模型、关于 |

页面私有组件放各自 `pages/<page>/components/`（RL-07）；`ModelBar` 被密音与设置页共用，放
`src/components/common/`。`App.vue` 负责启动态（bootstrap 中 / 失败重试）；`main.ts` 在
`app.mount()` 前调用 `initTheme()`，挂载后订阅事件、拉取状态并安装 ffmpeg 窗口桥。

## 共享契约（`src-dashou/types.ts`）

窗口通过 `useApi<Api>()` 调 core；`types.ts` 的 `Api` 与 `definePluginApi` 的 `api` 表同形（每个方法首参是 `ctx`），
`useApi` 会裁掉首参，所以窗口侧调用不传 `ctx`。

### core API

| 方法 | 参数 | 返回 | 说明 |
|------|------|------|------|
| `bootstrap` | — | `BootstrapState` | 版本、平台、模型状态、任务队列快照 |
| `pickVideos` | `'files' \| 'folder'` | `PickedResult` | 弹系统选择框并过滤视频 |
| `startJobs` | `{ files, mode }` | `StartJobsResult` | 模型未就绪时返回 `modelReady:false` 且不入队 |
| `cancelJob` | `id` | `void` | 取消等待或当前任务 |
| `cancelAll` | — | `void` | 取消全部等待任务并中止当前任务 |
| `clearFinished` | — | `void` | 删除已完成 / 失败 / 已取消的条目（保留当前任务） |
| `revealPath` | `path` | `void` | 在系统文件管理器中显示 |
| `downloadModel` | — | `ModelState` | 开始下载（幂等，立即返回当前状态） |
| `cancelDownloadModel` | — | `ModelState` | 取消下载 |
| `completeFfmpeg` | `{ runId, code, logs }` | `void` | 窗口回传一次宿主 ffmpeg 运行结果 |

### core 事件（core emit → 窗口 listen）

- `qj:model`：`ModelState`
- `qj:job`：`JobState`（节流，强制事件在阶段切换时立即发）
- `qj:ffmpeg-run`：`{ runId, args }` → 窗口启动宿主 ffmpeg
- `qj:ffmpeg-cancel`：`{ runId }` → 窗口结束对应 ffmpeg

窗口拿到结果后调用 `completeFfmpeg`，core 在 `FfmpegBridge` 里按 `runId` 收尾。

## ffmpeg 桥

core 没有 ffmpeg 命名空间，只通过宿主 `plugin:ffmpeg|run` / `plugin:ffmpeg|kill` 在窗口侧执行：
`src/lib/hostFfmpeg.ts` 调 `invoke` 并监听 `ffmpeg:progress` / `ffmpeg:log` / `ffmpeg:exit`，
汇总退出码与日志；`src/lib/ffmpegBridge.ts` 监听 core 的派发事件、缓存 `runId` 到达前的事件、
返回清理函数（页面 `pagehide` 时取消监听并 kill 未完成句柄）。

## Sidecar 运行方式

core 通过 `ctx.shell.spawn('binaries/qingjian-separate', args, {})` 启动随包程序，事件为
`shell:stdout` / `shell:stderr` / `shell:exit`。宿主给 core 起进程时事件里的 `runId` 是空串，
因此 `SidecarRunner` 一律按 `pid` 匹配，并缓存 `spawn` 返回 pid 之前早到的事件。

`spawn` 失败时向日志写真实错误，向界面抛出「分离组件不可用，请重新安装轻剪。」（RL-08 / RL-12）。

## 权限清单（`plugin.json`）

- `main-ui`（窗口 `main`）：`core:event:allow-listen`、`core:window:allow-theme`、`ffmpeg:default`。
- `core-base`（`core`）：`core:event:allow-emit`、`core:event:allow-listen`、`log:allow-log`、
  `dialog:allow-open`、`opener:allow-reveal-item-in-dir`、`shell:allow-spawn`、`shell:allow-kill`。
- core-base 不写 capability 的 `shell` 白名单：core 侧 `ctx.shell.spawn` 不受该白名单约束，
  随包程序名称命中 `bundle.externalBin` 即按随包程序解析；当前 SDK 校验能力声明时也未传入
  `bundle.externalBin`，写了反而会被误判为未声明。
- `bundle.externalBin` 只声明 `binaries/qingjian-separate`；模型不进包，运行时下载到 `ctx.paths.data/models/`。

## 排障

| 现象 | 先查 |
|------|------|
| 启动失败提示「还没有准备好」 | `onReady` 是否抛错；`ctx.paths.temp` / `data` 是否可写 |
| 视频处理失败 | core 日志里 `ffmpeg 退出码 ...` 或窗口桥是否收到 `qj:ffmpeg-run` |
| 分离组件不可用 | `src-dashou/binaries/qingjian-separate-macos-arm64` 是否存在；开发版按变体解析，打包后为 base 名 |
| 模型下载失败 | 三个镜像是否可达；日志里有每个镜像的失败原因 |
| 窗口收不到事件 | `main-ui` 是否声明 `core:event:allow-listen`；core 是否声明 `core:event:allow-emit` |
| mock 下起不到 sidecar | `binaries/qingjian-separate-macos-arm64` 变体是否存在，以及 `bundle.externalBin` 是否声明 |
