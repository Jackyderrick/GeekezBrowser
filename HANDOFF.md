# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-02（by Antigravity，工单 T2 验收通过，已签发 T3 至 WORKORDER.md）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **后端状态**：`cloud/` 已完成 T1（骨架 + D1 7 表）与 T2（12 个认证/设备/卡密/管理接口 + 39 项自动化测试通过，含已注销设备限额与 JWT `alg` 校验加固）
- **构建状态**：`npm run build` 通过；`npm run dev` 可正常起窗口
- **当前锁定方**：WorkBuddy（`WORKORDER.md`：`STATE: ASSIGNED` / `OWNER: WORKBUDDY`，工单 T3）

## 下一步待办（Next Up）

- [ ] WorkBuddy 执行 `WORKORDER.md` 工单 T3（平台 R2 预签名同步 API + 单页管理后台 + 自动化测试）
- [ ] T4：Electron 客户端 `cloud-auth.js` + 登录/配额/设备管理 UI
- [ ] T5：双模式 R2 Store（平台 R2 + BYOC R2）接入现有同步引擎
- [ ] T6：Cloudflare 生产部署（D1/R2/Workers/Secrets）+ 双端全流程验收
- [ ] 建第一个环境跑 BrowserScan / Pixelscan，记录指纹基线

## 活跃约束与已知坑

- **新增规则（2026-12-01 用户下达，立即生效）**：代码文件内禁止任何注释；变量 / 函数 / 模块 / 文件名必须自解释用途；汇报与回复采用 ASD-STE100 写法。`cloud/` 已按此规则清理注释。
- `cloud/wrangler.toml` 的 `database_id` 仍是占位 `00000000-0000-0000-0000-000000000000`，`bucket_name` 仍是 `geekez-sync-placeholder`。T6 部署前必须替换为真实 D1 ID 与 R2 桶名。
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

### 2026-12-01 | WorkBuddy → 待接手
- **完成内容**：①完成项目初始化（`npm install` + Electron 运行时 + 内置 Chrome/Xray 资源），`npm run build`、`npm run dev` 均通过；②修复 UA 与内核版本错配缺口——新增 `src/main/kernel-version.js` 探测内置 Chromium 真实版本，`generateFingerprint` 强制 UA 主版本 / 完整版本 / UA-CH / uTLS 与内核一致，历史环境里残留的 129–147 版本号统一归一到 `150.0.7871.115`；③UA 版本选择器收敛为「不修改 / 自动 / Chrome 150 / Edge 150」，前端通过 `get-app-info` 回填内核版本。
- **改动文件**：`src/main/kernel-version.js`（新增）、`src/main/fingerprint.js`、`src/main/index.js`、`setup.js`、`electron.vite.config.js`、`src/renderer/src/utils/fingerprintOptions.js`、`src/renderer/src/main.js`、`CreateProfileModal.vue`、`EditProfileModal.vue`
- **验证情况**：`npm run build` 通过；esbuild 单独打包 `fingerprint.js` 实测：传入 `140` / `147` 均输出 `Chrome/150.0.7871.115`，`tls` 映射为 `chrome`，UA-CH `fullVersionList` 同步；`npm run dev` 起窗口无渲染层报错。**未做真实反检测站点验证**（BrowserScan/Pixelscan），留待下一棒。
- **交接说明**：`setup.js` 的 Chrome build id 已改为引用 `kernel-version.js` 的 `DEFAULT_CHROME_BUILD_ID`，后续升级内核只改这一处并重跑 `node setup.js`。

### 2026-12-01 | Antigravity → 待接手
- **完成内容**：修正 `AGENTS.md` 两处节号引用；配置本仓库 `--local` Git 身份并完成初始提交；将 `origin` 切换至 `https://github.com/Jackyderrick/GeekezBrowser.git`（原上游保留为 `upstream`）并推送 `main`；写入首条 `claude-mem` 记忆 `#66`（`project: "geekez-browser"`）。
- **改动文件**：`AGENTS.md`、`HANDOFF.md`
- **验证情况**：未改动业务代码，无需构建；远端切换与推送已验证。
- **交接说明**：仓库已就绪，可直接进入首个业务需求开发。

### 2026-12-01 | WorkBuddy → 待接手
- **完成内容**：打通两个 Agent 的共享长期记忆。WorkBuddy 侧新增 claude-mem MCP 配置；`AGENTS.md` 新增第 4 节「长期记忆（claude-mem）协作规范」，并在「开工前」「交接前」挂入检索/写入动作；原「红线」顺延为第 5 节。
- **关键约定**：`project` 固定为 `geekez-browser`，每次调用必须显式传参（服务端不按 cwd 推导）。
- **改动文件**：`AGENTS.md`、`HANDOFF.md`（另：仓库外的 `~/.workbuddy/mcp.json` 增加了 claude-mem，`baota-mcp` 原样保留）
- **验证情况**：claude-mem stdio 桥接已握手成功（v16.1.3，19 个工具）；`mcp.json` JSON 合法，两个命令路径均存在。未改动业务代码，无需构建。
- **交接说明**：WorkBuddy 需重启后才加载新 MCP；历史库中暂无 `geekez-browser` 条目，记忆从零开始积累。
