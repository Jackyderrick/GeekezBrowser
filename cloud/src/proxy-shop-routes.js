import { Hono } from 'hono'
import { requireAdministrator, requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { randomHex } from './crypto-helpers.js'
import { buildEpaySignature } from './epay-crypto.js'
import {
  InventoryAdapterError, isInventoryConfigured, readInventoryAllocations, readInventoryStock, releaseInventory, reserveInventory
} from './inventory-adapter.js'
import {
  isPaymentConfigured, renderCheckoutRedirectHtml, renderStatusHtml, resolvePaymentBaseUrl
} from './payment-routes.js'
import { fulfillProxyOrder, readProxyOrder } from './proxy-fulfillment.js'

const SKU = 'us_res_static'
const PROXY_ORDER_TTL_SECONDS = 900
const RENEWAL_GRACE_SECONDS = 72 * 60 * 60
const nowSeconds = () => Math.floor(Date.now() / 1000)
const respondError = (context, error, message, status) => context.json({ error, message }, status)

const shopResponse = async (context, next) => {
  context.header('Cache-Control', 'no-store')
  await next()
  if (context.res.ok) return
  const { error } = await context.res.clone().json().catch(() => ({}))
  if (error?.code) context.res = respondError(context, error.code, error.message, context.res.status)
}

const checkoutOrigin = (context) => {
  const environment = context.env
  if (!isPaymentConfigured(environment) || [environment.PAYMENT_KEY, environment.PAYMENT_PID]
    .some(value => String(value).trim().startsWith('REPLACE_WITH_'))) return null
  try {
    const gateway = new URL(resolvePaymentBaseUrl(environment))
    const base = new URL(environment.PUBLIC_BASE_URL)
    if (environment.INVENTORY_DEMO_ENABLED === 'true' && !gateway.hostname.endsWith('.test')) return null
    const local = base.protocol === 'http:' && base.hostname === '127.0.0.1' &&
      base.origin === new URL(context.req.url).origin && gateway.hostname.endsWith('.test')
    if (gateway.protocol !== 'https:' || gateway.username || gateway.password || gateway.search || gateway.hash ||
        (base.protocol !== 'https:' && !local) || base.username || base.password || base.search || base.hash ||
        base.pathname !== '/') return null
    return base.origin
  } catch {
    return null
  }
}

const publicOrder = (origin, row) => ({
  id: row.id,
  status: row.status,
  quantity: row.quantity,
  days: row.days,
  amountCents: row.amount_cents,
  payUrl: origin ? `${origin}/pay/proxy/${row.id}` : null,
  createdAt: new Date(row.created_at * 1000).toISOString()
})

const isRenewable = item => ['active', 'expired'].includes(item?.status) &&
  Date.parse(item.expiresAt) + RENEWAL_GRACE_SECONDS * 1000 > Date.now()

const publicAllocation = (row, item) => ({
  id: row.id,
  sku: row.sku,
  status: !item || item.status === 'released' ? 'unavailable'
    : Date.parse(item.expiresAt) <= Date.now() ? 'expired' : item.status,
  expiresAt: item?.expiresAt ?? row.expires_at,
  uses: row.uses,
  renewable: isRenewable(item)
})

const readOwnedAllocation = async (context, id, includeLink = false) => {
  const userId = context.get('currentUser').id
  const owned = await context.env.DB.prepare(`SELECT id FROM proxy_allocations
    WHERE id = ? AND user_id = ? AND sku = ? AND status IN ('active', 'expired', 'unverified')`)
    .bind(id, userId, SKU).first()
  if (!owned) return null
  const items = await readInventoryAllocations(context.env, userId, [id], includeLink)
  return items.get(id)
}

const parseOrder = async (context) => {
  const body = await context.req.json().catch(() => null)
  if (!body || Array.isArray(body) || typeof body !== 'object') return null
  const { requestId, sku, days, quantity, allocationId } = body
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId)) return null
  if (sku !== SKU || ![30, 90, 365].includes(days) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) return null
  if (allocationId !== undefined && (typeof allocationId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(allocationId) || quantity !== 1)) return null
  return { requestId, sku, days, quantity, allocationId: allocationId ?? null }
}

const releaseReservedLines = async (environment, order, reservations) => {
  for (const { reservationId, lineId } of reservations) {
    try {
      await releaseInventory(environment, { reservationId, lineId })
    } catch {
      await writeAuditLog(environment.DB, {
        userId: order.user_id, action: 'proxy_inventory_release_failure', detail: { orderId: order.id, lineId }
      })
    }
  }
}

const reserveOrderLines = async (environment, order, lineIds) => {
  const database = environment.DB
  const reservations = []
  let expiresAt = order.expires_at
  try {
    for (const lineId of lineIds) {
      const reservation = await reserveInventory(environment, {
        sku: order.sku, orderId: order.id, lineId, userId: order.user_id
      })
      reservations.push({ lineId, reservationId: reservation.reservationId })
      expiresAt = Math.min(expiresAt, Math.floor(Date.parse(reservation.expiresAt) / 1000))
    }
    const timestamp = nowSeconds()
    if (expiresAt <= timestamp) throw new InventoryAdapterError('RESERVATION_EXPIRED', '库存预留已超时', 409)
    await database.batch([
      ...reservations.map(({ reservationId, lineId }) => database
        .prepare(`UPDATE proxy_order_lines SET reservation_id = ?, line_status = 'reserved', updated_at = ?
          WHERE id = ? AND line_status = 'reserving'`).bind(reservationId, timestamp, lineId)),
      database.prepare('UPDATE proxy_orders SET expires_at = ?, updated_at = ? WHERE id = ?')
        .bind(expiresAt, timestamp, order.id)
    ])
  } catch (error) {
    await releaseReservedLines(environment, order, reservations)
    const failure = error instanceof InventoryAdapterError ? error : new InventoryAdapterError('INVENTORY_UNAVAILABLE', '库存预留失败', 503)
    const timestamp = nowSeconds()
    await database.batch([
      database.prepare(`UPDATE proxy_order_lines SET line_status = 'failed', failure_code = ?, updated_at = ?
        WHERE order_id = ? AND line_status = 'reserving'`).bind(failure.code, timestamp, order.id),
      database.prepare(`UPDATE proxy_orders SET status = 'failed', last_error = ?, updated_at = ?
        WHERE id = ? AND status = 'pending_payment'`).bind(failure.code, timestamp, order.id)
    ])
    await writeAuditLog(database, {
      userId: order.user_id, action: 'proxy_order_reservation_failure', detail: { orderId: order.id, code: failure.code }
    })
    throw failure
  }
}

const expireOrders = (database, userId) => {
  const timestamp = nowSeconds()
  return database.prepare(`UPDATE proxy_orders SET status = 'expired', updated_at = ?
    WHERE user_id = ? AND status = 'pending_payment' AND expires_at <= ?`).bind(timestamp, userId, timestamp).run()
}

export const proxyShopRoutes = new Hono()

proxyShopRoutes.use('/api/proxy-shop/*', shopResponse, requireAuthenticatedUser)
proxyShopRoutes.use('/api/admin/proxy-orders/*', shopResponse, requireAuthenticatedUser, requireAdministrator)

proxyShopRoutes.get('/api/proxy-shop/state', async (context) => {
  const database = context.env.DB
  const userId = context.get('currentUser').id
  const origin = checkoutOrigin(context)
  if (!origin) return respondError(context, 'PAYMENT_NOT_CONFIGURED', '支付通道尚未配置', 503)
  let available
  try {
    available = await readInventoryStock(context.env, SKU)
  } catch {
    return respondError(context, 'INVENTORY_UNAVAILABLE', '库存服务不可用', 503)
  }

  await expireOrders(database, userId)
  const catalog = await database.prepare(`SELECT sku, days, price_cents AS priceCents FROM proxy_products
    WHERE enabled = 1 AND sku = ? AND currency = 'CNY' AND price_cents > 0 ORDER BY days`).bind(SKU).all()
  const orders = await database.prepare(`SELECT id, status, quantity, days, amount_cents, created_at FROM proxy_orders
    WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50`).bind(userId).all()
  const allocations = await database.prepare(`SELECT id, sku, status, expires_at, uses FROM proxy_allocations
    WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100`).bind(userId).all()
  const owned = allocations.results.filter(row => ['active', 'expired', 'unverified'].includes(row.status))
  const current = await readInventoryAllocations(context.env, userId, owned.map(row => row.id))
  return context.json({
    synthetic: context.env.INVENTORY_DEMO_ENABLED === 'true',
    available,
    catalog: catalog.results,
    orders: orders.results.map(order => publicOrder(origin, order)),
    allocations: allocations.results.map(row => publicAllocation(row, current.get(row.id)))
  })
})

proxyShopRoutes.get('/api/proxy-shop/items/:id', async (context) => {
  if (context.env.INVENTORY_DEMO_ENABLED === 'true') return respondError(context, 'PROXY_UNAVAILABLE', '合成库存不可用于环境', 409)
  const item = await readOwnedAllocation(context, context.req.param('id'), true)
  const expiresAt = Date.parse(item?.expiresAt || '')
  const proxyUrl = String(item?.proxyUrl || '').trim()
  if (!item || item.sku !== SKU || item.status !== 'active' || !Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
      !/^(?:socks5?|https?|vless|vmess|trojan|ss|hysteria2|hy2):\/\/[^\s]+$/i.test(proxyUrl)) {
    return respondError(context, 'PROXY_UNAVAILABLE', '家宽线路当前不可用', 409)
  }
  return context.json({ id: item.allocationId, expiresAt, proxyUrl })
})

proxyShopRoutes.post('/api/proxy-shop/orders', async (context) => {
  const origin = checkoutOrigin(context)
  if (!origin) return respondError(context, 'PAYMENT_NOT_CONFIGURED', '支付通道尚未配置', 503)
  if (!isInventoryConfigured(context.env)) return respondError(context, 'INVENTORY_UNAVAILABLE', '库存服务不可用', 503)
  const input = await parseOrder(context)
  if (!input) return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  const database = context.env.DB
  const userId = context.get('currentUser').id
  const { requestId, sku, days, quantity, allocationId } = input
  const fingerprint = JSON.stringify({ sku, days, quantity, allocationId })
  const findExistingOrder = () => database.prepare('SELECT * FROM proxy_orders WHERE user_id = ? AND request_id = ?')
    .bind(userId, requestId).first()
  const previousResponse = (order) => order.request_fingerprint === fingerprint
    ? context.json({ order: publicOrder(origin, order) })
    : respondError(context, 'REQUEST_ID_CONFLICT', 'requestId 已用于其他订单', 409)
  await expireOrders(database, userId)
  const existingOrder = await findExistingOrder()
  if (existingOrder) return previousResponse(existingOrder)
  const product = await database.prepare(`SELECT price_cents FROM proxy_products
    WHERE sku = ? AND days = ? AND enabled = 1 AND currency = 'CNY'`).bind(sku, days).first()
  const amountCents = product?.price_cents * quantity
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return respondError(context, 'PRODUCT_NOT_FOUND', '商品不可用', 404)
  if (allocationId) {
    const allocation = await readOwnedAllocation(context, allocationId)
    if (!allocation) {
      return respondError(context, 'ALLOCATION_NOT_FOUND', '分配记录不存在或已失效', 404)
    }
    if (!isRenewable(allocation)) {
      return respondError(context, 'GRACE_EXPIRED', '线路续费宽限期已结束', 409)
    }
  }

  const orderId = `PX${randomHex(14).toUpperCase()}`
  const timestamp = nowSeconds()
  const lineIds = Array.from({ length: quantity }, (_, index) => `${orderId}-${String(index + 1).padStart(2, '0')}`)
  try {
    await database.batch([
      database.prepare(`INSERT INTO proxy_orders (id, user_id, request_id, request_fingerprint, sku, days, quantity,
          amount_cents, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(orderId, userId, requestId, fingerprint, sku, days, quantity, amountCents, timestamp + PROXY_ORDER_TTL_SECONDS, timestamp, timestamp),
      ...lineIds.map(lineId => database.prepare(`INSERT INTO proxy_order_lines
        (id, order_id, line_id, sku, days, line_status, allocation_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(lineId, orderId, lineId, sku, days, allocationId ? 'renew_pending' : 'reserving', allocationId, timestamp, timestamp))
    ])
  } catch {
    const duplicate = await findExistingOrder()
    if (duplicate) return previousResponse(duplicate)
    return respondError(context, 'ORDER_UNAVAILABLE', '订单创建失败', 503)
  }
  const order = await readProxyOrder(database, orderId)
  if (!allocationId) {
    try {
      await reserveOrderLines(context.env, order, lineIds)
    } catch (error) {
      if (!(error instanceof InventoryAdapterError)) throw error
      return respondError(context, error.code, error.message, error.status)
    }
  }
  await writeAuditLog(database, { userId, action: 'proxy_order_create', detail: { orderId, quantity, days, amountCents } })
  return context.json({ order: publicOrder(origin, order) }, 201)
})

proxyShopRoutes.get('/pay/proxy/:id', async (context) => {
  context.header('Content-Type', 'text/html; charset=utf-8')
  context.header('Cache-Control', 'no-store')
  const showStatus = (title, message, status) => context.body(renderStatusHtml(title, title, message), status)
  const database = context.env.DB
  const order = await readProxyOrder(database, context.req.param('id'))
  if (!order) return showStatus('订单不存在', '未找到商城订单', 404)
  if (order.status === 'fulfilled') return showStatus('履约完成', '订单已完成，资源已分配', 200)
  if (order.status === 'paid_pending_fulfillment') return showStatus('支付已确认', '订单正在履约，请稍候刷新状态', 200)
  if (order.status !== 'pending_payment' || order.expires_at <= nowSeconds()) {
    await expireOrders(database, order.user_id)
    return showStatus('订单不可用', '订单已失败或过期，请重新下单', 410)
  }
  const origin = checkoutOrigin(context)
  if (!origin || !isInventoryConfigured(context.env)) return showStatus('收银台不可用', '商城配置不完整', 503)
  const renewal = await database.prepare("SELECT allocation_id FROM proxy_order_lines WHERE order_id = ? AND line_status = 'renew_pending'")
    .bind(order.id).first()
  if (renewal) {
    const items = await readInventoryAllocations(context.env, order.user_id, [renewal.allocation_id])
    if (!isRenewable(items.get(renewal.allocation_id))) return showStatus('订单不可用', '线路已无法续费', 410)
  }
  const { ready } = await database.prepare(`SELECT COUNT(*) AS ready FROM proxy_order_lines WHERE order_id = ?
    AND ((line_status = 'reserved' AND reservation_id IS NOT NULL) OR (line_status = 'renew_pending' AND allocation_id IS NOT NULL))`)
    .bind(order.id).first()
  if (ready !== order.quantity) return showStatus('库存预留中', '请稍候刷新订单状态', 409)
  const name = `商城资源 ${order.days} 天 × ${order.quantity}`
  const fields = {
    pid: String(context.env.PAYMENT_PID).trim(),
    out_trade_no: order.id,
    notify_url: `${origin}/api/payment/notify`,
    return_url: `${origin}/api/payment/return?proxy_order=${order.id}`,
    name,
    money: (order.amount_cents / 100).toFixed(2)
  }
  fields.sign = buildEpaySignature(fields, context.env.PAYMENT_KEY)
  fields.sign_type = 'MD5'
  return context.body(renderCheckoutRedirectHtml(resolvePaymentBaseUrl(context.env), fields, {
    amount_cents: order.amount_cents, offer_name: name
  }))
})

proxyShopRoutes.post('/api/admin/proxy-orders/:id/retry', async (context) => {
  if (context.env.PROXY_MANUAL_RETRY_ENABLED !== 'true') return respondError(context, 'MANUAL_RETRY_DISABLED', '人工重试入口未启用', 403)
  if (!isInventoryConfigured(context.env)) return respondError(context, 'INVENTORY_UNAVAILABLE', '库存服务不可用', 503)
  const orderId = context.req.param('id')
  const result = await fulfillProxyOrder(context.env, orderId, { force: true })
  if (result.state === 'missing') return respondError(context, 'NOT_FOUND', '订单不存在', 404)
  if (!['fulfilled', 'paid_pending_fulfillment'].includes(result.state)) {
    return respondError(context, 'ORDER_NOT_RETRYABLE', '订单未支付或正在处理', 409)
  }
  await writeAuditLog(context.env.DB, {
    userId: context.get('currentUser').id, action: 'proxy_manual_retry', detail: { orderId, state: result.state }
  })
  return context.json({ order: publicOrder(checkoutOrigin(context), result.order), state: result.state })
})
