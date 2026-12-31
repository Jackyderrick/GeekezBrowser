# GeekEZ Browser 家宽商城交接

## 1. 目标验收与当前状态

2026-12-28。仅在 jixu/shop-v1 整合。第一父提交 152db2d571e7788d4be7c0b8c4dd135d2ebf53bb。第二父提交 87b14b62db94de10d4f08956a73222e994fec116。共同祖先 d8739e896102ce09cbc83e956b52d7e5776c4ec0。
采用 v1 单入口、四表、收银、补单、合成库存和中文后台。吸收 feat 的持久绑定、运行校验、宽限续费和刷新。隔离验收通过。未部署。提交及远端状态以 Git 实查为准。

## 2. 文件与关键符号

- cloud/migrations/0006_proxy_shop.sql 保留 v1。0007_normalize_proxy_shop.sql 兼容两种同名已记账库。保留价格、订单、交易号、行号、分配及续费计数。旧三表缺少有效期，迁入 unverified，需库存服务核实归属和时效。
- cloud/src/proxy-shop-routes.js 的 readOwnedAllocation 和 inventory-adapter.js 的 readInventoryAllocations 使用受信服务。proxy-fulfillment.js 保留请求幂等、交易号防复用、尝试次数条件更新、60/120 秒退避和每次最多 3 单。库存清扫默认 30 秒。
- src/main/index.js 的 bindAllocation 校验用户确认、快照版本和运行锁。通过 Xray 标准输入探活并校验出口。原子替换 profiles.json，仅保存分配引用。src/main/proxy-shop.js 的 resolveAllocation 拦截过期资产。monitorAllocation 每 60 秒复查，到期、链路变化或超时停用。
- ProxyShopModal.vue 和 useProxyShop.js 统一双语交互。待付款每 8 秒、待补单每 4 秒刷新，2 分钟暂停。回焦或重开后恢复。到期仅可续费，满 72 小时拒绝。刷新只同步分配。

## 3. 验证命令与真实结果

- npm run build 通过。npm --prefix cloud run test:payment、test:payment-lifecycle、test:proxy-shop、test:proxy-shop-migration、test:ip-geo、test:kernel 分别通过 93、233、13、4、37、62 项。
- 空库、0005、已记账 v1 四表、已记账 feat 三表均在内存 SQLite 和本地 Miniflare/workerd D1 通过。各 4 条。检查账本、外键、旧数据、注册、查询、下单与付款。SQLite 还验证两种旧库补单和通知重放。本地 D1 使用隔离临时脚本 check-d1.mjs 和两个父提交的原 0006。
- npm --prefix inventory-service test 通过 14 项。node --test inventory-admin/test/admin.test.mjs 通过 10 项。node --test scripts/proxy-shop/desktop.test.mjs scripts/proxy-shop/managed.test.mjs 通过 18 项。node --test --test-concurrency=1 scripts/proxy-shop/renderer.test.mjs scripts/proxy-shop/integrated.test.mjs 通过 6 项。
- Electron 运行 scripts/proxy-shop/native.cjs 通过 1 组。真实隐藏窗口和 preload，模拟账户、资产及写入回调。managed.test.mjs 用临时文件验证保存、失败回退、重启和熔断。node scripts/verify-proxy-shop-xray.mjs <Chrome路径> <Xray路径> 通过 1 组。真实进程仅访问合成页面。
- node scripts/verify-*.mjs 中 sec-preload-fp、sec-net-boundaries、batch-import-ip-refresh、p0c-onboard-quota、p1d-forms、p1e-list-ops、p1f-proxy-settings 分别通过 209、64、189、118、107、165、105 项。

## 4. 剩余步骤与首条指令

首条指令为 git status -sb。用 git log -1 --format=%H%n%P 核对双亲。若仍有 MERGE_HEAD，保留现场并检查暂存内容。发布和真实交易需另行授权。未测生产 D1、供应商、真实付款、真实账户线路或安装包。

### 下一步待办（主线历史）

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

## 5. 约束与排雷

打包版保持关闭。未显式设置受信服务时拒绝交易。合成库存需显式演示开关和测试收银台，不能绑定真实环境。正式库存需受信 HTTPS 与 Service Binding 或 mTLS，并支持按用户批量读取分配。管理员重试开关 PROXY_MANUAL_RETRY_ENABLED 默认关闭。不要恢复旧分支的本机硬编码接口、第二套页面、订单表或迁移。不要在根目录安装依赖。

### 活跃约束与已知坑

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
- T14 起主进程与选项层已移除 `Edge` 伪装、`resolveRuntimePlatform()` 严格锁定真实宿主机 OS、`generateFingerprint()` 每次重建 UA/UA-Metadata、`shouldKeepExplicitWebgl()` 不再被旧 `disabled`/跨系统缓存卡死；`open-profile-urls` **严禁外包 `runProfileApiTask`**；`isDirectProxy('')` 返回 `false`；启动端仅 `direct`/`direct://` 直连，缺字段、空白、错误值、托管绑定失效一律阻止。新建弹窗默认并持久化 `direct`；旧空配置须在编辑弹窗明确选择直连，禁止普通编辑保存、复制、导入、同步、批量或启动自动补 `direct`。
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

### 最近交接记录（最多保留 5 条）

- 2026-12-31 direct52：修正首版缺失 `proxyStr` 静默直连风险。新建默认持久化 `direct`；启动端严格仅认 `direct`/`direct://` 并给出双语阻断提示；编辑弹窗区分未配置态；列表/诊断/回收站/批量/导入/同步不再把空值当直连或自动补 `direct`。`npm run build`、`node scripts/verify-direct-proxy-startup.mjs` 与 `npm run test:desktop` 通过。真实 Electron 隔离实测证据见 `E:/Temp/orca-direct-proxy-verify-20261231-2/evidence/evidence.json`。未提交、未安装、未部署。

### 2026-12-28 | Codex 完成家宽商城择优整合与隔离验收

保留 v1 数据和订单契约。补齐旧库兼容、确认绑定、到期停用、自动刷新和原生回归。验收记录见第 3 节。

### 2026-12-28 | Codex 完成代理商城本地四方集成

订单 `629a5bb`、库存 `bdf0ab8`、后台 `4d85668`、桌面 `e73a93a` 已串联。`a78d1f5` 统一收银路径、后台目录、续费幂等和重试处理。构建、支付回归及四方离线流程通过。未触碰生产服务。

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
