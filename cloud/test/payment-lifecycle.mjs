import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import workerApp from '../src/index.js'
import { buildEpaySignature } from '../src/epay-crypto.js'

const BASE_URL = 'https://browser-api.ddda.dpdns.org'
const JWT_SECRET = 'test-jwt-secret-key-for-payment-lifecycle-suite-2026'
const ADMIN_BOOTSTRAP_TOKEN = 'test-bootstrap-token-payment-lifecycle'
const PAYMENT_API_BASE = 'https://pay.example.test'
const PAYMENT_PID = '10086'
const PAYMENT_KEY = 'epay-secret-key-123456'
const ORDER_LIFETIME_SECONDS = 1800
const ORDER_EXPIRY_TOLERANCE_SECONDS = 5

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

const createEnv = () => ({
  DB: database,
  JWT_SECRET,
  ADMIN_BOOTSTRAP_TOKEN,
  PUBLIC_BASE_URL: BASE_URL,
  PAYMENT_API_BASE,
  PAYMENT_PID,
  PAYMENT_KEY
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

const buildNotifyPayload = (orderNo, money, overrides = {}) => {
  const base = {
    pid: PAYMENT_PID,
    out_trade_no: orderNo,
    trade_no: `EPS${Date.now()}${Math.floor(Math.random() * 100000)}`,
    trade_status: 'TRADE_SUCCESS',
    money,
    ...overrides
  }
  base.sign = buildEpaySignature(base, PAYMENT_KEY)
  base.sign_type = 'MD5'
  return base
}

const registerUser = async (email, deviceId) => {
  const response = await callWorker('/api/auth/register', {
    method: 'POST',
    jsonBody: {
      email,
      password: 'Password123!',
      deviceId,
      deviceName: 'Lifecycle Test PC',
      os: 'win32'
    }
  })
  const token = response.json?.data?.accessToken || ''
  return {
    status: response.status,
    userId: response.json?.data?.user?.id || '',
    token,
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  }
}

const createOrder = async (headers, offerId) =>
  callWorker('/api/orders', {
    method: 'POST',
    headers,
    jsonBody: { offerId }
  })

const fetchOrderDetail = async (headers, orderNo) =>
  callWorker(`/api/orders/${encodeURIComponent(orderNo)}`, { headers })

const fetchPublicOrders = async (headers, query = '') =>
  callWorker(`/api/orders${query}`, { headers })

const fetchPayPage = async (orderNo) => callWorker(`/pay/${encodeURIComponent(orderNo)}`)

const sendPaidNotify = async (orderNo, money, tradeNo) =>
  callWorker('/api/payment/notify', {
    method: 'POST',
    formBody: buildNotifyPayload(orderNo, money, { trade_no: tradeNo })
  })

const setOrderExpiredInDatabase = (orderNo) => {
  try {
    database.sqlite
      .prepare('UPDATE payment_orders SET expires_at = ?, updated_at = ? WHERE order_no = ?')
      .run(0, 1, orderNo)
    return true
  } catch (error) {
    reportCheck(false, 'prepare expired order in database', `${orderNo} ${error.message}`)
    return false
  }
}

const readOrderRowFromDatabase = (orderNo) => {
  try {
    return database.sqlite.prepare('SELECT * FROM payment_orders WHERE order_no = ?').get(orderNo) || null
  } catch (error) {
    return null
  }
}

const countOrdersForUser = (userId) => {
  try {
    const row = database.sqlite
      .prepare('SELECT COUNT(*) AS order_count FROM payment_orders WHERE user_id = ?')
      .get(userId)
    return Number(row?.order_count ?? 0)
  } catch (error) {
    return -1
  }
}

const insertSyntheticPendingOrders = (userId, orderCount) => {
  const baseSeconds = 1800000000
  const insertSql = `INSERT INTO payment_orders (
      order_no, user_id, offer_id, plan_id, offer_name, days, amount_cents, currency,
      payment_channel, status, provider_trade_no, paid_at, granted_at, created_at, updated_at,
      expires_at, closed_at, close_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  try {
    const statement = database.sqlite.prepare(insertSql)
    for (let index = 0; index < orderCount; index += 1) {
      const orderNo = `FBLIMIT${String(index).padStart(4, '0')}`
      const stamp = baseSeconds + index
      statement.run(
        orderNo,
        userId,
        'pro_monthly',
        'pro',
        '专业版 · 月付',
        30,
        2900,
        'CNY',
        'cashier',
        'pending',
        null,
        null,
        null,
        stamp,
        stamp,
        stamp + ORDER_LIFETIME_SECONDS,
        null,
        null
      )
    }
    return true
  } catch (error) {
    reportCheck(false, 'insert synthetic pending orders for limit test', error.message)
    return false
  }
}

const readAuditRows = (action) => {
  try {
    return database.sqlite
      .prepare('SELECT action, detail FROM audit_logs WHERE action = ? ORDER BY id ASC')
      .all(action)
  } catch (error) {
    return []
  }
}

const readClosedOrderPayload = (response) => response.json?.data?.order ?? response.json?.data ?? null

const hasLifecycleFields = (order) =>
  Boolean(
    order &&
      Object.prototype.hasOwnProperty.call(order, 'expiresAt') &&
      Object.prototype.hasOwnProperty.call(order, 'closedAt') &&
      Object.prototype.hasOwnProperty.call(order, 'closeReason')
  )

const isSortedByCreatedAtDescThenOrderNoDesc = (orders) => {
  for (let index = 0; index + 1 < orders.length; index += 1) {
    const currentOrder = orders[index]
    const nextOrder = orders[index + 1]
    const currentCreatedAt = Number(currentOrder.createdAt)
    const nextCreatedAt = Number(nextOrder.createdAt)
    if (currentCreatedAt < nextCreatedAt) return false
    if (currentCreatedAt === nextCreatedAt && String(currentOrder.orderNo) < String(nextOrder.orderNo)) return false
  }
  return true
}

const assertExpiredCancelledOrder = (labelPrefix, order, expectedUpdatedAtFloor) => {
  expectValue(`${labelPrefix} status cancelled`, order?.status, 'cancelled')
  expectValue(`${labelPrefix} closeReason expired`, order?.closeReason, 'expired')
  reportCheck(
    order?.closedAt !== null && order?.closedAt !== undefined && Number(order?.closedAt) > 0,
    `${labelPrefix} closedAt populated`,
    String(order?.closedAt)
  )
  reportCheck(
    Number(order?.updatedAt) >= expectedUpdatedAtFloor,
    `${labelPrefix} updatedAt refreshed`,
    `updatedAt=${order?.updatedAt} floor=${expectedUpdatedAtFloor}`
  )
  reportCheck(
    Number(order?.expiresAt) <= Math.floor(Date.now() / 1000),
    `${labelPrefix} expiresAt in the past`,
    String(order?.expiresAt)
  )
}

const main = async () => {
  const buyerA = await registerUser('lifecycle-buyer-a@example.com', 'lifecycle-device-a')
  const buyerB = await registerUser('lifecycle-buyer-b@example.com', 'lifecycle-device-b')
  const limitUser = await registerUser('lifecycle-limit@example.com', 'lifecycle-device-limit')
  expectValue('register buyer a status', buyerA.status, 200)
  expectValue('register buyer b status', buyerB.status, 200)
  expectValue('register limit user status', limitUser.status, 200)

  const bootstrapAdmin = await callWorker('/api/admin/bootstrap', {
    method: 'POST',
    headers: { 'X-Admin-Bootstrap-Token': ADMIN_BOOTSTRAP_TOKEN },
    jsonBody: { email: 'lifecycle-admin@example.com', password: 'AdminPassword123!' }
  })
  expectValue('bootstrap admin status', bootstrapAdmin.status, 200)
  const adminLogin = await callWorker('/api/auth/login', {
    method: 'POST',
    jsonBody: {
      email: 'lifecycle-admin@example.com',
      password: 'AdminPassword123!',
      deviceId: 'lifecycle-admin-console',
      deviceName: 'Lifecycle Admin Console',
      os: 'Web'
    }
  })
  expectValue('admin login status', adminLogin.status, 200)
  const adminHeaders = { Authorization: `Bearer ${adminLogin.json?.data?.accessToken || ''}` }

  const unauthenticatedOrders = await fetchPublicOrders({})
  expectValue('orders list requires authentication', unauthenticatedOrders.status, 401)

  const unauthenticatedCreate = await createOrder({}, 'pro_monthly')
  expectValue('create order requires authentication', unauthenticatedCreate.status, 401)

  const unauthenticatedDetail = await fetchOrderDetail({}, 'FBMISSINGORDER0001')
  expectValue('order detail requires authentication', unauthenticatedDetail.status, 401)

  const missingOfferOrder = await createOrder(buyerA.headers, '')
  expectValue('create order missing offerId returns 400', missingOfferOrder.status, 400)
  expectValue('create order missing offerId error code', missingOfferOrder.json?.error?.code, 'INVALID_INPUT')

  const unknownOfferOrder = await createOrder(buyerA.headers, 'offer_not_exists')
  expectValue('create order unknown offer returns 404', unknownOfferOrder.status, 404)
  expectValue('create order unknown offer error code', unknownOfferOrder.json?.error?.code, 'OFFER_NOT_FOUND')

  const createProOrder = await createOrder(buyerA.headers, 'pro_monthly')
  expectValue('create pro order status', createProOrder.status, 201)
  const proOrder = createProOrder.json?.data?.order
  const proOrderNo = proOrder?.orderNo
  reportCheck(String(proOrderNo || '').startsWith('FB'), 'created order number starts with FB', proOrderNo)
  expectValue('created order starts pending', proOrder?.status, 'pending')
  reportCheck(hasLifecycleFields(proOrder), 'created order exposes lifecycle fields', JSON.stringify(proOrder))
  expectValue('created order closedAt null', proOrder?.closedAt, null)
  expectValue('created order closeReason null', proOrder?.closeReason, null)
  expectValue('created order providerTradeNo null', proOrder?.providerTradeNo, null)
  expectValue('created order paidAt null', proOrder?.paidAt, null)
  expectValue('created order grantedAt null', proOrder?.grantedAt, null)
  expectValue(
    'created order checkoutUrl points to pay page',
    proOrder?.checkoutUrl,
    `${BASE_URL}/pay/${encodeURIComponent(proOrderNo)}`
  )
  reportCheck(
    Math.abs(Number(proOrder?.expiresAt) - (Number(proOrder?.createdAt) + ORDER_LIFETIME_SECONDS)) <=
      ORDER_EXPIRY_TOLERANCE_SECONDS,
    'created order expiresAt is created_at plus 1800 seconds',
    `createdAt=${proOrder?.createdAt} expiresAt=${proOrder?.expiresAt}`
  )

  const pendingPayPage = await fetchPayPage(proOrderNo)
  expectValue('pending order pay page returns 200', pendingPayPage.status, 200)
  reportCheck(
    pendingPayPage.text.includes(`action="${PAYMENT_API_BASE}/submit.php"`),
    'pending order pay page renders cashier form action'
  )
  reportCheck(
    pendingPayPage.text.includes(`name="out_trade_no" value="${proOrderNo}"`),
    'pending order pay page carries order number hidden field',
    proOrderNo
  )
  reportCheck(
    pendingPayPage.headers.get('cache-control') === 'no-store',
    'pending order pay page disables cache',
    pendingPayPage.headers.get('cache-control')
  )

  const missingPayPage = await fetchPayPage('FBMISSINGORDER0001')
  expectValue('missing order pay page returns 404', missingPayPage.status, 404)
  reportCheck(missingPayPage.text.includes('订单不存在'), 'missing order pay page shows not found message')

  const duplicateProOrder = await createOrder(buyerA.headers, 'pro_monthly')
  expectValue('duplicate pending order returns 200', duplicateProOrder.status, 200)
  expectValue('duplicate pending order reuses orderNo', duplicateProOrder.json?.data?.order?.orderNo, proOrderNo)
  expectValue('duplicate pending order does not insert new row', countOrdersForUser(buyerA.userId), 1)

  const quarterlyOrderRes = await createOrder(buyerA.headers, 'pro_quarterly')
  expectValue('different offer creates new order status', quarterlyOrderRes.status, 201)
  const quarterlyOrderNo = quarterlyOrderRes.json?.data?.order?.orderNo
  reportCheck(
    Boolean(quarterlyOrderNo) && quarterlyOrderNo !== proOrderNo,
    'different offer gets a different orderNo',
    `${proOrderNo} vs ${quarterlyOrderNo}`
  )
  expectValue('different offer increments order count', countOrdersForUser(buyerA.userId), 2)

  const buyerAOrders = await fetchPublicOrders(buyerA.headers)
  expectValue('buyer a orders list status', buyerAOrders.status, 200)
  expectValue('buyer a orders list ok flag', buyerAOrders.json?.ok, true)
  const buyerAOrderList = buyerAOrders.json?.data?.orders || []
  expectValue('buyer a orders list length', buyerAOrderList.length, 2)
  reportCheck(
    buyerAOrderList.some((order) => order.orderNo === proOrderNo) &&
      buyerAOrderList.some((order) => order.orderNo === quarterlyOrderNo),
    'buyer a orders list contains own orders',
    JSON.stringify(buyerAOrderList.map((order) => order.orderNo))
  )
  reportCheck(
    buyerAOrderList.every(hasLifecycleFields),
    'buyer a orders list exposes lifecycle fields',
    JSON.stringify(buyerAOrderList)
  )
  reportCheck(
    isSortedByCreatedAtDescThenOrderNoDesc(buyerAOrderList),
    'buyer a orders list sorted by created_at desc then order_no desc',
    JSON.stringify(buyerAOrderList.map((order) => [order.createdAt, order.orderNo]))
  )

  const buyerBProOrderRes = await createOrder(buyerB.headers, 'pro_monthly')
  expectValue('buyer b create order status', buyerBProOrderRes.status, 201)
  const buyerBOrderNo = buyerBProOrderRes.json?.data?.order?.orderNo
  const buyerBOrders = await fetchPublicOrders(buyerB.headers)
  expectValue('buyer b orders list status', buyerBOrders.status, 200)
  const buyerBOrderList = buyerBOrders.json?.data?.orders || []
  expectValue('buyer b orders list length', buyerBOrderList.length, 1)
  expectValue('buyer b orders list contains own order', buyerBOrderList[0]?.orderNo, buyerBOrderNo)

  const buyerAAfterBRenamedList = await fetchPublicOrders(buyerA.headers)
  const buyerAOrderNumbers = (buyerAAfterBRenamedList.json?.data?.orders || []).map((order) => order.orderNo)
  reportCheck(
    !buyerAOrderNumbers.includes(buyerBOrderNo),
    'buyer a orders list excludes buyer b order',
    JSON.stringify(buyerAOrderNumbers)
  )

  const crossUserDetail = await fetchOrderDetail(buyerA.headers, buyerBOrderNo)
  expectValue('order detail hides other user order', crossUserDetail.status, 404)
  expectValue('order detail other user error code', crossUserDetail.json?.error?.code, 'NOT_FOUND')

  const ownOrderDetail = await fetchOrderDetail(buyerA.headers, proOrderNo)
  expectValue('order detail own order status', ownOrderDetail.status, 200)
  reportCheck(
    hasLifecycleFields(ownOrderDetail.json?.data?.order),
    'order detail exposes lifecycle fields',
    JSON.stringify(ownOrderDetail.json?.data?.order)
  )
  expectValue('order detail own order closeReason null', ownOrderDetail.json?.data?.order?.closeReason, null)

  const missingOrderDetail = await fetchOrderDetail(buyerA.headers, 'FBMISSINGORDER0001')
  expectValue('order detail missing order returns 404', missingOrderDetail.status, 404)

  if (insertSyntheticPendingOrders(limitUser.userId, 55)) {
    const defaultLimitOrders = await fetchPublicOrders(limitUser.headers)
    expectValue('default order list status', defaultLimitOrders.status, 200)
    const defaultLimitList = defaultLimitOrders.json?.data?.orders || []
    expectValue('default order list limit is 20', defaultLimitList.length, 20)
    expectValue('default order list starts with newest order', defaultLimitList[0]?.orderNo, 'FBLIMIT0054')
    reportCheck(
      defaultLimitList.every((order) => String(order.orderNo).startsWith('FBLIMIT')),
      'default order list only returns current user orders'
    )

    const smallLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=5')
    expectValue('limit=5 order list length', (smallLimitOrders.json?.data?.orders || []).length, 5)

    const maxLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=200')
    expectValue('limit=200 clamped to 50', (maxLimitOrders.json?.data?.orders || []).length, 50)

    const invalidLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=not-a-number')
    expectValue('invalid limit falls back to 20', (invalidLimitOrders.json?.data?.orders || []).length, 20)

    const zeroLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=0')
    expectValue('limit=0 falls back to 20', (zeroLimitOrders.json?.data?.orders || []).length, 20)

    const negativeLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=-1')
    expectValue('limit=-1 falls back to 20', (negativeLimitOrders.json?.data?.orders || []).length, 20)

    const emptyLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=')
    expectValue('empty limit falls back to 20', (emptyLimitOrders.json?.data?.orders || []).length, 20)

    const exactMaxLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=50')
    expectValue('limit=50 returns 50', (exactMaxLimitOrders.json?.data?.orders || []).length, 50)

    const aboveMaxLimitOrders = await fetchPublicOrders(limitUser.headers, '?limit=51')
    expectValue('limit=51 clamped to 50', (aboveMaxLimitOrders.json?.data?.orders || []).length, 50)
  }

  const expiryUser = await registerUser('lifecycle-expiry@example.com', 'lifecycle-device-expiry')
  expectValue('register expiry user status', expiryUser.status, 200)

  const detailExpiryCreate = await createOrder(expiryUser.headers, 'pro_monthly')
  expectValue('detail expiry order create status', detailExpiryCreate.status, 201)
  const detailExpiryOrderNo = detailExpiryCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(detailExpiryOrderNo)
  const detailExpiredResponse = await fetchOrderDetail(expiryUser.headers, detailExpiryOrderNo)
  expectValue('expired order detail status', detailExpiredResponse.status, 200)
  assertExpiredCancelledOrder('expired order detail', detailExpiredResponse.json?.data?.order, 2)
  const expiredPayPage = await fetchPayPage(detailExpiryOrderNo)
  expectValue('expired order pay page returns 410', expiredPayPage.status, 410)
  reportCheck(
    !expiredPayPage.text.includes(`action="${PAYMENT_API_BASE}/submit.php"`),
    'expired order pay page does not redirect to cashier'
  )

  const listExpiryCreate = await createOrder(expiryUser.headers, 'pro_quarterly')
  expectValue('list expiry order create status', listExpiryCreate.status, 201)
  const listExpiryOrderNo = listExpiryCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(listExpiryOrderNo)
  const expiryUserOrdersResponse = await fetchPublicOrders(expiryUser.headers)
  expectValue('expiry user orders list status', expiryUserOrdersResponse.status, 200)
  const expiredListOrder = (expiryUserOrdersResponse.json?.data?.orders || []).find(
    (order) => order.orderNo === listExpiryOrderNo
  )
  assertExpiredCancelledOrder('expired order list item', expiredListOrder, 2)
  const listExpiredPayPage = await fetchPayPage(listExpiryOrderNo)
  expectValue('list expired order pay page returns 410', listExpiredPayPage.status, 410)

  const payPageExpiryCreate = await createOrder(expiryUser.headers, 'max_monthly')
  expectValue('pay page expiry order create status', payPageExpiryCreate.status, 201)
  const payPageExpiryOrderNo = payPageExpiryCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(payPageExpiryOrderNo)
  const payPageTriggerResponse = await fetchPayPage(payPageExpiryOrderNo)
  expectValue('pay page lazy expiry returns 410', payPageTriggerResponse.status, 410)
  const payPageExpiredRow = readOrderRowFromDatabase(payPageExpiryOrderNo)
  expectValue('pay page lazy expiry database status cancelled', payPageExpiredRow?.status, 'cancelled')
  expectValue('pay page lazy expiry database close_reason expired', payPageExpiredRow?.close_reason, 'expired')
  reportCheck(
    payPageExpiredRow?.closed_at !== null &&
      payPageExpiredRow?.closed_at !== undefined &&
      Number(payPageExpiredRow?.closed_at) > 0,
    'pay page lazy expiry database closed_at populated',
    String(payPageExpiredRow?.closed_at)
  )
  reportCheck(
    Number(payPageExpiredRow?.updated_at) >= 2,
    'pay page lazy expiry database updated_at refreshed',
    String(payPageExpiredRow?.updated_at)
  )
  const payPageExpiredDetail = await fetchOrderDetail(expiryUser.headers, payPageExpiryOrderNo)
  assertExpiredCancelledOrder('pay page lazy expiry detail', payPageExpiredDetail.json?.data?.order, 2)

  const postExpiryCreate = await createOrder(expiryUser.headers, 'pro_yearly')
  expectValue('post expiry order create status', postExpiryCreate.status, 201)
  const postExpiryOrderNo = postExpiryCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(postExpiryOrderNo)
  const createAfterExpiredResponse = await createOrder(expiryUser.headers, 'pro_yearly')
  expectValue('creating order after expiry returns 201', createAfterExpiredResponse.status, 201)
  const replacementOrderNo = createAfterExpiredResponse.json?.data?.order?.orderNo
  reportCheck(
    Boolean(replacementOrderNo) && replacementOrderNo !== postExpiryOrderNo,
    'creating order after expiry allocates a new orderNo',
    `${postExpiryOrderNo} vs ${replacementOrderNo}`
  )
  expectValue('replacement order starts pending', createAfterExpiredResponse.json?.data?.order?.status, 'pending')
  const postExpiredRow = readOrderRowFromDatabase(postExpiryOrderNo)
  expectValue('post trigger cancelled expired order status', postExpiredRow?.status, 'cancelled')
  expectValue('post trigger cancelled expired order reason', postExpiredRow?.close_reason, 'expired')
  reportCheck(
    postExpiredRow?.closed_at !== null && postExpiredRow?.closed_at !== undefined,
    'post trigger expired order has closed_at',
    String(postExpiredRow?.closed_at)
  )
  reportCheck(
    Number(postExpiredRow?.updated_at) >= 2,
    'post trigger expired order refreshes updated_at',
    String(postExpiredRow?.updated_at)
  )

  const expiredPaidUser = await registerUser('lifecycle-expired-paid@example.com', 'lifecycle-device-expired-paid')
  expectValue('register expired paid user status', expiredPaidUser.status, 200)
  const expiredPaidOrderRes = await createOrder(expiredPaidUser.headers, 'pro_monthly')
  expectValue('expired paid callback order create status', expiredPaidOrderRes.status, 201)
  const expiredPaidOrderNo = expiredPaidOrderRes.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(expiredPaidOrderNo)
  const expiredPaidTrigger = await fetchPayPage(expiredPaidOrderNo)
  expectValue('expired paid callback order pay page 410', expiredPaidTrigger.status, 410)
  const expiredOrderRow = readOrderRowFromDatabase(expiredPaidOrderNo)
  expectValue('expired callback order cancelled before notify', expiredOrderRow?.status, 'cancelled')

  const expiredNotifyResponse = await sendPaidNotify(expiredPaidOrderNo, '29.00', 'EPS-EXPIRED-PAID-001')
  expectValue('notify on expired order returns 200', expiredNotifyResponse.status, 200)
  expectValue('notify on expired order body success', expiredNotifyResponse.text, 'success')
  const expiredPaidDetail = await fetchOrderDetail(expiredPaidUser.headers, expiredPaidOrderNo)
  expectValue('expired order paid after notify status', expiredPaidDetail.json?.data?.order?.status, 'paid')
  expectValue('expired order paid after notify clears closedAt', expiredPaidDetail.json?.data?.order?.closedAt, null)
  expectValue('expired order paid after notify clears closeReason', expiredPaidDetail.json?.data?.order?.closeReason, null)
  reportCheck(
    Number(expiredPaidDetail.json?.data?.order?.grantedAt) > 0,
    'expired order paid after notify grants entitlement timestamp',
    String(expiredPaidDetail.json?.data?.order?.grantedAt)
  )
  expectValue(
    'expired order paid after notify providerTradeNo',
    expiredPaidDetail.json?.data?.order?.providerTradeNo,
    'EPS-EXPIRED-PAID-001'
  )
  reportCheck(
    Number(expiredPaidDetail.json?.data?.order?.paidAt) > 0,
    'expired order paid after notify sets paidAt',
    String(expiredPaidDetail.json?.data?.order?.paidAt)
  )
  reportCheck(
    hasLifecycleFields(expiredPaidDetail.json?.data?.order),
    'expired order paid detail exposes lifecycle fields',
    JSON.stringify(expiredPaidDetail.json?.data?.order)
  )
  expectValue(
    'expired order paid after notify upgrades to pro',
    expiredPaidDetail.json?.data?.entitlement?.planId,
    'pro'
  )
  const expiredPaidExpiry = Number(expiredPaidDetail.json?.data?.subscription?.expiresAt)
  reportCheck(
    expiredPaidExpiry > Math.floor(Date.now() / 1000) + 29 * 86400,
    'expired order paid after notify extends subscription ~30d',
    String(expiredPaidExpiry)
  )

  const expiredReplayResponse = await sendPaidNotify(expiredPaidOrderNo, '29.00', 'EPS-EXPIRED-PAID-001')
  expectValue('expired order paid replay status', expiredReplayResponse.status, 200)
  expectValue('expired order paid replay body', expiredReplayResponse.text, 'success')
  const expiredPaidAfterReplay = await fetchOrderDetail(expiredPaidUser.headers, expiredPaidOrderNo)
  expectValue(
    'expired order paid replay does not extend expiry',
    Number(expiredPaidAfterReplay.json?.data?.subscription?.expiresAt),
    expiredPaidExpiry
  )

  const paidOrderPayPage = await fetchPayPage(expiredPaidOrderNo)
  expectValue('paid order pay page returns 200', paidOrderPayPage.status, 200)
  reportCheck(paidOrderPayPage.text.includes('支付已完成'), 'paid order pay page shows completed text')

  const adminClosedPaidOrderRes = await createOrder(expiredPaidUser.headers, 'max_monthly')
  expectValue('admin closed paid callback order create status', adminClosedPaidOrderRes.status, 201)
  const adminClosedPaidOrderNo = adminClosedPaidOrderRes.json?.data?.order?.orderNo
  const adminClosePaidFlow = await callWorker(
    `/api/admin/orders/${encodeURIComponent(adminClosedPaidOrderNo)}/close`,
    { method: 'POST', headers: adminHeaders }
  )
  expectValue('admin close pending before callback status', adminClosePaidFlow.status, 200)
  const notifyAfterAdminClose = await sendPaidNotify(adminClosedPaidOrderNo, '99.00', 'EPS-ADMIN-CLOSED-PAID-001')
  expectValue('notify on admin closed order returns 200', notifyAfterAdminClose.status, 200)
  expectValue('notify on admin closed order body success', notifyAfterAdminClose.text, 'success')
  const adminClosedPaidDetail = await fetchOrderDetail(expiredPaidUser.headers, adminClosedPaidOrderNo)
  expectValue('admin closed order paid after notify status', adminClosedPaidDetail.json?.data?.order?.status, 'paid')
  expectValue('admin closed order paid after notify clears closedAt', adminClosedPaidDetail.json?.data?.order?.closedAt, null)
  expectValue('admin closed order paid after notify clears closeReason', adminClosedPaidDetail.json?.data?.order?.closeReason, null)
  expectValue(
    'admin closed order paid after notify upgrades to max',
    adminClosedPaidDetail.json?.data?.entitlement?.planId,
    'max'
  )
  reportCheck(
    Number(adminClosedPaidDetail.json?.data?.order?.grantedAt) > 0,
    'admin closed order paid after notify sets grantedAt',
    String(adminClosedPaidDetail.json?.data?.order?.grantedAt)
  )
  const adminClosedPaidExpiry = Number(adminClosedPaidDetail.json?.data?.subscription?.expiresAt)
  const notifyAfterAdminCloseReplay = await sendPaidNotify(
    adminClosedPaidOrderNo,
    '99.00',
    'EPS-ADMIN-CLOSED-PAID-001'
  )
  expectValue('admin closed paid replay status', notifyAfterAdminCloseReplay.status, 200)
  expectValue('admin closed paid replay body', notifyAfterAdminCloseReplay.text, 'success')
  const adminClosedPaidAfterReplay = await fetchOrderDetail(expiredPaidUser.headers, adminClosedPaidOrderNo)
  expectValue(
    'admin closed paid replay does not extend expiry',
    Number(adminClosedPaidAfterReplay.json?.data?.subscription?.expiresAt),
    adminClosedPaidExpiry
  )

  const buyerCloseForbidden = await callWorker(
    `/api/admin/orders/${encodeURIComponent(proOrderNo)}/close`,
    { method: 'POST', headers: buyerA.headers }
  )
  expectValue('non-admin close order returns 403', buyerCloseForbidden.status, 403)

  const adminCloseMissing = await callWorker('/api/admin/orders/FBMISSINGORDER0001/close', {
    method: 'POST',
    headers: adminHeaders
  })
  expectValue('admin close missing order returns 404', adminCloseMissing.status, 404)
  expectValue('admin close missing order error code', adminCloseMissing.json?.error?.code, 'NOT_FOUND')

  const adminClosePending = await callWorker(`/api/admin/orders/${encodeURIComponent(proOrderNo)}/close`, {
    method: 'POST',
    headers: adminHeaders
  })
  expectValue('admin close pending order status', adminClosePending.status, 200)
  const closedOrderPayload = readClosedOrderPayload(adminClosePending)
  expectValue('admin close response status cancelled', closedOrderPayload?.status, 'cancelled')
  expectValue('admin close response closeReason admin_closed', closedOrderPayload?.closeReason, 'admin_closed')
  reportCheck(
    closedOrderPayload?.closedAt !== null &&
      closedOrderPayload?.closedAt !== undefined &&
      Number(closedOrderPayload?.closedAt) > 0,
    'admin close response closedAt populated',
    String(closedOrderPayload?.closedAt)
  )
  const closedProRow = readOrderRowFromDatabase(proOrderNo)
  expectValue('admin close database status cancelled', closedProRow?.status, 'cancelled')
  expectValue('admin close database close_reason admin_closed', closedProRow?.close_reason, 'admin_closed')
  reportCheck(
    closedProRow?.closed_at !== null && closedProRow?.closed_at !== undefined,
    'admin close database closed_at populated',
    String(closedProRow?.closed_at)
  )

  const adminCloseAuditRows = readAuditRows('admin_close_order')
  reportCheck(
    adminCloseAuditRows.length > 0,
    'admin close writes audit_logs action admin_close_order',
    `rows=${adminCloseAuditRows.length}`
  )
  reportCheck(
    adminCloseAuditRows.some((row) => String(row.detail || '').includes(proOrderNo)),
    'admin close audit detail references orderNo',
    JSON.stringify(adminCloseAuditRows)
  )
  reportCheck(
    adminCloseAuditRows.some((row) => String(row.detail || '').includes('admin_closed')),
    'admin close audit detail includes closeReason',
    JSON.stringify(adminCloseAuditRows)
  )

  const adminCloseRepeat = await callWorker(`/api/admin/orders/${encodeURIComponent(proOrderNo)}/close`, {
    method: 'POST',
    headers: adminHeaders
  })
  expectValue('admin close cancelled order idempotent status', adminCloseRepeat.status, 200)
  const repeatedClosedPayload = readClosedOrderPayload(adminCloseRepeat)
  expectValue('admin close cancelled order stays cancelled', repeatedClosedPayload?.status, 'cancelled')
  expectValue('admin close cancelled order stays admin_closed', repeatedClosedPayload?.closeReason, 'admin_closed')
  expectValue('admin close repeat keeps closedAt', repeatedClosedPayload?.closedAt, closedOrderPayload?.closedAt)
  const adminCloseAuditRowsAfterRepeat = readAuditRows('admin_close_order')
  expectValue(
    'admin close repeat does not write extra audit log',
    adminCloseAuditRowsAfterRepeat.length,
    adminCloseAuditRows.length
  )

  const orderCountBeforeClosedRecreate = countOrdersForUser(buyerA.userId)
  const createAfterAdminClosed = await createOrder(buyerA.headers, 'pro_monthly')
  expectValue('creating order after admin close returns 201', createAfterAdminClosed.status, 201)
  const adminClosedReplacementOrderNo = createAfterAdminClosed.json?.data?.order?.orderNo
  reportCheck(
    Boolean(adminClosedReplacementOrderNo) && adminClosedReplacementOrderNo !== proOrderNo,
    'creating order after admin close allocates a new orderNo',
    `${proOrderNo} vs ${adminClosedReplacementOrderNo}`
  )
  expectValue(
    'creating order after admin close increments order count',
    countOrdersForUser(buyerA.userId),
    orderCountBeforeClosedRecreate + 1
  )

  const adminClosePaid = await callWorker(
    `/api/admin/orders/${encodeURIComponent(expiredPaidOrderNo)}/close`,
    { method: 'POST', headers: adminHeaders }
  )
  expectValue('admin close paid order returns 409', adminClosePaid.status, 409)
  expectValue('admin close paid order error code', adminClosePaid.json?.error?.code, 'ORDER_NOT_PENDING')

  const adminClosedPayPage = await fetchPayPage(proOrderNo)
  expectValue('admin closed order pay page returns 410', adminClosedPayPage.status, 410)
  reportCheck(
    !adminClosedPayPage.text.includes(`action="${PAYMENT_API_BASE}/submit.php"`),
    'admin closed order pay page does not redirect to cashier'
  )

  const adminOrdersForbidden = await callWorker('/api/admin/orders', { headers: buyerA.headers })
  expectValue('admin orders list rejects non-admin', adminOrdersForbidden.status, 403)

  const adminPendingCreate = await createOrder(buyerB.headers, 'pro_quarterly')
  expectValue('admin pending list create second order status', adminPendingCreate.status, 201)
  const buyerBQuarterlyOrderNo = adminPendingCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(buyerBOrderNo)

  const adminPendingList = await callWorker('/api/admin/orders?status=pending', { headers: adminHeaders })
  expectValue('admin pending orders list status', adminPendingList.status, 200)
  const adminPendingOrders = adminPendingList.json?.data?.orders || []
  reportCheck(
    adminPendingOrders.every((order) => order.status === 'pending'),
    'admin pending filter returns only pending orders'
  )
  reportCheck(
    adminPendingOrders.every(hasLifecycleFields),
    'admin pending orders expose lifecycle fields',
    JSON.stringify(adminPendingOrders)
  )
  reportCheck(
    !adminPendingOrders.some((order) => order.orderNo === buyerBOrderNo),
    'admin pending list lazily expires timed-out order',
    JSON.stringify(adminPendingOrders.map((order) => order.orderNo))
  )
  const pendingBuyerBOrder = adminPendingOrders.find((order) => order.orderNo === buyerBQuarterlyOrderNo)
  reportCheck(Boolean(pendingBuyerBOrder), 'admin pending list keeps valid pending order')
  expectValue('admin pending order closedAt null', pendingBuyerBOrder?.closedAt, null)
  expectValue('admin pending order closeReason null', pendingBuyerBOrder?.closeReason, null)

  const adminCancelledList = await callWorker('/api/admin/orders?status=cancelled', { headers: adminHeaders })
  expectValue('admin cancelled orders list status', adminCancelledList.status, 200)
  const adminCancelledOrders = adminCancelledList.json?.data?.orders || []
  reportCheck(
    adminCancelledOrders.every((order) => order.status === 'cancelled'),
    'admin cancelled filter returns only cancelled orders'
  )
  const lazilyExpiredOrder = adminCancelledOrders.find((order) => order.orderNo === buyerBOrderNo)
  assertExpiredCancelledOrder('admin list lazily expired order', lazilyExpiredOrder, 2)

  const closeExpiredCancelled = await callWorker(
    `/api/admin/orders/${encodeURIComponent(buyerBOrderNo)}/close`,
    { method: 'POST', headers: adminHeaders }
  )
  expectValue('admin close expired cancelled order status', closeExpiredCancelled.status, 200)
  const closeExpiredCancelledPayload = readClosedOrderPayload(closeExpiredCancelled)
  expectValue('admin close expired cancelled order stays cancelled', closeExpiredCancelledPayload?.status, 'cancelled')
  expectValue(
    'admin close expired cancelled order keeps closeReason expired',
    closeExpiredCancelledPayload?.closeReason,
    'expired'
  )
  const auditRowsForExpiredOrder = readAuditRows('admin_close_order').filter((row) =>
    String(row.detail || '').includes(buyerBOrderNo)
  )
  expectValue('admin close expired cancelled order writes no audit log', auditRowsForExpiredOrder.length, 0)

  const adminPaidList = await callWorker('/api/admin/orders?status=paid', { headers: adminHeaders })
  expectValue('admin paid orders list status', adminPaidList.status, 200)
  const adminPaidOrders = adminPaidList.json?.data?.orders || []
  reportCheck(
    adminPaidOrders.every((order) => order.status === 'paid' && hasLifecycleFields(order)),
    'admin paid filter returns only paid orders with lifecycle fields'
  )
  reportCheck(
    adminPaidOrders.some((order) => order.orderNo === expiredPaidOrderNo),
    'admin paid list includes paid expired-callback order'
  )

  const adminFilteredPaidList = await callWorker(
    '/api/admin/orders?status=paid&email=lifecycle-expired-paid%40example.com',
    { headers: adminHeaders }
  )
  expectValue('admin combined filter status', adminFilteredPaidList.status, 200)
  const adminFilteredPaidOrders = adminFilteredPaidList.json?.data?.orders || []
  reportCheck(
    adminFilteredPaidOrders.length > 0 &&
      adminFilteredPaidOrders.every(
        (order) => order.status === 'paid' && order.userEmail === 'lifecycle-expired-paid@example.com'
      ),
    'admin orders filter combines status and email',
    JSON.stringify(adminFilteredPaidOrders.map((order) => [order.orderNo, order.status, order.userEmail]))
  )

  const downgradeUser = await registerUser('lifecycle-downgrade@example.com', 'lifecycle-device-downgrade')
  expectValue('register downgrade user status', downgradeUser.status, 200)
  const pendingLowerOrder = await createOrder(downgradeUser.headers, 'pro_monthly')
  expectValue('downgrade user lower pending order status', pendingLowerOrder.status, 201)
  const pendingLowerOrderNo = pendingLowerOrder.json?.data?.order?.orderNo
  const higherOrder = await createOrder(downgradeUser.headers, 'max_monthly')
  expectValue('downgrade user higher order status', higherOrder.status, 201)
  const higherOrderNo = higherOrder.json?.data?.order?.orderNo
  const higherNotify = await sendPaidNotify(higherOrderNo, '99.00', 'EPS-DOWNGRADE-MAX-001')
  expectValue('downgrade user higher tier notify status', higherNotify.status, 200)
  const downgradeBlocked = await createOrder(downgradeUser.headers, 'pro_monthly')
  expectValue('downgrade check precedes pending order reuse', downgradeBlocked.status, 409)
  expectValue('downgrade blocked error code', downgradeBlocked.json?.error?.code, 'DOWNGRADE_NOT_ALLOWED')
  const lowerOrderRow = readOrderRowFromDatabase(pendingLowerOrderNo)
  expectValue('downgrade blocked keeps lower order pending', lowerOrderRow?.status, 'pending')

  database.sqlite
    .prepare('UPDATE subscriptions SET expires_at = ? WHERE user_id = ?')
    .run(1, downgradeUser.userId)
  const expiredHigherNewOffer = await createOrder(downgradeUser.headers, 'pro_quarterly')
  expectValue('expired higher tier allows lower new offer status', expiredHigherNewOffer.status, 201)
  const expiredHigherNewOfferNo = expiredHigherNewOffer.json?.data?.order?.orderNo
  reportCheck(
    Boolean(expiredHigherNewOfferNo) && expiredHigherNewOfferNo !== higherOrderNo,
    'expired higher tier lower new offer gets new orderNo',
    `${higherOrderNo} vs ${expiredHigherNewOfferNo}`
  )
  const expiredHigherPendingReuse = await createOrder(downgradeUser.headers, 'pro_monthly')
  expectValue('expired higher tier allows pending lower reuse status', expiredHigherPendingReuse.status, 200)
  expectValue(
    'expired higher tier pending reuse returns lower orderNo',
    expiredHigherPendingReuse.json?.data?.order?.orderNo,
    pendingLowerOrderNo
  )

  const paidReuseUser = await registerUser('lifecycle-paid-reuse@example.com', 'lifecycle-device-paid-reuse')
  expectValue('register paid reuse user status', paidReuseUser.status, 200)
  const paidReuseCreate = await createOrder(paidReuseUser.headers, 'pro_monthly')
  expectValue('paid reuse order create status', paidReuseCreate.status, 201)
  const paidReuseOrderNo = paidReuseCreate.json?.data?.order?.orderNo
  const paidReuseNotify = await sendPaidNotify(paidReuseOrderNo, '29.00', 'EPS-PAID-REUSE-001')
  expectValue('paid reuse order notify status', paidReuseNotify.status, 200)
  expectValue('paid reuse order notify body', paidReuseNotify.text, 'success')
  const paidReuseRecreate = await createOrder(paidReuseUser.headers, 'pro_monthly')
  expectValue('creating order after paid returns 201', paidReuseRecreate.status, 201)
  const paidReuseReplacementNo = paidReuseRecreate.json?.data?.order?.orderNo
  reportCheck(
    Boolean(paidReuseReplacementNo) && paidReuseReplacementNo !== paidReuseOrderNo,
    'creating order after paid allocates a new orderNo',
    `${paidReuseOrderNo} vs ${paidReuseReplacementNo}`
  )
  expectValue('creating order after paid increments order count', countOrdersForUser(paidReuseUser.userId), 2)

  const expiredPendingUser = await registerUser(
    'lifecycle-expired-pending@example.com',
    'lifecycle-device-expired-pending'
  )
  expectValue('register expired pending user status', expiredPendingUser.status, 200)
  const expiredPendingCreate = await createOrder(expiredPendingUser.headers, 'pro_monthly')
  expectValue('expired pending order create status', expiredPendingCreate.status, 201)
  const expiredPendingOrderNo = expiredPendingCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(expiredPendingOrderNo)
  const expiredPendingNotify = await sendPaidNotify(expiredPendingOrderNo, '29.00', 'EPS-EXPIRED-PENDING-001')
  expectValue('notify on expired pending order returns 200', expiredPendingNotify.status, 200)
  expectValue('notify on expired pending order body success', expiredPendingNotify.text, 'success')
  const expiredPendingDetail = await fetchOrderDetail(expiredPendingUser.headers, expiredPendingOrderNo)
  expectValue('expired pending order paid by notify status', expiredPendingDetail.json?.data?.order?.status, 'paid')
  reportCheck(
    Number(expiredPendingDetail.json?.data?.order?.grantedAt) > 0,
    'expired pending order paid by notify sets grantedAt',
    String(expiredPendingDetail.json?.data?.order?.grantedAt)
  )
  expectValue(
    'expired pending order paid by notify has null closeReason',
    expiredPendingDetail.json?.data?.order?.closeReason,
    null
  )
  expectValue(
    'expired pending order paid by notify upgrades entitlement',
    expiredPendingDetail.json?.data?.entitlement?.planId,
    'pro'
  )

  const concurrentCreateUser = await registerUser(
    'lifecycle-concurrent-create@example.com',
    'lifecycle-device-concurrent-create'
  )
  expectValue('register concurrent create user status', concurrentCreateUser.status, 200)
  const [concurrentCreateFirst, concurrentCreateSecond] = await Promise.all([
    createOrder(concurrentCreateUser.headers, 'pro_yearly'),
    createOrder(concurrentCreateUser.headers, 'pro_yearly')
  ])
  const concurrentCreateStatuses = [concurrentCreateFirst.status, concurrentCreateSecond.status].sort(
    (left, right) => left - right
  )
  expectValue(
    'concurrent create returns one 201 and one 200',
    JSON.stringify(concurrentCreateStatuses),
    JSON.stringify([200, 201])
  )
  const concurrentCreateOrderNoFirst = concurrentCreateFirst.json?.data?.order?.orderNo
  const concurrentCreateOrderNoSecond = concurrentCreateSecond.json?.data?.order?.orderNo
  reportCheck(
    Boolean(concurrentCreateOrderNoFirst) && concurrentCreateOrderNoFirst === concurrentCreateOrderNoSecond,
    'concurrent create returns same orderNo',
    `${concurrentCreateOrderNoFirst} vs ${concurrentCreateOrderNoSecond}`
  )
  expectValue(
    'concurrent create inserts single pending row',
    countOrdersForUser(concurrentCreateUser.userId),
    1
  )

  const concurrentNotifyUser = await registerUser(
    'lifecycle-concurrent-notify@example.com',
    'lifecycle-device-concurrent-notify'
  )
  expectValue('register concurrent notify user status', concurrentNotifyUser.status, 200)
  const concurrentNotifyCreate = await createOrder(concurrentNotifyUser.headers, 'pro_monthly')
  expectValue('concurrent notify order create status', concurrentNotifyCreate.status, 201)
  const concurrentNotifyOrderNo = concurrentNotifyCreate.json?.data?.order?.orderNo
  const nowBeforeConcurrentNotify = Math.floor(Date.now() / 1000)
  const [concurrentNotifyFirst, concurrentNotifySecond] = await Promise.all([
    sendPaidNotify(concurrentNotifyOrderNo, '29.00', 'EPS-CONCURRENT-NOTIFY-001'),
    sendPaidNotify(concurrentNotifyOrderNo, '29.00', 'EPS-CONCURRENT-NOTIFY-002')
  ])
  expectValue('concurrent notify first status', concurrentNotifyFirst.status, 200)
  expectValue('concurrent notify first body', concurrentNotifyFirst.text, 'success')
  expectValue('concurrent notify second status', concurrentNotifySecond.status, 200)
  expectValue('concurrent notify second body', concurrentNotifySecond.text, 'success')
  const concurrentNotifyDetail = await fetchOrderDetail(concurrentNotifyUser.headers, concurrentNotifyOrderNo)
  expectValue('concurrent notify order paid status', concurrentNotifyDetail.json?.data?.order?.status, 'paid')
  reportCheck(
    ['EPS-CONCURRENT-NOTIFY-001', 'EPS-CONCURRENT-NOTIFY-002'].includes(
      concurrentNotifyDetail.json?.data?.order?.providerTradeNo
    ),
    'concurrent notify records single providerTradeNo',
    String(concurrentNotifyDetail.json?.data?.order?.providerTradeNo)
  )
  const concurrentNotifyExpiry = Number(concurrentNotifyDetail.json?.data?.subscription?.expiresAt)
  reportCheck(
    concurrentNotifyExpiry >= nowBeforeConcurrentNotify + 30 * 86400 &&
      concurrentNotifyExpiry <= nowBeforeConcurrentNotify + 30 * 86400 + ORDER_EXPIRY_TOLERANCE_SECONDS,
    'concurrent notify grants single 30d extension',
    `expiresAt=${concurrentNotifyExpiry} floor=${nowBeforeConcurrentNotify + 30 * 86400}`
  )
  const concurrentPaidAuditRows = readAuditRows('order_paid').filter((row) =>
    String(row.detail || '').includes(concurrentNotifyOrderNo)
  )
  expectValue('concurrent notify writes single order_paid audit', concurrentPaidAuditRows.length, 1)
  const concurrentNotifyReplay = await sendPaidNotify(
    concurrentNotifyOrderNo,
    '29.00',
    'EPS-CONCURRENT-NOTIFY-001'
  )
  expectValue('concurrent notify replay status', concurrentNotifyReplay.status, 200)
  expectValue('concurrent notify replay body', concurrentNotifyReplay.text, 'success')
  const concurrentNotifyAfterReplay = await fetchOrderDetail(concurrentNotifyUser.headers, concurrentNotifyOrderNo)
  expectValue(
    'concurrent notify replay does not extend expiry',
    Number(concurrentNotifyAfterReplay.json?.data?.subscription?.expiresAt),
    concurrentNotifyExpiry
  )

  const directExpiredCloseCreate = await createOrder(buyerB.headers, 'pro_yearly')
  expectValue('direct expired close order create status', directExpiredCloseCreate.status, 201)
  const directExpiredCloseOrderNo = directExpiredCloseCreate.json?.data?.order?.orderNo
  setOrderExpiredInDatabase(directExpiredCloseOrderNo)
  const directExpiredCloseResponse = await callWorker(
    `/api/admin/orders/${encodeURIComponent(directExpiredCloseOrderNo)}/close`,
    { method: 'POST', headers: adminHeaders }
  )
  expectValue('direct admin close on un-swept expired order status', directExpiredCloseResponse.status, 200)
  const directExpiredClosePayload = readClosedOrderPayload(directExpiredCloseResponse)
  expectValue('direct admin close on un-swept expired order status cancelled', directExpiredClosePayload?.status, 'cancelled')
  expectValue('direct admin close on un-swept expired order closeReason expired', directExpiredClosePayload?.closeReason, 'expired')
  const directExpiredAuditRows = readAuditRows('admin_close_order').filter((row) =>
    String(row.detail || '').includes(directExpiredCloseOrderNo)
  )
  expectValue('direct admin close on un-swept expired order writes no audit log', directExpiredAuditRows.length, 0)

  const lifecycleIndexes = database.sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'payment_orders'")
    .all()
    .map((row) => row.name)
  reportCheck(
    lifecycleIndexes.includes('idx_payment_orders_status_expires'),
    'migration 0004 creates idx_payment_orders_status_expires',
    JSON.stringify(lifecycleIndexes)
  )
  reportCheck(
    lifecycleIndexes.includes('idx_payment_orders_user_status_expires'),
    'migration 0004 creates idx_payment_orders_user_status_expires',
    JSON.stringify(lifecycleIndexes)
  )

  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  if (failureCount > 0) process.exit(1)
}

main().catch((error) => {
  console.error('UNEXPECTED |', error)
  reportCheck(false, 'unexpected error terminated lifecycle suite', error?.message || String(error))
  console.log(`SUMMARY | checks=${checkCount} failures=${failureCount}`)
  process.exit(1)
})
