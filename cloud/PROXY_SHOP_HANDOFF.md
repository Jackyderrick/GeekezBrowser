# 订单窗口云服务交接

## 目标验收

- D1 迁移编号核对为 `0006_proxy_shop.sql`。
- `proxy_products` 提供 `us_res_static` 的 30、90、365 天商品，价格为 6000、15000、50000 分。
- `proxy_orders`、`proxy_order_lines`、`proxy_allocations` 保存父单、子行和用户分配。
- `requestId` 在用户范围内唯一。重复请求返回原订单。相同 requestId 的不同请求体返回 409。
- 数量限制为 1 至 20。续费必须带单个有效的 allocationId。
- `/api/proxy-shop/state` 和 `/api/proxy-shop/orders` 返回顶层成功字段。时间为 UTC ISO 字符串。
- `/pay/proxy/:id` 使用现有收银字段。`/api/payment/notify` 先验签，再按 PX 订单分支处理。金额严格按人民币分比对。
- 支付回调只会把订单置为 `paid_pending_fulfillment`，再调用库存服务。重复回调不会重复履约。
- 履约失败会释放未完成预留，订单保留 `paid_pending_fulfillment`，最多自动重试 3 次。人工入口为 `POST /api/admin/proxy-orders/:id/retry`，必须管理员认证且显式启用 `PROXY_MANUAL_RETRY_ENABLED=true`。

## 文件符号

- `cloud/migrations/0006_proxy_shop.sql`
- `cloud/src/proxy-shop-routes.js`
- `cloud/src/inventory-adapter.js`
- `cloud/src/payment-routes.js` 的 PX 回调分支和代理支付返回页
- `cloud/src/index.js` 的路由挂载
- `cloud/test/proxy-shop-flow.mjs`

## 验证命令及结果

```text
node --check cloud/src/proxy-shop-routes.js
node --check cloud/src/inventory-adapter.js
cd cloud && npm run test:payment
cd cloud && npm run test:payment-lifecycle
cd cloud && INVENTORY_SERVICE_DIR=/path/to/inventory-service npm run test:proxy-shop
```

本地验证使用库存服务提交 `10da7f2` 的 `src/server.js`，动态 localhost 端口和临时库存数据文件。支付回调使用测试密钥生成签名。未发起真实扣款，未部署云端。现有支付测试 93 项通过，生命周期测试 233 项通过，代理商城端到端测试通过。

## 下一步首条指令

在集成窗口先 cherry-pick 库存服务提交，再运行 `cd cloud && INVENTORY_SERVICE_DIR=../inventory-service npm run test:proxy-shop`。随后检查 `inventory-service/src/server.js` 的 `adminDirectory` 仍指向根目录 `inventory-admin`，再执行根目录 `npm run build`。

## 约束排雷

- `INVENTORY_BASE_URL` 缺失时商城库存显示不可用。生产库存地址必须为受信 HTTPS，内部请求必须有 `X-Internal-Auth`，并按部署环境使用服务绑定或 mTLS。
- 不要在生产开启模拟支付。离线测试只能使用本地测试账户和签名回调。
- 不要回滚或提交工作区自带的根 `package-lock.json` 改动。
- 根 `HANDOFF.md` 由订单窗口集成时统一更新。
