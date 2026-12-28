import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyEpaySignature } from '../src/epay-crypto.js'
import { createFixture } from './proxy-shop-fixture.mjs'

const expectError = (response, status, code) => {
  assert.equal(response.status, status)
  assert.equal(response.json.error, code)
  assert.ok(response.json.message)
}

const createOrder = async (buyer, input) => {
  const response = await buyer.order(input)
  assert.equal(response.status, 201)
  assert.equal(response.json.order.status, 'pending_payment')
  return response.json.order
}

test('shop authentication, explicit configuration, protected inventory channel and disabled products', async t => {
  const fixture = await createFixture(t)
  const { env, call, sqlite } = fixture
  expectError(await call('/api/proxy-shop/state'), 401, 'TOKEN_INVALID')
  const buyer = await fixture.register()
  const initial = await buyer.state()
  assert.deepEqual(initial.json.catalog, [30, 90, 365].map((days, index) => ({
    sku: 'us_res_static', days, priceCents: [6000, 15000, 50000][index]
  })))
  assert.equal(initial.json.available, 25)
  const configured = { ...env }
  for (const overrides of [
    { INVENTORY_BASE_URL: '' }, { INVENTORY_BASE_URL: fixture.inventoryOrigin },
    { INVENTORY_BASE_URL: 'https://localhost' }, { INVENTORY_BASE_URL: 'http://inventory.test' },
    { INVENTORY_BASE_URL: 'https://inventory.test/redirect' }, { INVENTORY_SERVICE: undefined },
    { INVENTORY_INTERNAL_AUTH: '' }
  ]) {
    Object.assign(env, configured, overrides)
    expectError(await buyer.state(), 503, 'INVENTORY_UNAVAILABLE')
    expectError(await buyer.order(), 503, 'INVENTORY_UNAVAILABLE')
  }
  Object.assign(env, configured, { INVENTORY_INTERNAL_AUTH: crypto.randomUUID() })
  expectError(await buyer.state(), 503, 'INVENTORY_UNAVAILABLE')
  Object.assign(env, configured, { INVENTORY_SERVICE: { fetch: async () => Response.json({ available: false }) } })
  expectError(await buyer.state(), 503, 'INVENTORY_UNAVAILABLE')
  Object.assign(env, configured, { INVENTORY_SERVICE: undefined, INVENTORY_MTLS: configured.INVENTORY_SERVICE })
  assert.equal((await buyer.state()).json.available, 25)
  delete env.INVENTORY_MTLS
  for (const overrides of [{ PAYMENT_API_BASE: 'http://cashier.test' }, { PAYMENT_API_BASE: 'https://cashier.invalid' }, { PAYMENT_KEY: '' }, { PUBLIC_BASE_URL: '' }]) {
    Object.assign(env, configured, overrides)
    expectError(await buyer.state(), 503, 'PAYMENT_NOT_CONFIGURED')
    expectError(await buyer.order(), 503, 'PAYMENT_NOT_CONFIGURED')
  }
  Object.assign(env, configured)
  sqlite.exec('UPDATE proxy_products SET enabled = 0')
  assert.deepEqual((await buyer.state()).json.catalog, [])
  expectError(await buyer.order(), 404, 'PRODUCT_NOT_FOUND')
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM proxy_orders').get().n, 0)
})

test('strict order types and caller-scoped idempotency under concurrent submissions', async t => {
  const fixture = await createFixture(t)
  const buyer = await fixture.register()
  const other = await fixture.register()
  for (const invalid of [
    { sku: 'unknown' }, { days: 60 }, { days: '30' }, { quantity: 0 }, { quantity: 21 },
    { quantity: 1.5 }, { quantity: true }, { quantity: '1' }, { quantity: undefined },
    { allocationId: 'asset', quantity: 2 }, { allocationId: '' }, { allocationId: null },
    { requestId: ' ' }, { requestId: 1 }, { requestId: 'x'.repeat(129) }
  ]) expectError(await buyer.order(invalid), 400, 'INVALID_INPUT')
  const input = { requestId: 'same-request', days: 365, quantity: 20, amountCents: 1 }
  const responses = await Promise.all(Array.from({ length: 6 }, () => buyer.order(input)))
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 200, 200, 200, 200, 201])
  const order = responses[0].json.order
  assert.equal(new Set(responses.map(response => response.json.order.id)).size, 1)
  assert.equal(order.amountCents, 1000000)
  expectError(await buyer.order({ ...input, days: 30 }), 409, 'REQUEST_ID_CONFLICT')
  assert.equal((await buyer.state()).json.available, 5)
  assert.deepEqual((await other.state()).json.orders, [])
  assert.notEqual((await createOrder(other, { requestId: input.requestId })).id, order.id)
  assert.equal((await fixture.notify(order)).text, 'success')
  const state = (await buyer.state()).json
  assert.equal(state.orders[0].status, 'fulfilled')
  assert.equal(state.allocations.length, 20)
  assert.equal(new Set(state.allocations.map(item => item.id)).size, 20)
  assert.ok(state.allocations.every(item => item.expiresAt.endsWith('Z')))
  assert.deepEqual((await other.state()).json.allocations, [])
  expectError(await other.order({ allocationId: state.allocations[0].id }), 404, 'ALLOCATION_NOT_FOUND')
})

test('checkout signature, signed cent mismatch, forged callback, wrong merchant and concurrent replay', async t => {
  const fixture = await createFixture(t)
  const { env, sqlite, call, notify, signedPayment, getOrder } = fixture
  const buyer = await fixture.register()
  const order = await createOrder(buyer)
  assert.match(order.id, /^PX/)
  assert.equal(order.payUrl, `${env.PUBLIC_BASE_URL}/pay/proxy/${order.id}`)
  const page = await call(new URL(order.payUrl).pathname)
  assert.equal(page.status, 200)
  assert.match(page.text, /cashier\.test\/submit\.php/)
  const fields = Object.fromEntries(Array.from(page.text.matchAll(/name="([^"]+)" value="([^"]+)"/g), match => [match[1], match[2]]))
  assert.ok(verifyEpaySignature(fields, env.PAYMENT_KEY))
  assert.equal(fields.money, '60.00')
  assert.equal(fields.out_trade_no, order.id)
  assert.equal(fields.notify_url, env.PUBLIC_BASE_URL + '/api/payment/notify')
  assert.equal(page.text.includes(buyer.userId), false)
  const callback = '/api/payment/notify'
  assert.equal((await call(callback, { form: { ...signedPayment(order), sign: '' } })).status, 400)
  assert.equal((await call(callback, { form: { ...signedPayment(order), trade_no: 'changed' } })).status, 400)
  for (const overrides of [
    { pid: 'different' }, { money: '60.01' }, { money: '59.99' }, { money: '60.001' },
    { money: '6e1' }, { trade_no: '' }, { trade_status: 'FAILED', status: 'paid' }, { sign_type: 'other' }
  ]) assert.equal((await notify(order, overrides)).status, 400)
  assert.equal((await notify(order, { out_trade_no: 'PXUNKNOWN' })).status, 404)
  assert.equal(getOrder(order.id).status, 'pending_payment')
  const notifications = await Promise.all(Array.from({ length: 8 }, () => notify(order)))
  assert.ok(notifications.every(result => result.status === 200 && result.text === 'success'))
  assert.equal((await call(callback + '?' + new URLSearchParams(signedPayment(order)))).text, 'success')
  assert.equal((await notify(order, { trade_no: 'other' })).status, 409)
  assert.equal(getOrder(order.id).fulfillment_attempts, 1)
  assert.equal((await buyer.state()).json.allocations.length, 1)
  assert.doesNotMatch((await call(new URL(order.payUrl).pathname)).text, /submit\.php/)
  assert.match((await call(new URL(fields.return_url).pathname + new URL(fields.return_url).search)).text, /返回商城/)
  const another = await createOrder(buyer)
  assert.equal((await notify(another, { trade_no: signedPayment(order).trade_no })).status, 409)
  assert.equal(getOrder(another.id).status, 'pending_payment')
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM payment_orders').get().n, 0)
})

test('two equal-term renewal orders extend one allocation twice without consuming more stock', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  const purchase = await createOrder(buyer)
  await fixture.notify(purchase)
  const asset = (await buyer.state()).json.allocations[0]
  const renewal = { days: 90, allocationId: asset.id }
  const first = await createOrder(buyer, renewal)
  const second = await createOrder(buyer, renewal)
  await Promise.all([fixture.notify(first), fixture.notify(second)])
  await fixture.notify(first)
  const state = (await buyer.state()).json
  assert.equal(state.available, 0)
  assert.equal(state.allocations.length, 1)
  assert.equal(state.allocations[0].id, asset.id)
  assert.equal(state.allocations[0].uses, 2)
  assert.equal(Date.parse(state.allocations[0].expiresAt) - Date.parse(asset.expiresAt), 180 * 86400000)
  const inventory = fixture.env.INVENTORY_SERVICE
  const fetchInventory = inventory.fetch
  inventory.fetch = async (url, options) => {
    if (!url.endsWith('/internal/allocations')) return fetchInventory(url, options)
    const result = await (await fetchInventory(url, options)).json()
    result.allocations[0].expiresAt = new Date(0).toISOString()
    return Response.json(result)
  }
  assert.equal((await buyer.state()).json.allocations[0].status, 'expired')
  expectError(await buyer.order(renewal), 409, 'GRACE_EXPIRED')
})

test('partial reservation releases every acquired unit and the failed order cannot be paid', async t => {
  const fixture = await createFixture(t, 2)
  const buyer = await fixture.register()
  const failed = await buyer.order({ requestId: 'short-stock', quantity: 3 })
  expectError(failed, 409, 'OUT_OF_STOCK')
  const state = (await buyer.state()).json
  assert.equal(state.available, 2)
  assert.equal(state.orders[0].status, 'failed')
  assert.equal((await fixture.inventory()).counts.released, 2)
  assert.equal((await fixture.call(new URL(state.orders[0].payUrl).pathname)).status, 410)
  assert.equal((await buyer.order({ requestId: 'short-stock', quantity: 3 })).json.order.id, state.orders[0].id)
  const audit = fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'proxy_order_reservation_failure'").get()
  assert.equal(audit.n, 1)
})

test('expired checkout and late signed payment enter pending state, then recover using the same line', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  const order = await createOrder(buyer)
  fixture.advanceInventory(901000)
  fixture.sqlite.prepare('UPDATE proxy_orders SET expires_at = ? WHERE id = ?').run(Math.floor(Date.now() / 1000), order.id)
  assert.equal((await fixture.call(new URL(order.payUrl).pathname)).status, 410)
  assert.equal(fixture.getOrder(order.id).status, 'expired')
  assert.equal((await buyer.state()).json.available, 1)
  assert.equal((await fixture.notify(order)).text, 'success')
  await fixture.notify(order)
  assert.equal(fixture.getOrder(order.id).status, 'paid_pending_fulfillment')
  assert.equal(fixture.getOrder(order.id).fulfillment_attempts, 0)
  assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'proxy_late_payment'").get().n, 1)
  await fixture.tick()
  assert.equal(fixture.getOrder(order.id).fulfillment_attempts, 0)
  fixture.makeDue(order.id)
  await fixture.tick()
  assert.equal(fixture.getOrder(order.id).status, 'paid_pending_fulfillment')
  fixture.makeDue(order.id)
  await fixture.tick()
  assert.equal(fixture.getOrder(order.id).status, 'fulfilled')
  assert.equal((await fixture.inventory()).counts.active, 1)
})

test('partial activation failure is bounded, audited and recoverable by an explicitly enabled administrator', async t => {
  const fixture = await createFixture(t, 2)
  const { env, sqlite, getOrder, tick, notify, inventoryFetch } = fixture
  const buyer = await fixture.register()
  const admin = await fixture.register()
  sqlite.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(admin.userId)
  const order = await createOrder(buyer, { quantity: 2 })
  let firstCalls = 0
  let secondCalls = 0
  env.INVENTORY_SERVICE.fetch = async (url, options) => {
    if (url.endsWith('/internal/activate')) {
      const { lineId } = JSON.parse(options.body)
      if (lineId.endsWith('-02')) {
        secondCalls++
        return Response.json({ error: 'TEST_UNAVAILABLE', message: 'unavailable' }, { status: 503 })
      }
      firstCalls++
    }
    return inventoryFetch(url, options)
  }
  assert.equal((await notify(order)).text, 'success')
  assert.equal(getOrder(order.id).status, 'paid_pending_fulfillment')
  assert.equal((await buyer.state()).json.allocations.length, 1)
  await Promise.all([tick(), notify(order)])
  assert.equal(secondCalls, 1)
  for (let attempt = 2; attempt <= 3; attempt++) {
    fixture.makeDue(order.id)
    await Promise.all([tick(), tick(), notify(order), notify(order)])
    assert.equal(getOrder(order.id).fulfillment_attempts, attempt)
    assert.equal(secondCalls, attempt)
  }
  assert.equal(getOrder(order.id).next_retry_at, null)
  await tick()
  await notify(order)
  assert.equal(secondCalls, 3)
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'proxy_fulfillment_exhausted'").get().n, 1)
  expectError(await admin.retry(order.id), 403, 'MANUAL_RETRY_DISABLED')
  env.PROXY_MANUAL_RETRY_ENABLED = 'true'
  expectError(await buyer.retry(order.id), 403, 'FORBIDDEN')
  expectError(await fixture.call(`/api/admin/proxy-orders/${order.id}/retry`, { method: 'POST' }), 401, 'TOKEN_INVALID')
  env.INVENTORY_SERVICE.fetch = inventoryFetch
  const results = await Promise.all([admin.retry(order.id), admin.retry(order.id)])
  assert.ok(results.some(response => response.json.state === 'fulfilled'))
  assert.equal(getOrder(order.id).fulfillment_attempts, 4)
  assert.equal(firstCalls, 1)
  assert.equal((await buyer.state()).json.allocations.length, 2)
  assert.equal((await fixture.inventory()).counts.active, 2)
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'proxy_manual_retry' AND user_id = ?").get(admin.userId).n, 1)
})

test('a lost activation response leaves the unit intact and does not block other lines', async t => {
  const fixture = await createFixture(t, 2)
  const buyer = await fixture.register()
  const order = await createOrder(buyer, { quantity: 2 })
  let lost = false
  fixture.env.INVENTORY_SERVICE.fetch = async (url, options) => {
    const response = await fixture.inventoryFetch(url, options)
    if (!lost && url.endsWith('/internal/activate')) {
      lost = true
      await response.text()
      throw new Error('synthetic lost response')
    }
    return response
  }
  await fixture.notify(order)
  assert.equal(fixture.getOrder(order.id).status, 'paid_pending_fulfillment')
  assert.equal((await fixture.inventory()).counts.active, 2)
  assert.equal((await buyer.state()).json.allocations.length, 1)
  fixture.makeDue(order.id)
  await fixture.tick()
  assert.equal(fixture.getOrder(order.id).status, 'fulfilled')
  assert.equal((await buyer.state()).json.allocations.length, 2)
  assert.equal((await fixture.inventory()).counts.active, 2)
})

test('a failed local renewal write rolls back both rows and replays the original inventory result once', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  await fixture.notify(await createOrder(buyer))
  const before = (await buyer.state()).json.allocations[0]
  const renewal = await createOrder(buyer, { allocationId: before.id })
  fixture.sqlite.exec(`CREATE TRIGGER reject_line BEFORE UPDATE OF line_status ON proxy_order_lines
    WHEN NEW.line_status = 'fulfilled' BEGIN SELECT RAISE(ABORT, 'test fault'); END`)
  await fixture.notify(renewal)
  assert.equal(fixture.getOrder(renewal.id).status, 'paid_pending_fulfillment')
  const stored = fixture.sqlite.prepare('SELECT uses, expires_at FROM proxy_allocations WHERE id = ?').get(before.id)
  assert.equal(stored.uses, 0)
  assert.equal(stored.expires_at, before.expiresAt)
  assert.equal(Date.parse((await buyer.state()).json.allocations[0].expiresAt) - Date.parse(before.expiresAt), 30 * 86400000)
  fixture.sqlite.exec('DROP TRIGGER reject_line')
  fixture.makeDue(renewal.id)
  await fixture.tick()
  const after = (await buyer.state()).json.allocations[0]
  assert.equal(after.uses, 1)
  assert.equal(Date.parse(after.expiresAt) - Date.parse(before.expiresAt), 30 * 86400000)
})

test('while reservations are in flight a duplicate can see the order but cannot enter checkout', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  const request = { requestId: 'reserving' }
  const reserved = Promise.withResolvers()
  const resume = Promise.withResolvers()
  fixture.env.INVENTORY_SERVICE.fetch = async (url, options) => {
    if (url.endsWith('/internal/reserve')) {
      reserved.resolve()
      await resume.promise
    }
    return fixture.inventoryFetch(url, options)
  }
  const creating = buyer.order(request)
  await reserved.promise
  try {
    const duplicate = (await buyer.order(request)).json.order
    assert.equal((await fixture.call(new URL(duplicate.payUrl).pathname)).status, 409)
    assert.equal((await fixture.notify(duplicate)).status, 409)
    assert.equal(fixture.getOrder(duplicate.id).paid_at, null)
  } finally {
    resume.resolve()
  }
  const created = (await creating).json.order
  assert.equal((await fixture.call(new URL(created.payUrl).pathname)).status, 200)
  await fixture.notify(created)
  assert.equal(fixture.getOrder(created.id).status, 'fulfilled')
})

test('automatic recovery finishes an interrupted final attempt without activating again', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  const order = await createOrder(buyer)
  await fixture.notify(order)
  fixture.sqlite.prepare(`UPDATE proxy_orders SET status = 'paid_pending_fulfillment',
    fulfillment_attempts = 3, next_retry_at = 1, fulfilled_at = NULL WHERE id = ?`).run(order.id)
  fixture.env.INVENTORY_SERVICE.fetch = () => assert.fail('no new activation expected')
  await fixture.tick()
  assert.equal(fixture.getOrder(order.id).status, 'fulfilled')
  assert.equal(fixture.getOrder(order.id).fulfillment_attempts, 3)
  assert.equal(fixture.getOrder(order.id).next_retry_at, null)
})

test('a release outage leaves a durable alert and the reservation expires automatically', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  fixture.env.INVENTORY_SERVICE.fetch = (url, options) => url.endsWith('/internal/release')
    ? Response.json({ error: 'UNAVAILABLE', message: 'test' }, { status: 503 })
    : fixture.inventoryFetch(url, options)
  expectError(await buyer.order({ quantity: 2 }), 409, 'OUT_OF_STOCK')
  assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'proxy_inventory_release_failure'").get().n, 1)
  fixture.advanceInventory(901000)
  assert.equal((await buyer.state()).json.available, 1)
})

test('owned live allocations follow external changes and enforce the exact renewal boundary', async t => {
  const fixture = await createFixture(t, 1)
  const buyer = await fixture.register()
  const other = await fixture.register()
  await fixture.notify(await createOrder(buyer))
  const asset = (await buyer.state()).json.allocations[0]
  expectError(await buyer.item(asset.id), 409, 'PROXY_UNAVAILABLE')
  const now = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now })
  const { env } = fixture
  const live = { allocationId: asset.id, userId: buyer.userId, sku: asset.sku, status: 'active',
    expiresAt: new Date(now + 1).toISOString(), proxyUrl: 'http://example.invalid' }
  env.INVENTORY_DEMO_ENABLED = 'false'
  expectError(await buyer.state(), 503, 'INVENTORY_UNAVAILABLE')
  env.INVENTORY_SERVICE.fetch = async (url, options) => {
    if (url.includes('/internal/stock')) return Response.json({ available: 0 })
    assert.ok(url.endsWith('/internal/allocations'))
    const request = JSON.parse(options.body)
    assert.equal(request.userId, buyer.userId)
    assert.deepEqual(request.allocationIds, [asset.id])
    return Response.json({ allocations: [live] })
  }
  expectError(await other.item(asset.id), 409, 'PROXY_UNAVAILABLE')
  const state = await buyer.state()
  assert.doesNotMatch(state.text, /proxyUrl|example.invalid/)
  assert.equal(state.json.allocations[0].expiresAt, live.expiresAt)
  assert.equal((await buyer.item(asset.id)).json.proxyUrl, live.proxyUrl)
  live.userId = other.userId
  expectError(await buyer.item(asset.id), 502, 'INVENTORY_INVALID_RESPONSE')
  live.userId = buyer.userId
  t.mock.timers.tick(1)
  expectError(await buyer.item(asset.id), 409, 'PROXY_UNAVAILABLE')
  assert.equal((await buyer.state()).json.allocations[0].status, 'expired')
  const renewal = { allocationId: asset.id }
  await createOrder(buyer, renewal)
  live.expiresAt = new Date(Date.now() - 72 * 3600000 + 1).toISOString()
  assert.equal((await buyer.state()).json.allocations[0].renewable, true)
  const last = await createOrder(buyer, renewal)
  t.mock.timers.tick(1)
  assert.equal((await buyer.state()).json.allocations[0].renewable, false)
  expectError(await buyer.order(renewal), 409, 'GRACE_EXPIRED')
  assert.equal((await fixture.call(new URL(last.payUrl).pathname)).status, 410)
  t.mock.timers.tick(1)
  expectError(await buyer.order(renewal), 409, 'GRACE_EXPIRED')
  live.expiresAt = new Date(Date.now() + 86400000).toISOString()
  assert.equal((await buyer.state()).json.allocations[0].status, 'active')
  assert.equal((await buyer.item(asset.id)).status, 200)
  live.status = 'released'
  expectError(await buyer.item(asset.id), 409, 'PROXY_UNAVAILABLE')
  expectError(await buyer.order(renewal), 409, 'GRACE_EXPIRED')
})
