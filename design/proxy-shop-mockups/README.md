# 代理商城高保真设计稿

该目录包含独立的纯 HTML、CSS 和 SVG 设计稿。页面只使用合成数据，不请求支付、库存或供应商服务。

## 效果图清单

| PNG | 页面 | 尺寸 |
| --- | --- | --- |
| `png/01-shop.png` | 桌面端代理商城首页，90 天套餐、购买 2 条、合计 ¥300 | 1440×900 |
| `png/02-confirm-order.png` | 下单确认弹层 | 1440×900 |
| `png/03-orders.png` | 历史订单，待付款、已完成和已过期 | 1440×900 |
| `png/04-checkout.png` | 受限本机测试收银台流程 | 1440×900 |
| `png/05-purchases.png` | 已购项、资产到期时间和单条续费 | 1440×900 |
| `png/06-renew.png` | 单条续费选购状态 | 1440×900 |
| `png/07-confirm-renew.png` | 单条续费确认弹层 | 1440×900 |
| `png/08-link.png` | 模拟环境与已购项关联 | 1440×900 |
| `png/09-confirm-link.png` | 更改关联确认弹层 | 1440×900 |
| `png/10-inventory.png` | 中文库存管理后台总览与明细 | 1440×900 |
| `png/11-add-stock.png` | 新增库存数量表单 | 1440×900 |
| `png/12-confirm-stock.png` | 新增库存二次确认 | 1440×900 |
| `png/13-showcase.png` | 对外展示主视觉，独享家宽、买完即用、不落盘托管 | 1920×1080 |

每张图都带有「设计效果图 / 示意」标识。页面中的订单号、资产编号、库存编号、时间、数量和价格均为合成数据。

## 复现命令

在仓库根目录执行以下命令。命令只使用仓库已有的 Chrome 和 Puppeteer，不安装依赖。

```sh
node design/proxy-shop-mockups/capture.mjs
node design/proxy-shop-mockups/capture.mjs --check
```

`capture.mjs` 会重新导出 `png/` 下的 13 张图片，并检查页面尺寸、示意标识、必需文案、无溢出和无目录外网络请求。`--check` 会将当前渲染结果与已生成 PNG 逐字节核对。
