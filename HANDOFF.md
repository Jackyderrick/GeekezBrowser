# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-25（Antigravity：完成 v1.8.4 发版收口，`ui-ux-1.8.4` 已 fast-forward 合并进 `main` 并推送 `origin/main`，安装包已备份至 `dist/`，7 个临时工作树与分支已清理）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已部署上线（Worker 版本 `76a94864-f24f-455e-9ed0-247204ff05f0`，已绑定自定义域名 `https://browser-api.ddda.dpdns.org` 并保留 `workers.dev` 兼容；远端 D1 已应用 `0003_cashier_orders.sql`，预置 6 档可后台改价套餐并支持易支付聚合收银台订单与幂等回调；待写入 3 个支付 Secret `PAYMENT_API_BASE`、`PAYMENT_PID`、`PAYMENT_KEY` 后即刻开通线上收款；v1.8.3 新增的 `cloud/migrations/0004_order_lifecycle.sql` 与订单生命周期接口本轮未部署到远端）。
- **客户端状态**：已完成至 v1.8.4（含一期至 T25、v1.8.3 支付订单生命周期/Xray 26.12.22 扁平出站/5 项指纹加固，以及 v1.8.4 P0+P1 UI 布局与使用逻辑重构：语义化 `AlertModal`、任务化 `ProgressModal`、主进程结构化脱敏诊断与单/批量共用 `LaunchFailureModal`、顶栏/侧栏去重与真实同步状态胶囊、云同步冲突快捷策略与离线 `.gksync` 备份兼容、底部悬浮 `BatchActionBar`、空态 3 步 `OnboardingBanner`、创建并启动、测速防抖持久化、统一配额引导与 `CloudAccountModal` 4 标签重整、`SearchableSelect` 全量键盘搜索下拉、`Create/EditProfileModal` 渐进式表单、`ProfileList` 750px 响应式列重排与状态筛选/批量运维、安全屏幕工作区级联偏移防混号、`ProxyModal` 单行表单与 `SettingsModal` 零硬编码中文化）；`resources/kernels/` 已置入验证版 `FP Core 148`。
- **构建状态**：v1.8.4 已打包 `dist/外贸指纹浏览器-1.8.4-x64.exe`（291,250,740 字节，SHA-256 `DF0121CAAB7AABDB94F7774BDE171F90A42F5F022DDCA9106A81C432FDE26A0B`），通过 12 套自动化测试（1290+ 项）、真实 Chromium 148 渲染 E2E（6 场景零报错零溢出）、独立盲审 PASS 与本机覆盖安装验收；中英文 i18n 对称 `1043 = 1043`。
- **当前锁定方**：无活跃工单（`WORKORDER.md`：`STATE: DONE` / `OWNER: ANTIGRAVITY`）

## 下一步待办（Next Up）

- [ ] 在 `cloud/` 写入 3 个易支付商户 Secret（`PAYMENT_API_BASE`、`PAYMENT_PID`、`PAYMENT_KEY`），并在 `https://browser-api.ddda.dpdns.org/admin` 调整真实售价后测试首笔真实支付。
- [ ] 在远端 D1 按序应用 `cloud/migrations/0004_order_lifecycle.sql` 并执行 `wrangler deploy`（本轮明确未部署云端；待用户确认后再部署支付订单生命周期接口）。
- [x] 已完成 v1.8.4 P0+P1 UI 布局与使用逻辑重构、12 套自动化测试、真实 Chromium 148 渲染 E2E、独立盲审 PASS 与本机覆盖安装验收（`dist/外贸指纹浏览器-1.8.4-x64.exe`，已备份至 `GeekezBrowser/dist/`，SHA-256 `DF0121CAAB7AABDB94F7774BDE171F90A42F5F022DDCA9106A81C432FDE26A0B`）。
- [x] 已完成 v1.8.3 打包安装与三站实测验收（`dist/外贸指纹浏览器-1.8.3-x64.exe`，已备份至 `GeekezBrowser/dist/`，SHA-256 `BF1C6C95C31F2AB8B57C28ED575B6AD1B7C48B52136EDD9FCC1BF4C12B3AF44B`）。
- [x] 默认 DOM 水印已关闭：`watermarkStyle` 默认 `'off'`，仅显式选择 `'enhanced'`/`'banner'` 时注入 `#geekez-watermark`。
- [ ] 若后续继续派单 CodeBuddy CLI，需先在本机终端运行 `codebuddy /login` 刷新已过期的登录令牌。
- [x] 打通外贸指纹浏览器独立收银链路与自定义域名 `browser-api.ddda.dpdns.org`（T25）已验收上线并推送
- [x] 已完成 `cloud/` Worker 部署（版本 `f2fc55b1-e4db-4218-99de-95079e104772`）并打包安装 `dist/外贸指纹浏览器-1.8.2-x64.exe` 至 `E:\Users\Administrator\AppData\Local\Programs\外贸指纹浏览器`（`userData` 目录 `geekez-browser` 完整保留）。
- [ ] 在 Windows Electron 窗口复核设置首次打开、大列表键盘操作及真实环境停止后的 Cookie 数量。
- [x] 候选功能：首页同步异常入口与脱敏诊断摘要（已随 v1.8.4 顶栏同步状态胶囊与结构化脱敏诊断落地验收）。
- [x] 面向用户的产品名称全面更名为「外贸指纹浏览器」/「Waimao Fingerprint Browser」（T24）已验收推送
- [x] 批量启动失败详情与仅重试失败环境（T21）已完成验收并推送
- [x] 云账号弹窗移除服务器设置并完成浮起白卡工作台 shell 重设计（T22）已验收推送（Windows 实机 48px 顶栏/窗口按钮像素对齐待覆盖安装复核）
- [x] 点击水波纹与弹窗/浮层/卡片丝滑动效（T23）已验收推送

- [x] Phase 3 阶段 3（T16：Cloudflare `/api/ip-geo`、Fail-Closed 漂移阻断、新标签页 CDP 队列、高 DPI 屏幕与堆栈清理）已验收发版并部署线上 Worker
- [x] Phase 4（T17：安装包瘦身、Cloudflare R2 内核按需热下载与 fingerprint-chromium 148 双引擎原生集成）已验收上线并推送
- [x] Phase 4 补充（T18：完整离线包内置 `resources/kernels/` 优先级解析与版本排序，保留 R2 热更新能力）已验收推送
- [x] UI 精修（T19：修复 Windows 右上角 `titleBarOverlay` 弹窗违和白块、`ProgressModal` 浅色背景透字与左下角 `FP Core 148` 版本显示）已验收推送
- [x] UI 重设计（T20：`ProfileCard.vue` 方案 A 重构 + `ProfileList.vue` 真实内核标签与 `⋯` 菜单复用）已验收推送并重打完整离线安装包
- [x] 在新版实机桌面客户端完成内置 `FP Core 148` 零下载秒开启动与 CreepJS/BrowserScan/Pixelscan 三站实测验收（随 v1.8.3 收口）。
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
- **DOM 水印默认关闭（v1.8.3）**：`watermarkStyle` 默认值已改为 `'off'`，仅显式选择 `'enhanced'`/`'banner'` 时注入 `#geekez-watermark` 与 `MutationObserver`；`sync-format.js` 与 `profile-sync.js` 同步按 `'off'` 兜底。
- **IP 一致性与 Fail-Closed 约束（T16）**：`fetchExitIpSnapshot` 通过 `isSnapshotUsable` 谓词校验地理字段完整度（主源缺 timezone/经纬度时自动降级 `ipinfo.io`，两源皆缺且代理开启自动模式时严格抛 `IP_GEO_UNAVAILABLE` 阻断）；坐标空值须经 `parseGeoCoordinateValue` 排除 `null`/空串（防 `Number(null)===0`）；直连离线复用缓存须置 `usedCachedExitSnapshot` 避免二次微扰；页面级所有 CDP 覆写（含 `framenavigated`）统一经 `applyPageOverrides` WeakMap 队列串行。
- 全局 `index.html` 的 `button` 默认带 `display: inline-flex; align-items: center;`；若把 `<button>` 用作纵向多行卡片容器（`flex-direction: column`），必须显式加 `align-items: stretch; width: 100%;`（T12 修复）。
- 渲染层国际化由 `src/renderer/src/utils/language.js` 的 `activeLanguage` `ref` 驱动，并在 `main.js` 挂载前包裹 `window.t` 与 `$t`；`i18n.js` 使用 `Object.prototype.hasOwnProperty.call` 判断键存在性（T13 修复）。
- **Phase 4 双引擎与热下载约束（T17）**：主引擎锁定 `adryfish/fingerprint-chromium 148.0.7778.215`（实测 `150.0.7871.186` 触发 Canvas `SIGSEGV` 崩溃）；`kernel-manager.js` 须在 `electron.vite.config.js` 登记；`download-kernel` 与 `get-kernel-status` 严禁放进 `runProfileApiTask`；`resolveGeolocationPayload` 拒绝 `null`/空串/布尔值防误落 `(0, 0)`；Windows 内置 `tar.exe` 须以 `cwd=stagingDir` 配相对路径解压；`package.json` 必须排除 `!resources/puppeteer` 与 `!scripts` 并通过 `scripts/after-pack.js` 裁剪 Electron 语言包（只留 `en-US.pak` 与 `zh-CN.pak`）。

- 本机 `wrangler` CLI 内的 Node `undici` 默认不读取 Windows 系统代理，执行部署或登录校验证前需先设置 `$env:HTTPS_PROXY='http://127.0.0.1:10808'`、`$env:HTTP_PROXY='http://127.0.0.1:10808'` 与 `$env:WRANGLER_SEND_METRICS='false'`；若从旧版 `GeekEZ Browser` 升级至更名后的 `外贸指纹浏览器`，需先静默卸载旧安装目录下的卸载器（`/currentuser /S`，禁传 `--delete-app-data`），再静默安装新版至 `E:\Users\Administrator\AppData\Local\Programs\外贸指纹浏览器`。
- **v1.8.3 Xray 26.12.22 扁平配置约束**：`src/main/utils.js` 出站统一为扁平结构（`settings.address` 与 `settings.port`），禁止再写 `settings.vnext`/`settings.servers`，并移除 `h2`/`http`/`quic` 传输；`block_local_loopback` 同时拦截 `127.0.0.0/8`、`0.0.0.0/8` 与 `::1/128`；Xray 诊断日志与报错必须经 `sanitizeXrayDiagnosticText` 脱敏，临时配置文件须带唯一后缀并在 `finally` 中清理。
- **v1.8.3 FP Core 148 指纹加固约束**：启动参数必须保留 `--disable-spoofing=canvas,gpu`，并把 `ScriptedSpeechSynthesis` 合并进唯一的 `--disable-blink-features=AutomationControlled,ScriptedSpeechSynthesis` 参数；Guard 扩展不得恢复 DNR 规则文件或 `declarativeNetRequest` 权限；水印默认关闭。
- **v1.8.3 Node 24 中文路径打包约束**：`scripts/after-pack.js` 删除多余语言包使用 `fs.unlinkSync` 并捕获 `ENOENT`，不得回退为在中文路径下会失败的 `fs.rmSync`。
- **v1.8.4 ASAR 静态数据模块约束**：`src/renderer/index.html` 须保留 `/timezones.js` 与 `/cities.js` module 入口，确保构建产物以相对路径打入 ASAR 包。
- **v1.8.4 离线冲突备份约束**：`src/main/webdav-sync.js` 的 `writeLocalBackup` 须支持 `passphraseOverride` 参数，兼容离线 `.gksync` 冲突导入时的本地加密备份。

## 最近交接记录（最多保留 5 条）

### 2026-12-25 | Antigravity → 结单（v1.8.4 P0+P1 UI 布局与使用逻辑重构合入 main、推送 origin/main 与环境清理）
- **完成内容**：将 `ui-ux-1.8.4`（`7cd4ef4`、`9820949`、`619f92f`，共 41 文件）fast-forward 合并进 `main`，补记 `HANDOFF.md` 并推送 `origin/main`。本版交付 P0+P1 全量 UI 布局与使用逻辑重构：语义化 `AlertModal`、任务化 `ProgressModal`、主进程结构化脱敏诊断与单/批量共用 `LaunchFailureModal`、顶栏/侧栏去重与真实同步状态胶囊、云同步冲突快捷策略（含 `writeLocalBackup` `passphraseOverride` 与占用关闭重试）、底部悬浮 `BatchActionBar`、空态 3 步 `OnboardingBanner`、创建并启动、测速防抖持久化、统一配额引导与 `CloudAccountModal` 4 标签重整、`SearchableSelect` 全量键盘搜索下拉、`Create/EditProfileModal` 渐进式表单、`ProfileList` 750px 响应式列重排与异常态/延迟 chip、状态筛选与批量改代理/改标签/停全部/容错导出、安全屏幕工作区级联偏移防混号（零 DOM 水印）、`ProxyModal` 单行表单与 `SettingsModal` 零硬编码中文化。已将验收安装包备份至 `dist/外贸指纹浏览器-1.8.4-x64.exe`（291,250,740 字节，SHA-256 `DF0121CAAB7AABDB94F7774BDE171F90A42F5F022DDCA9106A81C432FDE26A0B`），并彻底清理 7 个临时工作树与本地分支（`ui-p0-diag`、`ui-p0-shell-sync`、`ui-p0-onboard-quota`、`ui-p1-forms`、`ui-p1-list-ops`、`ui-p1-proxy-settings`、`ui-ux-1.8.4`）。
- **验证情况**：12 套自动化测试（1290+ 项）全过，中英文 i18n 对称 `1043 = 1043`，真实 Chromium 148 渲染 E2E（6 场景零报错零溢出）与独立盲审 PASS，本机覆盖安装验收通过；零 BOM 零注释，`main` 仅跟踪源码与测试脚本，无构建产物或凭据入库。
- **交接说明**：本轮未执行远端 D1 `0004` 迁移、未执行 `wrangler deploy`、未向 `upstream` 推送；后续待办保持 3 个易支付 Secret 写入、后台改价、远端先迁 `0004` 再部署 Worker，以及取得 EchoHS 书面商业授权后换标。

### 2026-12-25 | CodeBuddy → 结单（v1.8.3 合并进 main、推送 origin/main 与工作树/历史测试配置清理）
- **完成内容**：将 `release-1.8.3` 的全部改动（支付订单生命周期、`cloud/migrations/0004_order_lifecycle.sql`、`cloud/test/payment-lifecycle.mjs`、Xray 26.12.22 扁平出站与脱敏/清理、`verify-xray-proxy-compat.mjs`、`verify-fingerprint-hardening.mjs`、5 项指纹加固含 `--disable-spoofing=canvas,gpu` + `ScriptedSpeechSynthesis` + 默认关水印 + Xray `0.0.0.0/8` 拦截 + 删除 Guard DNR 规则文件、`package.json` 1.8.3 与 `!dist-*`、`scripts/after-pack.js` `fs.unlinkSync` 修复）以提交 `451d573` 合并进 `main` 并推送至 `origin/main`；已备份 `dist/外贸指纹浏览器-1.8.3-x64.exe`（SHA-256 `BF1C6C95C31F2AB8B57C28ED575B6AD1B7C48B52136EDD9FCC1BF4C12B3AF44B`）；已移除 9 个旧工作树与分支，仅保留 `main`；已精准清理 `%APPDATA%\geekez-browser` 下全部 `test_config_*.json` 并核对 `BrowserProfiles/profiles.json` 哈希。
- **验证情况**：22 个变更文件全 `BOM=False`、新增注释 `0`、无真实凭据与二进制产物；`node --check` 全部通过；`cloud/test/payment-lifecycle.mjs` `233/233` 通过；`scripts/verify-xray-proxy-compat.mjs` 输出 `ok: true`（35 有效用例 × installed/packaged 双 Xray 各 35/35、8 拒绝边界、5 脱敏、5 清理）；`scripts/verify-fingerprint-hardening.mjs` 输出 `ok: true`（79 项通过）；`HANDOFF.md` 已同步更新。
- **交接说明**：本轮未执行远端 D1 `0004` 迁移、未执行 `wrangler deploy`、未向 `upstream` 推送；后续仍需用户提供 3 个易支付 Secret、后台定价、远端按序应用 `0004` 与 Worker 部署、上游商业授权后替换图标，以及首页同步诊断候选。

### 2026-12-20 | Antigravity → 结单（T25 易支付聚合收银台闭环、自定义域名与后台改价上线）
- **完成内容**：因 CodeBuddy CLI 返回 `401 Authentication required`，由 Antigravity 按 `WORKORDER.md` 接管执行并验收 `T25`（零改动 `wlbpg-subscription-portal`）：新增 `cloud/migrations/0003_cashier_orders.sql`（`plan_offers` 6 档月/季/年 SKU + `payment_orders`）、`cloud/src/epay-crypto.js`（纯 JS RFC 1321 MD5 与常量时间验签）、`cloud/src/payment-routes.js`（`GET /api/plans`、`POST /api/orders` `FB` 前缀、`GET /api/orders/:orderNo`、`GET /pay/:orderNo` 聚合收银台自动跳转、`GET/POST /api/payment/notify` 原子幂等发权与防降级套利、`GET /api/payment/return` 与可选 VoceChat 通知）、`cloud/test/payment-flow.mjs`；更新 `cloud/wrangler.toml` 绑定自定义域名 `browser-api.ddda.dpdns.org`；`admin-routes.js` 与 `admin-console-page.js` 增加套餐改价与订单记录面板；客户端 `cloud-auth.js` 默认地址切至 `https://browser-api.ddda.dpdns.org`（自动迁移旧 `workers.dev` 配置）并新增 4 个收银 IPC 通道（同源校验后调 `shell.openExternal`）；`useCloudAuthStore.js` 与 `CloudAccountModal.vue` 上线「套餐升级与续费」选档、下单、待付提示、3 秒静默轮询与即时权益刷新，中英文对称新增 17 键（`745 = 745`）。
- **验证情况**：16 文件全 `BOM=False`、新增注释 `0`、i18n `745 = 745`（缺失 `0 / 0`）；`payment-flow.mjs` `50/50`、`ip-geo.mjs` `37/37`、`kernel-routes.mjs` `62/62` 全过；`npm run build` 三端 0 报错；无头 Chromium 150 全套通过（`verify-t25-cashier.mjs` + 2 张截图目视确认、`verify-t24-brand.mjs`、`verify-t22-ui.mjs`、`verify-t23-motion.mjs`、`verify-batch-launch.mjs`）；远端 D1 已应用 `0003_cashier_orders.sql`，Worker 部署版本 `76a94864-f24f-455e-9ed0-247204ff05f0`，实测 `https://browser-api.ddda.dpdns.org/api/health`、`/api/plans`、`/admin` 均返回 `200`。
- **交接说明**：待用户补齐 3 个支付 Secret（`PAYMENT_API_BASE`、`PAYMENT_PID`、`PAYMENT_KEY`）并在后台调整真实售价后即可开启线上收款并重打客户端安装包。

### 2026-12-05 | Antigravity + CodeBuddy CLI → 结单（T24 线上 Worker 部署与 v1.8.2 更名版打包安装）
- **完成内容**：由 Antigravity 派单给 CodeBuddy CLI 完成两项上线动作：（1）在 `cloud/` 显式配置本地代理 `127.0.0.1:10808` 部署 `geekez-cloud-api`（Version `f2fc55b1-e4db-4218-99de-95079e104772`）；（2）编译打包 `dist/外贸指纹浏览器-1.8.2-x64.exe`（290,536,764 字节，SHA-256 `42ABAEA9928587A0836A908775CDAA21E7B2F262B6DB7B5DFD35C019C4DA09F5`），安全确认无 `chrome.exe`/`xray.exe` 子进程后结束旧客户端、静默卸载旧 `GeekEZ Browser`（保留 `%APPDATA%\geekez-browser`）并静默安装新版至 `E:\Users\Administrator\AppData\Local\Programs\外贸指纹浏览器`。
- **验证情况**：Antigravity 独立实测：`https://geekez-cloud-api.power.workers.dev/admin` 返回 `200`（含「外贸指纹浏览器管理后台」与 `geekezAdminAccessToken`）、`/api/health` 返回 `200 {"ok":true,"data":{"status":"healthy","plansCount":3}}`、内核下载 `HEAD` 返回 `200` / `189767686`；安装版与 `dist/win-unpacked` `resources/app.asar` SHA-256 一致（`78B01AA9DB52DDAED65BB64CCF2FA1156B28A2BBF04291D427FEFC809B8961FF`）；内置 `FP Core 148` `chrome.exe`、`外贸指纹浏览器.exe`、桌面与开始菜单新快捷方式、卸载注册表 `外贸指纹浏览器 1.8.2` 及 `%APPDATA%\geekez-browser` 全部完整存在，C 盘零残留，仓库代码零改动。
- **交接说明**：云端与本地桌面安装包均已更新；待用户双点击桌面新快捷方式实机目视确认 48px 顶栏、新品牌窗口标题与托盘/扩展显示。

### 2026-12-04 | Antigravity + CodeBuddy CLI → 结单（T24 全产品更名外贸指纹浏览器 / Waimao Fingerprint Browser）
- **完成内容**：由 Antigravity 派单给 CodeBuddy CLI 完成 `T24`：将 `package.json` `productName`、渲染层窗口标题（`index.html` + `language.js` 随中英文实时更新）、中英文 i18n（新增 `appBrandName`/`appBrandShort`/`guardBrandName`，更新帮助与云登录/注册/守护描述，对称 `728 = 728`）、`Header.vue`、`CloudAccountModal.vue`（单行不换行防折行）、`Toolbar.vue` 导出 Cookie 文件名、`src/main/index.js`（窗口/敏感导出/Guard manifest 与告警/托盘提示/导出默认前缀）、`profile-sync.js`、`.gksync` 过滤名、`cloud-auth.js` 提示、`guard/popup.html`、`guard/content-passwords.js`、`cloud/src/admin-console-page.js` 及 `resources/使用说明.txt`（共 15 文件）统一更名为「外贸指纹浏览器」/「Waimao Fingerprint Browser」。严格保留 `package.json` `name`/`appId`、`GeekEZ_PW_*`/`GeekEZ_PK_*`/`GeekEZ_CK_*`/`GKEZ` 密钥、`geekez_lang`、`GeekEZ-Sync`、`.geekez`/`.gksync`、`geekezAdminAccessToken`、`cloud/wrangler.toml` 与 `fingerprint.js`。
- **验证情况**：Antigravity 独立审计 15 文件 0 越界、全 `BOM=False`、新增注释 `0`、受保护标识删除 `0`、`728 = 728`；`npm run build` 三端 0 报错（`out/main/index.js` 460.40 kB、`out/renderer/assets/index-CAdTXtDW.js` 807.25 kB）；纯单元云端测试 `ip-geo.mjs`（37/37）与 `kernel-routes.mjs`（62/62）通过；无头 Chromium 150 全套通过：`verify-t24-brand.mjs` 全过（CN/EN 标题与界面零 `GeekEZ`、`PRO CLOUD` 单行对齐、1040px `overflow=0`，4 张截图目视确认）、`verify-t22-ui.mjs`（9/9）、`verify-t23-motion.mjs`（6/6）、`verify-batch-launch.mjs`（10/10）。
- **交接说明**：T24 已推送 `origin/main`；如同步线上与本地安装，可在 `cloud/` 执行 `wrangler deploy` 并重打 `dist/外贸指纹浏览器-1.8.2-x64.exe` 覆盖安装。
