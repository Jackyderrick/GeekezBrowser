import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import workerApp from '../src/index.js'
import { buildEpaySignature, md5Hex } from '../src/epay-crypto.js'
import { buildPublicOffers } from '../src/payment-routes.js'
import { verifyShop } from './verify-proxy-shop.mjs'

const BASE_URL = 'https://api.linqiuscience.com'
const JWT_SECRET = 'test-jwt-secret-key-for-payment-flow-suite-2026'
const ADMIN_BOOTSTRAP_TOKEN = 'test-bootstrap-token-payment'
const PAYMENT_API_BASE = 'https://pay.example.test'
const PAYMENT_PID = '10086'
const PAYMENT_KEY = 'epay-secret-key-123456'

const testDirectory = path.dirname(fileURLToPath(import.meta.url))
const migrationsDirectory = path.join(testDirectory, '..', 'migrations')

let checkCount = 0
let failureCount = 0

const reportCheck = (passed, label, detail) => {
  checkCount += 1
  if (!passed) failureCount += 1
  console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`)
}

const expectValue = (label, actualValue, expectedValue) => {
  reportCheck(
    actualValue === expectedValue,
    label,
    `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
  )
}

const createD1MemoryAdapter = () => {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON;')
  const migrationFiles = fs.readdirSync(migrationsDirectory).filter((file) => file.endsWith('.sql')).sort()
  for (const file of migrationFiles) {
    sqlite.exec(fs.readFileSync(path.join(migrationsDirectory, file), 'utf8'))
  }

  const wrapStatement = (sql, boundArgs = []) => ({
    bind(...args) {
      return wrapStatement(sql, args)
    },
    async first() {
      const row = sqlite.prepare(sql).get(...boundArgs)
      return row === undefined ? null : row
    },
    async all() {
      const results = sqlite.prepare(sql).all(...boundArgs)
      return { results }
    },
    async run() {
      const info = sqlite.prepare(sql).run(...boundArgs)
      return { meta: { changes: Number(info.changes ?? 0) } }
    },
    executeSync() {
      const info = sqlite.prepare(sql).run(...boundArgs)
      return { meta: { changes: Number(info.changes ?? 0) } }
    }
  })

  return {
    sqlite,
    prepare(sql) {
      return wrapStatement(sql)
    },
    async batch(statements) {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map((statement) => statement.executeSync())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    }
  }
}

const database = createD1MemoryAdapter()

const createEnv = (overrides = {}) => ({
  DB: database,
  JWT_SECRET,
  ADMIN_BOOTSTRAP_TOKEN,
  PUBLIC_BASE_URL: BASE_URL,
  PAYMENT_API_BASE,
  PAYMENT_PID,
  PAYMENT_KEY,
  ...overrides
})

const callWorker = async (pathname, options = {}) => {
  const headers = { ...(options.headers || {}) }
  let body
  if (options.jsonBody !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.jsonBody)
  } else if (options.formBody !== undefined) {
    const form = new URLSearchParams()
    for (const [key, value] of Object.entries(options.formBody)) form.set(key, String(value))
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    body = form.toString()
  }
  const request = new Request(`${options.origin ?? BASE_URL}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body
  })
  const response = await workerApp.fetch(request, options.env || createEnv())
  const contentType = response.headers.get('content-type') || ''
  const text = await response.text()
  const json = contentType.includes('application/json') && text.length > 0 ? JSON.parse(text) : null
  return { status: response.status, headers: response.headers, text, json }
}

const main = async () => {
  expectValue('md5 rfc1321 empty vector', md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e')
  expectValue('md5 rfc1321 abc vector', md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72')

  const registerRes = await callWorker('/api/auth/register', {
    method: 'POST',
    jsonBody: {
      email: 'buyer@example.com',
      password: 'Password123!',
      deviceId: 'dev-buyer-1',
      deviceName: 'Buyer PC',
      os: 'win32'
    }
  })
  expectValue('register buyer status', registerRes.status, 200)
  const buyerUserId = registerRes.json?.data?.user?.id || ''
  expectValue('registered buyer starts on free plan', registerRes.json?.data?.entitlement?.planId, 'free')
  expectValue('free plan grants 3 profiles', registerRes.json?.data?.entitlement?.maxProfiles, 3)
  expectValue('free plan grants 1 device', registerRes.json?.data?.entitlement?.maxDevices, 1)
  expectValue('free plan has no expiry date', registerRes.json?.data?.entitlement?.expiresAt, null)
  const buyerToken = registerRes.json?.data?.accessToken || ''
  const buyerHeaders = { Authorization: `Bearer ${buyerToken}` }
  if (process.env.LOCAL_PROXY_HUB) {
    const { verifyLocalHub } = await import('./verify-local-hub.mjs')
    database.sqlite.exec('SAVEPOINT local_hub')
    try {
      await verifyLocalHub(callWorker, createEnv({ PROXY_INTERNAL_AUTH: crypto.randomUUID() }), buyerHeaders)
    } finally {
      database.sqlite.exec('ROLLBACK TO local_hub; RELEASE local_hub')
    }
  }
  await verifyShop(callWorker, createEnv({ PROXY_INTERNAL_AUTH: crypto.randomUUID() }), buyerHeaders)

  const bootstrapAdmin = await callWorker('/api/admin/bootstrap', {
    method: 'POST',
    headers: { 'X-Admin-Bootstrap-Token': ADMIN_BOOTSTRAP_TOKEN },
    jsonBody: { email: 'admin@example.com', password: 'AdminPassword123!' }
  })
  expectValue('bootstrap admin status', bootstrapAdmin.status, 200)

  const adminLogin = await callWorker('/api/auth/login', {
    method: 'POST',
    jsonBody: {
      email: 'admin@example.com',
      password: 'AdminPassword123!',
      deviceId: 'admin-console',
      deviceName: 'Admin Console',
      os: 'Web'
    }
  })
  expectValue('admin login status', adminLogin.status, 200)
  const adminHeaders = { Authorization: `Bearer ${adminLogin.json?.data?.accessToken || ''}` }

  const plansUnconfigured = await callWorker('/api/plans', {
    env: createEnv({ PAYMENT_API_BASE: '', PAYMENT_PID: '', PAYMENT_KEY: '' })
  })
  expectValue('plans unconfigured status', plansUnconfigured.status, 200)
  expectValue('plans unconfigured flag', plansUnconfigured.json?.data?.paymentConfigured, false)
  expectValue('plans count', plansUnconfigured.json?.data?.offers?.length, 6)
  const publicFreePlan = plansUnconfigured.json?.data?.freePlan
  expectValue('plans expose free plan id', publicFreePlan?.planId, 'free')
  expectValue('plans expose free plan 3 profiles', publicFreePlan?.maxProfiles, 3)
  expectValue('plans expose free plan 1 device', publicFreePlan?.maxDevices, 1)
  expectValue('plans expose free plan perpetual flag', publicFreePlan?.perpetual, true)
  expectValue('plans expose free plan null expiry', publicFreePlan?.expiresAt, null)
  const initialOffers = plansUnconfigured.json?.data?.offers || []
  const findPublicOffer = (offerList, offerId) => offerList.find((item) => item.id === offerId)
  const initialProMonthly = findPublicOffer(initialOffers, 'pro_monthly')
  const initialProQuarterly = findPublicOffer(initialOffers, 'pro_quarterly')
  const initialProYearly = findPublicOffer(initialOffers, 'pro_yearly')
  const initialMaxYearly = findPublicOffer(initialOffers, 'max_yearly')
  expectValue('pro monthly billing cycle', initialProMonthly?.billingCycle, 'monthly')
  expectValue('pro monthly equivalent fen', initialProMonthly?.monthlyEquivalentFen, 2900)
  expectValue('pro monthly discount percent', initialProMonthly?.discountPercent, 0)
  expectValue('pro quarterly billing cycle', initialProQuarterly?.billingCycle, 'quarterly')
  expectValue('pro quarterly equivalent fen', initialProQuarterly?.monthlyEquivalentFen, 2633)
  expectValue('pro quarterly discount percent', initialProQuarterly?.discountPercent, 9)
  expectValue('pro yearly billing cycle', initialProYearly?.billingCycle, 'yearly')
  expectValue('pro yearly equivalent fen', initialProYearly?.monthlyEquivalentFen, 2458)
  expectValue('pro yearly discount percent', initialProYearly?.discountPercent, 15)
  expectValue('max yearly equivalent fen', initialMaxYearly?.monthlyEquivalentFen, 8211)
  expectValue('max yearly discount percent', initialMaxYearly?.discountPercent, 17)
  const adminConsoleRes = await callWorker('/admin')
  expectValue('admin console status', adminConsoleRes.status, 200)
  reportCheck(adminConsoleRes.text.includes('运营就绪状态'), 'admin console includes readiness panel')
  reportCheck(adminConsoleRes.text.includes('永久免费'), 'admin console mentions perpetual free tier')
  reportCheck(adminConsoleRes.text.includes('PAYMENT_API_BASE'), 'admin console lists payment secrets')

  const unconfiguredOrder = await callWorker('/api/orders', {
    method: 'POST',
    headers: buyerHeaders,
    jsonBody: { offerId: 'pro_monthly' },
    env: createEnv({ PAYMENT_API_BASE: '', PAYMENT_PID: '', PAYMENT_KEY: '' })
  })
  expectValue('create order unconfigured status', unconfiguredOrder.status, 503)
  expectValue('create order unconfigured code', unconfiguredOrder.json?.error?.code, 'PAYMENT_NOT_CONFIGURED')

  const plansConfigured = await callWorker('/api/plans')
  expectValue('plans configured flag', plansConfigured.json?.data?.paymentConfigured, true)

  const createProOrder = await callWorker('/api/orders', {
    method: 'POST',
    headers: buyerHeaders,
    jsonBody: { offerId: 'pro_monthly' }
  })
  expectValue('create pro_monthly order status', createProOrder.status, 201)
  const proOrder = createProOrder.json?.data?.order
  reportCheck(String(proOrder?.orderNo || '').startsWith('FB'), 'order number starts with FB', proOrder?.orderNo)
  expectValue('order amount frozen', proOrder?.amountCents, 2900)
  expectValue('order checkoutUrl custom domain', proOrder?.checkoutUrl, `${BASE_URL}/pay/${proOrder?.orderNo}`)

  const payPageRes = await callWorker(`/pay/${encodeURIComponent(proOrder.orderNo)}`)
  expectValue('pay redirect page status', payPageRes.status, 200)
  reportCheck(payPageRes.text.includes(`action="${PAYMENT_API_BASE}/submit.php"`), 'pay page targets submit.php')
  const checkCallbacks = (html, origin, orderNo) => {
    reportCheck(html.includes(`name="notify_url" value="${BASE_URL}/api/payment/notify"`), `${origin} notify_url`)
    reportCheck(html.includes(`name="return_url" value="${BASE_URL}/api/payment/return?order=${orderNo}"`), `${origin} return_url`)
  }
  checkCallbacks(payPageRes.text, BASE_URL, proOrder.orderNo)
  const legacyOrigin = 'https://browser-api.ddda.dpdns.org'
  for (const [origin, expectedOrigin, offerId] of [
    [legacyOrigin, legacyOrigin, 'pro_quarterly'],
    ['https://evil.example', BASE_URL, 'pro_yearly']
  ]) {
    const created = await callWorker('/api/orders', {
      origin,
      method: 'POST',
      headers: buyerHeaders,
      jsonBody: { offerId }
    })
    expectValue(`${origin} create status`, created.status, 201)
    const order = created.json.data.order
    const expectedUrl = `${expectedOrigin}/pay/${order.orderNo}`
    expectValue(`${origin} checkoutUrl`, order.checkoutUrl, expectedUrl)
    const detail = await callWorker(`/api/orders/${order.orderNo}`, { origin, headers: buyerHeaders })
    expectValue(`${origin} detail checkoutUrl`, detail.json?.data?.order?.checkoutUrl, expectedUrl)
    if (origin === legacyOrigin) {
      const reused = await callWorker('/api/orders', {
        origin, method: 'POST', headers: buyerHeaders, jsonBody: { offerId }
      })
      expectValue('legacy pending order checkoutUrl', reused.json?.data?.order?.checkoutUrl, expectedUrl)
      const page = await callWorker(`/pay/${order.orderNo}`, { origin })
      checkCallbacks(page.text, origin, order.orderNo)
    }
  }
  reportCheck(payPageRes.text.includes('name="sign_type" value="MD5"'), 'pay page includes MD5 sign_type')
  reportCheck(!payPageRes.text.includes('name="type"'), 'aggregated cashier omits type field')

  const buildNotifyPayload = (orderNo, money, overrides = {}) => {
    const base = {
      pid: PAYMENT_PID,
      out_trade_no: orderNo,
      trade_no: `EP${Date.now()}`,
      trade_status: 'TRADE_SUCCESS',
      money,
      ...overrides
    }
    base.sign = buildEpaySignature(base, PAYMENT_KEY)
    base.sign_type = 'MD5'
    return base
  }

  const badPidRes = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: buildNotifyPayload(proOrder.orderNo, '29.00', { pid: '99999' })
  })
  expectValue('notify rejects bad pid', badPidRes.status, 400)

  const badSignPayload = buildNotifyPayload(proOrder.orderNo, '29.00')
  badSignPayload.sign = '00000000000000000000000000000000'
  const badSignRes = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: badSignPayload
  })
  expectValue('notify rejects bad sign', badSignRes.status, 400)

  const badMoneyRes = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: buildNotifyPayload(proOrder.orderNo, '0.01')
  })
  expectValue('notify rejects mismatched money', badMoneyRes.status, 400)

  const validProNotify = buildNotifyPayload(proOrder.orderNo, '29.00', { trade_no: 'EP-TRADE-001' })
  const notifyOkRes = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: validProNotify
  })
  expectValue('valid notify status', notifyOkRes.status, 200)
  expectValue('valid notify body', notifyOkRes.text, 'success')

  const orderAfterPay = await callWorker(`/api/orders/${encodeURIComponent(proOrder.orderNo)}`, {
    headers: buyerHeaders
  })
  expectValue('order status becomes paid', orderAfterPay.json?.data?.order?.status, 'paid')
  expectValue('entitlement upgraded to pro', orderAfterPay.json?.data?.entitlement?.planId, 'pro')
  const firstExpiresAt = Number(orderAfterPay.json?.data?.subscription?.expiresAt)
  reportCheck(firstExpiresAt > Math.floor(Date.now() / 1000) + 29 * 86400, 'first expiry ~30d', String(firstExpiresAt))

  const replayRes = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: validProNotify
  })
  expectValue('idempotent replay status', replayRes.status, 200)
  expectValue('idempotent replay body', replayRes.text, 'success')
  const orderAfterReplay = await callWorker(`/api/orders/${encodeURIComponent(proOrder.orderNo)}`, {
    headers: buyerHeaders
  })
  expectValue('idempotent replay does not extend expiry', Number(orderAfterReplay.json?.data?.subscription?.expiresAt), firstExpiresAt)

  const renewOrderRes = await callWorker('/api/orders', {
    method: 'POST',
    headers: buyerHeaders,
    jsonBody: { offerId: 'pro_monthly' }
  })
  expectValue('same-tier renew order status', renewOrderRes.status, 201)
  const renewOrderNo = renewOrderRes.json?.data?.order?.orderNo
  const renewNotify = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: buildNotifyPayload(renewOrderNo, '29.00', { trade_no: 'EP-TRADE-002' })
  })
  expectValue('same-tier renew notify status', renewNotify.status, 200)
  const afterRenew = await callWorker(`/api/orders/${encodeURIComponent(renewOrderNo)}`, { headers: buyerHeaders })
  expectValue('same-tier renew stacks 30 days', Number(afterRenew.json?.data?.subscription?.expiresAt), firstExpiresAt + 30 * 86400)

  const staleProOrderRes = await callWorker('/api/orders', {
    method: 'POST',
    headers: buyerHeaders,
    jsonBody: { offerId: 'pro_monthly' }
  })
  const staleProOrderNo = staleProOrderRes.json?.data?.order?.orderNo

  const maxOrderRes = await callWorker('/api/orders', {
    method: 'POST',
    headers: buyerHeaders,
    jsonBody: { offerId: 'max_monthly' }
  })
  expectValue('upgrade to max order status', maxOrderRes.status, 201)
  const maxOrderNo = maxOrderRes.json?.data?.order?.orderNo
  const maxNotify = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: buildNotifyPayload(maxOrderNo, '99.00', { trade_no: 'EP-TRADE-003' })
  })
  expectValue('upgrade to max notify status', maxNotify.status, 200)
  const afterMax = await callWorker(`/api/orders/${encodeURIComponent(maxOrderNo)}`, { headers: buyerHeaders })
  expectValue('entitlement upgraded to max', afterMax.json?.data?.entitlement?.planId, 'max')
  const maxExpiresAt = Number(afterMax.json?.data?.subscription?.expiresAt)

  const downgradeBlocked = await callWorker('/api/orders', {
    method: 'POST',
    headers: buyerHeaders,
    jsonBody: { offerId: 'pro_monthly' }
  })
  expectValue('downgrade create order blocked', downgradeBlocked.status, 409)
  expectValue('downgrade error code', downgradeBlocked.json?.error?.code, 'DOWNGRADE_NOT_ALLOWED')

  const staleNotify = await callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: buildNotifyPayload(staleProOrderNo, '29.00', { trade_no: 'EP-TRADE-004' })
  })
  expectValue('stale pro notify accepted without downgrade', staleNotify.status, 200)
  const afterStale = await callWorker(`/api/orders/${encodeURIComponent(staleProOrderNo)}`, { headers: buyerHeaders })
  expectValue('higher tier preserved on stale callback', afterStale.json?.data?.entitlement?.planId, 'max')
  expectValue('higher tier expiry extended', Number(afterStale.json?.data?.subscription?.expiresAt), maxExpiresAt + 30 * 86400)

  const returnPage = await callWorker(`/api/payment/return?order=${encodeURIComponent(maxOrderNo)}`)
  expectValue('return page status', returnPage.status, 200)
  reportCheck(returnPage.text.includes('支付已确认'), 'return page confirms paid')

  const adminPatchOffer = await callWorker('/api/admin/offers/pro_monthly', {
    method: 'PATCH',
    headers: adminHeaders,
    jsonBody: { name: '专业版 · 月付特惠', days: 31, amountCents: 3900, enabled: true }
  })
  expectValue('admin patch offer status', adminPatchOffer.status, 200)
  expectValue('admin patch offer amount', adminPatchOffer.json?.data?.offer?.amountCents, 3900)

  const plansAfterPatch = await callWorker('/api/plans')
  const patchedOffers = plansAfterPatch.json?.data?.offers || []
  const patchedPro = findPublicOffer(patchedOffers, 'pro_monthly')
  const patchedProQuarterly = findPublicOffer(patchedOffers, 'pro_quarterly')
  expectValue('public plans reflect new price', patchedPro?.amountCents, 3900)
  expectValue('public plans reflect new days', patchedPro?.days, 31)
  expectValue('patched monthly equivalent recalculated', patchedPro?.monthlyEquivalentFen, 3774)
  expectValue('patched monthly discount stays zero', patchedPro?.discountPercent, 0)
  expectValue('quarterly discount recalculated after monthly repricing', patchedProQuarterly?.discountPercent, 30)

  const adminOrders = await callWorker('/api/admin/orders?status=paid', { headers: adminHeaders })
  expectValue('admin orders status', adminOrders.status, 200)
  expectValue('admin paid orders count', adminOrders.json?.data?.orders?.length, 4)

  const migration0005Sql = fs.readFileSync(
    path.join(migrationsDirectory, '0005_free_tier_and_pricing_meta.sql'),
    'utf8'
  )
  database.sqlite.exec(migration0005Sql)
  database.sqlite.exec(migration0005Sql)
  const freePlanAfterReapply = database.sqlite
    .prepare("SELECT max_profiles, max_devices FROM plans WHERE id = 'free'")
    .get()
  expectValue('0005 idempotent reapply keeps 3 profiles', Number(freePlanAfterReapply?.max_profiles), 3)
  expectValue('0005 idempotent reapply keeps 1 device', Number(freePlanAfterReapply?.max_devices), 1)
  const buyerSubscriptionAfterReapply = database.sqlite
    .prepare('SELECT plan_id FROM subscriptions WHERE user_id = ?')
    .get(buyerUserId)
  expectValue('0005 reapply keeps paid user plan unchanged', buyerSubscriptionAfterReapply?.plan_id, 'max')
  const paidOrderCountAfterReapply = database.sqlite
    .prepare("SELECT COUNT(*) AS paid_count FROM payment_orders WHERE status = 'paid'")
    .get()
  expectValue('0005 reapply keeps paid order history unchanged', Number(paidOrderCountAfterReapply?.paid_count), 4)

  const disabledBaselineOffers = buildPublicOffers([
    { id: 'pro_monthly_legacy', plan_id: 'pro', name: 'Legacy Monthly', days: 30, amount_cents: 10000, currency: 'CNY', enabled: 0, sort_order: 1, plan_name: 'Pro', max_profiles: 50, max_devices: 5, allow_platform_r2: 1, storage_quota_mb: 1024 },
    { id: 'pro_monthly_active', plan_id: 'pro', name: 'Active Monthly', days: 30, amount_cents: 5000, currency: 'CNY', enabled: 1, sort_order: 2, plan_name: 'Pro', max_profiles: 50, max_devices: 5, allow_platform_r2: 1, storage_quota_mb: 1024 },
    { id: 'pro_quarterly_active', plan_id: 'pro', name: 'Active Quarterly', days: 90, amount_cents: 12000, currency: 'CNY', enabled: 1, sort_order: 3, plan_name: 'Pro', max_profiles: 50, max_devices: 5, allow_platform_r2: 1, storage_quota_mb: 1024 }
  ])
  const activeQuarterly = disabledBaselineOffers.find((offer) => offer.id === 'pro_quarterly_active')
  expectValue('disabled monthly offer does not distort quarterly discount baseline', activeQuarterly?.discountPercent, 20)

  const onlyDisabledBaselineOffers = buildPublicOffers([
    { id: 'max_monthly_disabled', plan_id: 'max', name: 'Disabled Monthly', days: 30, amount_cents: 20000, currency: 'CNY', enabled: 0, sort_order: 1, plan_name: 'Max', max_profiles: 200, max_devices: 10, allow_platform_r2: 1, storage_quota_mb: 4096 },
    { id: 'max_yearly_active', plan_id: 'max', name: 'Active Yearly', days: 365, amount_cents: 120000, currency: 'CNY', enabled: 1, sort_order: 2, plan_name: 'Max', max_profiles: 200, max_devices: 10, allow_platform_r2: 1, storage_quota_mb: 4096 }
  ])
  const activeYearlyWithoutMonthly = onlyDisabledBaselineOffers.find((offer) => offer.id === 'max_yearly_active')
  expectValue('disabled-only monthly offer yields zero discount fallback', activeYearlyWithoutMonthly?.discountPercent, 0)

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exit(1)
}

main().catch((error) => {
  console.error('UNEXPECTED |', error)
  process.exit(1)
})
