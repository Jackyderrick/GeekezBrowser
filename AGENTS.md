# AGENTS.md — GeekEZ Browser 双 Agent 协作规范

本项目由 **Antigravity** 与 **WorkBuddy** 采用 **串行接力** 模式共同开发。任何一方开始任务前必须先阅读本文件与 [HANDOFF.md](./HANDOFF.md)。

## 1. 项目概况

- **项目**：`geekez-browser`（Electron 45 + electron-vite 5 + Vue 3 + Pinia 3 + Puppeteer）
- **核心目录**：
  - `src/main/`：Electron 主进程、指纹/噪声注入、代理端口、WebDAV/Profile 同步、Passkeys、本地 API 安全等
  - `src/main/guard/`：内置扩展（密码管理/弹窗等）
  - `src/preload/index.js`：Preload 桥接层
  - `src/renderer/`：Vue 3 前端界面、Pinia Store、多语言（`locales/`）
  - `electron.vite.config.js`：多入口构建配置（**注意：`main.build.rollupOptions.input` 显式列出了各主进程模块，新增独立主进程入口文件时须同步检查**）
  - `setup.js`：`npm install` 的 `postinstall` 钩子

## 2. 常用命令

```bash
npm run dev        # 本地开发调试
npm run build      # 编译 main / preload / renderer（每次代码改动后最低验证标准）
npm run build:win  # 打包 Windows 安装包与便携版（产物在 dist/）
```

> 注意：`npm install` 会自动执行 `postinstall`（`node setup.js`），非必要不要随意重装依赖。

## 3. 串行接力协作协议

### 开工前（必须执行）
1. 阅读 `HANDOFF.md`，了解当前状态、下一步任务和已知坑。
2. 执行 `git status -sb` 与 `git log -n 5 --oneline`。
3. **脏工作区保护**：如果发现工作区存在未提交改动且 `HANDOFF.md` 未说明来源，先停下来向用户确认，**禁止直接覆盖、reset 或顺手回滚对方改动**。
4. 用 claude-mem 检索本项目历史记忆：`search({ query: "<当前任务关键词>", project: "geekez-browser" })`，再按需 `timeline` / `get_observations` 展开（写法见第 4 节）。**只读不写**，不得用检索结果覆盖 `HANDOFF.md` 的当前状态。

### 开发中
1. **最小改动原则**：只修改与当前任务直接相关的文件，不做未经要求的顺手重构或依赖升级。
2. **禁止并行踩踏**：同一时间仅由一个 Agent 修改仓库文件；如需另一个 Agent 接手，先完成本轮收尾并写交接。
3. **验证后再交接**：涉及代码改动时，至少执行 `npm run build` 确认构建通过；若有未能验证的部分（如真机/GUI 交互），在 `HANDOFF.md` 如实注明。

### 交接前（必须执行）
1. 更新 `HANDOFF.md` 的「当前状态」「下一步待办」「最近交接记录」（最多保留最近 5 条，保持精简）。
2. 向用户汇报改动摘要与验证结果，并建议做一次小步 `git commit`，确保下一棒拿到干净的工作区。
3. 若本轮产生了**长期有效的架构决策、反复踩过的坑或版本发布记录**，用 claude-mem `save_memory` 落一条（`project: "geekez-browser"`，见第 4 节）。纯代码进度、临时 TODO 不写入记忆。

## 4. 长期记忆（claude-mem）协作规范

两个 Agent **共用同一套 claude-mem 记忆**：本机是「单一后台 worker + 本地库 `~/.claude-mem/claude-mem.db`」架构，MCP 服务只是一层轻量 stdio 桥接（`v16.1.3`），因此 Antigravity 与 WorkBuddy 可同时连接，不会抢端口或锁库。

### 4.1 固定 project 名（最重要）

**统一使用 `project: "geekez-browser"`，不得使用 `geekez`、`GeekEZ`、`指纹浏览器` 等变体。**

每次调用都必须**显式传 `project`**。服务端不按工作目录自动推导，缺参会直接报错：

```text
session_start_context: "project" or "projects" is required
```

之所以必须写死：WorkBuddy 的工作目录是 `Documents\指纹浏览器`，Antigravity 是 `F:\Projects\geekez`。若依赖目录推导或各自起名，记忆会分裂成两个互不可见的项目，检索必然漏读。

### 4.2 读：开工前检索（Smart 三步）

```text
search({ query: "<任务关键词>", project: "geekez-browser" })   // 先拿索引
timeline({ anchor: "<命中的条目>" })                            // 再看前后上下文
get_observations({ ids: [仅选中的 id] })                        // 最后只展开需要的
```

- 默认用 Smart 检索，不要用 auto / guided 模式。
- `dumb_search` 只作快速兜底，浅但不推理，不能替代 Smart。
- 只读操作。**不得用记忆内容覆盖 `HANDOFF.md` 的「当前状态」**。

### 4.3 写：只在有长期价值时落一条

```text
save_memory({
  text: "<一句到一段，说明是什么决策/坑/结论，以及为什么>",
  title: "<短标题>",
  project: "geekez-browser"
})
```

**该写**：长期架构决策（如注入层选 MV3 扩展而非 CDP）、反复踩过的坑、版本与内核升级记录、与用户确认过的产品边界。

**不该写**：实时任务进度、临时 TODO、单次调试日志、可被 `git log` 直接还原的提交内容。

补充：跨会话的待办清单用 `work_state_write` / `work_state_read(list, includeClosed=true)` 维护，`HANDOFF.md` 仍是对外交接的唯一权威来源。

### 4.4 边界与冲突处理

- **记忆是异步的、可能滞后**。发生冲突时，优先级为：**`git log` / 工作树实况 > `HANDOFF.md` > claude-mem 记忆**。
- claude-mem 只负责「跨会话的纵向记忆」，不承担交接职责；每次交接仍必须更新 `HANDOFF.md`。
- 严禁把 Token、密码、API Key、代理节点链接写入记忆（见第 5 节红线）。

## 5. 红线与注意事项

- **严禁写入凭据**：禁止在 `AGENTS.md`、`HANDOFF.md`、`WORKORDER.md` 或代码文件中记录任何 Token、密码、API Key、代理节点链接或个人隐私。
- **Git Remote 规范**：`origin` 指向自有仓库 `https://github.com/Jackyderrick/GeekezBrowser.git`，`upstream` 指向原始上游 `https://github.com/EchoHS/GeekezBrowser.git`；严禁向 `upstream` 推送，推送到 `origin` 前需确认工作区与提交内容无敏感信息。
- **禁止代码注释**：所有代码文件（JS/TS/Vue/SQL/TOML）禁止添加注释。
- **强制自解释命名**：变量、函数、模块、文件名必须明确表明用途。
- **ASD-STE100 沟通标准**：所有工单指令与 AI 回复必须使用短句、主动语态、每句单一动作或事实、术语一致、去掉寒暄与模糊词。
- **禁止根目录 `npm install`**：后端依赖仅在 `cloud/` 目录内安装；新增 `src/main/*.js` 独立模块必须登记到 `electron.vite.config.js` 的 `rollupOptions.input`；所有 `.json`/`.toml`/`.sql` 文件必须为无 BOM UTF-8。

## 6. 总工派单通信协议（`WORKORDER.md`）

- 根目录 `WORKORDER.md`（已加入 `.gitignore` 与 `build.files` 排除）为 Antigravity（总工程师）与 WorkBuddy（执行开发）的唯一实时工单通信板。
- 顶部状态头固定为 `STATE: ASSIGNED | REVIEW | REWORK | DONE` 与 `OWNER: WORKBUDDY | ANTIGRAVITY`。
- 非当前 `OWNER` 禁止修改仓库任何文件。
- WorkBuddy 完工后只填写 `## 交工汇报`，将状态改为 `STATE: REVIEW`、`OWNER: ANTIGRAVITY`，不执行 `git commit` 或 `git push`。
- 总工程师验收通过后负责更新 `HANDOFF.md`、执行 `git commit`，并覆写 `WORKORDER.md` 签发下一张工单。
