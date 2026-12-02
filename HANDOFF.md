# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-02（by Antigravity，工单 T8 验收通过并推送，全部 5 项并发与配额安全缺陷已修复）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已完成 T8 安全加固（卡密核销与续期单事务原子叠加、设备名额条件写入、Refresh Token 条件轮换、R2 `PUT` 签入 `content-length`、D1 预留表 `0002_sync_reservations.sql` 消除每次上传全量列举）。**待执行线上更新**：远端 D1 迁移 `0002` + `wrangler deploy`。
- **客户端状态**：已完成 T4、T5、T7、T8：`CloudAccountModal.vue` 为 AdsPower 浅色双栏白卡，默认生产网关并支持连接测试；`PlatformR2Store.put` 已携带 `Content-Length` 头与服务端签名对齐。
- **构建状态**：`npm run build` 通过；`npm run dev` 可正常起窗口
- **当前锁定方**：无（`WORKORDER.md` 已结单 `STATE: DONE`）

## 下一步待办（Next Up）

- [ ] 执行远端 D1 迁移 `0002_sync_reservations.sql` 并 `wrangler deploy` 重新部署线上 Worker
- [ ] 执行 `npm run build:win` 打包新版 Windows 客户端（含 T7 浅色登录 UI 与 T8 `Content-Length` 签名头）
- [ ] 建第一个环境跑 BrowserScan / Pixelscan，记录指纹基线

## 活跃约束与已知坑

- **新增规则（2026-12-01 用户下达，立即生效）**：代码文件内禁止任何注释；变量 / 函数 / 模块 / 文件名必须自解释用途；汇报与回复采用 ASD-STE100 写法。`cloud/` 已按此规则清理注释。
- `cloud/wrangler.toml` 已替换为真实 D1 ID 与 R2 桶名 `geekez-sync`。本地调试前需确认 `cloud/.dev.vars` 中 `R2_ACCOUNT_ID` / `R2_BUCKET_NAME` 与生产一致，但不得写入真实 S3 密钥到仓库内任何文件。
- `cloud/.dev.vars.example` 仅含 `REPLACE_WITH_*` 占位值。复制为 `cloud/.dev.vars` 后填入真实值；该文件已被 `.gitignore` 忽略。生产环境用 `npx wrangler secret put <NAME>`。
- `cloud/package-lock.json` 已把 `resolved` 地址从 npmmirror 改写回 `registry.npmjs.org`，保证其他机器可安装；依赖源切换后需重新核对。
- 本地 D1 数据位于 `cloud/.wrangler/state/`。需要重跑迁移时先删除该目录。
- `electron.vite.config.js` 显式维护了 `src/main/*.js` 的 `rollupOptions.input` 入口列表。新增主进程模块若被 `src/main/index.js` 以 `require('./xxx')` 引用，**必须同步登记**，否则构建产物里会残留裸 `require` 并在启动时报 `MODULE_NOT_FOUND`（本次 `kernel-version` 已踩中并修复）。
- `package.json` 配置了 `"postinstall": "node setup.js"`，执行 `npm install` 会触发资源初始化脚本（下载 Chrome 与 Xray）。**严禁在仓库根目录执行 `npm install`。**
- 本机在 Agent 沙箱内启动 Electron 需去掉被注入的环境变量，否则 Electron 退化为纯 Node：`env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS npm run dev`。
- renderer dev server 已固定绑定 `127.0.0.1`：本机 `localhost` 优先解析到 IPv6，Electron 走 IPv4 会 `ERR_CONNECTION_REFUSED`。
- 安装依赖时用了 npmmirror 源，`npm install` 会改写根目录 `package-lock.json` 里的 `peer` 标记（无 URL 变更），已回退避免噪声提交。
- 内置内核只有 Chrome 一个，`edge` 类型 UA 实际仍是 Chrome 内核伪装，存在被识别的风险，暂未处理。

## 最近交接记录（最多保留 5 条）

### 2026-12-02 | Antigravity → 结单（T8 验收通过并推送）
- **完成内容**：验收 T8 全部 5 项 P1/P2 并发与配额安全修复（卡密核销与续期原子 batch、设备名额条件 SQL、Refresh Token 条件轮换、`aws4fetch` `allHeaders: true` 签入 `content-length`、`0002_sync_reservations.sql` 配额预留消除上传全量列举），提交并推送 `origin/main`。
- **验证情况**：`test:security` 34/34、`npm test` 39/39、`test:sync` 38/38、根目录 `npm run build` 0 报错，全部改动无注释、无 BOM。
- **交接说明**：待执行远端 D1 迁移 `0002` + Worker 部署 + Windows 客户端重新打包。

### 2026-12-02 | Antigravity → WorkBuddy（T7 验收通过，签发 T8）
- **完成内容**：验收 T7（AdsPower 浅色高信任 SaaS 登录双栏白卡 + 580px 已登录浅色管理卡、默认网关切换至生产域名并自动迁移旧 `127.0.0.1:8787`、`cloud-auth-test-connection` 延迟探测、中英文 34 键 100% 对齐），提交并推送 `origin/main`，签发 T8（5 项 P1/P2 并发与配额安全修复）。
- **验证情况**：13/13 连接测试与真实 Worker 探测通过，无头渲染三态 0 溢出、0 外部请求，`missing_in_en = 0`，根目录 `npm run build` 0 报错，全部文件无注释、无 BOM。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T8。

### 2026-12-02 | WorkBuddy → 总工（T6-UI-FIX 返工交工，待复核）
- **触发原因**：总工验收发现 `src/renderer/locales/zh-CN.js` 新增的 5 个文案键未同步到英文侧。英文界面切换时会显示原始键名。同时 `HANDOFF.md` 保留了已被总工处理完的 D1 清理待办。
- **完成内容**：①`src/renderer/i18n.js` 的 `enTranslations` 补齐 5 个英文键，取值与工单指定一致，插入位置与中文侧逐行对齐（`cloudAccountSubtitle` 随 `cloudAccountTitle`、`cloudServerSettings` 随 `cloudServiceUrl`、`cloudEmailPlaceholder` 随 `cloudEmail`、`cloudPasswordPlaceholder` 与 `cloudSubmitting` 随 `cloudPassword`）；②`HANDOFF.md` 移除「清理真实 D1 联调测试账号」待办，并把首条待办与「最后更新」「当前锁定方」同步为 T6-UI-FIX 交工状态。
- **验证情况**：用脚本解析两侧键集合，`missing_in_en = 0`（中文 439 键全部在英文侧存在），5 个新增键 `five_all_present = true`；`npm run build` 通过，`out/main/index.js` 415.54 kB、`out/preload/index.js` 2.17 kB、`out/renderer/assets/index-CaOTc4CN.js` 705.58 kB；产物中 5 条英文文案均可检索到（`Multi-profile isolation` / `Server Settings` / `Enter your password` / `Submitting...` / `you@company.com`）。
- **总工裁决落实**：弹窗保持固定深色青蓝卡片，不跟随浅色主题；登录失败保留底部内联红色提示条。两项均未改动 `CloudAccountModal.vue`。
- **越界检查**：改动仅 `src/renderer/i18n.js`、`HANDOFF.md`、`WORKORDER.md` 三个文件。未触碰 `CloudAccountModal.vue`、`locales/zh-CN.js`、`cloud/**`。新增内容无注释、文件无 BOM。
- **交接说明**：未 commit、未 push。

### 2026-12-02 | WorkBuddy → 总工（云账号弹窗视觉重做，待验收）
- **触发原因**：用户反馈 T4 交付的账号弹窗「太复古」，要求按旧版登录页的观感重做，并明确保持弹窗形态、不做整屏替换。
- **完成内容**：①`CloudAccountModal.vue` 模板与 scoped 样式整体重写，改为深色卡片：渐变指纹徽标 + 标题/副标题、登录与注册胶囊分段切换、44px 输入框（聚焦青边外发光）、青蓝渐变主按钮（深色文字 + 蓝色投影）、账号条（头像首字母 + 套餐徽章）、双栏配额卡、单行卡密兑换、设备列表（本机标记 + 红色踢出）；②服务地址输入收进可折叠「服务器设置」面板，新增 `serverSettingsOpen` 与 `userInitial` 两个派生状态；③`locales/zh-CN.js` 新增 5 个文案键（`cloudAccountSubtitle`、`cloudEmailPlaceholder`、`cloudPasswordPlaceholder`、`cloudSubmitting`、`cloudServerSettings`）。业务逻辑与 IPC 契约一行未改。
- **验证情况**：`npm run build` 通过，产物 `index-GP0vh6Xy.css` / `index-xdlLzEK7.js`；用内置 Chrome 150 无头渲染离线序列化 DOM 截图，逐项核对登录态与已登录态（无重叠、无裁切、对比度正常）；`electron-builder` 打包 434 MB 并静默覆盖安装至原目录，退出码 0，`app.asar` 577,647,810 字节，已从安装包内确认含新样式资源；两个改动文件均无注释、无 BOM。
- **样式陷阱（重要）**：全局主题存在 `[data-theme="light"] button:not(.outline):not(.danger)`（优先级 0,3,1）与 `[data-theme="geek"] button:not(...)`，会把弹窗内所有按钮强制为主题渐变。组件类选择器（0,2,0）压不住。解法：弹窗内按钮规则统一加 `#cloudAccountModal` 前缀（1,1,0 起），并在基础重置中清掉继承的 `box-shadow`、`filter`、`background`、`border`；另需 `button::before` 置 `display:none`、`input` 的 `margin-bottom` 归零、`.cloud-card` 显式 `box-sizing:border-box`。
- **截图陷阱**：应用窗口被遮挡时 `Page.captureScreenshot` 不出帧会超时。改用「序列化弹窗 DOM + 全局 CSS 到离线 HTML，再用内置 Chrome 无头渲染」验证；离线预览必须带上正确的 scoped 属性 `data-v-<hash>`，否则 scoped 样式全部失效。
- **待总工裁决的两点**：①弹窗固定深色加青色，不跟随浅色主题（当前机器为浅色主题、accent 为红色），是否改为跟随主题；②登录失败由原生对话框改为弹窗内底部红色提示条，是否保留该变更。
- **交接说明**：未 commit、未 push。`git status -sb` 仅 2 个改动文件（`src/renderer/src/components/CloudAccountModal.vue`、`src/renderer/locales/zh-CN.js`）。

### 2026-12-02 | WorkBuddy → 总工（真实 Cloudflare 环境联调完成）
- **完成内容**：①在真实账号创建 D1 `geekez-cloud-db` 与 R2 桶 `geekez-sync`，执行远端迁移（9 条命令，7 张表）；②`wrangler deploy` 上线 Worker，写入 6 个生产 Secret；③新增 `cloud/test/real-r2-integration.mjs`（Worker + R2 直连）与 `cloud/test/real-sync-engine-integration.mjs`（客户端同步引擎双设备闭环）两套可重复执行的真实链路验收脚本。
- **验证情况**：`test/auth-flow.mjs` 对真实 Worker + 真实 D1 运行 **39/39 通过**；`real-r2-integration.mjs` **34/34 通过**（预签名上传 200、下载字节比对一致、`/api/sync/objects` 出现对象且 size 一致、用量累加、跨租户不可见、路径穿越 400、`PlatformR2Store` 与 `ByocR2Store` 的 test/写入校验/列举/删除全通）；`real-sync-engine-integration.mjs` **27/27 通过**（平台 R2 首传 2 条记录、第二设备全量下载、第二设备改动回传、首设备拉取更新、BYOC 引擎整链、`disconnect` 复位、清理后租户列表为 0）。清理后 `ListObjectsV2` 返回 `KeyCount=0`。
- **踩坑记录**：R2 返回 `SignatureDoesNotMatch` 时先反算签名定位。本次为密钥末两位转写颠倒（`bd`→`db`），三个独立签名器均被拒即为密钥材料错误的可靠信号；`InvalidAccessKeyId` 与 `SignatureDoesNotMatch` 必须区分。
- **风险提示**：真实 D1 现存 12 个测试账号（含 1 个口令公开的管理员 `wb-t2-admin-*`）与 103 条审计日志，上线前必须删除并重建正式管理员。
- **交接说明**：未 commit、未 push。T5 代码仍待总工验收；新增两套测试脚本位于 `cloud/test/`。

### 2026-12-02 | Antigravity → WorkBuddy（T4 验收通过，签发 T5）
- **完成内容**：验收 T4（`src/main/cloud-auth.js`、单飞刷新、`safeStorage` 加密、新建/启动环境守卫、`CloudAccountModal.vue` 及返工修复的静默登录广播与踢出当前设备边界），提交本地 commit，并在 `WORKORDER.md` 签发 T5。
- **验证情况**：29/29 核心逻辑校验 + 24/24 本地 Workers 闭环通过，根目录 `npm run build` 0 报错（`out/main/cloud-auth.js` 产出正常），全部新增文件无注释、无 BOM。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T5（双模式 R2 Store 接入现有同步引擎）。

### 2026-12-02 | Antigravity → WorkBuddy（T3 验收通过，签发 T4）
- **完成内容**：验收 T3（`aws4fetch` S3v4 预签名、租户前缀隔离、配额拦截、D1 用量同步、`/admin` 单页管理后台），提交本地 commit，并在 `WORKORDER.md` 签发 T4。
- **验证情况**：T2 39 项 + T3 38 项测试全部通过，根目录 `npm run build` 0 报错，全部新增文件无注释、无 BOM、`cloud/package-lock.json` 已切回 npmjs。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T4（进入客户端接入阶段）。
