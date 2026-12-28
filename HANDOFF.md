# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- 2026-12-28，`feat/proxy-purchase` 基于 `d8739e8` 完成代理购买全链路收口验收（云端、主进程、Preload、独享家宽 UI 及测试共 26 个改动/新增文件，未提交、未部署）。清理残留 `.wrangler` 后工作区仅含正式业务与测试变更。独立离线构建、前端 28 项、安全 207+64 项、桌面 189 项、云端全套回归（含 `127.0.0.1:8788` 本地库存联调与隔离 D1）及替换失败回退实测全部通过。下列主线发布状态仅指 `main` 分支。

- **最后更新**：2026-12-28，完成 05 旋翼指纹核与 Xray 26.12.22 离线打包。
- **当前分支 / 基线**：`main`，回滚基线 `f764720`。回滚命令为 `git revert --no-edit f764720..HEAD`。
- **依赖状态**：构建使用离线依赖和 FP Core 148。Xray 26.12.22 已同步至主仓的 `resources/bin/` 与 `resources/bin/win32-x64/`。两份二进制均由 Git 忽略，回滚代码不会回滚本地资产。
- **后端状态**：`cloud/` 已完成生产部署（Worker 版本 `0605f1e1-2eb4-4735-9b37-30a47fcbd33e`，双自定义域名 `https://api.linqiuscience.com` 与 `https://browser-api.ddda.dpdns.org` 并存，远端 D1 迁移 `0001`–`0005` 全量应用，易支付 3 个 Secret 已就绪，`checkoutUrl` 跟随可信请求域且回调锁定 `https://api.linqiuscience.com`）；本轮发版收口未执行云端变更。
- **客户端状态**：已完成至 v1.8.7。在 v1.8.6 基线之上，v1.8.7 切换默认云端 API 域至 `https://api.linqiuscience.com`，完成安全与指纹加固（preload 97 通道严格白名单、确定性 `audioNoise`、内核解压 ZipSlip/符号链接边界、回收站全链路原子符号链接拦截、代理刷新 pinned DNS 防重绑定、R2 禁 3xx 重定向、`cloud-auth` 远端 HTTPS 与私网拦截、Xray 黑洞补齐链路本地与 ULA 网段）。桌面与客户端内图标采用 05 旋翼指纹核。新安装包内置 FP Core 148 和 Xray 26.12.22。
- **构建状态**：主仓备份 `dist/外贸指纹浏览器-1.8.7-x64.exe`，308591295 字节，SHA-256 `DF3524979ED7C3D4C1E152B6C41D31922C7CA439A50D99ACC2C7C4FBD7A9E95C`。
- **当前锁定方**：无活跃工单（`WORKORDER.md`：`STATE: DONE` / `OWNER: ANTIGRAVITY`）

## 下一步待办（Next Up）

- 代理购买上线前须解决三项待确认风险：（1）`cloud/src/proxy-shop.js` 当前硬编码 `http://127.0.0.1:8788/internal/`，生产部署前须改为 Service Binding 或受控环境变量；（2）仍需在真机 Electron 桌面窗口复核运行中到期断开、换链后重启及 `Header.vue` 弹窗重开状态（`checkoutFailed` 重置）；（3）远端 D1 迁移 `0006_proxy_shop.sql`、`PROXY_INTERNAL_AUTH` Secret 与 Worker 尚未部署，代码尚未提交。待补货暂用脱敏错误日志告警和同单回调重试；库存契约仅返回美国总量。

- [ ] 等待主人验收 05 图标与未签名安装包。
- [ ] 在混合 DPI 真机上复核窗口排列与置前。
- [ ] 核对真实售价后另行授权首笔真实支付。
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

### 2026-12-28 | Antigravity 代理购买收口验收（feat/proxy-purchase）
- **变更清单（26 文件，未提交）**：修改 12 文件（`HANDOFF.md`、`cloud/src/payment-routes.js`、`cloud/test/payment-flow.mjs`、`scripts/verify-batch-import-ip-refresh.mjs`、`src/main/cloud-auth.js`、`src/main/index.js`、`src/main/ip-consistency.js`、`src/main/utils.js`、`src/preload/index.js`、`src/renderer/src/components/EditProfileModal.vue`、`Header.vue`、`ProfileCard.vue`）；新增 14 文件（`cloud/migrations/0006_proxy_shop.sql`、`cloud/src/proxy-shop.js`、`cloud/test/verify-local-hub.mjs`、`verify-proxy-shop.mjs`、`scripts/verify-proxy-shop-xray.mjs`、`src/renderer/src/components/residential/` 下 9 文件）。已清理根目录残留 `.wrangler`，零临时垃圾文件。
- **合规与派单核查**：26/26 文件 UTF-8 无 BOM、新增零注释、零硬编码凭据/XSS、无新增 `src/main/*.js`（`electron.vite.config.js` 无需新增入口）、根目录 `package*.json` 零改动；`messages.mjs` 中英 95 键与占位符完全对称。`cdx-use status` 为 `official`；`pirten-dispatch.ps1 -DryRun` 通过且无锁文件，已核对相对 `pirten-dispatch-9ee58843f014.ps1.bak` 的 rollout 单次 `last_token_usage` 与 `Process.Handle` 修复及 3 份备份完整；`20261228-182728` 两轮同会话 `01a2bc30-dec7-7cc2-8a3a-20c0a97a70a3`（42+10=52 事件，0 错误，0B stderr，rollout 峰值输入 71,364）。
- **全量回归与回退实测**：前端单测 28/28、`verify-sec-preload-fp` 207 项（100 通道）、`verify-sec-net-boundaries` 64 项、`verify-batch-import-ip-refresh` 189/189；`LOCAL_PROXY_HUB=E:/residential-proxy-hub`（`127.0.0.1:8788`）下 `payment-flow` 93/93 + `verifyLocalHub` + `verifyShop` 全过；`test:payment-lifecycle` 233/233、`test:ip-geo` 37/37、`test:kernel` 62/62；隔离 D1（`0001`–`0006`）下 `auth-flow` 39/39、`sync-admin-flow` 38/38、`concurrency-security` 34/34 全过并已清理临时库与 `.dev.vars`。补跑替换失败回退实测：主进程 `proxy-shop-bind` 4 条失败路径（未确认、运行中、探活失败、落盘前过期）均保原 `profiles.json` 哈希零变更且清 `.tmp`；实跑 `127.0.0.1:8788` Hub 无库存换链返 409 `OUT_OF_STOCK` 且原分配保持 `active` 与原链接/到期时间。独立离线副本复用 `F:\Projects\geekez\node_modules` 构建 `electron-vite build` 通过（`main` 31 文件 / `preload` 1 文件 / `renderer` 4 文件 1937 模块）。
- **待确认风险**：`cloud/src/proxy-shop.js` 仍硬编码 `http://127.0.0.1:8788/internal/`（生产部署前阻断项）；Electron 真机窗口运行中到期断开/换链重启/弹窗重开状态未实测；尚未 commit/部署。

### 2026-12-28 | Codex 代理购买本地核心
- 本地迁移 0006、订单和库存适配、易支付回调、托管代理 IPC 和 Xray 内存配置。未部署。两项独立前端任务均在首轮收到 HTTP 400，未产出 UI。
- 指定 LOCAL_PROXY_HUB 为库存仓库目录后运行 node cloud/test/payment-flow.mjs。测试在 127.0.0.1:8788 临时启动真实库存 Worker，使用隔离 D1 和模拟支付。部分释放、并发回调、归属、换链、过期禁返、三天续费及缺货补发通过。
- 支付 93 项、生命周期 233 项、预加载 207 项通过。FP Core 148 与 Xray 26.12.22 隔离回环和停止后阻断通过。根目录缺 electron-vite，独立副本复用离线依赖构建通过。托管环境替换会清除旧换 IP 设置。启动期间增加到期断开保护。

### 2026-12-28 | Codex 完成 05 旋翼指纹核
- 更新桌面磁贴、顶栏、云账号、favicon 与托盘兜底。版本仍为 1.8.7。已实跑验证两处 Xray 26.12.22。安装包与主仓备份哈希一致。
- 离线构建、桌面回归、安全测试通过。工作树临时目录曾触发测试联接 EEXIST，独立临时目录复测通过。ASAR 共 122 包，必需依赖缺失 0。主程序与安装包均嵌入新图标 7 帧。
- 未覆盖安装。未实测 Windows 任务栏。

### 2026-12-28 | Codex 合入死代码清理

删除死代码和未用依赖，合并重复函数，移除集成测试硬编码默认值。共 40 个文件，+108/-1274。文本编码和新增注释检查通过。构建因缺少 electron-vite 未完成。

### 2026-12-27 | Antigravity → 结单（v1.8.7 合入 main、推送 origin/main、备份安装包与临时工作树清理）
- **完成内容**：在 `release-1.8.7` 提交 v1.8.7 版本号与 2 号 Logo 全套图标变更（`bcf8994`，9 文件），将 `e3550cb`（`api.linqiuscience.com` 双域与默认 API 切换）、`392b330`（可信域收银兼容）、`a4cf754`（8 项安全与指纹加固及 3 套验证脚本）与 `bcf8994` 以 fast-forward 合入 `main`，更新 `HANDOFF.md` 并推送 `origin/main`。已将验收安装包备份至 `GeekezBrowser/dist/外贸指纹浏览器-1.8.7-x64.exe`（291,439,327 字节，SHA-256 `AC7903B0080497179A2A69DA789E29DE343CF528BDE18E90F85AF40B5BDAF629`），并清理已合入的 `release-1.8.7`、`feat-domain-linqiuscience` 工作树与本地分支（保留官网相关 `feat-official-website` 与 `web-v2-*` 工作树不动）。
- **验证情况**：9 个图标与版本文件 UTF-8 无 BOM、新增零注释；`HANDOFF.md` UTF-8 无 BOM、零凭据；`main` 与 `origin/main` 指向一致；备份安装包大小与 SHA-256 严格一致；`profiles.json` SHA-256 零漂移（`FA2E7C6C...05908282`）；未推送 `upstream`，未执行 `npm install`，未触碰 v2rayN 与 `%APPDATA%\geekez-browser`。
- **交接说明**：v1.8.7 回滚基线为 `caab097`（一键回滚：`git reset --hard caab097`）；远端后端已处于 `0605f1e1-2eb4-4735-9b37-30a47fcbd33e`（D1 `0001`–`0005` + 双域 + 易支付 3 Secret）。
