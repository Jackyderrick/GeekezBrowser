import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import workerApp from '../src/index.js'
import { buildEpaySignature, md5Hex } from '../src/epay-crypto.js'

const BASE_URL = 'https://browser-api.ddda.dpdns.org'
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
  const request = new Request(`${BASE_URL}${pathname}`, {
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
  const buyerToken = registerRes.json?.data?.accessToken || ''
  const buyerHeaders = { Authorization: `Bearer ${buyerToken}` }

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
  reportCheck(payPageRes.text.includes(`value="${BASE_URL}/api/payment/notify"`), 'pay page includes notify_url')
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
  const patchedPro = (plansAfterPatch.json?.data?.offers || []).find((item) => item.id === 'pro_monthly')
  expectValue('public plans reflect new price', patchedPro?.amountCents, 3900)
  expectValue('public plans reflect new days', patchedPro?.days, 31)

  const adminOrders = await callWorker('/api/admin/orders?status=paid', { headers: adminHeaders })
  expectValue('admin orders status', adminOrders.status, 200)
  expectValue('admin paid orders count', adminOrders.json?.data?.orders?.length, 4)

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exit(1)
}

main().catch((error) => {
  console.error('UNEXPECTED |', error)
  process.exit(1)
})
