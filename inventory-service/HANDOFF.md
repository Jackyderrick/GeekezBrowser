# Inventory Service Handoff

## 目标验收

- [x] 合成库存持久化到原子替换 JSON 文件。
- [x] 内部库存查询、15 分钟锁仓、激活、续费和释放接口已实现。
- [x] 过期清理、失败响应、并发串行化和重复回调幂等已实现。
- [x] 用户与 lineId 归属校验已实现。
- [x] 72 小时可配置演示续费宽限已实现，不承诺保留原 IP。
- [x] 后台静态托管、管理员认证、本地访问边界和同源写校验已实现。
- [x] 未修改主应用前端、云端、真实支付、代理或供应商集成。

## 文件符号

- `src/config.js` 导出 `createConfig`，负责环境配置和暴露边界。
- `src/store.js` 导出 `InventoryStore`，负责持久化、原子事务、状态机和幂等。
- `src/server.js` 导出 `createInventoryService`，负责 HTTP 路由、认证和静态后台。
- `src/errors.js` 导出 `ServiceError` 和 `fail`，统一错误响应。
- 集成后使用根目录 `inventory-admin/index.html` 与 `inventory-admin/styles.css`。同名子目录保留原提交占位文件。
- `test/service.test.js` 是独立 Node 测试。

## 验证命令和结果

- `node --check inventory-service/src/config.js` 通过。
- `node --check inventory-service/src/store.js` 通过。
- `node --check inventory-service/src/server.js` 通过。
- `npm --prefix inventory-service test` 通过，集成后 14 项全部通过。

## 下一步首条指令

订单窗口已完成集成。按根目录 `HANDOFF.md` 复验。独立运行需要显式启用 `INVENTORY_DEMO_ENABLED=true`。仅限回环和非生产环境。

## 约束排雷

- 根目录已有 `package-lock.json` 外部改动，本分支未修改也未回滚。
- 不要在根目录执行 `npm install`。
- 内部请求必须配置 `INVENTORY_INTERNAL_AUTH` 和 `X-Internal-Auth`。
- 生产绑定必须使用受信 HTTPS，并启用 mTLS 或服务绑定。
- 后台默认关闭，生产不应把演示令牌放入前端或仓库。
- `INVENTORY_DEMO_GRACE_HOURS` 只是演示续费宽限，不是原 IP 保留承诺。
- 数据文件可能含有本地库存状态，部署时应放在受控目录，不要提交。
