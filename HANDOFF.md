# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-03（by Antigravity，工单 T19 验收推送，修复 Windows 顶栏白块、ProgressModal 透底与 Sidebar 内核标签；当前派发 ProfileCard 重设计工单 `T20`）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已上线并完成 T8 安全加固、远端 D1 迁移 `0002`、`T16` `/api/ip-geo` 与 `T17` `GET /api/kernels/manifest` + `HEAD/GET /api/kernels/download/:kernelId`（Worker 版本 `c43ddfbf-7b19-4c23-a570-10bec9f8d583`，R2 存储桶 `geekez-sync` 已托管 `releases/kernels/fingerprint-chromium-148.0.7778.215-win32-x64.zip` 189,767,686 字节，线上已实测 `HEAD 200` 与 `Range 206` 返回 ZIP 魔数 `504b0304`）。
- **客户端状态**：一期（T4–T8）、二期（T9–T11）、Taste-Design v2（T12）、实时双语（T13）、Phase 3（T14–T16）、Phase 4（T17）、离线包（T18）与 UI 精修（T19）全部完成：`src/main/index.js` 将 Windows `titleBarOverlay` 设为透明 `#00000000` / `height: 35`、`index.html` 将 `.modal-overlay` 下移至 `top: var(--titlebar-height)`、`ProgressModal.vue` 改用不透明 `var(--card-bg)` 与高对比度警告条、`Sidebar.vue` 与 `main.js` 同步 `kernelSnapshot` 实时展示 `FP Core 148`；`resources/kernels/` 已置入验证版 `FP Core 148`。
- **构建状态**：`npm run build` 三端 0 报错（`out/main/kernel-manager.js` 35.80 kB、`out/main/index.js` 460.06 kB、`out/preload/index.js` 2.30 kB）；待 `T20` 验收后一并打出完整离线版 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **当前锁定方**：`WORKBUDDY`（`WORKORDER.md`：`STATE: ASSIGNED` / `TICKET: T20`）

## 下一步待办（Next Up）

- [x] Phase 3 阶段 3（T16：Cloudflare `/api/ip-geo`、Fail-Closed 漂移阻断、新标签页 CDP 队列、高 DPI 屏幕与堆栈清理）已验收发版并部署线上 Worker
- [x] Phase 4（T17：安装包瘦身、Cloudflare R2 内核按需热下载与 fingerprint-chromium 148 双引擎原生集成）已验收上线并推送
- [x] Phase 4 补充（T18：完整离线包内置 `resources/kernels/` 优先级解析与版本排序，保留 R2 热更新能力）已验收推送
- [x] UI 精修（T19：修复 Windows 右上角 `titleBarOverlay` 弹窗违和白块、`ProgressModal` 浅色背景透字与左下角 `FP Core 148` 版本显示）已验收推送
- [ ] 完成 `T20`（按方案 A 重设计 `ProfileCard.vue` 并同步 `ProfileList.vue` `FP Core 148` 与卡片 `⋯` 菜单复用），随后打完整离线版 Windows x64 安装包
- [ ] **水印提醒（用户明确要求后续提醒）**：进入 Facebook 实号商业化上线前，向用户复核并确认关闭/移除默认 DOM 水印注入（`watermarkStyle: 'enhanced'` 注入 `#geekez-watermark` 与 `MutationObserver`，当前按用户指示暂保留未动）
- [ ] 取得上游作者 EchoHS 书面商业授权后替换产品图标与品牌信息

## 活跃约束与已知坑

- **新增规则（2026-12-01 用户下达，立即生效）**：代码文件内禁止任何注释；变量 / 函数 / 模块 / 文件名必须自解释用途；汇报与回复采用 ASD-STE100 写法。`cloud/` 已按此规则清理注释。
- `cloud/wrangler.toml` 已替换为真实 D1 ID 与 R2 桶名 `geekez-sync`。本地调试前需确认 `cloud/.dev.vars` 中 `R2_ACCOUNT_ID` / `R2_BUCKET_NAME` 与生产一致，但不得写入真实 S3 密钥到仓库内任何文件。
- `cloud/.dev.vars.example` 仅含 `REPLACE_WITH_*` 占位值。复制为 `cloud/.dev.vars` 后填入真实值；该文件已被 `.gitignore` 忽略。生产环境用 `npx wrangler secret put <NAME>`。
- `cloud/package-lock.json` 已把 `resolved` 地址从 npmmirror 改写回 `registry.npmjs.org`，保证其他机器可安装；依赖源切换后需重新核对。
- 本地 D1 数据位于 `cloud/.wrangler/state/`。需要重跑迁移时先删除该目录。
- `electron.vite.config.js` 显式维护了 `src/main/*.js` 的 `rollupOptions.input` 入口列表。新增主进程模块若被 `src/main/index.js` 以 `require('./xxx')` 引用，**必须同步登记**，否则构建产物里会残留裸 `require` 并在启动时报 `MODULE_NOT_FOUND`（`fingerprint-baselines`、`webgl-noise`、`ip-consistency` 均已同步登记）。
- `package.json` 配置了 `"postinstall": "node setup.js"`，执行 `npm install` 会触发资源初始化脚本（下载 Chrome 与 Xray）。**严禁在仓库根目录执行 `npm install`。**
- 本机在 Agent 沙箱内启动 Electron 需去掉被注入的环境变量，否则 Electron 退化为纯 Node：`env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS npm run dev`。
- renderer dev server 已固定绑定 `127.0.0.1`：本机 `localhost` 优先解析到 IPv6，Electron 走 IPv4 会 `ERR_CONNECTION_REFUSED`。
- 安装依赖时用了 npmmirror 源，`npm install` 会改写根目录 `package-lock.json` 里的 `peer` 标记（无 URL 变更），已回退避免噪声提交。
- **Chromium 150 WebRTC 实测红线（T15 验证）**：仅靠命令行 `--force-webrtc-ip-handling-policy` 在 Chromium 150 下仍会泄漏 UDP；真正生效的是启动前写入 `Default/Preferences` 的 `webrtc.ip_handling_policy: 'disable_non_proxied_udp'`。严禁再加回篡改 `window.RTCPeerConnection` 的 `iceTransportPolicy: 'relay'` JS 包装。
- **Worker CDP 注入约束（T15 修复）**：`shared_worker` 与 `service_worker` 仅在 `root` 会话订阅挂载，禁止放入 `childFilter`，且 `prepare()` 只对 `page`/`iframe`/`worker` 下发子 `Target.setAutoAttach`，否则休眠 `service_worker` 会触发 4 秒 `CDP command timeout`；调用 `Network.setUserAgentOverride` 必须传非空 `userAgent`（默认档案从 `browser.userAgent()` 预取）。
- T14 起主进程与选项层已移除 `Edge` 伪装、`resolveRuntimePlatform()` 严格锁定真实宿主机 OS、`generateFingerprint()` 每次重建 UA/UA-Metadata、`shouldKeepExplicitWebgl()` 不再被旧 `disabled`/跨系统缓存卡死；`open-profile-urls` **严禁外包 `runProfileApiTask`**；`isDirectProxy('')` 返回 `false`，基于 `proxyStr` 判直连时须同时判空串 `!String(proxyStr || '').trim()`。
- **DOM 水印保留声明**：`watermarkStyle` 默认值（`'enhanced'`）与 `getWatermarkScript` 按用户决策在 T14–T16 均保持原样，未作修改。
- **IP 一致性与 Fail-Closed 约束（T16）**：`fetchExitIpSnapshot` 通过 `isSnapshotUsable` 谓词校验地理字段完整度（主源缺 timezone/经纬度时自动降级 `ipinfo.io`，两源皆缺且代理开启自动模式时严格抛 `IP_GEO_UNAVAILABLE` 阻断）；坐标空值须经 `parseGeoCoordinateValue` 排除 `null`/空串（防 `Number(null)===0`）；直连离线复用缓存须置 `usedCachedExitSnapshot` 避免二次微扰；页面级所有 CDP 覆写（含 `framenavigated`）统一经 `applyPageOverrides` WeakMap 队列串行。
- 全局 `index.html` 的 `button` 默认带 `display: inline-flex; align-items: center;`；若把 `<button>` 用作纵向多行卡片容器（`flex-direction: column`），必须显式加 `align-items: stretch; width: 100%;`（T12 修复）。
- 渲染层国际化由 `src/renderer/src/utils/language.js` 的 `activeLanguage` `ref` 驱动，并在 `main.js` 挂载前包裹 `window.t` 与 `$t`；`i18n.js` 使用 `Object.prototype.hasOwnProperty.call` 判断键存在性（T13 修复）。
- **Phase 4 双引擎与热下载约束（T17）**：主引擎锁定 `adryfish/fingerprint-chromium 148.0.7778.215`（实测 `150.0.7871.186` 触发 Canvas `SIGSEGV` 崩溃）；`kernel-manager.js` 须在 `electron.vite.config.js` 登记；`download-kernel` 与 `get-kernel-status` 严禁放进 `runProfileApiTask`；`resolveGeolocationPayload` 拒绝 `null`/空串/布尔值防误落 `(0, 0)`；Windows 内置 `tar.exe` 须以 `cwd=stagingDir` 配相对路径解压；`package.json` 必须排除 `!resources/puppeteer` 与 `!scripts` 并通过 `scripts/after-pack.js` 裁剪 Electron 语言包（只留 `en-US.pak` 与 `zh-CN.pak`）。

## 最近交接记录（最多保留 5 条）

### 2026-12-03 | Antigravity → 结单（T19 验收通过并推送，修复右上角弹窗白块、ProgressModal 透底与左下角内核标签）
- **完成内容**：验收 T19（`src/main/index.js` 将 `createWindow` 与 `set-title-bar-color` 的 `titleBarOverlay` 统一改为透明 `#00000000` / `height: 35`，`src/renderer/index.html` 将 `.modal-overlay` 下移至 `top: var(--titlebar-height)` 不遮挡顶栏，`ProgressModal.vue` 删除透明青色渐变改用实底 `var(--card-bg)` 与高对比琥珀警告条，`Sidebar.vue` 与 `main.js` 改读 `kernelSnapshot` 并 `watch` 设置页切换实时刷新 `FP Core 148`）。提交推送 `origin/main` 后签发 `ProfileCard.vue` 方案 A 重设计工单 `T20`。
- **验证情况**：独立静态审计 5 文件 0 注释、无 BOM、两处 `titleBarOverlay` 参数校验全过、`npm run build` 三端 0 报错（`out/main/index.js` 460.06 kB）；结合 WorkBuddy 双视口无头实测 48/48 通过（`overlayTop=36`、实底 `rgb(255, 255, 255)`、Pinia 实时切换 `FP Core 148` <-> `Chromium 150`）。
- **交接说明**：T19 已推送；转交 WorkBuddy 执行 `T20`（`ProfileCard.vue` 方案 A 重构 + `ProfileList.vue` 内核标签与 `⋯` 菜单复用），完成后打完整离线版 Windows x64 安装包。

### 2026-12-03 | Antigravity → 结单（T18 验收通过并推送，支持完整离线包内置 FP Core 148）
- **完成内容**：验收 T18（`.gitignore` 新增 `resources/kernels/`、`package.json` 在 `files` 排除 `!resources/kernels` 并在 `extraResources` 挂载 `resources/kernels -> kernels`，`src/main/kernel-manager.js` 新增 `resolveBundledKernelsDir`、`listBundledKernels` 与语义版本降序排序，按「环境变量 → 托管 `_kernels/` → 内置 `resources/kernels/` → 标准内核」解析，`AdvancedSettings.vue` / `zh-CN.js` / `i18n.js` 补充 `kernelBundledTag` 与内置摘要展示，`693/693` 键对称）。提交推送 `origin/main`，置入已验证 `FP Core 148` 到未入库 `resources/kernels/` 并签发 UI 精修工单 `T19`。
- **验证情况**：独立复测内置内核发现（`source: bundled` / `major: 148`）、托管内核（`major: 152`）优先与删除后自动回退内置内核全通过；`npm run build` 三端 0 报错（`kernel-manager.js` 35.80 kB），6 个文件 0 注释、无 BOM；结合 WorkBuddy 33 项单测与 12 项配置断言全通过。
- **交接说明**：T18 已推送；转交 WorkBuddy 执行 `T19`（修复 Windows 右上角 `titleBarOverlay` 弹窗白块、`ProgressModal` 透底与左下角 `FP Core 148` 显示），完成后一并打出完整离线版 Windows x64 安装包。

### 2026-12-03 | Antigravity → 结单（T17 二次验收通过、上线 R2 内核分发并推送发版）
- **完成内容**：验收 T17 及 7 项返工修复（`cloud/src/kernel-routes.js` 新增零 D1 `GET /api/kernels/manifest` 与直连 `SYNC_BUCKET` 的 `HEAD/GET /api/kernels/download/:kernelId` 支持单段 Range 206/416，上传 189,767,686 字节 `fingerprint-chromium-148.0.7778.215-win32-x64.zip` 至 R2 并部署 Worker 版本 `c43ddfbf-7b19-4c23-a570-10bec9f8d583`；新增 `src/main/kernel-manager.js` 实现单飞锁多监听广播、`.part` 跨源断点续传、64 位 SHA-256 强制验签、`tar.exe` 相对路径原子落位与 `_kernels/` 目录逃逸守卫；`src/main/index.js` + `fingerprint.js` 落地 `fingerprint-chromium 148` 原生双引擎集成、原生 CDP `Emulation.setGeolocationOverride` 过滤空值、非阻塞下载 IPC 与单调启动进度；`AdvancedSettings.vue` / `FingerprintCheckModal.vue` / `i18n`（692=692）更新内核管理与 `FP Core 148` 展示；`package.json` + `scripts/after-pack.js` 移除随包内核并裁剪语言包）。
- **验证情况**：独立复测 `resolveGeolocationPayload` 空值拦截及 `removeManagedKernel` 目录逃逸守卫全过、`cloud/test/kernel-routes.mjs`（62/62）、`cloud/test/ip-geo.mjs`（37/37）、线上 Worker `HEAD 200`（`189767686` 字节）与 `Range 206` 返回 ZIP 魔数 `504b0304`、`npm run build` 三端 0 报错（`kernel-manager.js` 32.87 kB），16 文件 0 注释、无 BOM、水印零改动；结合 WorkBuddy 实机双引擎对比（31/31，9 项跨 iframe `Function.prototype.toString` 全原生、Dedicated/Shared Worker 画布一致）与返工定向测试（40/40、接线 44/44）全通过。
- **交接说明**：T17 已结单并推送 `origin/main`；下一步重打瘦身版 Windows x64 安装包并在实机安装验证 R2 按需下载与三站检测表现。

### 2026-12-03 | Antigravity → 结单（T16 二次验收通过、上线 `/api/ip-geo` 并重打 Windows x64 安装包）
- **完成内容**：验收 T16 及 3 项返工修复（Cloudflare Worker 新增 `GET /api/ip-geo` 基于 `request.cf` 零 D1 查询并已部署版本 `db389be9-b9f8-4b56-9d0a-9ade754e66d7`；主进程新增 `ip-consistency.js` 实现 Worker → `ipinfo.io` 双源探测、`isSnapshotUsable` 降级与 Fail-Closed 阻断、`parseGeoCoordinateValue` 空值校验、确定性经纬度微扰及离线缓存 `usedCachedExitSnapshot` 免二次微扰、`update-profile` 换代理删缓存、`applyPageOverrides` WeakMap 串行队列消竞态与移除重复 `emulateTimezone`、启动窗口按 `workAreaSize` 限幅、高 DPI 屏幕换算零多余 hook、`Error.captureStackTrace` 清理 `chrome-extension://` 异常栈；渲染端新增 `ipGuard.js` 并在 `ProfileList` / `ProfileCard` / `FingerprintCheckModal` 接入二次确认，中英文 `675/675` 键对称）。提交推送 `origin/main` 并重打 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：独立验证 `cloud/test/ip-geo.mjs`（37/37）、`ip-consistency` 缺字段降级/双缺阻断/null 拦截（10/10）、线上 `GET https://geekez-cloud-api.power.workers.dev/api/ip-geo`（`200` + `no-store`）与 `/api/health`（`200`）、Chromium 150 实机高 DPI/异常栈无扩展帧、三端 `npm run build`（`ip-consistency.js` 14.38 kB），16 文件 0 注释、无 BOM、水印零改动；结合 WorkBuddy 返工 315+101 项断言全通过。
- **交接说明**：T16 已结单，工作区干净无待办工单；待实机安装验证跨区代理漂移拦截后可启动 `T17`（R2 内核热下载与安装包瘦身 + 预留 `adryfish/fingerprint-chromium` C++ 内核切换）。

### 2026-12-03 | Antigravity → 结单（T15 二次验收通过并推送，Phase 3 阶段 2 加固并重打 Windows x64 安装包）
- **完成内容**：验收 T15 及 3 项返工修复（`fingerprint.js` + `worker-fingerprint.js` 去掉 `Function.prototype.toString` Proxy 与升级简写原生方法、`makeNative` 对齐 `name`/`length`、`defineValueGetter` 品牌校验、`NavigatorUAData.prototype` 与 `Geolocation.prototype` 原型级覆写、`brands`/`fullVersionList` 元素级浅克隆防篡改、Reduced UA `Chrome/150.0.0.0`、移除 WebRTC JS `relay` 包装、默认档案即同步 Worker `OffscreenCanvas` 与时区/语言、`shared_worker`/`service_worker` 仅 `root` 单点挂载、默认档案 `Network.setUserAgentOverride` 预取真实 UA 并映射 `fullVersion`、`raceWithTimeout` 清理定时器、`index.js` 透传 `timezone` 与 `runtimeLanguage`、新增 `webgl-noise.js` 并在两处收敛 D3D11 上限至 `16384` + `readPixels` 确定性噪声）。提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：独立验证 `npm run build` 三端 0 报错（`out/main/webgl-noise.js` 1.95 kB、`out/main/worker-fingerprint.js` 32.78 kB），Chromium 150 实机检测全通过（WorkBuddy 首轮 64/64 两轮 + 返工 136/136；总工程师复测 `brands`/`fullVersionList` 不可篡改、Dedicated/Shared/Service Worker 全 synced 至 `America/Chicago` + `en-US`、`warnCount=0`、`diffComments=0`、`bom=0`、水印 diff 为 0）。
- **交接说明**：T15 已结单，工作区干净无待办工单；待实机复测三站并保存后基线，继续推进 IP 一致性引擎（`T17`）与内核 R2 解耦评估。
