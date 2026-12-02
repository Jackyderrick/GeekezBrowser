# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-03（by Antigravity，工单 T14 二次验收通过并推送，落地 Phase 3 阶段 1 反检测基线与 Facebook Header Cookie 修复，重打 Windows x64 安装包）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已上线并完成 T8 安全加固与远端 D1 迁移 `0002`（Worker 版本 `a6c69553-a2a9-4d11-b36d-ac7287270b1e`，`sync_upload_reservations` 已生效）。
- **客户端状态**：一期（T4–T8）、二期（T9–T11）、Taste-Design v2（T12）、实时双语（T13）与 Phase 3 阶段 1（T14）全部完成：主/渲染端彻底移除伪装 Edge 并锁定宿主机 OS 与同系统 WebGL 预设、`resolveWebglProfile` 使用 `noiseSeed` 确定性迁移、Header Cookie 固定 365 天过期并归约 `.facebook.com` 根域共享、新增 `fingerprint-baselines.js` + `FingerprintCheckModal.vue` 内置三站自检与本地台账，中英文 `668/668` 键对齐。
- **构建状态**：`npm run build` 三端 0 报错；已重新生成含 T14 的 `dist/GeekEZ Browser-1.8.2-x64.exe`
- **当前锁定方**：无活跃工单（`WORKORDER.md`：`STATE: DONE` / `OWNER: ANTIGRAVITY`）

## 下一步待办（Next Up）

- [x] Phase 3 阶段 1（T14：去伪装 Edge 与跨系统 WebGL、Header Cookie 持久与根域、三站自检与本地台账）已验收发版
- [ ] 安装新版 `dist/GeekEZ Browser-1.8.2-x64.exe`，通过左侧栏「指纹检测」在真实隔离环境一键打开 Pixelscan / BrowserScan / CreepJS 并录入首条基线，随后签发 `T15`（Phase 3 阶段 2 内核/注入反检测加固）
- [ ] **水印提醒（用户明确要求后续提醒）**：进入 Facebook 实号商业化上线前，向用户复核并确认关闭/移除默认 DOM 水印注入（`watermarkStyle: 'enhanced'` 注入 `#geekez-watermark` 与 `MutationObserver`，当前按用户指示暂保留未动）
- [ ] 取得上游作者 EchoHS 书面商业授权后替换产品图标与品牌信息

## 活跃约束与已知坑

- **新增规则（2026-12-01 用户下达，立即生效）**：代码文件内禁止任何注释；变量 / 函数 / 模块 / 文件名必须自解释用途；汇报与回复采用 ASD-STE100 写法。`cloud/` 已按此规则清理注释。
- `cloud/wrangler.toml` 已替换为真实 D1 ID 与 R2 桶名 `geekez-sync`。本地调试前需确认 `cloud/.dev.vars` 中 `R2_ACCOUNT_ID` / `R2_BUCKET_NAME` 与生产一致，但不得写入真实 S3 密钥到仓库内任何文件。
- `cloud/.dev.vars.example` 仅含 `REPLACE_WITH_*` 占位值。复制为 `cloud/.dev.vars` 后填入真实值；该文件已被 `.gitignore` 忽略。生产环境用 `npx wrangler secret put <NAME>`。
- `cloud/package-lock.json` 已把 `resolved` 地址从 npmmirror 改写回 `registry.npmjs.org`，保证其他机器可安装；依赖源切换后需重新核对。
- 本地 D1 数据位于 `cloud/.wrangler/state/`。需要重跑迁移时先删除该目录。
- `electron.vite.config.js` 显式维护了 `src/main/*.js` 的 `rollupOptions.input` 入口列表。新增主进程模块若被 `src/main/index.js` 以 `require('./xxx')` 引用，**必须同步登记**，否则构建产物里会残留裸 `require` 并在启动时报 `MODULE_NOT_FOUND`（本次 `fingerprint-baselines` 已同步登记）。
- `package.json` 配置了 `"postinstall": "node setup.js"`，执行 `npm install` 会触发资源初始化脚本（下载 Chrome 与 Xray）。**严禁在仓库根目录执行 `npm install`。**
- 本机在 Agent 沙箱内启动 Electron 需去掉被注入的环境变量，否则 Electron 退化为纯 Node：`env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS npm run dev`。
- renderer dev server 已固定绑定 `127.0.0.1`：本机 `localhost` 优先解析到 IPv6，Electron 走 IPv4 会 `ERR_CONNECTION_REFUSED`。
- 安装依赖时用了 npmmirror 源，`npm install` 会改写根目录 `package-lock.json` 里的 `peer` 标记（无 URL 变更），已回退避免噪声提交。
- T14 起主进程与选项层已移除 `Edge` 伪装、`resolveRuntimePlatform()` 严格锁定真实宿主机 OS、`generateFingerprint()` 每次重建 UA/UA-Metadata、`shouldKeepExplicitWebgl()` 不再被旧 `disabled`/跨系统缓存卡死；`open-profile-urls` **严禁外包 `runProfileApiTask`**（会与内部 `launchProfileHandler` 串行队列死锁）；`isDirectProxy('')` 返回 `false`，基于 `proxyStr` 判直连时须同时判空串 `!String(proxyStr || '').trim()`。
- **DOM 水印保留声明**：`watermarkStyle` 默认值（`'enhanced'`）与 `getWatermarkScript` 按用户决策在 T14 保持原样，未作修改。
- 全局 `index.html` 的 `button` 默认带 `display: inline-flex; align-items: center;`；若把 `<button>` 用作纵向多行卡片容器（`flex-direction: column`），必须显式加 `align-items: stretch; width: 100%;`，否则内部子块会水平收缩居中（T12 左栏配额条踩中并修复）。
- 渲染层国际化由 `src/renderer/src/utils/language.js` 的 `activeLanguage` `ref` 驱动，并在 `main.js` 挂载前包裹 `window.t` 与 `$t`；同时 `i18n.js` 必须使用 `Object.prototype.hasOwnProperty.call` 判断键存在性，否则英文刻意置空的量词键（`deviceUnit: ""` 等）会退化输出原始键名（T13 修复）。

## 最近交接记录（最多保留 5 条）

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

### 2026-12-02 | Antigravity → 结单（T11 二次验收通过并推送，二期 T9–T11 收官发版）
- **完成内容**：验收 T11 及 3 项返工修复（新增 `CookieImportModal.vue` 并支持实时刷新顶部条数徽章、重构 `CreateProfileModal.vue` 含初始 Cookie 失败回滚与批量配额前置拦截、重构 `EditProfileModal.vue` 含空代理防直连泄漏校验、清理 `src/main/release-check.js` 与死更新通道、中英文 616 键对齐），推送 `origin/main` 并重新打包 `dist/GeekEZ Browser-1.8.2-x64.exe`。
- **验证情况**：47/47 无头渲染检查 + 16/16 返工回归检查 + 20/20 真实 Electron 闭环检查全部通过，`missing_in_en = 0`、`missing_in_zh = 0`，上游残留 0 命中，根目录 `npm run build` 0 报错，全部文件无注释、无 BOM。
- **交接说明**：二期 T9–T11 全部收官，工作区干净无待办工单。

### 2026-12-02 | Antigravity → WorkBuddy（T10 验收通过，签发 T11）
- **完成内容**：验收 T10（`Sidebar.vue` 220px 左栏、AdsPower 浅色工作台、固定列宽环境表、10 项冗余/泄流/冷启动偷跑按钮清理、删除 `HelpModal.vue` 与 `InputModal.vue`、前置代理开关迁入 `ProxyModal`、`WebDavSettings` 默认切 `platform-r2`、`native-glass.js` 改浅灰 `#F5F7FA` 底层、中英文 547 键对齐），提交并推送 `origin/main`，签发 T11。
- **验证情况**：`missing_in_en = 0`、`missing_in_zh = 0`，禁用残留扫描 0 命中，无头渲染 14 项通过（`docOverflowX = 0`、0 外部请求），根目录 `npm run build` 0 报错，全部改动文件无注释、无 BOM。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T11（升级新建/编辑弹窗与 `CookieImportModal.vue`，并清理主进程死更新通道）。
