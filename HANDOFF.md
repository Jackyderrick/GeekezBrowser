# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-03（by Antigravity，工单 T16 二次验收通过、上线 Cloudflare Worker `/api/ip-geo` 并推送，重打 Windows x64 安装包）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已上线并完成 T8 安全加固、远端 D1 迁移 `0002` 与 `T16` `GET /api/ip-geo`（Worker 版本 `db389be9-b9f8-4b56-9d0a-9ade754e66d7`，`no-store`、`request.cf` 零 D1 查询，线上已实测返回 `200`）。
- **客户端状态**：一期（T4–T8）、二期（T9–T11）、Taste-Design v2（T12）、实时双语（T13）、Phase 3 阶段 1（T14）、阶段 2（T15）与阶段 3（T16）全部完成：新增 `ip-consistency.js` 双源探测（Worker `/api/ip-geo` → `ipinfo.io`）、启动前 Fail-Closed 漂移阻断与渲染端 `ipGuard.js` 二次确认流、`sha256` 确定性经纬度微扰（含离线缓存免二次微扰与 `loc` 同步）、`update-profile` 换代理自动清缓存、`applyPageOverrides` WeakMap 串行队列消除新标签页/导航 CDP 竞态并移除重复 `emulateTimezone`、启动窗口按 `workAreaSize` 限幅（默认 1280x800）、高 DPI 屏幕按 `devicePixelRatio` 换算对齐原生尺寸零多余 hook、`Error.captureStackTrace` 清理 `chrome-extension://` 异常栈，中英文 `675/675` 键对称。
- **构建状态**：`npm run build` 三端 0 报错（`out/main/ip-consistency.js` 14.38 kB、`out/main/worker-fingerprint.js` 33.83 kB、`out/main/index.js` 443.09 kB）；已重新生成含 T16 的 `dist/GeekEZ Browser-1.8.2-x64.exe`
- **当前锁定方**：无活跃工单（`WORKORDER.md`：`STATE: DONE` / `OWNER: ANTIGRAVITY`）

## 下一步待办（Next Up）

- [x] Phase 3 阶段 3（T16：Cloudflare `/api/ip-geo`、Fail-Closed 漂移阻断、新标签页 CDP 队列、高 DPI 屏幕与堆栈清理）已验收发版并部署线上 Worker
- [ ] 安装新版 `dist/GeekEZ Browser-1.8.2-x64.exe` 实机复测跨区代理漂移拦截与三站表现，随后启动 `T17`（借鉴 NexBrowser：Chromium 内核 R2 按需热下载 + Electron locales 裁剪瘦身至 ~90 MB，并预留 `adryfish/fingerprint-chromium` C++ 内核切换能力）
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

## 最近交接记录（最多保留 5 条）

### 2026-12-03 | Antigravity → 结单（T16 二次验收通过、上线 `/api/ip-geo` 并重打 Windows x64 安装包）
- **完成内容**：验收 T16 及 3 项返工修复（Cloudflare Worker 新增 `GET /api/ip-geo` 基于 `request.cf` 零 D1 查询并已部署版本 `db389be9-b9f8-4b56-9d0a-9ade754e66d7`；主进程新增 `ip-consistency.js` 实现 Worker → `ipinfo.io` 双源探测、`isSnapshotUsable` 降级与 Fail-Closed 阻断、`parseGeoCoordinateValue` 空值校验、确定性经纬度微扰及离线缓存 `usedCachedExitSnapshot` 免二次微扰、`update-profile` 换代理删缓存、`applyPageOverrides` WeakMap 串行队列消竞态与移除重复 `emulateTimezone`、启动窗口按 `workAreaSize` 限幅、高 DPI 屏幕换算零多余 hook、`Error.captureStackTrace` 清理 `chrome-extension://` 异常栈；渲染端新增 `ipGuard.js` 并在 `ProfileList` / `ProfileCard` / `FingerprintCheckModal` 接入二次确认，中英文 `675/675` 键对称）。提交推送 `origin/main` 并重打 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：独立验证 `cloud/test/ip-geo.mjs`（37/37）、`ip-consistency` 缺字段降级/双缺阻断/null 拦截（10/10）、线上 `GET https://geekez-cloud-api.power.workers.dev/api/ip-geo`（`200` + `no-store`）与 `/api/health`（`200`）、Chromium 150 实机高 DPI/异常栈无扩展帧、三端 `npm run build`（`ip-consistency.js` 14.38 kB），16 文件 0 注释、无 BOM、水印零改动；结合 WorkBuddy 返工 315+101 项断言全通过。
- **交接说明**：T16 已结单，工作区干净无待办工单；待实机安装验证跨区代理漂移拦截后可启动 `T17`（R2 内核热下载与安装包瘦身 + 预留 `adryfish/fingerprint-chromium` C++ 内核切换）。

### 2026-12-03 | Antigravity → 结单（T15 二次验收通过并推送，Phase 3 阶段 2 加固并重打 Windows x64 安装包）
- **完成内容**：验收 T15 及 3 项返工修复（`fingerprint.js` + `worker-fingerprint.js` 去掉 `Function.prototype.toString` Proxy 与升级简写原生方法、`makeNative` 对齐 `name`/`length`、`defineValueGetter` 品牌校验、`NavigatorUAData.prototype` 与 `Geolocation.prototype` 原型级覆写、`brands`/`fullVersionList` 元素级浅克隆防篡改、Reduced UA `Chrome/150.0.0.0`、移除 WebRTC JS `relay` 包装、默认档案即同步 Worker `OffscreenCanvas` 与时区/语言、`shared_worker`/`service_worker` 仅 `root` 单点挂载、默认档案 `Network.setUserAgentOverride` 预取真实 UA 并映射 `fullVersion`、`raceWithTimeout` 清理定时器、`index.js` 透传 `timezone` 与 `runtimeLanguage`、新增 `webgl-noise.js` 并在两处收敛 D3D11 上限至 `16384` + `readPixels` 确定性噪声）。提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：独立验证 `npm run build` 三端 0 报错（`out/main/webgl-noise.js` 1.95 kB、`out/main/worker-fingerprint.js` 32.78 kB），Chromium 150 实机检测全通过（WorkBuddy 首轮 64/64 两轮 + 返工 136/136；总工程师复测 `brands`/`fullVersionList` 不可篡改、Dedicated/Shared/Service Worker 全 synced 至 `America/Chicago` + `en-US`、`warnCount=0`、`diffComments=0`、`bom=0`、水印 diff 为 0）。
- **交接说明**：T15 已结单，工作区干净无待办工单；待实机复测三站并保存后基线，继续推进 IP 一致性引擎（`T17`）与内核 R2 解耦评估。

### 2026-12-03 | Antigravity → 结单（T14 二次验收通过并推送，Phase 3 阶段 1 落地并重打 Windows x64 安装包）
- **完成内容**：验收 T14 及 4 项返工修复（`fingerprint.js` + `fingerprintOptions.js` 移除伪装 Edge 与跨系统 WebGL 预设并用 `noiseSeed` 确定性迁移、`main.js` 同步宿主平台与响应式 `getOptionLabel`、`EditProfileModal.vue` 历史 `edge` 正确归一与跨系统 GPU 回落、`profile-cookies.js` Header Cookie 默认 365 天有效期与 `.facebook.com` 根域归约、新增 `fingerprint-baselines.js` + `FingerprintCheckModal.vue` 三站一键检测与 200 条本地台账、`readBaselineDefaults` 基于空串/`isDirectProxy` 判直连、台账表六列重排至 650px 零截断且 `Delete` 留足 8px 边距、中英文 668 键对称）。提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：独立验证 `npm run build` 三端 0 报错（`out/main/fingerprint-baselines.js` 5.75 kB），主进程与无头双视口回归全通过（WorkBuddy 主进程 44/44 + 11/11、渲染 47/47 + 38/38；总工程师独立复测 `editSel=["default","chrome:150","auto"]`、英文台账 `wrapSW=650 === wrapCW=650`、`delGap=8`、`missingInEn=0`、`missingInZh=0`），0 新增注释、无 BOM、水印零 diff。
- **交接说明**：T14 已结单，工作区干净无待办工单；待安装新版采集初始三站基线后启动 T15。

### 2026-12-02 | Antigravity → 结单（T13 热修验收通过并推送，重打 Windows x64 安装包）
- **完成内容**：验收 T13（`language.js` + `main.js` + `useUIStore.js` 接入共享 `activeLanguage` `ref` 打通 `$t` 与 `window.t` 无刷新实时切换、`i18n.js` 改 `hasOwnProperty` 修复 `deviceUnit`/`cookieUnit`/`selectedUnit` 空串泄漏原始键名、`Toolbar.vue` 消除空量词多余间距、`Header.vue` 顶栏右内距扩至 `154px` 防 Windows `titleBarOverlay` 遮挡并高亮当前激活语言、顺手清零 `i18n.js` 与 `main.js` 6 处遗留注释），提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：25/25 真实点击无刷新双语切换闭环检查通过（`navigations=0`、`deviceUnit`/`cookieUnit`/`selectedUnit` 零泄漏、`right=1126 <= 1130`），根目录 `npm run build` 0 报错，6 个改动文件 0 注释、无 BOM。
- **交接说明**：T13 已结单，工作区干净无待办工单。

### 2026-12-02 | Antigravity → 结单（T12 二次验收通过并推送，Taste-Design v2 审美精修发版）
- **完成内容**：验收 T12 及截图审查发现的 3 项细节返工（`index.html` 离线 `Geist` + `JetBrains Mono` 等宽数字令牌与触觉微高光按钮、`Sidebar.vue` 顶部品牌区与底部全宽配额条、`Toolbar.vue` 胶囊统计与 `Ctrl+K` 搜索聚焦、`ProfileList.vue` / `ProfileCard.vue` 中性灰头像与标签、软警示红关闭按钮、`.table-scroll` 吸顶滚动层、单行 `ID · Core 150`、中文 `statusReady` 改为「空闲」），提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：60/60 双视口（1280x800 / 1440x900）无头渲染与滚动断言通过，中英文 `617/617` 键对齐，禁用字体/彩虹色/外部网络请求 0 命中，根目录 `npm run build` 0 报错，全部文件无注释、无 BOM。
- **交接说明**：T12 已结单，工作区干净无待办工单。
