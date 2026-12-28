# Inventory Service

此目录提供本地合成库存服务。实现使用 Node.js 内置 HTTP、文件系统和密码学模块，不修改主应用依赖。

## 启动

```sh
INVENTORY_INTERNAL_AUTH=replace-with-runtime-secret \
INVENTORY_ADMIN_ENABLED=true \
INVENTORY_ADMIN_TOKEN=replace-with-admin-token \
npm --prefix inventory-service start
```

服务默认绑定 `127.0.0.1`，默认监听动态端口。生产部署必须通过受信 HTTPS 入口，并让内部请求经服务绑定或 mTLS 到达服务。服务会拒绝非回环绑定，除非显式设置 `INVENTORY_SERVICE_BINDING=true` 或 `INVENTORY_REQUIRE_MTLS=true`。内部请求仍必须发送 `X-Internal-Auth`。

配置缺失时内部接口返回 `503 CONFIGURATION_MISSING`。后台默认关闭。回环演示打开后台时，`GET /admin/` 建立短时 HttpOnly 会话，后台写请求还会检查同源来源。非回环后台需要管理员令牌、显式放行和 HTTPS 设置。

## 持久化

`INVENTORY_DATA_FILE` 指定库存 JSON 文件，默认位于此目录的 `data/inventory.json`。每次状态变化使用同目录临时文件写入后原子替换。进程内事务串行执行，定时清理和每个请求都会先处理过期记录。

后台新增记录只接受配置允许的 SKU，默认是 `us_res_static`。数量必须是 1 到 100000 的整数。库存单位状态有 `available`、`reserved`、`active`、`expired` 和 `released`。`expired` 与 `released` 单位可重新锁仓，库存可用数包含这两个可复用状态。

## 内部接口

所有内部接口都要求 `X-Internal-Auth`。启用 mTLS 校验时还要发送配置的已验证通道标记。

- `GET /internal/stock?sku=us_res_static` 返回 `{available}`。
- `POST /internal/reserve` 接收 `sku`、`orderId`、`lineId` 和 `userId`，创建 15 分钟锁仓并返回 `reservationId`、`expiresAt`。
- `POST /internal/activate` 接收 `reservationId`、`userId`、`lineId` 和正整数 `days`，返回 `allocationId`、`expiresAt`。
- `POST /internal/renew` 接收 `allocationId`、`userId`、`lineId` 和正整数 `days`，返回 `allocationId`、`expiresAt`。
- `POST /internal/release` 接收 `reservationId` 和 `lineId`，返回 `{ok:true}`。

日期使用 UTC ISO 字符串。`lineId` 是锁仓幂等键，`orderId` 会在重复请求时校验一致。重复激活返回原分配结果。相同续费参数的重复回调返回原续费结果。用户或行归属不一致返回 `403 OWNERSHIP_MISMATCH`。所有错误都返回 `{error,message}`。

激活到期后，服务在 `INVENTORY_DEMO_GRACE_HOURS` 指定的演示宽限期内允许续费，默认 72 小时。续费可能重新分配其他可用库存单位，服务不承诺保留原 IP。

## 后台接口

- `GET /admin/api/inventory` 返回库存单位及 `available`、`reserved`、`active`、`expired`、`released` 计数。
- `POST /admin/api/inventory` 接收 `sku` 和正整数 `quantity`，只用于本地授权演示新增合成记录。

页面由服务端在 `/admin/` 提供 `index.html` 和相对路径 `styles.css`。页面不含内部认证令牌。

## 测试

```sh
npm test
```

测试使用 localhost 动态端口、临时数据文件和注入时钟。测试不会访问真实支付、代理、供应商或外部账号。
