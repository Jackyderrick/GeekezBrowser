import assert from 'node:assert/strict'
import { buildEpaySignature } from '../src/epay-crypto.js'

export async function verifyShop(callWorker, env, headers) {
  const originalFetch = globalThis.fetch
  const nodes = new Map()
  const requests = new Set()
  const released = []
  const renewed = new Set()
  let unavailable = 'reserve'
  const state = () => callWorker('/api/proxy-shop/state', { env, headers })
  const buy = input => callWorker('/api/proxy-shop/orders', {
    env, headers, method: 'POST', jsonBody: { requestId: crypto.randomUUID(), region: 'US', quantity: 2, days: 30, ...input }
  })
  globalThis.fetch = async (target, options) => {
    const url = new URL(target)
    assert.equal(url.origin, 'http://127.0.0.1:8788')
    assert.equal(options.headers['X-Internal-Auth'], env.PROXY_INTERNAL_AUTH)
    const requestId = options.headers['X-Request-Id']
    assert.ok(requestId && !requests.has(requestId))
    requests.add(requestId)
    const body = JSON.parse(options.body || '{}')
    const parts = url.pathname.split('/')
    const action = parts.at(-1)
    if (action === 'inventory') return Response.json({ ok: true, items: [{ skuCode: 'us_res_static', countryCode: 'US', availableCount: 3 }] })
    if (action === unavailable && body.orderId.endsWith('#2')) return Response.json({ code: 'OUT_OF_STOCK' }, { status: 409 })
    if (action === 'reserve') {
      assert.equal(body.ttlSeconds, 900)
      assert.ok(body.orderId.startsWith(body.parentOrderId + '#'))
      const allocationId = crypto.randomUUID()
      const item = { allocationId, externalUserId: body.externalUserId, externalOrderId: body.orderId,
        skuCode: body.skuCode, status: 'reserved', reservedUntil: Date.now() + 900000,
        timezone: body.orderId.endsWith('#1') ? 'America/New_York' : 'America/Los_Angeles' }
      nodes.set(allocationId, item)
      return Response.json({ ok: true, allocation: item })
    }
    const item = nodes.get(body.allocationId || (options.body ? parts.at(-2) : action))
    if (action === 'release') released.push(item.allocationId)
    if (action === 'confirm' && item.status !== 'active') {
      item.status = 'active'
      item.expiresAt = Date.now() + body.durationDays * 86400000
      item.proxyUrl = crypto.randomUUID()
      if (body.orderId.endsWith('#1')) throw new DOMException('timeout', 'TimeoutError')
    }
    if (action === 'renew' && !renewed.has(body.orderId)) {
      renewed.add(body.orderId)
      item.status = 'active'
      item.expiresAt = Math.max(Date.now(), item.expiresAt) + body.durationDays * 86400000
    }
    return Response.json({ ok: true, allocation: item })
  }
  try {
    assert.equal((await callWorker('/api/proxy-shop/state', { env })).status, 401)
    assert.equal((await buy()).json.error.code, 'OUT_OF_STOCK')
    assert.equal(released.length, 1)
    unavailable = 'confirm'
    const requestId = crypto.randomUUID()
    const pair = await Promise.all([buy({ requestId }), buy({ requestId })])
    const id = pair.find(result => result.status === 200).json.data.id
    assert.equal(nodes.size, 3)
    assert.equal((await callWorker('/pay/proxy/' + id, { env })).status, 200)
    const owner = [...nodes.values()][1].externalUserId
    const notify = async (changes = {}, sign = true) => {
      const fields = { pid: env.PAYMENT_PID, trade_status: 'TRADE_SUCCESS', trade_no: id, money: '120.00', param: owner, out_trade_no: id, ...changes }
      if (sign) fields.sign = buildEpaySignature(fields, env.PAYMENT_KEY)
      return callWorker('/api/payment/notify', { env, method: 'POST', formBody: fields })
    }
    assert.equal((await notify({}, false)).status, 400)
    assert.equal((await notify({ money: '119.99' })).status, 400)
    assert.equal((await notify({ param: 'other' })).status, 400)
    assert.equal((await notify()).status, 200)
    assert.equal((await state()).json.data.orders.find(order => order.id === id).status, 'paid_pending_fulfillment')
    unavailable = ''
    await Promise.all([notify(), notify()])
    const snapshot = await state()
    assert.deepEqual(snapshot.json.data.items.map(item => item.timezone).sort(), ['America/Los_Angeles', 'America/New_York'])
    const node = [...nodes.values()][1]
    const read = () => callWorker('/api/proxy-shop/items/' + node.allocationId, { env, headers })
    assert.ok(!snapshot.text.includes(node.proxyUrl))
    assert.equal((await read()).json.data.proxyUrl, node.proxyUrl)
    node.externalUserId = 'other'
    assert.equal((await read()).status, 403)
    node.externalUserId = owner
    node.status = 'replaced'
    assert.equal((await read()).json.data.proxyUrl, null)
    node.status = 'expired'
    node.expiresAt = Date.now() - 259200001
    assert.equal((await read()).json.data.proxyUrl, null)
    const renew = () => buy({ renewId: node.allocationId, quantity: 1, days: 90 })
    assert.equal((await renew()).json.error.code, 'GRACE_EXPIRED')
    node.expiresAt = Date.now() - 1000
    const renewal = (await renew()).json.data.id
    const payment = { out_trade_no: renewal, trade_no: renewal, money: '150.00' }
    await Promise.all([notify(payment), notify(payment)])
    assert.equal(renewed.size, 1)
    assert.equal((await read()).json.data.active, true)
    console.log('PASS proxy shop ownership, partial rollback, replay, timeout, grace and timezone')
  } finally {
    globalThis.fetch = originalFetch
  }
}
