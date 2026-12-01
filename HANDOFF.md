# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-02（by WorkBuddy，完成真实 Cloudflare 环境部署与 R2 全链路联调）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已完成 T1（骨架 + D1 7 表）、T2（12 个认证/设备/卡密/管理接口）、T3（平台 R2 预签名同步 API + 单页管理后台 `/admin`）与 T5（双模式 R2 Store）。**已部署到真实 Cloudflare 账号**：D1 `geekez-cloud-db` 迁移完成，R2 桶 `geekez-sync` 已建，Worker `geekez-cloud-api` 已上线，`JWT_SECRET`、`ADMIN_BOOTSTRAP_TOKEN`、`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME` 六个生产 Secret 已写入。
- **客户端状态**：已完成 T4（`src/main/cloud-auth.js`、Preload IPC、新建/启动环境配额守卫、账号/套餐/卡密/设备管理 UI）
- **构建状态**：`npm run build` 通过；`npm run dev` 可正常起窗口
- **当前锁定方**：WorkBuddy（T5 仍待总工验收；真实环境联调已完成，结果见下方交接记录）

## 下一步待办（Next Up）

- [ ] 清理真实 D1 中的联调测试账号（`wb-*@example.com`），并用正式邮箱重新执行 `POST /api/admin/bootstrap` 建立生产管理员
- [ ] T6 剩余项：自定义域绑定与 `workers.dev` 关闭策略、R2 生命周期规则、配额与用量告警
- [ ] GUI 实测同步设置面板：三种后端切换、凭据记忆、自动同步开关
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

### 2026-12-02 | Antigravity → WorkBuddy（T2 验收通过，签发 T3）
- **完成内容**：验收 T2（12 个接口、13 个后端模块、返工修复已注销设备限额绕过与 JWT `alg` 校验），提交本地 commit，并在 `WORKORDER.md` 签发 T3。
- **验证情况**：39 项接口测试全部通过，根目录 `npm run build` 通过，全部新增文件无注释、无 BOM。
- **交接说明**：WorkBuddy 读取 `WORKORDER.md` 执行 T3。

### 2026-12-01 | WorkBuddy → 总工验收（T1）
- **完成内容**：①建立 `cloud/` 独立 Workers 工程，含 `package.json`、`wrangler.toml`、`.dev.vars.example`、`migrations/0001_init.sql`、`src/index.js`；②D1 迁移落地 7 张表与 3 档默认套餐；③`GET /api/health` 查询 `plans` 计数并返回统一 JSON；④根目录打包隔离：`build.files` 追加 `!cloud`、`!AGENTS.md`、`!HANDOFF.md`，`.gitignore` 追加 `cloud/node_modules/`、`cloud/.wrangler/`、`cloud/.dev.vars`。
- **改动文件**：`.gitignore`、`package.json`（仅 `build.files`）、`cloud/package.json`、`cloud/package-lock.json`、`cloud/wrangler.toml`、`cloud/.dev.vars.example`、`cloud/migrations/0001_init.sql`、`cloud/src/index.js`、`HANDOFF.md`
- **验证结果**：`cd cloud && npm run db:migrate:local` → `0001_init.sql ✅ / 9 commands executed successfully`；`wrangler dev` 后 `curl http://127.0.0.1:8787/api/health` → `200` + `{"ok":true,"data":{"status":"healthy","plansCount":3}}`；`/api/unknown` → `404` + `{"ok":false,"error":{"code":"NOT_FOUND","message":"接口不存在"}}`；dev 进程已关闭，8787 无 LISTENING；根目录 `npm run build` 通过，三端产物正常。
- **规则偏差说明**：用户新规禁止代码注释，故 `0001_init.sql` 仅删除注释、保留 3.1 节全部语句与字段名；`wrangler.toml` 与 `.dev.vars.example` 的占位说明改为自解释取值（`00000000-...`、`geekez-sync-placeholder`、`REPLACE_WITH_*`），替换步骤记录在本文件。
- **交接说明**：未 commit、未 push，等待总工审查。
