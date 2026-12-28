# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-28。`jixu/shop-mockups` 基于 `jixu/shop-v1` 的 `152db2d`。已新增独立的代理商城高保真设计稿和 13 张 PNG。未合并、未推送、未部署，未触碰现有业务代码。
- **设计稿验证**：使用本机 Chrome 150 重新渲染通过。全部图片检查了尺寸、示意标识、页面溢出和目录外请求。根 `package-lock.json` 的接手前改动仍保留，未暂存。
- **验收目标**：后台补充 2 条合成库存。桌面注册测试账户并批购 2 条 90 天商品。收银回调重放后只产生 2 条分配。单条续费 30 天后只延长该分配。后台重载显示 2 条激活、0 条可用。
- **验证结果**：上述路径已用 Chrome、编译后的 Vue 与 preload、本机 Worker、内存 SQLite 和持久化临时库存跑通。测试替代 Electron 传输及外部浏览器打开动作。网关表单在本地拦截。所有通知均验签。

| 模块 | 原分支与来源 | 本分支提交 |
| --- | --- | --- |
| 云端订单与支付 | `jixu/shop-v1` | `629a5bb` |
| 合成库存 | `jixu/shop-stock-v1` · `10da7f2` | `bdf0ab8` |
| 中文库存后台 | `jixu/shop-admin-v1` · `ce715f4` | `4d85668` |
| 桌面商城 | `jixu/shop-desktop-v1` · `d22e41c05c` | `e73a93a` |
| 四方对接与离线验收 | `jixu/shop-v1` | `a78d1f5` |

**文件和入口**

- `cloud/migrations/0006_proxy_shop.sql` 新增商品、父子单和分配表。未改 `0001` 至 `0005`。演示单价为 6000、15000、50000 分。
- `cloud/src/proxy-shop-routes.js` 管理商城、PX 收银和授权人工重试。`payment-routes.js` 复用原验签入口。`proxy-fulfillment.js` 的 `fulfillProxyOrder` 与 `retryDueProxyOrders` 负责逐行履约和补单。`inventory-adapter.js` 只接受受信 HTTPS 和服务绑定或 mTLS。详细契约见 `cloud/PROXY_SHOP_HANDOFF.md`。
- `inventory-service/src/server.js` 的 `adminDirectory` 已指向仓库根 `inventory-admin/`。仅托管后台 HTML 和 CSS。`inventory-service/src/store.js` 按续费订单行持久化幂等结果。
- `src/main/proxy-shop.js` 的 `registerProxyShop` 只放行本机同源 `/pay/proxy/:id`。`ProxyShopModal.vue` 提供下单、订单和已购项。打包版禁用。未改正常浏览器运行逻辑。

**本地复验**

```sh
cd cloud && npm run test:payment && npm run test:payment-lifecycle && npm run test:proxy-shop
cd ..
npm run build
npm --prefix inventory-service test
node --test inventory-admin/test/admin.test.mjs scripts/proxy-shop/desktop.test.mjs scripts/proxy-shop/renderer.test.mjs scripts/proxy-shop/integrated.test.mjs
```

- 支付 93 项、生命周期 233 项、商城 12 组、库存 14 项通过。主进程、preload、渲染构建通过。后台 10 项、桌面 15 项、四方联调 1 项通过。无失败、无跳过。
- `node scripts/verify-p0c-onboard-quota.mjs`、`node scripts/verify-p1d-forms.mjs`、`node scripts/verify-p1e-list-ops.mjs` 分别通过 118、107、165 项。首个脚本提示现有模块类型警告。
- 桌面独立演示执行 `node scripts/proxy-shop/preview.mjs`。后台独立预览打开 `inventory-admin/index.html` 后手动开启。托管后台执行 `INVENTORY_DEMO_ENABLED=true INVENTORY_ADMIN_ENABLED=true npm --prefix inventory-service start`。在终端显示的回环地址打开 `/admin/`。两种独立预览不共享库存。联调使用下方命令。

**约束与未接入项**

- 只用合成库存和临时账户。演示服务拒绝生产环境或非回环监听。生产 Worker 未配置库存绑定、远端迁移、定时触发、外部告警或真实履约。未联调真实支付、供应商、原生 Electron、系统外部浏览器及 Windows 安装包。
- 过期到账或部分失败保留 `paid_pending_fulfillment`。自动履约最多 3 次，含首次。审计记录失败和重试耗尽。管理员入口默认关闭。激活响应丢失时重放原预留。不要释放可能已成功激活的单元。
- 根 `package-lock.json` 为接手前已有改动。已核对内容未变化。禁止暂存或回滚。未在根目录安装依赖。本机没有 claude-mem 工具。本轮以工作树和交接为准。

**主线历史基线（以下为集成前状态）**

- **依赖状态**：构建使用离线依赖和 FP Core 148。Xray 26.12.22 已同步至主仓的 `resources/bin/` 与 `resources/bin/win32-x64/`。两份二进制均由 Git 忽略，回滚代码不会回滚本地资产。
- **后端状态**：`cloud/` 已完成生产部署（Worker 版本 `0605f1e1-2eb4-4735-9b37-30a47fcbd33e`，双自定义域名 `https://api.linqiuscience.com` 与 `https://browser-api.ddda.dpdns.org` 并存，远端 D1 迁移 `0001`–`0005` 全量应用，易支付 3 个 Secret 已就绪，`checkoutUrl` 跟随可信请求域且回调锁定 `https://api.linqiuscience.com`）；本轮发版收口未执行云端变更。
- **客户端状态**：已完成至 v1.8.7。在 v1.8.6 基线之上，v1.8.7 切换默认云端 API 域至 `https://api.linqiuscience.com`，完成安全与指纹加固（preload 97 通道严格白名单、确定性 `audioNoise`、内核解压 ZipSlip/符号链接边界、回收站全链路原子符号链接拦截、代理刷新 pinned DNS 防重绑定、R2 禁 3xx 重定向、`cloud-auth` 远端 HTTPS 与私网拦截、Xray 黑洞补齐链路本地与 ULA 网段）。桌面与客户端内图标采用 05 旋翼指纹核。新安装包内置 FP Core 148 和 Xray 26.12.22。
- **构建状态**：主仓备份 `dist/外贸指纹浏览器-1.8.7-x64.exe`，308591295 字节，SHA-256 `DF3524979ED7C3D4C1E152B6C41D31922C7CA439A50D99ACC2C7C4FBD7A9E95C`。
- **当前锁定方**：无活跃工单（`WORKORDER.md`：`STATE: DONE` / `OWNER: ANTIGRAVITY`）

## 下一步待办（Next Up）

## 设计效果图交接

- `design/proxy-shop-mockups/png/01-shop.png`：桌面端代理商城首页，1440×900。
- `design/proxy-shop-mockups/png/02-confirm-order.png`：下单确认弹层，1440×900。
- `design/proxy-shop-mockups/png/03-orders.png`：历史订单，1440×900。
- `design/proxy-shop-mockups/png/04-checkout.png`：受限本机测试收银台，1440×900。
- `design/proxy-shop-mockups/png/05-purchases.png`：已购项与单条续费，1440×900。
- `design/proxy-shop-mockups/png/06-renew.png`：单条续费选购状态，1440×900。
- `design/proxy-shop-mockups/png/07-confirm-renew.png`：续费确认弹层，1440×900。
- `design/proxy-shop-mockups/png/08-link.png`：模拟环境关联，1440×900。
- `design/proxy-shop-mockups/png/09-confirm-link.png`：关联确认弹层，1440×900。
- `design/proxy-shop-mockups/png/10-inventory.png`：库存管理后台总览，1440×900。
- `design/proxy-shop-mockups/png/11-add-stock.png`：新增库存表单，1440×900。
- `design/proxy-shop-mockups/png/12-confirm-stock.png`：新增库存确认，1440×900。
- `design/proxy-shop-mockups/png/13-showcase.png`：对外展示主视觉，1920×1080。
- 复现命令：`node design/proxy-shop-mockups/capture.mjs`。核对命令：`node design/proxy-shop-mockups/capture.mjs --check`。详细说明见 `design/proxy-shop-mockups/README.md`。

- [ ] 第一条指令在仓库根执行 `npm run build && node --test scripts/proxy-shop/integrated.test.mjs`。使用已有 Node.js 24、项目依赖和 Chrome。旧临时库存目录仅用于接手时的基线复测。集成后不要设置 `INVENTORY_SERVICE_DIR`。
- [ ] 等待本地验收。保留四方分支，不合并、不推送、不部署。以下为主线历史待办。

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

### 2026-12-28 | Codex 完成代理商城高保真设计稿
- 新增 `design/proxy-shop-mockups/`。包含商城首页、订单确认、历史订单、受限收银台、已购项、单条续费、模拟关联、库存后台、新增库存和宣传主视觉。
- 生成 13 张合成数据 PNG。桌面画面为 1440×900。宣传主视觉为 1920×1080。使用本机 Chrome 150 通过 `capture.mjs` 导出和逐字节核对。
- 设计稿不请求真实支付、库存或供应商服务。根 `package-lock.json` 改动未暂存。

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
