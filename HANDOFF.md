# HANDOFF.md — 双 Agent 交接日志

> 规则：每次阶段性完工或切换 Agent 前更新本文件；仅保留最近 5 条交接记录；**严禁写入任何敏感凭据**。

## 当前状态

- **最后更新**：2026-12-01（by WorkBuddy）
- **当前分支 / 基线**：`main`（已绑定 `origin` 至 `Jackyderrick/GeekezBrowser.git`，保留 `upstream` 指向 `EchoHS/GeekezBrowser.git`）
- **依赖状态**：已执行 `npm install` 完成初始化（`node_modules` 约 254 MB；`postinstall` 已下载 Chrome for Testing `150.0.7871.115` 到 `resources/puppeteer/`、Xray-core 到 `resources/bin/win32-x64/`；另补装了 Electron 45.2.1 运行时）
- **构建状态**：`npm run build` 通过；`npm run dev` 可正常起窗口
- **当前锁定方**：无（可随时由 WorkBuddy 或 Antigravity 接手）

## 下一步待办（Next Up）

- [ ] 建第一个环境跑 BrowserScan / Pixelscan，记录基线检测结果，作为后续指纹改动的对照
- [ ] 补字体列表伪装模块（当前未伪造 `document.fonts` / 字体宽度探测）
- [ ] WebGL `readPixels` 噪声（现只伪 `getParameter`，readPixels 仍是真实 GPU 输出）
- [ ] 硬化 `Function.prototype.toString`（现用 Proxy 包装，可被检测）
- [ ] Cloudflare Workers + D1 用户/授权/团队/审计层（本地 `sql.js` schema 可平移）

## 活跃约束与已知坑

- `electron.vite.config.js` 显式维护了 `src/main/*.js` 的 `rollupOptions.input` 入口列表。新增主进程模块若被 `src/main/index.js` 以 `require('./xxx')` 引用，**必须同步登记**，否则构建产物里会残留裸 `require` 并在启动时报 `MODULE_NOT_FOUND`（本次 `kernel-version` 已踩中并修复）。
- `package.json` 配置了 `"postinstall": "node setup.js"`，执行 `npm install` 会触发资源初始化脚本（下载 Chrome 与 Xray）。
- 本机在 Agent 沙箱内启动 Electron 需去掉被注入的环境变量，否则 Electron 退化为纯 Node：`env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS npm run dev`。
- renderer dev server 已固定绑定 `127.0.0.1`：本机 `localhost` 优先解析到 IPv6，Electron 走 IPv4 会 `ERR_CONNECTION_REFUSED`。
- 安装依赖时用了 npmmirror 源，`npm install` 会改写 `package-lock.json` 里的 `peer` 标记（无 URL 变更），已回退避免噪声提交。
- 内置内核只有 Chrome 一个，`edge` 类型 UA 实际仍是 Chrome 内核伪装，存在被识别的风险，暂未处理。

## 最近交接记录（最多保留 5 条）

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

### 2026-12-01 | Antigravity → 待接手
- **完成内容**：初始化双 Agent 串行接力协作机制，新增 `AGENTS.md` 与 `HANDOFF.md`。
- **改动文件**：`AGENTS.md`、`HANDOFF.md`
- **验证情况**：未改动业务代码，无需构建。
- **交接说明**：WorkBuddy 或 Antigravity 接手时请先阅读 `AGENTS.md` 与本文件，确认当前分支与工作区干净后再开工。
