import { writeAuditLog } from './audit-logger.js'
import { activateInventory, isInventoryConfigured, renewInventory, reserveInventory } from './inventory-adapter.js'

const MAXIMUM_ATTEMPTS = 3
const RETRY_DELAY_SECONDS = 60
const LEASE_SECONDS = 300
const nowSeconds = () => Math.floor(Date.now() / 1000)

export const readProxyOrder = (database, orderId) =>
  database.prepare('SELECT * FROM proxy_orders WHERE id = ?').bind(orderId).first()

const unfinishedLine = `EXISTS (SELECT 1 FROM proxy_order_lines l JOIN proxy_orders o ON o.id = l.order_id
  WHERE l.id = ? AND l.line_status != 'fulfilled' AND o.status = 'paid_pending_fulfillment' AND o.fulfillment_attempts = ?)`

const persistAllocation = async (database, order, line, allocation, attempt) => {
  const timestamp = nowSeconds()
  const { allocationId, expiresAt } = allocation
  const writeAllocation = line.allocation_id
    ? database.prepare(`UPDATE proxy_allocations SET status = 'active', expires_at = MAX(expires_at, ?),
        uses = uses + 1, updated_at = ? WHERE id = ? AND user_id = ? AND ${unfinishedLine}`)
      .bind(expiresAt, timestamp, allocationId, order.user_id, line.id, attempt)
    : database.prepare(`INSERT INTO proxy_allocations (id, order_id, line_id, user_id, sku, expires_at, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${unfinishedLine}`)
      .bind(allocationId, order.id, line.line_id, order.user_id, line.sku, expiresAt, timestamp, timestamp, line.id, attempt)
  const completeLine = database.prepare(`UPDATE proxy_order_lines SET line_status = 'fulfilled', allocation_id = ?,
      reservation_id = NULL, failure_code = NULL, failure_message = NULL, updated_at = ?
      WHERE id = ? AND ${unfinishedLine} AND EXISTS (SELECT 1 FROM proxy_allocations WHERE id = ? AND user_id = ?)`)
    .bind(allocationId, timestamp, line.id, line.id, attempt, allocationId, order.user_id)
  const results = await database.batch([writeAllocation, completeLine])
  if (results[1].meta.changes !== 1) throw new Error('Allocation not recorded')
}

const fulfillLine = async (environment, order, line, attempt) => {
  const database = environment.DB
  const input = { userId: order.user_id, lineId: line.line_id, days: line.days }
  let reservationId = line.reservation_id
  try {
    let allocation
    if (line.allocation_id) {
      allocation = await renewInventory(environment, { ...input, allocationId: line.allocation_id })
    } else {
      if (!reservationId) {
        const reservation = await reserveInventory(environment, {
          sku: line.sku, orderId: order.id, userId: order.user_id, lineId: line.line_id
        })
        reservationId = reservation.reservationId
      }
      allocation = await activateInventory(environment, { ...input, reservationId })
    }
    await persistAllocation(database, order, line, allocation, attempt)
  } catch (error) {
    const code = error.code === 'RESERVATION_NOT_AVAILABLE' ? error.code : 'FULFILLMENT_FAILED'
    await database.prepare(`UPDATE proxy_order_lines SET line_status = 'failed', reservation_id = ?,
        failure_code = ?, updated_at = ? WHERE id = ? AND ${unfinishedLine}`)
      .bind(code === 'RESERVATION_NOT_AVAILABLE' ? null : reservationId, code, nowSeconds(), line.id, line.id, attempt)
      .run()
  }
}

export const fulfillProxyOrder = async (environment, orderId, { force = false } = {}) => {
  const database = environment.DB
  const order = await readProxyOrder(database, orderId)
  if (!order || order.status !== 'paid_pending_fulfillment') return { state: order?.status ?? 'missing', order }
  const attempt = order.fulfillment_attempts + 1
  if (!force && attempt > MAXIMUM_ATTEMPTS) return { state: 'retry_exhausted', order }
  const start = nowSeconds()
  const claimed = await database.prepare(`UPDATE proxy_orders SET fulfillment_attempts = ?, next_retry_at = ?,
      last_error = NULL, updated_at = ? WHERE id = ? AND status = 'paid_pending_fulfillment'
      AND fulfillment_attempts = ? AND (next_retry_at IS NULL OR next_retry_at <= ? OR (? = 1 AND last_error IS NOT NULL))`)
    .bind(attempt, start + LEASE_SECONDS, start, orderId, order.fulfillment_attempts, start, Number(force))
    .run()
  if (!claimed.meta.changes) return { state: 'busy', order: await readProxyOrder(database, orderId) }

  const { results: lines } = await database.prepare(`SELECT * FROM proxy_order_lines
    WHERE order_id = ? AND line_status != 'fulfilled' ORDER BY line_id`).bind(orderId).all()
  const user = await database.prepare('SELECT status FROM users WHERE id = ?').bind(order.user_id).first()
  if (user?.status === 'active') {
    for (const line of lines) await fulfillLine(environment, order, line, attempt)
  }

  return finishAttempt(database, order, attempt)
}

const finishAttempt = async (database, order, attempt) => {
  const orderId = order.id
  const { completed } = await database.prepare(`SELECT COUNT(*) AS completed FROM proxy_order_lines
    WHERE order_id = ? AND line_status = 'fulfilled'`).bind(orderId).first()
  const remainingLines = order.quantity - completed
  const finished = remainingLines === 0
  const timestamp = nowSeconds()
  const retryAt = !finished && attempt < MAXIMUM_ATTEMPTS ? timestamp + RETRY_DELAY_SECONDS * attempt : null
  const updated = await database.prepare(`UPDATE proxy_orders SET status = ?, fulfilled_at = ?, next_retry_at = ?,
      last_error = ?, updated_at = ? WHERE id = ? AND status = 'paid_pending_fulfillment' AND fulfillment_attempts = ? AND next_retry_at IS NOT NULL`)
    .bind(finished ? 'fulfilled' : 'paid_pending_fulfillment', finished ? timestamp : null, retryAt,
      finished ? null : 'FULFILLMENT_FAILED', timestamp, orderId, attempt)
    .run()
  if (updated.meta.changes && !finished) {
    await writeAuditLog(database, {
      userId: order.user_id,
      action: retryAt ? 'proxy_fulfillment_failure' : 'proxy_fulfillment_exhausted',
      detail: { orderId, attempt, remainingLines }
    })
  }
  const result = await readProxyOrder(database, orderId)
  return { state: result.status, order: result }
}

export const retryDueProxyOrders = async (environment) => {
  if (!isInventoryConfigured(environment)) return
  const due = await environment.DB.prepare(`SELECT id, user_id, quantity, fulfillment_attempts FROM proxy_orders
      WHERE status = 'paid_pending_fulfillment' AND next_retry_at <= ? ORDER BY next_retry_at LIMIT 3`)
    .bind(nowSeconds()).all()
  for (const order of due.results) {
    if (order.fulfillment_attempts >= MAXIMUM_ATTEMPTS) {
      await finishAttempt(environment.DB, order, order.fulfillment_attempts)
    } else {
      await fulfillProxyOrder(environment, order.id)
    }
  }
}

const parseCents = (value) => {
  const match = /^([0-9]{1,10})(?:\.([0-9]{1,2}))?$/.exec(String(value))
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null
}

export const handleProxyPaymentNotify = async (context, values) => {
  const database = context.env.DB
  const order = await readProxyOrder(database, values.out_trade_no)
  if (!order) return context.text('fail', 404)
  const tradeNo = String(values.trade_no ?? '').trim()
  const paid = values.trade_status ? values.trade_status === 'TRADE_SUCCESS' : values.status === 'paid'
  if (!paid || !tradeNo || tradeNo.length > 128 || parseCents(values.money) !== order.amount_cents ||
      (values.sign_type && values.sign_type.toUpperCase() !== 'MD5')) return context.text('fail', 400)

  if (order.paid_at !== null) {
    if (order.provider_trade_no !== tradeNo) return context.text('fail', 409)
    if (order.status === 'paid_pending_fulfillment' && order.next_retry_at && order.next_retry_at <= nowSeconds()) {
      await fulfillProxyOrder(context.env, order.id)
    }
    return context.text('success', 200)
  }
  const timestamp = nowSeconds()
  const late = order.status === 'expired' || order.expires_at <= timestamp
  const claim = await database.prepare(`UPDATE proxy_orders SET status = 'paid_pending_fulfillment',
      provider_trade_no = ?, paid_at = ?, updated_at = ?, next_retry_at = ?, last_error = ?
      WHERE id = ? AND status IN ('pending_payment', 'expired') AND paid_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM proxy_order_lines WHERE order_id = ? AND line_status = 'reserving')
      AND NOT EXISTS (SELECT 1 FROM proxy_orders WHERE provider_trade_no = ?)`)
    .bind(tradeNo, timestamp, timestamp, late ? timestamp + RETRY_DELAY_SECONDS : timestamp,
      late ? 'LATE_PAYMENT' : null, order.id, order.id, tradeNo).run()
  if (!claim.meta.changes) {
    const current = await readProxyOrder(database, order.id)
    return current?.provider_trade_no === tradeNo ? context.text('success', 200) : context.text('fail', 409)
  }
  await writeAuditLog(database, {
    userId: order.user_id, action: late ? 'proxy_late_payment' : 'proxy_order_paid',
    detail: { orderId: order.id, amountCents: order.amount_cents }
  })
  if (!late) await fulfillProxyOrder(context.env, order.id)
  return context.text('success', 200)
}
