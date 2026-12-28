import { Hono } from 'hono'
import { requireAdministrator, requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { randomHex } from './crypto-helpers.js'
import { buildEpaySignature } from './epay-crypto.js'
import { respondError } from './json-responses.js'
import {
  activateInventory,
  InventoryAdapterError,
  readInventoryStock,
  releaseInventory,
  renewInventory,
  reserveInventory
} from './inventory-adapter.js'

const ORDER_PREFIX = 'PX'
const MAXIMUM_QUANTITY = 20
const MAXIMUM_FULFILLMENT_ATTEMPTS = 3
const RETRY_DELAY_SECONDS = 60
const PROXY_ORDER_TTL_SECONDS = 900
const CATALOG = [
  { sku: 'us_res_static', days: 30, priceCents: 6000, currency: 'CNY' },
  { sku: 'us_res_static', days: 90, priceCents: 15000, currency: 'CNY' },
  { sku: 'us_res_static', days: 365, priceCents: 50000, currency: 'CNY' }
]

const PROXY_ORDER_COLUMNS = `id, user_id, request_id, request_fingerprint, sku, days, quantity, amount_cents,
  currency, status, payment_channel, provider_trade_no, paid_at, fulfilled_at, fulfillment_attempts,
  next_retry_at, last_error, expires_at, created_at, updated_at`

const readJsonBody = async (context) => {
  try {
    return await context.req.json()
  } catch (error) {
    return null
  }
}

const readClientIp = (context) => context.req.header('CF-Connecting-IP') || context.req.header('X-Forwarded-For') || null

const toIsoDate = (value) => {
  if (value === null || value === undefined || value === '') return null
  const numericValue = Number(value)
  const date = Number.isFinite(numericValue) && numericValue < 100000000000 ? new Date(numericValue * 1000) : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const resolvePublicBaseUrl = (request, environment) => {
  const configured = String(environment?.PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, '')
  if (configured) return configured
  const requestUrl = new URL(request.url)
  if (requestUrl.hostname === '127.0.0.1' || requestUrl.hostname === 'localhost' || requestUrl.hostname === '[::1]') {
    return requestUrl.origin
  }
  return ''
}

const isProxyPaymentConfigured = (environment) =>
  Boolean(
    String(environment?.PAYMENT_API_BASE ?? '').trim() &&
      String(environment?.PAYMENT_PID ?? '').trim() &&
      String(environment?.PAYMENT_KEY ?? '').trim()
  )

const buildProxyPayUrl = (request, environment, orderId) => {
  const baseUrl = resolvePublicBaseUrl(request, environment)
  return `${baseUrl}/pay/proxy/${encodeURIComponent(orderId)}`
}

const toPublicProxyOrder = (request, environment, row) => ({
  id: row.id,
  sku: row.sku,
  status: row.status,
  quantity: Number(row.quantity),
  days: Number(row.days),
  amountCents: Number(row.amount_cents),
  payUrl: buildProxyPayUrl(request, environment, row.id),
  createdAt: toIsoDate(row.created_at)
})

const toPublicAllocation = (row) => ({
  id: row.id,
  sku: row.sku,
  status: row.status,
  expiresAt: toIsoDate(row.expires_at),
  uses: Number(row.uses ?? 0)
})

const resolveCatalogProduct = async (database, sku, days) => {
  const productRow = await database
    .prepare('SELECT sku, days, price_cents, currency FROM proxy_products WHERE sku = ? AND days = ? AND enabled = 1')
    .bind(sku, days)
    .first()
  if (productRow) return productRow
  return CATALOG.find((entry) => entry.sku === sku && entry.days === days) || null
}

const canonicalRequestFingerprint = (payload) => JSON.stringify({
  sku: String(payload?.sku ?? '').trim(),
  days: Number(payload?.days),
  quantity: Number(payload?.quantity ?? 1),
  allocationId: payload?.allocationId ? String(payload.allocationId).trim() : null
})

const validateOrderInput = (requestBody) => {
  const requestId = String(requestBody?.requestId ?? '').trim()
  const sku = String(requestBody?.sku ?? '').trim()
  const days = Number(requestBody?.days)
  const quantity = requestBody?.quantity === undefined ? 1 : Number(requestBody.quantity)
  const allocationId = requestBody?.allocationId ? String(requestBody.allocationId).trim() : null
  if (!requestId || requestId.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(requestId)) return null
  if (sku !== 'us_res_static' || !Number.isInteger(days) || ![30, 90, 365].includes(days)) return null
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAXIMUM_QUANTITY) return null
  if (allocationId && quantity !== 1) return null
  return { requestId, sku, days, quantity, allocationId }
}

const createProxyOrderId = () => `${ORDER_PREFIX}${Date.now()}${randomHex(5).toUpperCase()}`

const createLineId = (orderId, index) => `${orderId}-${String(index + 1).padStart(2, '0')}`

const recordLineFailure = async (database, lineId, code, message, nowSeconds) => {
  await database
    .prepare(
      `UPDATE proxy_order_lines
       SET line_status = 'failed', reservation_id = NULL, failure_code = ?, failure_message = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(code, String(message || '').slice(0, 300), nowSeconds, lineId)
    .run()
}

const reserveOrderLines = async (context, orderId, orderLines, userId) => {
  const reservedLines = []
  for (const line of orderLines) {
    try {
      const reservation = await reserveInventory(context.env, {
        sku: line.sku,
        orderId,
        lineId: line.line_id,
        userId
      })
      const reservationId = String(reservation?.reservationId ?? '').trim()
      if (!reservationId || !reservation?.expiresAt) throw new InventoryAdapterError('INVENTORY_INVALID_RESPONSE', '库存服务返回无效预留', 502)
      await context.env.DB
        .prepare('UPDATE proxy_order_lines SET reservation_id = ?, updated_at = ? WHERE id = ?')
        .bind(reservationId, Math.floor(Date.now() / 1000), line.id)
        .run()
      reservedLines.push({ ...line, reservation_id: reservationId })
    } catch (error) {
      for (const reservedLine of reservedLines) {
        try {
          await releaseInventory(context.env, { reservationId: reservedLine.reservation_id, lineId: reservedLine.line_id })
        } catch (releaseError) {
          await writeAuditLog(context.env.DB, {
            userId,
            action: 'proxy_inventory_release_failure',
            ip: readClientIp(context),
            detail: { orderId, lineId: reservedLine.line_id }
          })
        }
      }
      const nowSeconds = Math.floor(Date.now() / 1000)
      await context.env.DB
        .prepare(
          `UPDATE proxy_order_lines
           SET line_status = 'failed', reservation_id = NULL, failure_code = ?, failure_message = ?, updated_at = ?
           WHERE order_id = ? AND line_status = 'reserved'`
        )
        .bind(error?.code || 'INVENTORY_UNAVAILABLE', String(error?.message || '库存预留失败').slice(0, 300), nowSeconds, orderId)
        .run()
      await context.env.DB
        .prepare("UPDATE proxy_orders SET status = 'failed', last_error = ?, updated_at = ? WHERE id = ?")
        .bind(String(error?.message || '库存预留失败').slice(0, 300), nowSeconds, orderId)
        .run()
      await writeAuditLog(context.env.DB, {
        userId,
        action: 'proxy_order_reservation_failure',
        ip: readClientIp(context),
        detail: { orderId, code: error?.code || 'INVENTORY_UNAVAILABLE' }
      })
      throw error
    }
  }
  return reservedLines
}

const readProxyOrder = async (database, orderId) => database.prepare(`SELECT ${PROXY_ORDER_COLUMNS} FROM proxy_orders WHERE id = ?`).bind(orderId).first()

const expireProxyOrders = async (database, nowSeconds, userId = null) => {
  const query = userId
    ? `UPDATE proxy_orders SET status = 'expired', last_error = '订单超时', updated_at = ? WHERE user_id = ? AND status = 'pending_payment' AND expires_at <= ?`
    : `UPDATE proxy_orders SET status = 'expired', last_error = '订单超时', updated_at = ? WHERE status = 'pending_payment' AND expires_at <= ?`
  const statement = database.prepare(query)
  const result = userId
    ? await statement.bind(nowSeconds, userId, nowSeconds).run()
    : await statement.bind(nowSeconds, nowSeconds).run()
  return Number(result?.meta?.changes ?? 0)
}

const markOrderPaid = async (database, orderId, providerTradeNo, nowSeconds) => {
  const result = await database
    .prepare(
      `UPDATE proxy_orders
       SET status = 'paid_pending_fulfillment', provider_trade_no = ?, paid_at = COALESCE(paid_at, ?),
           updated_at = ?, next_retry_at = NULL
       WHERE id = ? AND status = 'pending_payment'`
    )
    .bind(providerTradeNo, nowSeconds, nowSeconds, orderId)
    .run()
  return Number(result?.meta?.changes ?? 0) === 1
}

const claimLineForFulfillment = async (database, lineId, nowSeconds) => {
  const result = await database
    .prepare(
      `UPDATE proxy_order_lines SET line_status = 'processing', updated_at = ?
       WHERE id = ? AND line_status IN ('reserved', 'renew_pending', 'failed')`
    )
    .bind(nowSeconds, lineId)
    .run()
  return Number(result?.meta?.changes ?? 0) === 1
}

const persistAllocation = async (database, order, line, allocationResponse, nowSeconds) => {
  const allocationId = String(allocationResponse?.allocationId ?? line.allocation_id ?? '').trim()
  const expiresAt = String(allocationResponse?.expiresAt ?? '').trim()
  if (!allocationId || !expiresAt) throw new InventoryAdapterError('INVENTORY_INVALID_RESPONSE', '库存服务返回无效分配', 502)
  if (line.allocation_id) {
    await database
      .prepare('UPDATE proxy_allocations SET status = \'active\', expires_at = ?, uses = uses + 1, updated_at = ? WHERE id = ? AND user_id = ?')
      .bind(expiresAt, nowSeconds, allocationId, order.user_id)
      .run()
  } else {
    await database
      .prepare(
        `INSERT INTO proxy_allocations (id, order_id, line_id, user_id, sku, status, expires_at, uses, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, 0, ?, ?)`
      )
      .bind(allocationId, order.id, line.line_id, order.user_id, line.sku, expiresAt, nowSeconds, nowSeconds)
      .run()
  }
  await database
    .prepare(
      `UPDATE proxy_order_lines SET line_status = 'fulfilled', allocation_id = ?, reservation_id = NULL,
       failure_code = NULL, failure_message = NULL, updated_at = ? WHERE id = ?`
    )
    .bind(allocationId, nowSeconds, line.id)
    .run()
}

export const fulfillProxyOrder = async (environment, orderId, options = {}) => {
  const database = environment.DB
  const order = await readProxyOrder(database, orderId)
  if (!order) return { state: 'missing', order: null }
  if (order.status === 'fulfilled') return { state: 'fulfilled', order }
  if (order.status !== 'paid_pending_fulfillment') return { state: order.status, order }
  const attemptCount = Number(order.fulfillment_attempts ?? 0)
  if (!options.force && attemptCount >= MAXIMUM_FULFILLMENT_ATTEMPTS) return { state: 'retry_exhausted', order }
  const nowSeconds = Math.floor(Date.now() / 1000)
  await database
    .prepare('UPDATE proxy_orders SET fulfillment_attempts = fulfillment_attempts + 1, updated_at = ? WHERE id = ?')
    .bind(nowSeconds, orderId)
    .run()
  const lineRows = await database
    .prepare('SELECT id, order_id, line_id, sku, days, line_status, reservation_id, allocation_id FROM proxy_order_lines WHERE order_id = ? ORDER BY line_id ASC')
    .bind(orderId)
    .all()
  for (const line of lineRows.results || []) {
    if (line.line_status === 'fulfilled') continue
    if (!(await claimLineForFulfillment(database, line.id, nowSeconds))) continue
    let activeReservationId = String(line.reservation_id ?? '').trim()
    let activationStarted = false
    try {
      let allocationResponse
      if (line.allocation_id) {
        const sourceAllocation = await database
          .prepare('SELECT line_id FROM proxy_allocations WHERE id = ? AND user_id = ?')
          .bind(line.allocation_id, order.user_id)
          .first()
        allocationResponse = await renewInventory(environment, {
          allocationId: line.allocation_id,
          userId: order.user_id,
          lineId: sourceAllocation?.line_id || line.line_id,
          days: line.days
        })
      } else {
        if (!activeReservationId) {
          const reservation = await reserveInventory(environment, {
            sku: line.sku,
            orderId: order.id,
            lineId: line.line_id,
            userId: order.user_id
          })
          activeReservationId = String(reservation?.reservationId ?? '').trim()
          if (!activeReservationId) throw new InventoryAdapterError('INVENTORY_INVALID_RESPONSE', '库存服务返回无效预留', 502)
          await database.prepare('UPDATE proxy_order_lines SET reservation_id = ?, updated_at = ? WHERE id = ?').bind(activeReservationId, nowSeconds, line.id).run()
        }
        activationStarted = true
        allocationResponse = await activateInventory(environment, {
          reservationId: activeReservationId,
          userId: order.user_id,
          lineId: line.line_id,
          days: line.days
        })
      }
      await persistAllocation(database, order, line, allocationResponse, nowSeconds)
    } catch (error) {
      if (activeReservationId && !activationStarted) {
        try {
          await releaseInventory(environment, { reservationId: activeReservationId, lineId: line.line_id })
        } catch (releaseError) {
          await writeAuditLog(database, {
            userId: order.user_id,
            action: 'proxy_inventory_release_failure',
            ip: null,
            detail: { orderId, lineId: line.line_id }
          })
        }
      }
      await recordLineFailure(database, line.id, error?.code || 'INVENTORY_FULFILLMENT_FAILED', error?.message || '履约失败', nowSeconds)
    }
  }
  const pendingRow = await database
    .prepare("SELECT COUNT(*) AS count FROM proxy_order_lines WHERE order_id = ? AND line_status != 'fulfilled'")
    .bind(orderId)
    .first()
  const remainingLines = Number(pendingRow?.count ?? 0)
  if (remainingLines === 0) {
    await database
      .prepare("UPDATE proxy_orders SET status = 'fulfilled', fulfilled_at = ?, next_retry_at = NULL, last_error = NULL, updated_at = ? WHERE id = ?")
      .bind(new Date(nowSeconds * 1000).toISOString(), nowSeconds, orderId)
      .run()
    return { state: 'fulfilled', order: await readProxyOrder(database, orderId) }
  }
  const refreshedOrder = await readProxyOrder(database, orderId)
  const attempts = Number(refreshedOrder?.fulfillment_attempts ?? attemptCount + 1)
  await database
    .prepare(
      `UPDATE proxy_orders SET status = 'paid_pending_fulfillment', next_retry_at = ?,
       last_error = '部分商品履约失败', updated_at = ? WHERE id = ?`
    )
    .bind(nowSeconds + Math.min(RETRY_DELAY_SECONDS * attempts, RETRY_DELAY_SECONDS * MAXIMUM_FULFILLMENT_ATTEMPTS), nowSeconds, orderId)
    .run()
  await writeAuditLog(database, {
    userId: order.user_id,
    action: 'proxy_fulfillment_failure',
    ip: null,
    detail: { orderId, attempts, remainingLines }
  })
  return { state: 'paid_pending_fulfillment', order: await readProxyOrder(database, orderId) }
}

const buildProxyPaymentFields = (request, environment, order) => {
  const publicBaseUrl = resolvePublicBaseUrl(request, environment)
  const fields = {
    pid: String(environment.PAYMENT_PID ?? '').trim(),
    out_trade_no: order.id,
    notify_url: `${publicBaseUrl}/api/payment/notify`,
    return_url: `${publicBaseUrl}/api/payment/return?proxy_order=${encodeURIComponent(order.id)}`,
    name: `代理资源 - ${order.sku} ${order.days}天`,
    money: (Number(order.amount_cents) / 100).toFixed(2),
    param: order.user_id
  }
  fields.sign = buildEpaySignature(fields, environment.PAYMENT_KEY)
  fields.sign_type = 'MD5'
  return fields
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] || character)

const renderProxyStatusHtml = (heading, message) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(heading)}</title></head><body><main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(message)}</p></main></body></html>`

const renderProxyCheckoutHtml = (paymentBaseUrl, fields, order) => {
  const hiddenInputs = Object.entries(fields).map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`).join('')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>代理资源安全收银台</title></head><body><main><h1>正在连接安全收银台</h1><p>${escapeHtml(order.sku)} · ${escapeHtml(order.days)} 天 · ¥${escapeHtml((Number(order.amount_cents) / 100).toFixed(2))}</p><form id="pay" method="post" action="${escapeHtml(paymentBaseUrl)}/submit.php">${hiddenInputs}<button type="submit">立即前往支付</button></form></main><script>document.getElementById('pay').submit()</script></body></html>`
}

export const handleProxyPaymentNotify = async (context, values) => {
  const orderId = String(values?.out_trade_no ?? '').trim()
  await expireProxyOrders(context.env.DB, Math.floor(Date.now() / 1000))
  const order = orderId ? await readProxyOrder(context.env.DB, orderId) : null
  if (!order) return context.text('fail', 404)
  const tradeStatus = String(values?.trade_status ?? '').trim().toUpperCase()
  const fallbackStatus = String(values?.status ?? '').trim().toLowerCase()
  const moneyText = String(values?.money ?? '').trim()
  const expectedMoneyText = (Number(order.amount_cents) / 100).toFixed(2)
  if ((tradeStatus !== 'TRADE_SUCCESS' && fallbackStatus !== 'paid') || moneyText !== expectedMoneyText) return context.text('fail', 400)
  if (order.status === 'fulfilled') return context.text('success', 200)
  if (order.status === 'paid_pending_fulfillment') {
    const retryAt = Number(order.next_retry_at ?? 0)
    if (retryAt > 0 && retryAt <= Math.floor(Date.now() / 1000) && Number(order.fulfillment_attempts ?? 0) < MAXIMUM_FULFILLMENT_ATTEMPTS) {
      await fulfillProxyOrder(context.env, order.id)
    }
    return context.text('success', 200)
  }
  if (order.status !== 'pending_payment') return context.text('fail', 409)
  const nowSeconds = Math.floor(Date.now() / 1000)
  const providerTradeNo = String(values?.trade_no ?? '').trim() || null
  const claimed = await markOrderPaid(context.env.DB, order.id, providerTradeNo, nowSeconds)
  if (!claimed) return context.text('success', 200)
  await writeAuditLog(context.env.DB, {
    userId: order.user_id,
    action: 'proxy_order_paid',
    ip: readClientIp(context),
    detail: { orderId: order.id, amountCents: order.amount_cents, providerTradeNo }
  })
  await fulfillProxyOrder(context.env, order.id)
  return context.text('success', 200)
}

export const proxyShopRoutes = new Hono()

proxyShopRoutes.use('/api/proxy-shop/*', requireAuthenticatedUser)
proxyShopRoutes.use('/api/admin/proxy-orders/*', requireAuthenticatedUser, requireAdministrator)

proxyShopRoutes.get('/api/proxy-shop/state', async (context) => {
  const database = context.env.DB
  const currentUser = context.get('currentUser')
  await expireProxyOrders(database, Math.floor(Date.now() / 1000), currentUser.id)
  const catalogRows = await database.prepare('SELECT sku, days, price_cents, currency FROM proxy_products WHERE enabled = 1 ORDER BY days ASC').all()
  const orderRows = await database.prepare(`SELECT ${PROXY_ORDER_COLUMNS} FROM proxy_orders WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50`).bind(currentUser.id).all()
  const allocationRows = await database.prepare('SELECT id, sku, status, expires_at, uses FROM proxy_allocations WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').bind(currentUser.id).all()
  let available = false
  try {
    const stockResponse = await readInventoryStock(context.env, 'us_res_static')
    available = Number(stockResponse?.available ?? 0)
  } catch (error) {
    available = false
  }
  const catalog = (catalogRows.results || []).map((row) => ({ sku: row.sku, days: Number(row.days), priceCents: Number(row.price_cents) }))
  return context.json({
    ok: true,
    available,
    catalog: catalog.length > 0 ? catalog : CATALOG.map((entry) => ({ sku: entry.sku, days: entry.days, priceCents: entry.priceCents })),
    orders: (orderRows.results || []).map((row) => toPublicProxyOrder(context.req.raw, context.env, row)),
    allocations: (allocationRows.results || []).map(toPublicAllocation)
  })
})

proxyShopRoutes.post('/api/proxy-shop/orders', async (context) => {
  if (!isProxyPaymentConfigured(context.env)) return respondError(context, 'PAYMENT_NOT_CONFIGURED', '支付通道尚未配置', 503)
  const currentUser = context.get('currentUser')
  const requestBody = await readJsonBody(context)
  const input = validateOrderInput(requestBody)
  if (!input) return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  const database = context.env.DB
  const fingerprint = canonicalRequestFingerprint(input)
  const existingOrder = await database.prepare(`SELECT ${PROXY_ORDER_COLUMNS} FROM proxy_orders WHERE user_id = ? AND request_id = ?`).bind(currentUser.id, input.requestId).first()
  if (existingOrder) {
    if (existingOrder.request_fingerprint !== fingerprint) return respondError(context, 'REQUEST_ID_CONFLICT', 'requestId 已用于其他订单', 409)
    return context.json({ ok: true, order: toPublicProxyOrder(context.req.raw, context.env, existingOrder) }, 200)
  }
  let product = await resolveCatalogProduct(database, input.sku, input.days)
  if (!product) return respondError(context, 'PRODUCT_NOT_FOUND', '商品不可用', 404)
  let renewalAllocation = null
  if (input.allocationId) {
    renewalAllocation = await database.prepare('SELECT id, user_id, sku, status, expires_at FROM proxy_allocations WHERE id = ? AND user_id = ?').bind(input.allocationId, currentUser.id).first()
    if (!renewalAllocation || renewalAllocation.status !== 'active' || renewalAllocation.sku !== input.sku) return respondError(context, 'ALLOCATION_NOT_FOUND', '分配记录不存在或已失效', 404)
  }
  const orderId = createProxyOrderId()
  const nowSeconds = Math.floor(Date.now() / 1000)
  const expiresAt = nowSeconds + PROXY_ORDER_TTL_SECONDS
  const amountCents = Number(product.price_cents) * input.quantity
  try {
    await database.batch([
      database.prepare(`INSERT INTO proxy_orders (id, user_id, request_id, request_fingerprint, sku, days, quantity, amount_cents, currency, status, payment_channel, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'cashier', ?, ?, ?)`).bind(orderId, currentUser.id, input.requestId, fingerprint, input.sku, input.days, input.quantity, amountCents, product.currency || 'CNY', expiresAt, nowSeconds, nowSeconds),
      ...Array.from({ length: input.quantity }, (_, index) => {
        const lineId = createLineId(orderId, index)
        return database.prepare(`INSERT INTO proxy_order_lines (id, order_id, line_id, sku, days, line_status, allocation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(lineId, orderId, lineId, input.sku, input.days, renewalAllocation ? 'renew_pending' : 'reserved', renewalAllocation?.id ?? null, nowSeconds, nowSeconds)
      })
    ])
  } catch (error) {
    const duplicateOrder = await database.prepare(`SELECT ${PROXY_ORDER_COLUMNS} FROM proxy_orders WHERE user_id = ? AND request_id = ?`).bind(currentUser.id, input.requestId).first()
    if (duplicateOrder && duplicateOrder.request_fingerprint === fingerprint) return context.json({ ok: true, order: toPublicProxyOrder(context.req.raw, context.env, duplicateOrder) }, 200)
    return respondError(context, 'ORDER_CONFLICT', '订单创建冲突，请重试', 409)
  }
  const orderLines = await database.prepare('SELECT id, line_id, sku, reservation_id FROM proxy_order_lines WHERE order_id = ? ORDER BY line_id ASC').bind(orderId).all()
  if (!renewalAllocation) {
    try {
      await reserveOrderLines(context, orderId, orderLines.results || [], currentUser.id)
    } catch (error) {
      const failedOrder = await readProxyOrder(database, orderId)
      return context.json({ ok: false, error: { code: error?.code || 'INVENTORY_UNAVAILABLE', message: error?.message || '库存预留失败' }, order: toPublicProxyOrder(context.req.raw, context.env, failedOrder) }, 503)
    }
  }
  const createdOrder = await readProxyOrder(database, orderId)
  await writeAuditLog(database, { userId: currentUser.id, action: 'proxy_order_create', ip: readClientIp(context), detail: { orderId, requestId: input.requestId, quantity: input.quantity, days: input.days, amountCents } })
  return context.json({ ok: true, order: toPublicProxyOrder(context.req.raw, context.env, createdOrder) }, 201)
})

proxyShopRoutes.get('/pay/proxy/:id', async (context) => {
  const orderId = String(context.req.param('id') ?? '').trim()
  await expireProxyOrders(context.env.DB, Math.floor(Date.now() / 1000))
  const order = orderId ? await readProxyOrder(context.env.DB, orderId) : null
  context.header('Content-Type', 'text/html; charset=utf-8')
  context.header('Cache-Control', 'no-store')
  if (!order) return context.body(renderProxyStatusHtml('订单不存在', '未找到对应代理资源订单'), 404)
  if (order.status === 'fulfilled') return context.body(renderProxyStatusHtml('履约完成', '订单已完成，资源已分配'), 200)
  if (order.status === 'paid_pending_fulfillment') return context.body(renderProxyStatusHtml('支付已确认', '订单正在履约，请稍候刷新状态'), 200)
  if (order.status === 'failed' || order.status === 'expired') return context.body(renderProxyStatusHtml('订单不可用', '订单已失败或过期，请重新下单'), 410)
  if (!isProxyPaymentConfigured(context.env)) return context.body(renderProxyStatusHtml('收银通道未配置', '管理员尚未配置支付密钥'), 503)
  const fields = buildProxyPaymentFields(context.req.raw, context.env, order)
  return context.body(renderProxyCheckoutHtml(String(context.env.PAYMENT_API_BASE).trim().replace(/\/+$/, ''), fields, order), 200)
})

proxyShopRoutes.post('/api/admin/proxy-orders/:id/retry', async (context) => {
  if (String(context.env.PROXY_MANUAL_RETRY_ENABLED ?? '').toLowerCase() !== 'true') return respondError(context, 'MANUAL_RETRY_DISABLED', '人工重试入口未启用', 403)
  const orderId = String(context.req.param('id') ?? '').trim()
  const result = await fulfillProxyOrder(context.env, orderId, { force: true })
  if (result.state === 'missing') return respondError(context, 'NOT_FOUND', '订单不存在', 404)
  await writeAuditLog(context.env.DB, { userId: context.get('currentUser').id, action: 'proxy_manual_retry', ip: readClientIp(context), detail: { orderId } })
  return context.json({ ok: true, order: result.order ? toPublicProxyOrder(context.req.raw, context.env, result.order) : null, state: result.state }, 200)
})
