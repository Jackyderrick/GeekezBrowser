# 外贸指纹浏览器 · 美国库存管理

本模块管理美国国家级静态住宅产品 `us_res_static` 的合成库存。页面使用原生 HTML、CSS 和 JavaScript。运行页面无需安装依赖或执行构建。

## 离线预览

1. 用桌面浏览器直接打开本目录的 `index.html`。
2. 单击「开启合成数据预览」。页面按需加载同目录的 `preview.js`。
3. 单击统计项筛选状态。也可以组合搜索库存编号、SKU 和到期条件。
4. 单击「补充模拟库存」。输入数量后单击「下一步」。核对数量后单击「确认预览」。
5. 单击「刷新」可重读当前预览。重载页面会丢弃全部预览更改。

预览初始包含 48 条合成记录。预览不访问管理接口。HTTP 页面不会加载预览数据。接口失败时页面保留错误提示。

[桌面预览](./screenshots/desktop.png) · [手机宽度预览](./screenshots/mobile.png) · [确认步骤](./screenshots/confirmation.png)

## 本地服务接入

库存服务应默认关闭后台。仅在授权的本地演示中显式启用。服务端负责回环绑定、管理访问控制、写入来源校验及合成数据隔离。前端只使用浏览器管理的同源会话。请勿向前端配置内部凭据。

| 服务路径 | 本目录文件 | 类型 |
| --- | --- | --- |
| `/admin/`、`/admin/index.html` | `index.html` | `text/html; charset=utf-8` |
| `/admin/styles.css` | `styles.css` | `text/css; charset=utf-8` |

库存服务提交 `10da7f2` 目前从 `inventory-service/inventory-admin/` 读取占位页面。集成时将该服务的 `adminDirectory` 指向仓库根下的 `inventory-admin/`。保留原有静态路径白名单。无需提供预览脚本、测试、文档或截图。请勿用普通静态文件服务器代替授权服务。

从本机浏览器顶层窗口打开服务的 `/admin/`。支持 `127.0.0.1`、`localhost` 和 `[::1]`。页面不提供远程服务地址设置。请求使用同源模式、禁用缓存并拒绝重定向。服务需要允许同源请求并返回 JSON。

| 同源接口 | 前端处理 |
| --- | --- |
| `GET /admin/api/inventory` | 校验 `items` 和 `counts`。每条记录包含唯一字符串 `id`、`sku`、`status`、`expiresAt`。五项计数必须匹配完整记录集。页面只统计并显示 `us_res_static`。 |
| `POST /admin/api/inventory` | 仅在二次确认后发送 `{"sku":"us_res_static","quantity":2}` 形式的 JSON。数量为 1 至 100,000 的整数。 |
| 非 2xx | 识别 HTTP 状态和已知错误码。页面使用中文提示。服务返回的原始错误文本不直接显示。 |

- 对应状态为可用 `available`、已预留 `reserved`、使用中 `active`、已过期 `expired`、已释放 `released`。
- `expiresAt` 使用带秒的 UTC ISO 时间或 `null`。页面按 UTC 显示。空值显示短横线。到期筛选按时间戳计算。生命周期状态以服务数据为准。
- 搜索、筛选和每页 10 条的分页都在浏览器内执行。桌面端单击「到期时间」依次切换升序、降序、原始顺序。无到期时间的记录排在排序结果末尾。
- 页面每 30 秒更新剩余时间。单击「刷新」重新读取服务数据。刷新不会清除筛选条件。
- 页面提交时锁定写入。仅在 2xx 且 `created` 严格等于提交数量时报告服务确认。随后重新读取明细。页面不按提交量自行增加库存。
- 请求超时为 15 秒。超时、拒绝、回包异常或刷新失败后，页面禁用补充入口。请刷新核对库存。页面不会自动重发写请求。接口未提供幂等键。页面无法跨标签页或重载去重。
- 读取失败时，已有记录标为旧数据。遇到 401、403 或 404 时，页面清空当前库存视图。会话过期后请重新打开授权页面。

## 独立验证

从仓库根目录执行。验证使用 Node.js 24、仓库现有的 Puppeteer 和本机 Chrome。测试默认拦截管理接口。用例覆盖隔离预览、响应校验、筛选、分页、布局、数量边界、确认、重复提交、写入失败、超时与刷新恢复。超时用例会实际等待 15 秒。

```sh
node --test inventory-admin/test/admin.test.mjs
```

测试会查找仓库已有的 Chrome。可通过 `PUPPETEER_EXECUTABLE_PATH` 指定本机可执行文件。截图需要本机中文字体。仅在需要重新生成三张预览图时为测试进程设置 `INVENTORY_TEST_SCREENSHOTS=1`。运行页面无需测试工具。

服务静态白名单只包含两个文件，因此主脚本内嵌在 HTML 中。编辑脚本后，在仓库根目录执行下列命令更新内容安全策略摘要。再运行独立测试。

```sh
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const file = 'inventory-admin/index.html'
const html = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const script = html.split('<script>')[1].split('</script>')[0]
const digest = createHash('sha256').update(script).digest('base64')
writeFileSync(file, html.replace(/sha256-[^']+/, 'sha256-' + digest))
JS
```
