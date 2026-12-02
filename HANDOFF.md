# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-02（by Antigravity，热修工单 T13 验收通过并推送，修复中英文无刷新实时切换与英文空量词泄漏并重打 Windows x64 安装包）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已上线并完成 T8 安全加固与远端 D1 迁移 `0002`（Worker 版本 `a6c69553-a2a9-4d11-b36d-ac7287270b1e`，`sync_upload_reservations` 已生效）。
- **客户端状态**：一期（T4–T8）、二期（T9–T11）、Taste-Design v2 审美精修（T12）与中英文无刷新响应式切换（T13）全部完成：离线 `Geist` + `JetBrains Mono` 等宽表格数字栈、单主色秩序（中性灰 `#F3F5F8` 头像与分组标签、低噪警示红关闭按钮）、左栏品牌区与全宽配额卡、`Ctrl+K` 搜索聚焦、`.table-scroll` 纵向滚动与吸顶表头、共享 `activeLanguage` `ref` 实时双语切换与 `hasOwnProperty` 空量词修复，中英文 `617/617` 键对齐。
- **构建状态**：`npm run build` 通过；已重新生成含 T13 热修的 `dist/GeekEZ Browser-1.8.2-x64.exe`
- **当前锁定方**：无活跃工单（`WORKORDER.md`：`STATE: DONE` / `OWNER: ANTIGRAVITY`）

## 下一步待办（Next Up）

- [x] 二期 T9–T11、T12 审美精修与 T13 中英文实时切换热修（含 Windows x64 安装包）已验收发版
- [ ] 安装新版 `dist/GeekEZ Browser-1.8.2-x64.exe`，创建首个环境跑 BrowserScan / Pixelscan 记录指纹基线
- [ ] 取得上游作者 EchoHS 书面商业授权后替换产品图标与品牌信息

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
- 全局 `index.html` 的 `button` 默认带 `display: inline-flex; align-items: center;`；若把 `<button>` 用作纵向多行卡片容器（`flex-direction: column`），必须显式加 `align-items: stretch; width: 100%;`，否则内部子块会水平收缩居中（T12 左栏配额条踩中并修复）。
- 渲染层国际化由 `src/renderer/src/utils/language.js` 的 `activeLanguage` `ref` 驱动，并在 `main.js` 挂载前包裹 `window.t` 与 `$t`；同时 `i18n.js` 必须使用 `Object.prototype.hasOwnProperty.call` 判断键存在性，否则英文刻意置空的量词键（`deviceUnit: ""` 等）会退化输出原始键名（T13 修复）。

## 最近交接记录（最多保留 5 条）

### 2026-12-02 | Antigravity → 结单（T13 热修验收通过并推送，重打 Windows x64 安装包）
- **完成内容**：验收 T13（`language.js` + `main.js` + `useUIStore.js` 接入共享 `activeLanguage` `ref` 打通 `$t` 与 `window.t` 无刷新实时切换、`i18n.js` 改 `hasOwnProperty` 修复 `deviceUnit`/`cookieUnit`/`selectedUnit` 空串泄漏原始键名、`Toolbar.vue` 消除空量词多余间距、`Header.vue` 顶栏右内距扩至 `154px` 防 Windows `titleBarOverlay` 遮挡并高亮当前激活语言、顺手清零 `i18n.js` 与 `main.js` 6 处遗留注释），提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：25/25 真实点击无刷新双语切换闭环检查通过（`navigations=0`、`deviceUnit`/`cookieUnit`/`selectedUnit` 零泄漏、`right=1126 <= 1130`），根目录 `npm run build` 0 报错，6 个改动文件 0 注释、无 BOM。
- **交接说明**：T13 已结单，工作区干净无待办工单。

### 2026-12-02 | Antigravity → 结单（T12 二次验收通过并推送，Taste-Design v2 审美精修发版）
- **完成内容**：验收 T12 及截图审查发现的 3 项细节返工（`index.html` 离线 `Geist` + `JetBrains Mono` 等宽数字令牌与触觉微高光按钮、`Sidebar.vue` 顶部品牌区与底部全宽配额条、`Toolbar.vue` 胶囊统计与 `Ctrl+K` 搜索聚焦、`ProfileList.vue` / `ProfileCard.vue` 中性灰头像与标签、软警示红关闭按钮、`.table-scroll` 吸顶滚动层、单行 `ID · Core 150`、中文 `statusReady` 改为「空闲」），提交推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：60/60 双视口（1280x800 / 1440x900）无头渲染与滚动断言通过，中英文 `617/617` 键对齐，禁用字体/彩虹色/外部网络请求 0 命中，根目录 `npm run build` 0 报错，全部文件无注释、无 BOM。
- **交接说明**：T12 已结单，工作区干净无待办工单。

### 2026-12-02 | Antigravity → 结单（T11 二次验收通过并推送，二期 T9–T11 收官发版）
- **完成内容**：验收 T11 及 3 项返工修复（新增 `CookieImportModal.vue` 并支持实时刷新顶部条数徽章、重构 `CreateProfileModal.vue` 含初始 Cookie 失败回滚与批量配额前置拦截、重构 `EditProfileModal.vue` 含空代理防直连泄漏校验、清理 `src/main/release-check.js` 与死更新通道、中英文 616 键对齐），推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：47/47 无头渲染检查 + 16/16 返工回归检查 + 20/20 真实 Electron 闭环检查全部通过，`missing_in_en = 0`、`missing_in_zh = 0`，上游残留 0 命中，根目录 `npm run build` 0 报错，全部文件无注释、无 BOM。
- **交接说明**：二期 T9–T11 全部收官，工作区干净无待办工单。

### 2026-12-02 | Antigravity → WorkBuddy（T10 验收通过，签发 T11）
- **完成内容**：验收 T10（`Sidebar.vue` 220px 左栏、AdsPower 浅色工作台、固定列宽环境表、10 项冗余/泄流/冷启动偷跑按钮清理、删除 `HelpModal.vue` 与 `InputModal.vue`、前置代理开关迁入 `ProxyModal`、`WebDavSettings` 默认切 `platform-r2`、`native-glass.js` 改浅灰 `#F5F7FA` 底层、中英文 547 键对齐），提交并推送 `origin/main`，签发 T11。
- **验证情况**：`missing_in_en = 0`、`missing_in_zh = 0`，禁用残留扫描 0 命中，无头渲染 14 项通过（`docOverflowX = 0`、0 外部请求），根目录 `npm run build` 0 报错，全部改动文件无注释、无 BOM。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T11（升级新建/编辑弹窗与 `CookieImportModal.vue`，并清理主进程死更新通道）。

### 2026-12-02 | Antigravity → WorkBuddy（T9 验收通过，签发 T10）
- **完成内容**：验收 T9（`src/main/profile-cookies.js`、JSON/Netscape/Header 解析、Chrome 150 批量失败逐条降级、`sync-format v3` Cookie 云同步、`stop-profile` 回采、全备份 4 处 Cookie 修复、6 条创建/导入配额守卫，以及返工修复的 `appliedCount > 0` 防重复覆盖与 `validId` 路径防穿越），提交并推送 `origin/main`，签发 T10。
- **验证情况**：68/68 核心检查 + 23/23 返工回归通过，根目录 `npm run build` 0 报错（`out/main/profile-cookies.js` 14.25 kB），全部文件无注释、无 BOM。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T10（按 Stitch 首页设计稿重构浅色双栏工作台并清理 10 项冗余/泄流按钮）。
