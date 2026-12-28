import assert from 'node:assert/strict'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import workerApp from '../src/index.js'
import { buildEpaySignature } from '../src/epay-crypto.js'
import { fulfillProxyOrder } from '../src/proxy-shop-routes.js'

const testDirectory = path.dirname(fileURLToPath(import.meta.url))
const migrationsDirectory = path.join(testDirectory, '..', 'migrations')
const inventoryDirectory = process.env.INVENTORY_SERVICE_DIR || path.join(testDirectory, '..', '..', 'inventory-service')
const inventoryEntry = process.env.INVENTORY_SERVICE_ENTRY || path.join('src', 'server.js')
const inventoryDataFile = path.join('/tmp', `geekez-proxy-shop-${process.pid}-${Date.now()}.json`)
const baseOrigin = 'https://proxy-shop.test'
const jwtSecret = randomUUID()
const adminToken = randomUUID()
const paymentPid = String(Date.now())
const paymentKey = randomUUID()
const internalAuth = randomUUID()
const databaseSqlite = new DatabaseSync(':memory:')
databaseSqlite.exec('PRAGMA foreign_keys = ON;')
for (const file of fs.readdirSync(migrationsDirectory).filter((entry) => entry.endsWith('.sql')).sort()) databaseSqlite.exec(fs.readFileSync(path.join(migrationsDirectory, file), 'utf8'))

const database = {
  prepare(sql) {
    const bind = []
    const statement = {
      bind(...args) { bind.push(...args); return statement },
      async first() { const row = databaseSqlite.prepare(sql).get(...bind); return row === undefined ? null : row },
      async all() { return { results: databaseSqlite.prepare(sql).all(...bind) } },
      async run() { const result = databaseSqlite.prepare(sql).run(...bind); return { meta: { changes: Number(result.changes ?? 0) } } },
      executeSync() { const result = databaseSqlite.prepare(sql).run(...bind); return { meta: { changes: Number(result.changes ?? 0) } } }
    }
    return statement
  },
  async batch(statements) {
    databaseSqlite.exec('BEGIN')
    try {
      const results = statements.map((statement) => statement.executeSync())
      databaseSqlite.exec('COMMIT')
      return results
    } catch (error) {
      databaseSqlite.exec('ROLLBACK')
      throw error
    }
  }
}

const service = spawn(process.execPath, [inventoryEntry], {
  cwd: inventoryDirectory,
  env: { ...process.env, INVENTORY_PORT: '0', INVENTORY_HOST: '127.0.0.1', INVENTORY_INTERNAL_AUTH: internalAuth, INVENTORY_ADMIN_ENABLED: 'true', INVENTORY_ADMIN_TOKEN: adminToken, INVENTORY_DATA_FILE: inventoryDataFile },
  stdio: ['ignore', 'pipe', 'inherit']
})
let output = ''
service.stdout.on('data', (chunk) => { output += chunk.toString() })
let inventoryPort = 0
for (let index = 0; index < 100; index += 1) {
  const portMatch = output.match(/(?:INVENTORY_LISTENING|127\.0\.0\.1:)(\d+)/)
  if (portMatch) {
    inventoryPort = Number(portMatch[1])
    break
  }
  await new Promise((resolve) => setTimeout(resolve, 20))
}
assert.ok(inventoryPort)
const inventoryBaseUrl = `http://127.0.0.1:${inventoryPort}`
const inventorySeedResponse = await fetch(`${inventoryBaseUrl}/admin/api/inventory`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Admin-Auth': adminToken, Origin: inventoryBaseUrl },
  body: JSON.stringify({ sku: 'us_res_static', quantity: 25 })
})
assert.equal(inventorySeedResponse.status, 200)

const environment = {
  DB: database,
  JWT_SECRET: jwtSecret,
  PUBLIC_BASE_URL: baseOrigin,
  PAYMENT_API_BASE: 'https://pay.example.test',
  PAYMENT_PID: paymentPid,
  PAYMENT_KEY: paymentKey,
  INVENTORY_BASE_URL: inventoryBaseUrl,
  INVENTORY_INTERNAL_AUTH: internalAuth,
  INVENTORY_ALLOW_INSECURE_LOCALHOST: 'true',
  PROXY_MANUAL_RETRY_ENABLED: 'true'
}

const callWorker = async (pathname, options = {}) => {
  const headers = { ...(options.headers || {}) }
  let body
  if (options.jsonBody !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.jsonBody)
  } else if (options.formBody !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    const form = new URLSearchParams()
    for (const [key, value] of Object.entries(options.formBody)) form.set(key, String(value))
    body = form.toString()
  }
  const response = await workerApp.fetch(new Request(`${options.origin || baseOrigin}${pathname}`, { method: options.method || 'GET', headers, body }), environment)
  const text = await response.text()
  let json = null
  try { json = JSON.parse(text) } catch (error) {}
  return { status: response.status, text, json }
}

const register = async () => {
  const response = await callWorker('/api/auth/register', {
    method: 'POST',
    jsonBody: { email: `proxy-${Date.now()}@example.com`, password: randomUUID(), deviceId: `proxy-device-${Date.now()}`, deviceName: 'Proxy Test', os: 'test' }
  })
  assert.equal(response.status, 200)
  return { token: response.json.data.accessToken, userId: response.json.data.user.id }
}

const buyer = await register()
const authHeaders = { Authorization: `Bearer ${buyer.token}` }
const initialState = await callWorker('/api/proxy-shop/state', { headers: authHeaders })
assert.equal(initialState.status, 200)
assert.equal(initialState.json.catalog.length, 3)
assert.equal(initialState.json.catalog[0].sku, 'us_res_static')
assert.equal(initialState.json.available, 25)

const invalidQuantity = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'bad', sku: 'us_res_static', days: 30, quantity: 21 } })
assert.equal(invalidQuantity.status, 400)
const created = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'request-1', sku: 'us_res_static', days: 30, quantity: 1 } })
assert.equal(created.status, 201)
assert.equal(created.json.order.status, 'pending_payment')
assert.match(created.json.order.id, /^PX/)
assert.match(created.json.order.payUrl, /\/pay\/proxy\/PX/)
const duplicate = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'request-1', sku: 'us_res_static', days: 30, quantity: 1 } })
assert.equal(duplicate.status, 200)
assert.equal(duplicate.json.order.id, created.json.order.id)
const conflict = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'request-1', sku: 'us_res_static', days: 90, quantity: 1 } })
assert.equal(conflict.status, 409)

const payPage = await callWorker(`/pay/proxy/${created.json.order.id}`)
assert.equal(payPage.status, 200)
assert.match(payPage.text, /submit\.php/)
const callbackFields = { pid: paymentPid, out_trade_no: created.json.order.id, trade_status: 'TRADE_SUCCESS', money: '60.00', trade_no: 'TRADE-PROXY-1' }
callbackFields.sign = buildEpaySignature(callbackFields, paymentKey)
callbackFields.sign_type = 'MD5'
const badMoney = await callWorker('/api/payment/notify', { method: 'POST', formBody: { ...callbackFields, money: '60.01' } })
assert.equal(badMoney.status, 400)
const paid = await callWorker('/api/payment/notify', { method: 'POST', formBody: callbackFields })
assert.equal(paid.status, 200)
assert.equal(paid.text, 'success')
const replay = await callWorker('/api/payment/notify', { method: 'POST', formBody: callbackFields })
assert.equal(replay.status, 200)
const fulfilledState = await callWorker('/api/proxy-shop/state', { headers: authHeaders })
assert.equal(fulfilledState.json.orders[0].status, 'fulfilled')
assert.equal(fulfilledState.json.allocations.length, 1)
const allocationId = fulfilledState.json.allocations[0].id
const renewal = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'request-renew', sku: 'us_res_static', days: 90, quantity: 1, allocationId } })
assert.equal(renewal.status, 201)
const renewalMoney = { pid: paymentPid, out_trade_no: renewal.json.order.id, trade_status: 'TRADE_SUCCESS', money: '150.00', trade_no: 'TRADE-PROXY-2' }
renewalMoney.sign = buildEpaySignature(renewalMoney, paymentKey)
renewalMoney.sign_type = 'MD5'
const renewalPaid = await callWorker('/api/payment/notify', { method: 'POST', formBody: renewalMoney })
assert.equal(renewalPaid.status, 200)
const renewedState = await callWorker('/api/proxy-shop/state', { headers: authHeaders })
assert.equal(renewedState.json.orders[0].status, 'fulfilled')
assert.equal(renewedState.json.allocations[0].id, allocationId)
assert.equal(renewedState.json.allocations[0].uses, 1)

const bulk = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'request-bulk', sku: 'us_res_static', days: 365, quantity: 20 } })
assert.equal(bulk.status, 201)
const bulkCallback = { pid: paymentPid, out_trade_no: bulk.json.order.id, trade_status: 'TRADE_SUCCESS', money: '10000.00', trade_no: 'TRADE-PROXY-BULK' }
bulkCallback.sign = buildEpaySignature(bulkCallback, paymentKey)
bulkCallback.sign_type = 'MD5'
assert.equal((await callWorker('/api/payment/notify', { method: 'POST', formBody: bulkCallback })).status, 200)
const bulkState = await callWorker('/api/proxy-shop/state', { headers: authHeaders })
assert.ok(bulkState.json.orders.some((order) => order.id === bulk.json.order.id && order.status === 'fulfilled'))

const partial = await callWorker('/api/proxy-shop/orders', { method: 'POST', headers: authHeaders, jsonBody: { requestId: 'request-partial', sku: 'us_res_static', days: 30, quantity: 2 } })
assert.equal(partial.status, 201)
const partialLineRows = databaseSqlite.prepare('SELECT line_id FROM proxy_order_lines WHERE order_id = ? ORDER BY line_id').all(partial.json.order.id)
const failedPartialLineId = partialLineRows[1].line_id
const originalFetch = globalThis.fetch
globalThis.fetch = async (url, options) => {
  if (String(url).endsWith('/internal/activate') && String(options?.body || '').includes(failedPartialLineId)) {
    return new Response(JSON.stringify({ error: 'TEST_ACTIVATE_FAILED', message: 'synthetic activation failure' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
  }
  return originalFetch(url, options)
}
const partialCallback = { pid: paymentPid, out_trade_no: partial.json.order.id, trade_status: 'TRADE_SUCCESS', money: '120.00', trade_no: 'TRADE-PROXY-PARTIAL' }
partialCallback.sign = buildEpaySignature(partialCallback, paymentKey)
partialCallback.sign_type = 'MD5'
assert.equal((await callWorker('/api/payment/notify', { method: 'POST', formBody: partialCallback })).status, 200)
globalThis.fetch = originalFetch
const partialState = await callWorker('/api/proxy-shop/state', { headers: authHeaders })
assert.equal(partialState.json.orders.find((order) => order.id === partial.json.order.id).status, 'paid_pending_fulfillment')
const partialRetry = await fulfillProxyOrder(environment, partial.json.order.id, { force: true })
assert.equal(partialRetry.state, 'fulfilled')

service.kill('SIGTERM')
console.log('PASS proxy-shop-flow')
