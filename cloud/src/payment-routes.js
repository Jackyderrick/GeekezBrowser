import { Hono } from 'hono'
import { allocation, fulfill, inventory, reserve } from './proxy-shop.js'
import { requireAuthenticatedUser } from './auth-middleware.js'
import { writeAuditLog } from './audit-logger.js'
import { randomHex } from './crypto-helpers.js'
import { loadEntitlement, loadSubscriptionSummary } from './entitlement-resolver.js'
import { buildEpaySignature, verifyEpaySignature } from './epay-crypto.js'
import { respondError, respondSuccess } from './json-responses.js'

const SECONDS_PER_DAY = 86400
const ORDER_PREFIX = 'FB'
export const ORDER_TTL_SECONDS = 1800

const PAYMENT_ORDER_COLUMNS = `order_no, user_id, offer_id, plan_id, offer_name, days, amount_cents, currency,
              payment_channel, status, provider_trade_no, paid_at, granted_at,
              expires_at, closed_at, close_reason, created_at, updated_at`

export const expireStalePaymentOrders = async (database, nowSeconds, userId = null) => {
  const expirationTime = Number(nowSeconds)
  if (userId !== null && userId !== undefined && String(userId) !== '') {
    const scopedResult = await database
      .prepare(
        `UPDATE payment_orders
         SET status = 'cancelled', closed_at = ?, close_reason = 'expired', updated_at = ?
         WHERE user_id = ? AND status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?`
      )
      .bind(expirationTime, expirationTime, userId, expirationTime)
      .run()
    return Number(scopedResult?.meta?.changes ?? 0)
  }
  const allUsersResult = await database
    .prepare(
      `UPDATE payment_orders
       SET status = 'cancelled', closed_at = ?, close_reason = 'expired', updated_at = ?
       WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?`
    )
    .bind(expirationTime, expirationTime, expirationTime)
    .run()
  return Number(allUsersResult?.meta?.changes ?? 0)
}

export const PLAN_TIER_RANK = Object.freeze({
  free: 0,
  pro: 1,
  max: 2
})

const CLAIM_ORDER_GRANT_QUERY = `UPDATE payment_orders
SET status = 'paid',
    provider_trade_no = ?,
    paid_at = COALESCE(paid_at, ?),
    granted_at = ?,
    closed_at = NULL,
    close_reason = NULL,
    updated_at = ?
WHERE order_no = ? AND granted_at IS NULL`

let lastOrderGrantStamp = 0

const createOrderGrantStamp = () => {
  const randomOffset = crypto.getRandomValues(new Uint16Array(1))[0] % 1000
  const candidateStamp = Date.now() * 1000 + randomOffset
  lastOrderGrantStamp = candidateStamp > lastOrderGrantStamp ? candidateStamp : lastOrderGrantStamp + 1
  return lastOrderGrantStamp
}

const APPLY_ORDER_SUBSCRIPTION_QUERY = `INSERT INTO subscriptions (user_id, plan_id, status, expires_at, updated_at)
SELECT ?, ?, 'active', ?, ?
WHERE EXISTS (SELECT 1 FROM payment_orders WHERE order_no = ? AND granted_at = ?)
ON CONFLICT(user_id) DO UPDATE SET
  plan_id = excluded.plan_id,
  status = excluded.status,
  expires_at = excluded.expires_at,
  updated_at = excluded.updated_at`

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character] || character)

const readJsonBody = async (context) => {
  try {
    return await context.req.json()
  } catch (parseError) {
    return null
  }
}

const readClientIp = (context) =>
  context.req.header('CF-Connecting-IP') || context.req.header('X-Forwarded-For') || null

const readBatchChanges = (batchResults, statementIndex) => Number(batchResults?.[statementIndex]?.meta?.changes ?? 0)

export const resolvePaymentBaseUrl = (env) => String(env?.PAYMENT_API_BASE ?? '').trim().replace(/\/+$/, '')

export const isPaymentConfigured = (env) =>
  Boolean(resolvePaymentBaseUrl(env) && String(env?.PAYMENT_PID ?? '').trim() && String(env?.PAYMENT_KEY ?? '').trim())

const trustedCheckoutHosts = new Set([
  'api.linqiuscience.com',
  'browser-api.ddda.dpdns.org',
  'geekez-cloud-api.power.workers.dev',
  '127.0.0.1',
  'localhost'
])

export const resolvePublicBaseUrl = (request, env) => {
  const configured = String(env?.PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, '')
  if (configured) return configured
  const { hostname, origin } = new URL(request.url)
  return trustedCheckoutHosts.has(hostname) ? origin : 'https://api.linqiuscience.com'
}

export const buildOrderCheckoutUrl = (request, env, orderNo) => {
  const { hostname, origin } = new URL(request.url)
  const callbackBase = resolvePublicBaseUrl(request, env)
  const checkoutBase = trustedCheckoutHosts.has(hostname) || hostname === new URL(callbackBase).hostname
    ? origin
    : callbackBase
  return `${checkoutBase}/pay/${encodeURIComponent(orderNo)}`
}

const formatAmountYuan = (amountCents) => (Number(amountCents || 0) / 100).toFixed(2)

export const resolveBillingCycle = (offerRow) => {
  const offerId = String(offerRow?.id ?? '').toLowerCase()
  if (offerId.endsWith('_yearly')) return 'yearly'
  if (offerId.endsWith('_quarterly')) return 'quarterly'
  if (offerId.endsWith('_monthly')) return 'monthly'
  const days = Number(offerRow?.days ?? 0)
  if (days >= 300) return 'yearly'
  if (days >= 60) return 'quarterly'
  return 'monthly'
}

export const calculateMonthlyEquivalentFen = (amountCents, days) => {
  const normalizedAmount = Number(amountCents)
  const normalizedDays = Number(days)
  if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) return 0
  if (!Number.isFinite(normalizedDays) || normalizedDays <= 0) return 0
  return Math.round((normalizedAmount * 30) / normalizedDays)
}

const toPublicFreePlan = (planRow) => {
  if (!planRow) return null
  return {
    planId: planRow.id,
    planName: planRow.name,
    maxProfiles: Number(planRow.max_profiles),
    maxDevices: Number(planRow.max_devices),
    allowPlatformR2: Number(planRow.allow_platform_r2) === 1,
    allowByocR2: Number(planRow.allow_byoc_r2) === 1,
    storageQuotaMb: Number(planRow.storage_quota_mb),
    perpetual: true,
    expiresAt: null
  }
}

const toPublicOffer = (row, presentation) => ({
  id: row.id,
  planId: row.plan_id,
  name: row.name,
  days: Number(row.days),
  amountCents: Number(row.amount_cents),
  currency: row.currency || 'CNY',
  enabled: Number(row.enabled) === 1,
  sortOrder: Number(row.sort_order ?? 0),
  planName: row.plan_name || row.plan_id,
  maxProfiles: Number(row.max_profiles ?? 0),
  maxDevices: Number(row.max_devices ?? 0),
  allowPlatformR2: Number(row.allow_platform_r2) === 1,
  storageQuotaMb: Number(row.storage_quota_mb ?? 0),
  billingCycle: presentation.billingCycle,
  monthlyEquivalentFen: presentation.monthlyEquivalentFen,
  discountPercent: presentation.discountPercent
})

export const buildPublicOffers = (offerRows) => {
  const preparedRows = (offerRows || []).map((row) => ({
    row,
    billingCycle: resolveBillingCycle(row),
    monthlyEquivalentFen: calculateMonthlyEquivalentFen(row.amount_cents, row.days)
  }))
  const monthlyBaselineByPlan = new Map()
  preparedRows.forEach((entry) => {
    if (Number(entry.row.enabled) !== 1) return
    if (entry.billingCycle !== 'monthly') return
    if (!monthlyBaselineByPlan.has(entry.row.plan_id)) {
      monthlyBaselineByPlan.set(entry.row.plan_id, entry.monthlyEquivalentFen)
    }
  })
  return preparedRows
    .filter((entry) => Number(entry.row.enabled) === 1)
    .map((entry) => {
      const baselineFen = monthlyBaselineByPlan.get(entry.row.plan_id) ?? entry.monthlyEquivalentFen
      const hasDiscount =
        entry.billingCycle !== 'monthly' && baselineFen > 0 && entry.monthlyEquivalentFen < baselineFen
      const discountPercent = hasDiscount
        ? Math.max(0, Math.round(((baselineFen - entry.monthlyEquivalentFen) * 100) / baselineFen))
        : 0
      return toPublicOffer(entry.row, {
        billingCycle: entry.billingCycle,
        monthlyEquivalentFen: entry.monthlyEquivalentFen,
        discountPercent
      })
    })
}

const toPublicOrder = (request, env, row) => ({
  orderNo: row.order_no,
  offerId: row.offer_id,
  planId: row.plan_id,
  offerName: row.offer_name,
  days: Number(row.days),
  amountCents: Number(row.amount_cents),
  currency: row.currency || 'CNY',
  paymentChannel: row.payment_channel || 'cashier',
  status: row.status,
  providerTradeNo: row.provider_trade_no ?? null,
  paidAt: row.paid_at ?? null,
  grantedAt: row.granted_at ?? null,
  expiresAt: row.expires_at === null || row.expires_at === undefined ? null : Number(row.expires_at),
  closedAt: row.closed_at === null || row.closed_at === undefined ? null : Number(row.closed_at),
  closeReason: row.close_reason ?? null,
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
  checkoutUrl: buildOrderCheckoutUrl(request, env, row.order_no)
})

const buildEpayFields = (request, env, order) => {
  const publicBaseUrl = resolvePublicBaseUrl(request, env)
  const fields = {
    pid: String(env.PAYMENT_PID ?? '').trim(),
    out_trade_no: order.order_no,
    notify_url: `${publicBaseUrl}/api/payment/notify`,
    return_url: `${publicBaseUrl}/api/payment/return?order=${encodeURIComponent(order.order_no)}`,
    name: `外贸指纹浏览器 - ${order.offer_name}`,
    money: formatAmountYuan(order.amount_cents),
    param: order.user_id
  }
  fields.sign = buildEpaySignature(fields, env.PAYMENT_KEY)
  fields.sign_type = 'MD5'
  return fields
}

const renderStatusHtml = (title, heading, message) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(title)}</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f5f9;color:#181d26;font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.card{width:min(420px,calc(100vw - 32px));background:#fff;border:1px solid #e5e8ef;border-radius:16px;padding:28px;text-align:center;box-shadow:0 16px 40px rgba(15,23,42,.08)}
h1{font-size:20px;margin:0 0 10px}
p{color:#4e5969;font-size:14px;line-height:1.65;margin:0}
</style>
</head>
<body>
<main class="card">
<h1>${escapeHtml(heading)}</h1>
<p>${escapeHtml(message)}</p>
</main>
</body>
</html>`

const renderCheckoutRedirectHtml = (paymentBaseUrl, fields, order) => {
  const hiddenInputs = Object.entries(fields)
    .map(([key, value]) => `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`)
    .join('')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>外贸指纹浏览器安全收银台</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f5f9;color:#181d26;font-family:-apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
.card{width:min(420px,calc(100vw - 32px));background:#fff;border:1px solid #e5e8ef;border-radius:16px;padding:28px;text-align:center;box-shadow:0 16px 40px rgba(15,23,42,.08)}
h1{font-size:20px;margin:0 0 10px}
p{color:#4e5969;font-size:14px;line-height:1.6;margin:0 0 18px}
button{border:0;border-radius:10px;background:#2468f2;color:#fff;font-size:15px;font-weight:600;padding:12px 24px;cursor:pointer;width:100%}
</style>
</head>
<body>
<main class="card">
<h1>正在连接外贸指纹浏览器安全收银台</h1>
<p>${escapeHtml(order.offer_name)} · ¥${escapeHtml(formatAmountYuan(order.amount_cents))}，即将自动跳转至支付页面。</p>
<form id="pay" method="post" action="${escapeHtml(paymentBaseUrl)}/submit.php">${hiddenInputs}<button type="submit">立即前往支付</button></form>
</main>
<script>document.getElementById('pay').submit();</script>
</body>
</html>`
}

const resolveNextSubscriptionGrant = (currentSubscription, orderPlanId, orderDays, nowSeconds) => {
  const currentPlanId = currentSubscription?.plan_id || 'free'
  const currentExpiresAt = currentSubscription?.expires_at === null || currentSubscription?.expires_at === undefined
    ? null
    : Number(currentSubscription.expires_at)
  const isCurrentActive =
    currentSubscription?.status === 'active' &&
    currentPlanId !== 'free' &&
    (currentExpiresAt === null || currentExpiresAt > nowSeconds)

  const currentRank = PLAN_TIER_RANK[currentPlanId] ?? 0
  const incomingRank = PLAN_TIER_RANK[orderPlanId] ?? 0
  const durationSeconds = Number(orderDays) * SECONDS_PER_DAY

  if (isCurrentActive && currentRank === incomingRank) {
    return {
      planId: currentPlanId,
      expiresAt: currentExpiresAt === null ? null : currentExpiresAt + durationSeconds
    }
  }

  if (isCurrentActive && currentRank > incomingRank) {
    return {
      planId: currentPlanId,
      expiresAt: currentExpiresAt === null ? null : currentExpiresAt + durationSeconds
    }
  }

  return {
    planId: orderPlanId,
    expiresAt: nowSeconds + durationSeconds
  }
}

const notifyOrderPaidAlert = async (env, order, userEmail, nextExpiresAt) => {
  const webhookUrl = String(env?.ALERT_WEBHOOK_URL ?? '').trim()
  if (!webhookUrl) return
  try {
    const webhookKey = String(env?.ALERT_WEBHOOK_KEY ?? '').trim()
    const isVoceChat = Boolean(webhookKey && webhookUrl.includes('/api/bot/send_to_'))
    const expiresLabel = nextExpiresAt ? new Date(Number(nextExpiresAt) * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : '永久'
    const payload = isVoceChat
      ? `**外贸指纹浏览器新订单支付成功**\n- 金额：**¥${formatAmountYuan(order.amount_cents)} ${order.currency || 'CNY'}**\n- 套餐：${order.offer_name}（${order.days}天）\n- 用户：${userEmail}\n- 订单号：\`${order.order_no}\`\n- 到期至：${expiresLabel}`
      : JSON.stringify({
          event: 'browser_order_paid',
          orderNo: order.order_no,
          planId: order.plan_id,
          offerId: order.offer_id,
          amountCents: order.amount_cents,
          currency: order.currency || 'CNY',
          email: userEmail
        })
    await fetch(webhookUrl, {
      method: 'POST',
      headers: isVoceChat
        ? { 'content-type': 'text/markdown', 'x-api-key': webhookKey }
        : { 'content-type': 'application/json' },
      body: payload,
      signal: AbortSignal.timeout(5000)
    })
  } catch (notifyError) {
    console.error('[geekez-cloud-api] order alert failed:', notifyError?.message || notifyError)
  }
}

const readCallbackValues = async (request) => {
  if (request.method === 'POST') {
    const contentType = String(request.headers.get('content-type') || '').toLowerCase()
    if (contentType.includes('application/json')) {
      const parsed = await request.json().catch(() => ({}))
      return Object.fromEntries(Object.entries(parsed || {}).map(([key, value]) => [key, String(value ?? '')]))
    }
    const formData = await request.formData()
    return Object.fromEntries(Array.from(formData.entries(), ([key, value]) => [key, String(value)]))
  }
  return Object.fromEntries(new URL(request.url).searchParams.entries())
}

const handlePaymentNotify = async (context) => {
  const env = context.env
  if (!isPaymentConfigured(env)) return context.text('fail', 503)

  let values
  try {
    values = await readCallbackValues(context.req.raw)
  } catch (parseError) {
    return context.text('fail', 400)
  }

  if (String(values.pid ?? '').trim() !== String(env.PAYMENT_PID ?? '').trim()) {
    return context.text('fail', 400)
  }
  if (!verifyEpaySignature(values, env.PAYMENT_KEY)) {
    return context.text('fail', 400)
  }

  const orderNo = String(values.out_trade_no ?? '').trim()
  if (orderNo.startsWith('PX') && env.PROXY_INTERNAL_AUTH) {
    try {
      await fulfill(env, values)
      return context.text('success')
    } catch {
      return context.text('fail', 400)
    }
  }
  if (!orderNo.startsWith(ORDER_PREFIX)) {
    return context.text('fail', 404)
  }

  const database = env.DB
  const orderRow = await database
    .prepare(
      `SELECT order_no, user_id, offer_id, plan_id, offer_name, days, amount_cents, currency,
              payment_channel, status, provider_trade_no, paid_at, granted_at, created_at, updated_at
       FROM payment_orders WHERE order_no = ?`
    )
    .bind(orderNo)
    .first()
  if (!orderRow) return context.text('fail', 404)

  const tradeStatus = String(values.trade_status ?? '').trim().toUpperCase()
  const fallbackStatus = String(values.status ?? '').trim().toLowerCase()
  const isPaidCallback = tradeStatus === 'TRADE_SUCCESS' || fallbackStatus === 'paid'
  const paidMoney = Number(values.money)
  const expectedYuan = formatAmountYuan(orderRow.amount_cents)
  if (
    !isPaidCallback ||
    !Number.isFinite(paidMoney) ||
    Math.round(paidMoney * 100) !== Number(orderRow.amount_cents) ||
    paidMoney.toFixed(2) !== expectedYuan
  ) {
    return context.text('fail', 400)
  }

  if (orderRow.granted_at !== null && orderRow.granted_at !== undefined) {
    return context.text('success', 200)
  }

  const userRow = await database
    .prepare('SELECT id, email, status FROM users WHERE id = ?')
    .bind(orderRow.user_id)
    .first()
  if (!userRow) return context.text('fail', 404)

  const nowSeconds = Math.floor(Date.now() / 1000)
  const providerTradeNo = String(values.trade_no ?? '').trim() || null

  if (userRow.status === 'banned') {
    await database
      .prepare(
        `UPDATE payment_orders
         SET status = 'paid', provider_trade_no = COALESCE(?, provider_trade_no),
             paid_at = COALESCE(paid_at, ?), closed_at = NULL, close_reason = NULL, updated_at = ?
         WHERE order_no = ? AND status != 'paid'`
      )
      .bind(providerTradeNo, nowSeconds, nowSeconds, orderRow.order_no)
      .run()
    await writeAuditLog(database, {
      userId: userRow.id,
      action: 'payment_for_banned_user',
      ip: readClientIp(context),
      detail: { orderNo: orderRow.order_no, providerTradeNo }
    })
    return context.text('success', 200)
  }

  const currentSubscription = await database
    .prepare('SELECT plan_id, status, expires_at FROM subscriptions WHERE user_id = ?')
    .bind(userRow.id)
    .first()
  const nextGrant = resolveNextSubscriptionGrant(currentSubscription, orderRow.plan_id, orderRow.days, nowSeconds)
  const grantStamp = createOrderGrantStamp()

  const batchResults = await database.batch([
    database
      .prepare(CLAIM_ORDER_GRANT_QUERY)
      .bind(providerTradeNo, nowSeconds, grantStamp, nowSeconds, orderRow.order_no),
    database
      .prepare(APPLY_ORDER_SUBSCRIPTION_QUERY)
      .bind(userRow.id, nextGrant.planId, nextGrant.expiresAt, nowSeconds, orderRow.order_no, grantStamp)
  ])

  if (readBatchChanges(batchResults, 0) !== 1) {
    const refreshedOrder = await database
      .prepare('SELECT granted_at FROM payment_orders WHERE order_no = ?')
      .bind(orderRow.order_no)
      .first()
    if (refreshedOrder?.granted_at !== null && refreshedOrder?.granted_at !== undefined) {
      return context.text('success', 200)
    }
    return context.text('fail', 500)
  }

  await writeAuditLog(database, {
    userId: userRow.id,
    action: 'order_paid',
    ip: readClientIp(context),
    detail: {
      orderNo: orderRow.order_no,
      offerId: orderRow.offer_id,
      planId: nextGrant.planId,
      days: orderRow.days,
      amountCents: orderRow.amount_cents,
      providerTradeNo,
      expiresAt: nextGrant.expiresAt
    }
  })

  const alertTask = notifyOrderPaidAlert(env, orderRow, userRow.email, nextGrant.expiresAt)
  let executionCtx = null
  try {
    executionCtx = context.executionCtx
  } catch (contextError) {
    executionCtx = null
  }
  if (executionCtx && typeof executionCtx.waitUntil === 'function') {
    executionCtx.waitUntil(alertTask)
  } else {
    await alertTask
  }

  return context.text('success', 200)
}

export const paymentRoutes = new Hono()

paymentRoutes.use('/api/proxy-shop/*', requireAuthenticatedUser)
paymentRoutes.use('/api/proxy-shop/*', async (context, next) => {
  context.header('Cache-Control', 'no-store')
  if (!context.env.PROXY_INTERNAL_AUTH) return respondError(context, 'DISABLED', '未启用', 503)
  await next()
})

paymentRoutes.post('/api/proxy-shop/orders', async context => {
  if (!isPaymentConfigured(context.env)) return respondError(context, 'PAYMENT_NOT_CONFIGURED', '未启用', 503)
  try {
    const id = await reserve(context.env, context.get('currentUser').id, await readJsonBody(context))
    return respondSuccess(context, { id, checkoutUrl: new URL('/pay/proxy/' + id, resolvePublicBaseUrl(context.req.raw, context.env)).href })
  } catch (error) {
    const code = ['OUT_OF_STOCK', 'OWNER_MISMATCH', 'GRACE_EXPIRED', 'ORDER_CONFLICT'].includes(error.message) ? error.message : 'ORDER_FAILED'
    return respondError(context, code, '无法下单', 409)
  }
})

paymentRoutes.get('/api/proxy-shop/items/:id', async context => {
  try {
    return respondSuccess(context, await allocation(context.env, context.get('currentUser').id, context.req.param('id'), true))
  } catch {
    return respondError(context, 'UNAVAILABLE', '代理不可用', 403)
  }
})

paymentRoutes.get('/api/proxy-shop/state', async context => {
  const user = context.get('currentUser').id
  const database = context.env.DB
  const { results: orders } = await database.prepare(`SELECT id,amount,quantity,days,deadline,
    CASE WHEN status='pending' AND deadline<=? THEN 'expired' ELSE status END AS status
    FROM proxy_orders WHERE user_id=? ORDER BY deadline DESC`).bind(Date.now(), user).all()
  const { results } = await database.prepare(`SELECT DISTINCT allocation_id FROM proxy_allocations a
    JOIN proxy_orders o ON o.id=a.parent_id WHERE o.user_id=? AND a.status='fulfilled'`).bind(user).all()
  try {
    const stock = await inventory(context.env, 'inventory?skuCode=us_res_static')
    const available = stock.items.find(item => item.skuCode === 'us_res_static' && item.countryCode === 'US')?.availableCount || 0
    const items = await Promise.all(results.map(row => allocation(context.env, user, row.allocation_id)))
    return respondSuccess(context, { regions: [{ region: 'US', available }], orders, items })
  } catch {
    return respondError(context, 'UNAVAILABLE', '库存不可用', 503)
  }
})

paymentRoutes.get('/pay/proxy/:id', async context => {
  if (!context.env.PROXY_INTERNAL_AUTH || !isPaymentConfigured(context.env)) return context.text('Disabled', 503)
  const order = await context.env.DB.prepare(`SELECT id AS order_no,user_id,amount AS amount_cents,'美国静态住宅代理' AS offer_name
    FROM proxy_orders WHERE id=? AND status='pending' AND deadline>?`).bind(context.req.param('id'), Date.now()).first()
  if (!order) return context.text('Unavailable', 410)
  const fields = buildEpayFields(context.req.raw, context.env, order)
  return context.html(renderCheckoutRedirectHtml(resolvePaymentBaseUrl(context.env), fields, order))
})

paymentRoutes.use('/api/orders', requireAuthenticatedUser)
paymentRoutes.use('/api/orders/*', requireAuthenticatedUser)

paymentRoutes.get('/api/plans', async (context) => {
  const offerRows = await context.env.DB
    .prepare(
      `SELECT o.id, o.plan_id, o.name, o.days, o.amount_cents, o.currency, o.enabled, o.sort_order,
              p.name AS plan_name, p.max_profiles, p.max_devices, p.allow_platform_r2, p.storage_quota_mb
       FROM plan_offers o JOIN plans p ON p.id = o.plan_id
       ORDER BY o.sort_order ASC, o.id ASC`
    )
    .all()
  const freePlanRow = await context.env.DB
    .prepare(
      'SELECT id, name, max_profiles, max_devices, allow_platform_r2, allow_byoc_r2, storage_quota_mb FROM plans WHERE id = ?'
    )
    .bind('free')
    .first()

  return respondSuccess(context, {
    paymentConfigured: isPaymentConfigured(context.env),
    freePlan: toPublicFreePlan(freePlanRow),
    offers: buildPublicOffers(offerRows.results || [])
  })
})

paymentRoutes.post('/api/orders', async (context) => {
  if (!isPaymentConfigured(context.env)) {
    return respondError(context, 'PAYMENT_NOT_CONFIGURED', '线上收银通道尚未配置，请先使用卡密兑换或联系管理员', 503)
  }

  const currentUser = context.get('currentUser')
  const requestBody = await readJsonBody(context)
  const offerId = String(requestBody?.offerId ?? '').trim()
  if (!offerId) {
    return respondError(context, 'INVALID_INPUT', '请选择套餐档位', 400)
  }

  const database = context.env.DB
  const offerRow = await database
    .prepare(
      `SELECT id, plan_id, name, days, amount_cents, currency, enabled
       FROM plan_offers WHERE id = ? AND enabled = 1`
    )
    .bind(offerId)
    .first()
  if (!offerRow) {
    return respondError(context, 'OFFER_NOT_FOUND', '所选套餐不可用', 404)
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  const currentSubscription = await database
    .prepare('SELECT plan_id, status, expires_at FROM subscriptions WHERE user_id = ?')
    .bind(currentUser.id)
    .first()
  const currentPlanId = currentSubscription?.plan_id || 'free'
  const currentExpiresAt = currentSubscription?.expires_at === null || currentSubscription?.expires_at === undefined
    ? null
    : Number(currentSubscription.expires_at)
  const isCurrentActive =
    currentSubscription?.status === 'active' &&
    currentPlanId !== 'free' &&
    (currentExpiresAt === null || currentExpiresAt > nowSeconds)
  if (isCurrentActive && (PLAN_TIER_RANK[currentPlanId] ?? 0) > (PLAN_TIER_RANK[offerRow.plan_id] ?? 0)) {
    return respondError(context, 'DOWNGRADE_NOT_ALLOWED', '当前高阶套餐尚未到期，暂不支持购买低阶套餐', 409)
  }

  await expireStalePaymentOrders(database, nowSeconds, currentUser.id)

  const orderNo = `${ORDER_PREFIX}${Date.now()}${randomHex(4).toUpperCase()}`
  const expiresAt = nowSeconds + ORDER_TTL_SECONDS
  const insertResult = await database
    .prepare(
      `INSERT INTO payment_orders (
         order_no, user_id, offer_id, plan_id, offer_name, days, amount_cents, currency,
         payment_channel, status, provider_trade_no, paid_at, granted_at, expires_at, created_at, updated_at
       )
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'cashier', 'pending', NULL, NULL, NULL, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM payment_orders
         WHERE user_id = ? AND offer_id = ? AND status = 'pending'
           AND expires_at IS NOT NULL AND expires_at > ?
       )`
    )
    .bind(
      orderNo,
      currentUser.id,
      offerRow.id,
      offerRow.plan_id,
      offerRow.name,
      Number(offerRow.days),
      Number(offerRow.amount_cents),
      offerRow.currency || 'CNY',
      expiresAt,
      nowSeconds,
      nowSeconds,
      currentUser.id,
      offerRow.id,
      nowSeconds
    )
    .run()

  if (Number(insertResult?.meta?.changes ?? 0) === 0) {
    const pendingRow = await database
      .prepare(
        `SELECT ${PAYMENT_ORDER_COLUMNS}
         FROM payment_orders
         WHERE user_id = ? AND offer_id = ? AND status = 'pending'
           AND expires_at IS NOT NULL AND expires_at > ?
         ORDER BY created_at DESC, order_no DESC
         LIMIT 1`
      )
      .bind(currentUser.id, offerRow.id, nowSeconds)
      .first()
    if (!pendingRow) {
      return respondError(context, 'ORDER_CONFLICT', '订单状态已变化，请重试', 409)
    }
    return respondSuccess(context, { order: toPublicOrder(context.req.raw, context.env, pendingRow) }, 200)
  }

  await writeAuditLog(database, {
    userId: currentUser.id,
    action: 'order_create',
    ip: readClientIp(context),
    detail: {
      orderNo,
      offerId: offerRow.id,
      planId: offerRow.plan_id,
      days: Number(offerRow.days),
      amountCents: Number(offerRow.amount_cents)
    }
  })

  const createdRow = await database
    .prepare(
      `SELECT ${PAYMENT_ORDER_COLUMNS}
       FROM payment_orders WHERE order_no = ?`
    )
    .bind(orderNo)
    .first()

  return respondSuccess(context, { order: toPublicOrder(context.req.raw, context.env, createdRow) }, 201)
})

paymentRoutes.get('/api/orders', async (context) => {
  const currentUser = context.get('currentUser')
  const database = context.env.DB
  const nowSeconds = Math.floor(Date.now() / 1000)
  await expireStalePaymentOrders(database, nowSeconds, currentUser.id)

  const rawLimit = String(context.req.query('limit') ?? '').trim()
  const parsedLimit = /^\d+$/.test(rawLimit) ? Number(rawLimit) : Number.NaN
  const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(parsedLimit, 50) : 20
  const orderRows = await database
    .prepare(
      `SELECT ${PAYMENT_ORDER_COLUMNS}
       FROM payment_orders
       WHERE user_id = ?
       ORDER BY created_at DESC, order_no DESC
       LIMIT ?`
    )
    .bind(currentUser.id, limit)
    .all()

  return respondSuccess(context, {
    orders: (orderRows.results || []).map((row) => toPublicOrder(context.req.raw, context.env, row))
  })
})

paymentRoutes.get('/api/orders/:orderNo', async (context) => {
  const currentUser = context.get('currentUser')
  const orderNo = String(context.req.param('orderNo') ?? '').trim()
  if (!orderNo) return respondError(context, 'INVALID_INPUT', '订单号无效', 400)

  const database = context.env.DB
  const nowSeconds = Math.floor(Date.now() / 1000)
  await expireStalePaymentOrders(database, nowSeconds, currentUser.id)

  const orderRow = await database
    .prepare(
      `SELECT ${PAYMENT_ORDER_COLUMNS}
       FROM payment_orders WHERE order_no = ? AND user_id = ?`
    )
    .bind(orderNo, currentUser.id)
    .first()
  if (!orderRow) return respondError(context, 'NOT_FOUND', '订单不存在', 404)

  return respondSuccess(context, {
    order: toPublicOrder(context.req.raw, context.env, orderRow),
    subscription: await loadSubscriptionSummary(database, currentUser.id),
    entitlement: await loadEntitlement(database, currentUser.id)
  })
})

paymentRoutes.get('/pay/:orderNo', async (context) => {
  const orderNo = String(context.req.param('orderNo') ?? '').trim()
  const orderRow = orderNo
    ? await context.env.DB
        .prepare(
          `SELECT order_no, user_id, offer_id, plan_id, offer_name, days, amount_cents, currency,
                  status, expires_at, close_reason
           FROM payment_orders WHERE order_no = ?`
        )
        .bind(orderNo)
        .first()
    : null

  context.header('Content-Type', 'text/html; charset=utf-8')
  context.header('Cache-Control', 'no-store')

  if (!orderRow) {
    return context.body(renderStatusHtml('订单不存在', '订单不存在', '未找到对应订单，请返回外贸指纹浏览器重新发起支付。'), 404)
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  if (
    orderRow.status === 'pending' &&
    orderRow.expires_at !== null &&
    orderRow.expires_at !== undefined &&
    Number(orderRow.expires_at) <= nowSeconds
  ) {
    const expiryUpdateResult = await context.env.DB
      .prepare(
        `UPDATE payment_orders
         SET status = 'cancelled', closed_at = ?, close_reason = 'expired', updated_at = ?
         WHERE order_no = ? AND status = 'pending'`
      )
      .bind(nowSeconds, nowSeconds, orderRow.order_no)
      .run()
    if (Number(expiryUpdateResult?.meta?.changes ?? 0) === 1) {
      orderRow.status = 'cancelled'
      orderRow.close_reason = 'expired'
    } else {
      const refreshedOrderRow = await context.env.DB
        .prepare('SELECT status, close_reason FROM payment_orders WHERE order_no = ?')
        .bind(orderRow.order_no)
        .first()
      if (refreshedOrderRow) {
        orderRow.status = refreshedOrderRow.status
        orderRow.close_reason = refreshedOrderRow.close_reason
      }
    }
  }

  if (orderRow.status === 'paid') {
    return context.body(renderStatusHtml('支付已完成', '支付已完成', '该订单已支付成功，请返回外贸指纹浏览器查看最新套餐权益。'), 200)
  }
  if (orderRow.status === 'cancelled') {
    const isExpired = orderRow.close_reason === 'expired'
    const title = isExpired ? '订单已过期' : '订单已关闭'
    const message = isExpired
      ? '订单已超过支付时限，请返回外贸指纹浏览器重新下单。'
      : '订单已关闭，请返回外贸指纹浏览器重新下单。'
    return context.body(renderStatusHtml(title, title, message), 410)
  }
  if (!isPaymentConfigured(context.env)) {
    return context.body(renderStatusHtml('收银通道未配置', '收银通道尚未配置', '管理员尚未配置支付密钥，请稍后再试或使用卡密兑换。'), 503)
  }

  const fields = buildEpayFields(context.req.raw, context.env, orderRow)
  return context.body(renderCheckoutRedirectHtml(resolvePaymentBaseUrl(context.env), fields, orderRow), 200)
})

paymentRoutes.get('/api/payment/notify', handlePaymentNotify)
paymentRoutes.post('/api/payment/notify', handlePaymentNotify)

paymentRoutes.get('/api/payment/return', async (context) => {
  const orderNo = String(context.req.query('order') ?? '').trim()
  if (orderNo.startsWith('PX') && context.env.PROXY_INTERNAL_AUTH) {
    context.header('Cache-Control', 'no-store')
    return context.html(renderStatusHtml('代理订单', '请返回客户端', '请在代理订单中查看支付和交付状态。'))
  }
  const orderRow = orderNo
    ? await context.env.DB
        .prepare('SELECT status FROM payment_orders WHERE order_no = ?')
        .bind(orderNo)
        .first()
    : null
  const isPaid = orderRow?.status === 'paid'

  context.header('Content-Type', 'text/html; charset=utf-8')
  context.header('Cache-Control', 'no-store')
  return context.body(
    renderStatusHtml(
      isPaid ? '支付已确认' : '支付处理中',
      isPaid ? '支付已确认' : '支付处理中',
      isPaid
        ? '套餐权益已自动开通，请返回外贸指纹浏览器客户端查看最新配额。'
        : '若您已完成支付，请稍候片刻返回外贸指纹浏览器客户端点击“刷新权益”。'
    ),
    200
  )
})
