import { Hono } from 'hono'
import { requireAdministrator, requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { constantTimeEqual } from './crypto-helpers.js'
import { toPublicUser } from './entity-presenters.js'
import { loadEntitlement } from './entitlement-resolver.js'
import { respondError, respondSuccess } from './json-responses.js'
import { hashPassword } from './password-hash.js'
import { expireStalePaymentOrders } from './payment-routes.js'
import {
  isValidEmail,
  isValidPassword,
  normalizeEmail,
  parseIntegerValue,
  toUnixSeconds
} from './request-validators.js'

const FREE_PLAN_ID = 'free'
const REDEEM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const REDEEM_CODE_GROUP_LENGTH = 4
const REDEEM_CODE_GROUP_COUNT = 3
const MAXIMUM_REDEEM_CODE_COUNT = 100
const MAXIMUM_REDEEM_DAYS = 3650

export const adminRoutes = new Hono()

adminRoutes.use('/api/admin/users', requireAuthenticatedUser, requireAdministrator)
adminRoutes.use('/api/admin/users/*', requireAuthenticatedUser, requireAdministrator)
adminRoutes.use('/api/admin/codes', requireAuthenticatedUser, requireAdministrator)
adminRoutes.use('/api/admin/offers', requireAuthenticatedUser, requireAdministrator)
adminRoutes.use('/api/admin/offers/*', requireAuthenticatedUser, requireAdministrator)
adminRoutes.use('/api/admin/orders', requireAuthenticatedUser, requireAdministrator)
adminRoutes.use('/api/admin/orders/*', requireAuthenticatedUser, requireAdministrator)

const readJsonBody = async (context) => {
  try {
    return await context.req.json()
  } catch (parseError) {
    return null
  }
}

const readClientIp = (context) =>
  context.req.header('CF-Connecting-IP') || context.req.header('X-Forwarded-For') || null

const createRedeemCodeGroup = () => {
  const randomValues = crypto.getRandomValues(new Uint8Array(REDEEM_CODE_GROUP_LENGTH))
  return Array.from(randomValues)
    .map((byteValue) => REDEEM_CODE_ALPHABET[byteValue % REDEEM_CODE_ALPHABET.length])
    .join('')
}

const createRedeemCode = () =>
  ['GK', ...Array.from({ length: REDEEM_CODE_GROUP_COUNT }, createRedeemCodeGroup)].join('-')

const toAdminUserSummary = (userRow) => ({
  id: userRow.id,
  email: userRow.email,
  role: userRow.role,
  status: userRow.status,
  createdAt: userRow.created_at,
  planId: userRow.plan_id ?? null,
  subscriptionStatus: userRow.subscription_status ?? null,
  expiresAt: userRow.expires_at ?? null,
  activeDeviceCount: Number(userRow.active_device_count ?? 0)
})

adminRoutes.post('/api/admin/bootstrap', async (context) => {
  const configuredToken = context.env.ADMIN_BOOTSTRAP_TOKEN
  const providedToken = String(context.req.header('X-Admin-Bootstrap-Token') ?? '')
  if (!configuredToken || !constantTimeEqual(configuredToken, providedToken)) {
    return respondError(context, 'FORBIDDEN', '管理员引导令牌无效', 403)
  }

  const database = context.env.DB
  const adminCountRow = await database
    .prepare("SELECT COUNT(*) AS admin_count FROM users WHERE role = 'admin'")
    .first()
  if (Number(adminCountRow?.admin_count ?? 0) > 0) {
    return respondError(context, 'FORBIDDEN', '管理员已初始化', 403)
  }

  const requestBody = await readJsonBody(context)
  const email = normalizeEmail(requestBody?.email)
  const password = requestBody?.password
  if (!isValidEmail(email) || !isValidPassword(password)) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  const existingUserRow = await database
    .prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first()

  let administratorUserId
  if (existingUserRow) {
    administratorUserId = existingUserRow.id
    await database
      .prepare("UPDATE users SET role = 'admin', status = 'active', updated_at = ? WHERE id = ?")
      .bind(nowSeconds, administratorUserId)
      .run()
  } else {
    administratorUserId = crypto.randomUUID()
    const passwordHash = await hashPassword(password)
    await database.batch([
      database
        .prepare(
          'INSERT INTO users (id, email, password_hash, status, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(administratorUserId, email, passwordHash, 'active', 'admin', nowSeconds, nowSeconds),
      database
        .prepare('INSERT INTO subscriptions (user_id, plan_id, status, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(administratorUserId, FREE_PLAN_ID, 'active', null, nowSeconds)
    ])
  }

  await writeAuditLog(database, {
    userId: administratorUserId,
    action: 'admin_bootstrap',
    ip: readClientIp(context),
    detail: { email }
  })

  return respondSuccess(context, {
    user: toPublicUser({ id: administratorUserId, email, role: 'admin', status: 'active', created_at: nowSeconds }),
    entitlement: await loadEntitlement(database, administratorUserId)
  })
})

adminRoutes.get('/api/admin/users', async (context) => {
  const emailFilter = String(context.req.query('email') ?? '').trim().toLowerCase()
  const baseQuery =
    `SELECT u.id, u.email, u.role, u.status, u.created_at, s.plan_id, s.status AS subscription_status, s.expires_at,
     (SELECT COUNT(*) FROM devices d WHERE d.user_id = u.id AND d.revoked = 0) AS active_device_count
     FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id`
  const database = context.env.DB

  const userRows = emailFilter
    ? await database
        .prepare(`${baseQuery} WHERE LOWER(u.email) LIKE ? ORDER BY u.created_at DESC LIMIT 200`)
        .bind(`%${emailFilter}%`)
        .all()
    : await database.prepare(`${baseQuery} ORDER BY u.created_at DESC LIMIT 200`).all()

  return respondSuccess(context, { users: (userRows.results || []).map(toAdminUserSummary) })
})

adminRoutes.patch('/api/admin/users/:id', async (context) => {
  const targetUserId = String(context.req.param('id') ?? '').trim()
  const database = context.env.DB
  const targetUserRow = await database
    .prepare('SELECT id FROM users WHERE id = ?')
    .bind(targetUserId)
    .first()
  if (!targetUserRow) return respondError(context, 'NOT_FOUND', '用户不存在', 404)

  const requestBody = await readJsonBody(context)
  const hasStatusInput = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'status')
  const hasPlanInput = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'planId')
  const hasExpiresAtInput = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'expiresAt')

  const nextStatus = hasStatusInput ? String(requestBody.status ?? '') : null
  if (hasStatusInput && nextStatus !== 'active' && nextStatus !== 'banned') {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  let nextPlanId = null
  if (hasPlanInput) {
    nextPlanId = String(requestBody.planId ?? '').trim()
    const planRow = await database.prepare('SELECT id FROM plans WHERE id = ?').bind(nextPlanId).first()
    if (!planRow) return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  let nextExpiresAt = null
  if (hasExpiresAtInput) {
    nextExpiresAt = toUnixSeconds(requestBody.expiresAt)
    if (requestBody.expiresAt !== null && nextExpiresAt === null) {
      return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
    }
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  if (hasStatusInput) {
    await database
      .prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?')
      .bind(nextStatus, nowSeconds, targetUserId)
      .run()
  }

  if (hasPlanInput || hasExpiresAtInput) {
    const currentSubscriptionRow = await database
      .prepare('SELECT plan_id, expires_at FROM subscriptions WHERE user_id = ?')
      .bind(targetUserId)
      .first()
    const resolvedPlanId = hasPlanInput ? nextPlanId : currentSubscriptionRow?.plan_id ?? FREE_PLAN_ID
    const resolvedExpiresAt = hasExpiresAtInput
      ? nextExpiresAt
      : hasPlanInput && resolvedPlanId !== currentSubscriptionRow?.plan_id
        ? null
        : currentSubscriptionRow?.expires_at ?? null
    await database
      .prepare(
        `INSERT INTO subscriptions (user_id, plan_id, status, expires_at, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, status = excluded.status,
         expires_at = excluded.expires_at, updated_at = excluded.updated_at`
      )
      .bind(targetUserId, resolvedPlanId, 'active', resolvedExpiresAt, nowSeconds)
      .run()
  }

  await writeAuditLog(database, {
    userId: context.get('currentUser')?.id ?? null,
    action: 'admin_update_user',
    ip: readClientIp(context),
    detail: {
      targetUserId,
      status: hasStatusInput ? nextStatus : undefined,
      planId: hasPlanInput ? nextPlanId : undefined,
      expiresAt: hasExpiresAtInput ? nextExpiresAt : undefined
    }
  })

  const updatedUserRow = await database
    .prepare(
      `SELECT u.id, u.email, u.role, u.status, u.created_at, s.plan_id, s.status AS subscription_status, s.expires_at,
       (SELECT COUNT(*) FROM devices d WHERE d.user_id = u.id AND d.revoked = 0) AS active_device_count
       FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id WHERE u.id = ?`
    )
    .bind(targetUserId)
    .first()

  return respondSuccess(context, { user: toAdminUserSummary(updatedUserRow) })
})

adminRoutes.post('/api/admin/codes', async (context) => {
  const requestBody = await readJsonBody(context)
  const planId = String(requestBody?.planId ?? '').trim()
  const days = parseIntegerValue(requestBody?.days)
  const requestedCount = parseIntegerValue(requestBody?.count)
  if (
    !planId ||
    days === null ||
    days < 1 ||
    days > MAXIMUM_REDEEM_DAYS ||
    requestedCount === null ||
    requestedCount < 1 ||
    requestedCount > MAXIMUM_REDEEM_CODE_COUNT
  ) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const database = context.env.DB
  const planRow = await database.prepare('SELECT id FROM plans WHERE id = ?').bind(planId).first()
  if (!planRow) return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)

  const generatedCodes = new Set()
  while (generatedCodes.size < requestedCount) generatedCodes.add(createRedeemCode())

  const nowSeconds = Math.floor(Date.now() / 1000)
  const insertStatements = Array.from(generatedCodes).map((redeemCode) =>
    database
      .prepare(
        'INSERT OR IGNORE INTO redeem_codes (code, plan_id, days, used_by, used_at, created_at) VALUES (?, ?, ?, NULL, NULL, ?)'
      )
      .bind(redeemCode, planId, days, nowSeconds)
  )
  await database.batch(insertStatements)

  await writeAuditLog(database, {
    userId: context.get('currentUser')?.id ?? null,
    action: 'admin_generate_codes',
    ip: readClientIp(context),
    detail: { planId, days, count: requestedCount }
  })

  return respondSuccess(context, { codes: Array.from(generatedCodes), planId, days })
})

const toAdminOfferSummary = (offerRow) => ({
  id: offerRow.id,
  planId: offerRow.plan_id,
  planName: offerRow.plan_name || offerRow.plan_id,
  name: offerRow.name,
  days: Number(offerRow.days),
  amountCents: Number(offerRow.amount_cents),
  currency: offerRow.currency || 'CNY',
  enabled: Number(offerRow.enabled) === 1,
  sortOrder: Number(offerRow.sort_order ?? 0),
  maxProfiles: Number(offerRow.max_profiles ?? 0),
  maxDevices: Number(offerRow.max_devices ?? 0),
  updatedAt: Number(offerRow.updated_at ?? 0)
})

const toAdminOrderSummary = (orderRow) => ({
  orderNo: orderRow.order_no,
  userId: orderRow.user_id,
  userEmail: orderRow.user_email || '',
  offerId: orderRow.offer_id,
  planId: orderRow.plan_id,
  offerName: orderRow.offer_name,
  days: Number(orderRow.days),
  amountCents: Number(orderRow.amount_cents),
  currency: orderRow.currency || 'CNY',
  paymentChannel: orderRow.payment_channel || 'cashier',
  status: orderRow.status,
  providerTradeNo: orderRow.provider_trade_no ?? null,
  paidAt: orderRow.paid_at ?? null,
  grantedAt: orderRow.granted_at ?? null,
  expiresAt: orderRow.expires_at === null || orderRow.expires_at === undefined ? null : Number(orderRow.expires_at),
  closedAt: orderRow.closed_at === null || orderRow.closed_at === undefined ? null : Number(orderRow.closed_at),
  closeReason: orderRow.close_reason ?? null,
  createdAt: Number(orderRow.created_at),
  updatedAt: Number(orderRow.updated_at)
})

adminRoutes.get('/api/admin/offers', async (context) => {
  const offerRows = await context.env.DB
    .prepare(
      `SELECT o.id, o.plan_id, o.name, o.days, o.amount_cents, o.currency, o.enabled, o.sort_order, o.updated_at,
              p.name AS plan_name, p.max_profiles, p.max_devices
       FROM plan_offers o JOIN plans p ON p.id = o.plan_id
       ORDER BY o.sort_order ASC, o.id ASC`
    )
    .all()
  return respondSuccess(context, { offers: (offerRows.results || []).map(toAdminOfferSummary) })
})

adminRoutes.patch('/api/admin/offers/:id', async (context) => {
  const offerId = String(context.req.param('id') ?? '').trim()
  const database = context.env.DB
  const existingOffer = await database
    .prepare(
      `SELECT id, plan_id, name, days, amount_cents, currency, enabled, sort_order
       FROM plan_offers WHERE id = ?`
    )
    .bind(offerId)
    .first()
  if (!existingOffer) return respondError(context, 'NOT_FOUND', '套餐档位不存在', 404)

  const requestBody = await readJsonBody(context)
  const hasName = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'name')
  const hasDays = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'days')
  const hasAmountCents = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'amountCents')
  const hasEnabled = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'enabled')
  const hasSortOrder = Object.prototype.hasOwnProperty.call(requestBody ?? {}, 'sortOrder')

  const nextName = hasName ? String(requestBody.name ?? '').trim().slice(0, 80) : existingOffer.name
  const nextDays = hasDays ? parseIntegerValue(requestBody.days) : Number(existingOffer.days)
  const nextAmountCents = hasAmountCents ? parseIntegerValue(requestBody.amountCents) : Number(existingOffer.amount_cents)
  const nextEnabled = hasEnabled ? (requestBody.enabled ? 1 : 0) : Number(existingOffer.enabled)
  const nextSortOrder = hasSortOrder ? parseIntegerValue(requestBody.sortOrder) : Number(existingOffer.sort_order ?? 0)

  if (
    !nextName ||
    nextDays === null ||
    nextDays < 1 ||
    nextDays > MAXIMUM_REDEEM_DAYS ||
    nextAmountCents === null ||
    nextAmountCents < 1 ||
    nextAmountCents > 100000000 ||
    nextSortOrder === null ||
    nextSortOrder < 0 ||
    nextSortOrder > 9999
  ) {
    return respondError(context, 'INVALID_INPUT', '请求参数不合法', 400)
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  await database
    .prepare(
      `UPDATE plan_offers
       SET name = ?, days = ?, amount_cents = ?, enabled = ?, sort_order = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(nextName, nextDays, nextAmountCents, nextEnabled, nextSortOrder, nowSeconds, offerId)
    .run()

  await writeAuditLog(database, {
    userId: context.get('currentUser')?.id ?? null,
    action: 'admin_update_offer',
    ip: readClientIp(context),
    detail: { offerId, name: nextName, days: nextDays, amountCents: nextAmountCents, enabled: nextEnabled === 1 }
  })

  const updatedOffer = await database
    .prepare(
      `SELECT o.id, o.plan_id, o.name, o.days, o.amount_cents, o.currency, o.enabled, o.sort_order, o.updated_at,
              p.name AS plan_name, p.max_profiles, p.max_devices
       FROM plan_offers o JOIN plans p ON p.id = o.plan_id
       WHERE o.id = ?`
    )
    .bind(offerId)
    .first()

  return respondSuccess(context, { offer: toAdminOfferSummary(updatedOffer) })
})

adminRoutes.get('/api/admin/orders', async (context) => {
  const database = context.env.DB
  const nowSeconds = Math.floor(Date.now() / 1000)
  await expireStalePaymentOrders(database, nowSeconds)
  const statusFilter = String(context.req.query('status') ?? '').trim().toLowerCase()
  const emailFilter = String(context.req.query('email') ?? '').trim().toLowerCase()
  const conditions = []
  const bindings = []
  if (statusFilter && ['pending', 'paid', 'cancelled'].includes(statusFilter)) {
    conditions.push('po.status = ?')
    bindings.push(statusFilter)
  }
  if (emailFilter) {
    conditions.push('LOWER(u.email) LIKE ?')
    bindings.push(`%${emailFilter}%`)
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const query =
    `SELECT po.order_no, po.user_id, po.offer_id, po.plan_id, po.offer_name, po.days, po.amount_cents,
            po.currency, po.payment_channel, po.status, po.provider_trade_no, po.paid_at, po.granted_at,
            po.expires_at, po.closed_at, po.close_reason,
            po.created_at, po.updated_at, u.email AS user_email
     FROM payment_orders po LEFT JOIN users u ON u.id = po.user_id
     ${whereClause}
     ORDER BY po.created_at DESC LIMIT 200`
  const orderRows = bindings.length > 0
    ? await database.prepare(query).bind(...bindings).all()
    : await database.prepare(query).all()

  return respondSuccess(context, { orders: (orderRows.results || []).map(toAdminOrderSummary) })
})

adminRoutes.post('/api/admin/orders/:orderNo/close', async (context) => {
  const orderNo = String(context.req.param('orderNo') ?? '').trim()
  if (!orderNo) return respondError(context, 'NOT_FOUND', '订单不存在', 404)

  const database = context.env.DB
  const loadOrderRow = () =>
    database
      .prepare(
        `SELECT po.order_no, po.user_id, po.offer_id, po.plan_id, po.offer_name, po.days, po.amount_cents,
                po.currency, po.payment_channel, po.status, po.provider_trade_no, po.paid_at, po.granted_at,
                po.expires_at, po.closed_at, po.close_reason,
                po.created_at, po.updated_at, u.email AS user_email
         FROM payment_orders po LEFT JOIN users u ON u.id = po.user_id
         WHERE po.order_no = ?`
      )
      .bind(orderNo)
      .first()

  const nowSeconds = Math.floor(Date.now() / 1000)
  await database
    .prepare(
      `UPDATE payment_orders
       SET status = 'cancelled', closed_at = ?, close_reason = 'expired', updated_at = ?
       WHERE order_no = ? AND status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?`
    )
    .bind(nowSeconds, nowSeconds, orderNo, nowSeconds)
    .run()

  const existingOrderRow = await loadOrderRow()
  if (!existingOrderRow) return respondError(context, 'NOT_FOUND', '订单不存在', 404)
  if (existingOrderRow.status === 'paid') {
    return respondError(context, 'ORDER_NOT_PENDING', '已支付订单不可关闭', 409)
  }
  if (existingOrderRow.status === 'cancelled') {
    return respondSuccess(context, { order: toAdminOrderSummary(existingOrderRow) })
  }

  const closeOrderResult = await database
    .prepare(
      `UPDATE payment_orders
       SET status = 'cancelled', closed_at = ?, close_reason = 'admin_closed', updated_at = ?
       WHERE order_no = ? AND status = 'pending'`
    )
    .bind(nowSeconds, nowSeconds, orderNo)
    .run()

  if (Number(closeOrderResult?.meta?.changes ?? 0) !== 1) {
    const currentOrderRow = await loadOrderRow()
    if (!currentOrderRow) return respondError(context, 'NOT_FOUND', '订单不存在', 404)
    if (currentOrderRow.status === 'paid') {
      return respondError(context, 'ORDER_NOT_PENDING', '已支付订单不可关闭', 409)
    }
    return respondSuccess(context, { order: toAdminOrderSummary(currentOrderRow) })
  }

  await writeAuditLog(database, {
    userId: context.get('currentUser')?.id ?? null,
    action: 'admin_close_order',
    ip: readClientIp(context),
    detail: { orderNo, closeReason: 'admin_closed' }
  })

  const closedOrderRow = await loadOrderRow()
  return respondSuccess(context, { order: toAdminOrderSummary(closedOrderRow) })
})
