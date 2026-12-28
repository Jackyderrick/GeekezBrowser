import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as settle } from 'node:timers/promises'
import { sampleState, profiles, createMock } from './fixture.mjs'
import { bindingPayload, createResidential, dateTime, initialView, itemStatus, money, plans, quote, stock } from './residential.mjs'
import { messages, translate } from './messages.mjs'

const now = Date.UTC(2026, 0, 1, 2, 30)
const day = 86400000
const buy = { days: 30, quantity: 2 }

function setup(t, invoke = createMock()) {
  const view = initialView()
  const shop = createResidential(invoke, view)
  t.after(shop.stop)
  return { view, ...shop }
}

test('US stock caps integer quantities and all plans total in cents', () => {
  const data = sampleState(now)
  data.regions.unshift({ region: 'CA', available: 50 })
  assert.equal(stock(data), 8)
  assert.deepEqual(plans.map(({ days }) => quote(data, { days, quantity: 8 })), [48000, 120000, 400000])
  for (const quantity of [0, -1, 1.1, 9, '', '1', NaN, Infinity]) {
    assert.equal(quote(data, { days: 30, quantity }), null)
  }
  data.regions[1].available = 25
  assert.equal(quote(data, { days: 365, quantity: 20 }), 1000000)
  assert.equal(quote(data, { days: 365, quantity: 21 }), null)
  assert.equal(quote(data, { days: 31, quantity: 1 }), null)
  assert.match(money(6000, 'zh'), /60\.00/)
  assert.match(money(15000, 'en'), /CN¥150\.00/)
})

test('renewal is for one eligible line without new inventory', () => {
  const data = sampleState(now)
  data.regions = []
  assert.equal(quote(data, buy, now), null)
  const renewal = { days: 90, quantity: 1, renewId: 'central' }
  assert.equal(quote(data, renewal, now), 15000)
  assert.equal(quote(data, { ...renewal, quantity: 2 }, now), null)
  assert.equal(quote(data, { ...renewal, renewId: 'mountain' }, now), null)
  assert.equal(quote(data, { ...renewal, renewId: 'missing' }, now), null)
  data.items[2].renewable = false
  assert.equal(quote(data, renewal, now), null)
})

test('expiry uses line-local calendar date and time zone', () => {
  const [west, east] = sampleState(now).items
  assert.match(dateTime(now, west.timezone, 'en'), /Dec 31, 2025.*06:30.*PM.*PST/)
  assert.match(dateTime(now, east.timezone, 'en'), /Dec 31, 2025.*09:30.*PM.*EST/)
  assert.match(dateTime(now, 'UTC', 'zh'), /2026/)
  assert.equal(dateTime(now, 'Invalid/Zone', 'en'), '')
})

test('three-day reminder and grace include exact bounds, expiry blocks binding immediately', () => {
  const line = sampleState(now).items[0]
  const at = delta => itemStatus({ ...line, expiresAt: now + delta }, now)
  assert.equal(at(3 * day + 1).label, 'active')
  assert.equal(at(3 * day).label, 'expiring')
  assert.equal(at(1).canBind, true)
  assert.equal(at(0).canBind, false)
  assert.equal(at(0).canRenew, true)
  assert.equal(at(-3 * day).canRenew, true)
  assert.equal(at(-3 * day - 1).canRenew, false)
  assert.equal(itemStatus({ ...line, active: false }, now).canBind, false)
  assert.equal(itemStatus({ ...line, renewable: false }, now).canRenew, false)
})

test('reuse and replacement are separate permissions, creation omits profileId', () => {
  const [west, east, expired] = sampleState(now).items
  const confirmed = { reuse: true, replace: true }
  const target = profiles[0].id
  assert.deepEqual(bindingPayload(west, undefined, profiles, {}, now), { id: 'west', confirmed: true })
  assert.equal(bindingPayload(east, undefined, profiles, {}, now), null)
  assert.equal(bindingPayload(east, target, profiles, { replace: true }, now), null)
  assert.equal(bindingPayload(east, target, profiles, { reuse: true }, now), null)
  assert.equal(bindingPayload(east, 'missing', profiles, confirmed, now), null)
  assert.equal(bindingPayload(expired, target, profiles, confirmed, now), null)
  assert.deepEqual(bindingPayload(east, target, profiles, confirmed, now), {
    id: 'east', profileId: target, confirmed: true
  })
})

test('fixture contract loads state, checks out without assuming payment, binds and refreshes', async t => {
  const shop = setup(t)
  assert.equal(await shop.refresh(), true)
  assert.ok(await shop.checkout(buy))
  await settle()
  assert.equal(shop.view.data.orders[0].status, 'pending')
  assert.equal(await shop.bind('west', undefined, profiles, {}), 'demo-new')
  await settle()
  assert.equal(await shop.bind('east', 'demo-a', profiles, { reuse: true, replace: true }), 'demo-a')
})

test('one order at a time, stable UUID on retry, fresh UUID on new purchase', async t => {
  const calls = []
  const mock = createMock()
  const shop = setup(t, async (channel, payload) => {
    if (channel === 'proxy-shop-order') {
      calls.push(payload)
      if (calls.length === 1) throw new Error()
    }
    return mock(channel, payload)
  })
  await shop.refresh()
  const first = shop.checkout(buy)
  const duplicate = shop.checkout(buy)
  assert.equal(await first, null)
  assert.equal(await duplicate, null)
  assert.equal(calls.length, 1)
  assert.ok(await shop.checkout(buy))
  assert.match(calls[0].requestId, /^[a-f0-9-]{36}$/)
  assert.deepEqual(calls[0], { requestId: calls[0].requestId, region: 'US', ...buy })
  assert.deepEqual(calls[1], calls[0])
  assert.ok(await shop.checkout(buy))
  assert.notEqual(calls[1].requestId, calls[2].requestId)
})

test('checkout polls through payment and stock wait, stops on delivery', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  const data = sampleState(now)
  let reads = 0
  const mock = createMock()
  const shop = setup(t, async (channel, input) => {
    if (channel !== 'proxy-shop-state') return mock(channel, input)
    reads++
    return { ok: true, data: structuredClone(data) }
  })
  await shop.refresh()
  await shop.checkout(buy)
  await settle()
  assert.equal(reads, 2)
  for (const status of ['locking', 'paid_pending_fulfillment', 'fulfilled']) {
    data.orders[0].status = status
    t.mock.timers.tick(3000)
    await settle()
    assert.equal(shop.view.data.orders[0].status, status)
  }
  t.mock.timers.tick(30000)
  await settle()
  assert.equal(reads, 5)
  assert.equal(shop.view.timedOut, false)
})

test('poll timeout stops background calls but allows manual refresh', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  const invoke = t.mock.fn(createMock())
  const shop = setup(t, invoke)
  await shop.refresh()
  await shop.checkout(buy)
  await settle()
  t.mock.timers.tick(120000)
  await settle()
  const count = invoke.mock.callCount()
  assert.equal(shop.view.timedOut, true)
  t.mock.timers.tick(60000)
  await settle()
  assert.equal(invoke.mock.callCount(), count)
  await shop.refresh()
  assert.equal(invoke.mock.callCount(), count + 1)
})

test('both dictionaries have matching keys, variables and localized order messages', () => {
  const keys = Object.keys(messages.zh).sort()
  assert.deepEqual(keys, Object.keys(messages.en).sort())
  const variables = text => (text.match(/\{\w+\}/g) || []).sort()
  for (const key of keys) {
    assert.ok(messages.zh[key] && messages.en[key])
    assert.deepEqual(variables(messages.zh[key]), variables(messages.en[key]), key)
  }
  for (const locale of ['zh', 'en']) {
    for (const status of ['pending', 'expired', 'failed', 'locking', 'paid_pending_fulfillment', 'fulfilled']) {
      assert.ok(messages[locale][status])
      assert.ok(messages[locale]['notice_' + status])
      assert.notEqual(translate(locale, status), status)
    }
  }
})

test('focus and manual reads surface status changes of previously placed orders', async t => {
  const data = sampleState()
  const shop = setup(t, async () => ({ ok: true, data }))
  await shop.refresh()
  assert.equal(shop.view.orderId, null)
  for (const status of ['locking', 'paid_pending_fulfillment', 'fulfilled']) {
    data.orders[0].status = status
    await shop.refresh(true)
    const current = shop.view.data.orders.find(order => order.id === shop.view.orderId)
    assert.equal(current.status, status)
  }
})

test('failed and expired orders stop polling even after a transient read error', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  for (const status of ['failed', 'expired']) {
    const data = sampleState(now)
    const mock = createMock()
    let reads = 0
    const shop = setup(t, async (channel, payload) => {
      if (channel !== 'proxy-shop-state') return mock(channel, payload)
      if (++reads === 2) return null
      return { ok: true, data }
    })
    await shop.refresh()
    await shop.checkout(buy)
    await settle()
    assert.equal(shop.view.loadError, true)
    assert.equal(shop.view.data.orders[0].status, 'pending')
    data.orders[0].status = status
    t.mock.timers.tick(3000)
    await settle()
    assert.equal(shop.view.loadError, false)
    assert.equal(shop.view.data.orders[0].status, status)
    t.mock.timers.tick(150000)
    await settle()
    assert.equal(reads, 3)
    assert.equal(shop.view.timedOut, false)
  }
})

test('unmount suppresses late checkout and bind results, with no refresh or timer', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  for (const action of ['order', 'bind']) {
    let finish
    const invoke = t.mock.fn((channel, input) => {
      if (channel === 'proxy-shop-state') return createMock()(channel)
      return new Promise(resolve => { finish = () => resolve(createMock()(channel, input)) })
    })
    const shop = setup(t, invoke)
    await shop.refresh()
    const task = action === 'order' ? shop.checkout(buy) : shop.bind('west', undefined, profiles, {})
    shop.stop()
    finish()
    assert.equal(await task, null)
    t.mock.timers.tick(120000)
    await settle()
    assert.equal(shop.view.orderId, null)
    assert.equal(invoke.mock.callCount(), 2)
  }
})

test('target removal, expired reuse and missing explicit consent cannot create a profile by accident', async t => {
  const invoke = t.mock.fn(createMock())
  const shop = setup(t, invoke)
  await shop.refresh()
  const consent = { reuse: true, replace: true }
  assert.equal(await shop.bind('west', '', profiles, consent), null)
  assert.equal(await shop.bind('west', profiles[0].id, [], consent), null)
  assert.equal(await shop.bind('central', profiles[0].id, profiles, consent), null)
  assert.equal(await shop.bind('west', profiles[0].id, profiles, { replace: 1 }), null)
  assert.equal(await shop.bind('east', undefined, profiles, { reuse: 'true' }), null)
  assert.equal(invoke.mock.callCount(), 1)
})

test('a missing US row or unusable count cannot open stock, renewals still follow server flags', () => {
  const data = sampleState(now)
  data.regions = [{ region: 'CA', available: 12 }]
  assert.equal(stock(data), 0)
  for (const available of [-1, null, '4', 2.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    data.regions = [{ region: 'US', available }]
    assert.equal(stock(data), 0)
    assert.equal(quote(data, buy, now), null)
  }
  assert.equal(quote(data, { days: 365, quantity: 1, renewId: 'central' }, now), 50000)
  data.items[2].renewable = false
  assert.equal(quote(data, { days: 365, quantity: 1, renewId: 'central' }, now), null)
})

test('focus during a read coalesces, skips stale data and cannot overwrite a later refresh', async t => {
  const pending = []
  const shop = setup(t, () => new Promise(resolve => pending.push(resolve)))
  const first = shop.refresh()
  await settle()
  const same = shop.refresh()
  const focused = shop.refresh(true)
  shop.refresh(true)
  assert.equal(pending.length, 1)
  pending[0]({ ok: true, data: sampleState() })
  await settle()
  assert.equal(pending.length, 2)
  assert.equal(shop.view.data, null)
  const fresh = sampleState()
  fresh.regions[0].available = 4
  pending[1]({ ok: true, data: fresh })
  assert.deepEqual(await Promise.all([first, same, focused]), [true, true, true])
  assert.equal(stock(shop.view.data), 4)
  assert.equal(shop.view.loading, false)
})

test('a forced refresh immediately after a resolved read still starts a new read', async t => {
  let finish
  let reads = 0
  const shop = setup(t, () => {
    reads++
    return reads === 1 ? new Promise(resolve => { finish = resolve }) : { ok: true, data: sampleState() }
  })
  const first = shop.refresh()
  await settle()
  finish({ ok: false })
  await Promise.resolve()
  const fresh = shop.refresh(true)
  await first
  assert.equal(await fresh, true)
  assert.equal(reads, 2)
})

test('bad replies and exceptions preserve the last good snapshot, recovery clears error', async t => {
  const data = sampleState()
  const answers = [
    { ok: true, data },
    null,
    { ok: false, error: { code: 'DEMO_ERROR' } },
    { ok: true, data: {} },
    { ok: true, data: { ...data, items: [{ ...data.items[0], uses: -1 }] } },
    undefined,
    { ok: true, data }
  ]
  const shop = setup(t, () => {
    const reply = answers.shift()
    if (reply === undefined) throw new Error('DEMO_ERROR')
    return reply
  })
  await shop.refresh()
  const snapshot = shop.view.data
  for (let i = 0; i < 5; i++) {
    assert.equal(await shop.refresh(), false)
    assert.equal(shop.view.data, snapshot)
    assert.equal(shop.view.loadError, true)
    assert.equal(shop.view.loading, false)
  }
  assert.equal(await shop.refresh(), true)
  assert.equal(shop.view.loadError, false)
  assert.doesNotMatch(JSON.stringify(shop.view), /DEMO_ERROR/)
})

test('state is projected onto allowed fields and unknown order codes use a translated fallback', async t => {
  const data = sampleState()
  data.regions.push({ region: 'CA', available: 50 })
  data.items[0].extra = 'demo-extra'
  data.orders[0].extra = 'demo-extra'
  data.orders[0].status = 'DEMO_STATUS'
  const shop = setup(t, async () => ({ ok: true, data }))
  await shop.refresh()
  assert.equal(shop.view.data.regions.length, 1)
  assert.equal(shop.view.data.orders[0].status, 'unknown')
  assert.doesNotMatch(JSON.stringify(shop.view), /demo-extra|DEMO_STATUS/)
  assert.equal(translate('en', 'DEMO_STATUS'), messages.en.unknown)
})

test('renewId and quantity are part of the retry key, unsuccessful replies never trigger polling', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  const requests = []
  let reads = 0
  const results = [null, { ok: false, error: { code: 'DEMO' } }, { ok: true, data: { id: 'demo' } },
    { ok: true, data: { id: 'demo', checkoutUrl: 'invalid' } }]
  const shop = setup(t, async (channel, input) => {
    if (channel === 'proxy-shop-state') {
      reads++
      return { ok: true, data: sampleState(now) }
    }
    requests.push(input)
    return results.shift()
  })
  await shop.refresh()
  const renewal = { days: 90, quantity: 1, renewId: 'central' }
  for (const order of [renewal, { days: 90, quantity: 1 }, { days: 90, quantity: 2 }, renewal]) {
    assert.equal(await shop.checkout(order), null)
  }
  assert.deepEqual(requests[0], { requestId: requests[0].requestId, region: 'US', ...renewal })
  assert.equal(new Set(requests.map(row => row.requestId)).size, 3)
  assert.deepEqual(requests[0], requests[3])
  assert.equal(shop.view.orderId, null)
  t.mock.timers.tick(9000)
  assert.equal(reads, 1)
})

test('a line expiring while a dialog is open and a stock drop are rechecked at submit', async t => {
  t.mock.timers.enable({ apis: ['Date'], now })
  const data = sampleState(now)
  data.items[0].expiresAt = now + 1
  data.items[2].expiresAt = now - 3 * day
  const invoke = t.mock.fn(async () => ({ ok: true, data }))
  const shop = setup(t, invoke)
  await shop.refresh()
  assert.equal(quote(shop.view.data, buy), 12000)
  data.regions[0].available = 1
  await shop.refresh()
  t.mock.timers.tick(1)
  assert.equal(await shop.checkout(buy), null)
  assert.equal(await shop.checkout({ days: 30, quantity: 1, renewId: 'central' }), null)
  assert.equal(await shop.bind('west', undefined, profiles, {}), null)
  assert.equal(invoke.mock.callCount(), 2)
})

test('bind failures do not change old data or emit success, duplicate binds are blocked', async t => {
  const mock = createMock()
  const calls = []
  const shop = setup(t, async (channel, payload) => {
    if (channel === 'proxy-shop-state') return mock(channel)
    calls.push([channel, payload])
    if (calls.length === 1) throw new Error()
    return { ok: false, id: 'demo-a' }
  })
  await shop.refresh()
  const before = structuredClone(shop.view.data)
  const bind = () => shop.bind('east', profiles[0].id, profiles, { reuse: true, replace: true })
  assert.deepEqual(await Promise.all([bind(), bind()]), [null, null])
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['proxy-shop-bind', { id: 'east', profileId: 'demo-a', confirmed: true }])
  assert.equal(await bind(), null)
  assert.deepEqual(shop.view.data, before)
  assert.equal(shop.view.submitting, false)
})

test('stop cancels polling, ignores late state and prevents post-unmount operations', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  const mock = createMock()
  let finish
  let reads = 0
  const shop = setup(t, async (channel, input) => {
    if (channel === 'proxy-shop-state' && ++reads === 2) return new Promise(resolve => { finish = resolve })
    return mock(channel, input)
  })
  await shop.refresh()
  const previous = shop.view.data
  await shop.checkout(buy)
  await settle()
  shop.stop()
  finish({ ok: true, data: sampleState(now) })
  t.mock.timers.tick(180000)
  await settle()
  assert.equal(shop.view.data, previous)
  assert.equal(await shop.refresh(), false)
  assert.equal(await shop.checkout(buy), null)
  assert.equal(await shop.bind('west', undefined, profiles, {}), null)
  assert.equal(reads, 2)
})

test('local expiry respects daylight saving changes and invalid dates stay hidden', () => {
  const zone = 'America/Los_Angeles'
  assert.match(dateTime(Date.UTC(2026, 2, 8, 9, 59), zone, 'en'), /01:59.*PST/)
  assert.match(dateTime(Date.UTC(2026, 2, 8, 10), zone, 'en'), /03:00.*PDT/)
  assert.equal(dateTime(NaN, zone, 'zh'), '')
  assert.equal(dateTime(now, null, 'zh'), '')
})

test('a valid HTTP address cannot start checkout and the HTTPS retry keeps its request ID', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  const mock = createMock()
  const ids = []
  let reads = 0
  const shop = setup(t, async (channel, input) => {
    const reply = await mock(channel, input)
    if (channel === 'proxy-shop-state') reads++
    if (channel === 'proxy-shop-order') {
      ids.push(input.requestId)
      if (ids.length === 1) reply.data.checkoutUrl = 'http://example.invalid/mock'
    }
    return reply
  })
  await shop.refresh()
  assert.equal(await shop.checkout(buy), null)
  t.mock.timers.tick(6000)
  await settle()
  assert.equal(shop.view.orderId, null)
  assert.equal(reads, 1)
  assert.match(await shop.checkout(buy), /^https:/)
  assert.equal(ids.length, 2)
  assert.equal(ids[1], ids[0])
})

test('fulfilling the latest order keeps polling an older pending order until both finish', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now })
  const data = sampleState(now)
  const mock = createMock()
  const [first] = data.orders
  const second = { ...first, id: 'demo-2' }
  let reads = 0
  const shop = setup(t, async (channel, input) => {
    if (channel === 'proxy-shop-state') {
      reads++
      return { ok: true, data: structuredClone(data) }
    }
    const reply = await mock(channel, input)
    reply.data.id = data.orders.at(-1).id
    return reply
  })
  await shop.refresh()
  await shop.checkout(buy)
  await settle()
  data.orders.push(second)
  await shop.checkout(buy)
  await settle()
  assert.equal(shop.view.orderId, second.id)
  second.status = 'fulfilled'
  t.mock.timers.tick(3000)
  await settle()
  assert.deepEqual(shop.view.data.orders.map(order => order.status), ['pending', 'fulfilled'])
  first.status = 'fulfilled'
  t.mock.timers.tick(3000)
  await settle()
  assert.equal(shop.view.data.orders[0].status, 'fulfilled')
  const finished = reads
  t.mock.timers.tick(9000)
  await settle()
  assert.equal(reads, finished)
})

test('missing or blank binding IDs preserve the snapshot until a direct ID succeeds', async t => {
  const replies = [null, { id: '  ' }, { ok: true, data: { id: 'demo-new' } }, { id: 'demo-new' }]
  const mock = createMock()
  let reads = 0
  const shop = setup(t, async (channel, input) => {
    if (channel === 'proxy-shop-bind') return replies.shift()
    reads++
    return mock(channel, input)
  })
  await shop.refresh()
  const snapshot = shop.view.data
  const bind = () => shop.bind('west', undefined, profiles, {})
  for (let i = 0; i < 3; i++) {
    assert.equal(await bind(), null)
    assert.equal(shop.view.data, snapshot)
    assert.equal(shop.view.submitting, false)
  }
  assert.equal(reads, 1)
  assert.equal(await bind(), 'demo-new')
  await settle()
  assert.equal(reads, 2)
})

test('a rejected stock reservation can be placed again after restock', async t => {
  const mock = createMock()
  const ids = []
  const shop = setup(t, async (channel, input) => {
    if (channel === 'proxy-shop-order') {
      ids.push(input.requestId)
      if (ids.length === 1) return { ok: false, error: { code: 'OUT_OF_STOCK' } }
    }
    return mock(channel, input)
  })
  await shop.refresh()
  assert.equal(await shop.checkout(buy), null)
  assert.ok(await shop.checkout(buy))
  assert.notEqual(ids[0], ids[1])
})
