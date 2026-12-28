# 桌面商城第一版

分支为 `jixu/shop-desktop-v1`。基线为 `main` 的 `d8739e8`。本目录只交接桌面部分。订单窗口负责统一集成和公共交接。

## 下一步首条指令

四方已在 `jixu/shop-v1` 完成本机联调。先执行 `npm run build && node --test scripts/proxy-shop/integrated.test.mjs`。保留同源和订单 ID 校验。只使用隔离的本地测试账号。然后执行以下命令。

```sh
npm run build
node --test scripts/proxy-shop/desktop.test.mjs scripts/proxy-shop/renderer.test.mjs
```

## 演示与验收

在仓库根目录使用现有依赖。构建成功后执行以下命令。加 `--en` 可打开英文界面。

```sh
node scripts/proxy-shop/preview.mjs
```

脚本使用 Puppeteer 和独立的临时浏览器数据。它会加载编译后的 Vue 工作台。它会通过编译后的 preload 白名单调用商城处理程序。它用本地桩替代 Electron 传输和其他桌面功能。脚本只放行本次构建的渲染资源。关闭浏览器会清空演示。若本地没有项目内置 Chrome，请用进程级 `PUPPETEER_EXECUTABLE_PATH` 指向已有测试浏览器。

1. 打开侧栏「资源 → 代理商城」。检查本地演示标识和模拟范围。初始合成库存为 24 条。
2. 选 30、90 或 365 天。单价分别为 60、150、500 元。每笔新购限 1 至 20 条，且不得超过库存。选 90 天和 2 条后应显示 300 元。取消核对不会下单。
3. 确认下单后进入历史订单。待付款订单预留库存 15 分钟。进入收银台后须单独确认模拟付款。先显示待补单。约 3 秒后刷新可见已完成。自动刷新间隔为待补单 4 秒、待付款 8 秒。连续刷新 2 分钟后暂停。窗口恢复焦点也会刷新。
4. 打开已购项。单条续费锁定数量 1。只延长所选资产的到期时间。无剩余库存时仍可续费。到期后禁止使用和新增关联。到期不足 72 小时可续费。
5. 模拟关联仅记录合成环境与不透明资产 ID。更改或清除原关联时须二次确认。运行中的模拟环境 03 禁止修改。此功能不读写任何真实环境。它不配置代理，不修改网络或浏览器指纹。

## 文件与对接

整合版以根目录交接为准。非打包版仅在显式配置受信云端且与当前账号同源时允许真实绑定。合成库存不可绑定。下方本机范围说明仅适用于第一版演示。

- `src/main/proxy-shop.js` 的 `registerProxyShop` 读取当前账号并校验请求。它调用 `GET /api/proxy-shop/state` 、`POST /api/proxy-shop/orders` 和受信服务的 `GET /api/proxy-shop/items/:id`。成功数据位于顶层。错误采用非 2xx 的 `error` 和 `message`。前端只接收脱敏错误码。金额使用人民币分。时间使用 UTC ISO 格式。
- `src/main/index.js` 限制主窗口、主框架和渲染页面地址。`electron.vite.config.js` 登记独立入口。`src/preload/index.js` 允许 `proxy-shop-bind`、`proxy-shop-state`、`proxy-shop-create-order`、`proxy-shop-checkout` 和 `proxy-shop-demo-link`。
- `src/renderer/src/components/ProxyShopModal.vue` 和 `src/renderer/src/composables/useProxyShop.js` 管理核对、提交、轮询和账号切换清理。相同请求在当前窗口重试时沿用请求 ID。订单只提交约定字段。主进程复核金额。刷新失败时禁止继续提交。
- `App.vue`、`Sidebar.vue`、`Toolbar.vue` 和 `useUIStore.js` 接入导航与弹窗。中英文文案追加于 `src/renderer/i18n.js` 和 `src/renderer/locales/zh-CN.js` 末尾。保留原键顺序。
- 默认禁用。打包版禁用。开发版仅可选择一个进程级开关。设置 `GEEKEZ_PROXY_SHOP_DEMO=1` 启用独立内存演示。另一路以 `GEEKEZ_PROXY_SHOP_ORIGIN` 指定 `http://127.0.0.1:<端口>`，不得加尾斜杠。该地址须与现有认证服务完全同源。桌面商城不改登录配置。请让集成测试在独立用户目录中先调用已有的 `cloud-auth-set-api-url`，再登录本机测试账号。旧认证模块会在下次启动时迁移默认 8787 地址。不要使用真实账户或现有用户目录。
- 接口模式对订单重新取数。只有待付款订单、确认金额一致且地址严格匹配本机测试源才可打开收银台。集成后只允许 `/pay/proxy/{id}`。服务须返回完整绝对地址。不允许附加参数或片段。渲染端只传订单 ID 和确认金额。收银台打开后仍以服务状态为准。接口模式没有模拟付款或环境关联操作。
- 仅支持 `us_res_static`。订单和资产 ID 限 1 至 128 位英数字、连字符或下划线。资产 `active` 或 `fulfilled` 且未到期时可续费。`uses` 支持非负整数或数组长度。未知资产状态禁止操作。未确认的接口差异由集成窗口核对。

## 验证记录

- `npm run build` 通过。主进程、preload 和渲染层均生成产物。
- `node --test scripts/proxy-shop/desktop.test.mjs scripts/proxy-shop/renderer.test.mjs` 通过 15 项。主进程 10 项覆盖本机 HTTP、既有登录模块、会话切换、库存预留、超时、订单重试、续费、关联保护、配置和收银限制。Chrome 150 交互 5 项覆盖中英文、最小窗口、加载、空态、错误恢复、付款及补单刷新、历史、续费、关联和过期。测试没有发起真实支付。
- `node scripts/verify-p0c-onboard-quota.mjs` 通过 118 项。`node scripts/verify-p1d-forms.mjs` 通过 107 项。`node scripts/verify-p1e-list-ops.mjs` 首轮因字典顺序失败，移至字典末尾后通过 165 项。
- 已用 Xvfb 打开可见 Chrome 窗口。环境没有 Electron 可执行文件。未实测原生窗口、系统外部浏览器、Windows 打包或其他分支的本机服务。实际服务联调由订单窗口完成。
- 本轮未安装依赖、未改云端、未合并、未推送、未部署。工作区准备期间出现的 `package-lock.json` 变更不属于本提交。保留该变更。禁止随手回滚。
