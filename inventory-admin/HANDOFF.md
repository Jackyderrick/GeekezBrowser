# 外贸指纹浏览器 · 库存后台前端交接

## 当前状态与验收目标

- 2026-12-28。分支 `jixu/shop-admin-v1`。基线为 `main` 的 `d8739e8`。本模块只修改 `inventory-admin/`。
- 中文后台显示美国国家级合成库存、五种状态、编号、SKU、UTC 到期时间及剩余时间。支持搜索、状态与到期筛选、分页、刷新和空状态。
- 模拟补充需要校验数量和二次确认。提交期间锁定操作。页面只在服务确认数量后报告结果。明细以重新读取的数据为准。超时和失败后必须先刷新核对。
- 直接打开 `index.html` 后可手动开启合成预览。预览只在本页内存中生效。HTTP 页面不会切换到预览。

## 文件与入口

| 文件 | 入口或用途 |
| --- | --- |
| `index.html` | `requestInventory`、`validateSnapshot`、`filterInventory`、`render`、`refresh`、`reviewQuantity`、`submitQuantity` |
| `styles.css` | 统计、表格、窄屏和对话框布局 |
| `preview.js` | `createInventoryPreview` 提供独立合成数据 |
| `test/admin.test.mjs` | Node 测试与 Puppeteer 交互验证 |
| `README.md`、`screenshots/` | 使用说明、接口、脚本摘要更新方法及三张预览截图 |

## 验证结果

- `node --test inventory-admin/test/admin.test.mjs` 通过 10 项。环境为 Node.js 24 和 Chrome 150。测试使用独立页面和合成回包。超时测试实际等待 15 秒。
- `INVENTORY_TEST_SCREENSHOTS=1 node --test inventory-admin/test/admin.test.mjs` 生成桌面、手机宽度和确认步骤截图。中文字体只在临时测试环境中加载。
- `npm run build` 通过主进程、预加载和渲染进程构建。后台页面无需该构建。
- 临时验证在内存中只读加载库存服务 `10da7f2`。验证程序把静态目录映射到本模块。回环实测默认关闭返回 404，未认证读取返回 401。授权访问后只发出一次 POST。新增 2 条合成记录。刷新和重载后均显示 2 条。未修改服务端。
- Chrome 在 320 至 1440 像素的 15 种宽度下检查预览页、确认框和 100,048 条合成记录的布局。未发现页面横向溢出。未验证 Windows 真机或移动端实机。

## 下一步待办与约束

1. 仅由订单集成窗口在整合分支接入。先将库存服务的 `adminDirectory` 指向仓库根下的 `inventory-admin/`。保留原有的 `/admin/`、`/admin/index.html`、`/admin/styles.css` 白名单。
2. 运行 `node --test inventory-admin/test/admin.test.mjs`。再用隔离数据文件和授权回环服务复验读取、补充、重载。不要向前端提供内部密钥。
3. 后台默认关闭。服务端负责管理授权和写入来源校验。前端锁仅覆盖当前页面。接口没有跨页面幂等保证。编辑内嵌脚本后按 README 更新 CSP 摘要。
4. 环境启动任务产生了根目录 `package-lock.json` 变更。本模块未改写、回滚或暂存该文件。当前环境未提供 claude-mem。公共交接由集成窗口维护。

## 最近交接记录

- 2026-12-28。完成首版静态管理页、隔离预览、独立测试和截图。界面统一使用中文产品名「外贸指纹浏览器」。未合并、推送或部署。
