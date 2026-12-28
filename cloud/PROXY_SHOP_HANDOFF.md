# 代理商城订单与离线联调

## 当前状态

订单模块提交为 `629a5bb`。集成分支为 `jixu/shop-v1`。独立订单测试直接加载当前分支的 `inventory-service/src/server.js`。联调只使用合成库存、临时账户和本机收银模拟。

## 验收路径

在仓库根目录使用已有的 Node.js 24、云端依赖、桌面依赖和 Chrome。

```sh
npm --prefix cloud run test:proxy-shop
npm run build
node --test scripts/proxy-shop/integrated.test.mjs
```

第一条命令只运行云端与合成库存测试。最后一条命令自动完成以下操作。

1. `cloud/test/proxy-shop-fixture.mjs` 在内存 SQLite 中应用本地全部迁移。测试在两个动态回环端口启动库存服务和受限的本地 Worker 入口。
2. `scripts/proxy-shop/integrated.test.mjs` 用桌面认证模块注册临时用户。Chrome 加载已构建的 Vue 和 preload。测试替代 Electron 传输和打开外部浏览器的动作。
3. 根目录的中文库存后台通过同源会话补充 2 条合成库存。桌面批购 2 条 90 天商品。后台重载后显示 2 条预留。
4. 测试拦截收银表单并核对签名。它只向本地 Worker 提交签名回调。重复通知后仍只有 2 条分配。单条续费 30 天后，后台显示 2 条激活、0 条可用。
5. 测试关闭浏览器和两个服务。测试删除临时账号目录和库存文件。无需填写真实配置。不要把测试工具部署到 Worker。

## 接口与数据

- `cloud/migrations/0006_proxy_shop.sql` 新增商品、父单、子行和分配表。`0007_normalize_proxy_shop.sql` 将两种同名旧库统一到四表。旧三表缺失的有效期由受信库存核实。未变更远端数据库。
- `cloud/src/proxy-shop-routes.js` 提供 `GET /api/proxy-shop/state`、`POST /api/proxy-shop/orders`、`GET /pay/proxy/:id` 和管理员重试。商城沿用用户认证。成功字段位于顶层。错误为非 2xx 的 `{error,message}`。状态最多返回最近 50 笔订单和 100 条分配。
- 占位商品 `us_res_static` 为 30、90、365 天。演示价格分别为 6000、15000、50000 分。服务端只信任启用的商品。新购数量为 1 至 20。续费数量为 1 且分配必须归属当前用户、处于有效期或到期不足 72 小时。云端 `uses` 记录续费次数。桌面独立内存演示用该字段显示模拟环境关联数。
- `(user_id, request_id)` 唯一。请求内容发生变化时返回 409。每一笔续费使用自己的订单行号。相同订单行重放不重复延期。部分预留失败时释放已知预留。释放失败会记入审计，锁仓到期后自动回收。
- `cloud/src/inventory-adapter.js` 只经 `INVENTORY_SERVICE` 或 `INVENTORY_MTLS` 的 `fetch` 调用配置的 `INVENTORY_BASE_URL`。必须为受信 HTTPS 源。服务同时验证 `X-Internal-Auth`。测试绑定只在测试进程内转到本机动态端口。状态接口通过 `POST /internal/allocations` 按用户批量核实分配。仅主进程使用的 `GET /api/proxy-shop/items/:id` 要求所有权和有效期。合成库存需显式演示开关和测试收银台，禁止绑定。
- `cloud/src/payment-routes.js` 先检查支付配置、商户和签名。`PX` 分支再核对成功状态、交易号和整数分。签名错误、金额不符、交易号复用均不能履约。收银返回页只展示状态。原套餐订单不进入商城履约。
- `cloud/src/proxy-fulfillment.js` 先持久化 `paid_pending_fulfillment`。过期到账记录 `proxy_late_payment` 并延后处理。未完成子行才可重试。激活响应丢失时沿用原预留重放。分配变更和子行完成使用同一批事务。
- 自动履约共最多 3 次，含首次。两次重试分别等待 60 秒和 120 秒。处理租约为 300 秒。到期的重复通知或 `workerApp.scheduled` 均可触发。每次定时调用最多处理 3 笔。本轮只在离线测试中触发，未配置线上定时任务。
- `audit_logs` 记录预留失败、释放失败、逾期支付、部分失败、次数用尽和管理员操作。自动次数用尽后保持待履约。只有管理员且 `PROXY_MANUAL_RETRY_ENABLED=true` 才能调用 `POST /api/admin/proxy-orders/:id/retry`。未接外部告警。

## 下一步

先按根目录 `HANDOFF.md` 的验收命令复测。保留本地演示边界。真实供应商、生产 D1、支付网关、生产绑定和 Windows 包均未联调。不要向仓库写入凭据。不要提交根目录现有锁文件改动。
