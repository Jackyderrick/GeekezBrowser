const skuCode = 'us_res_static'
const grace = 259200000
const requireState = (condition, code = 'INVALID_REQUEST') => {
  if (!condition) throw new Error(code)
}

export async function inventory(env, path, body) {
  requireState(env.PROXY_INTERNAL_AUTH, 'INVENTORY_DISABLED')
  const response = await fetch('http://127.0.0.1:8788/internal/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'X-Internal-Auth': env.PROXY_INTERNAL_AUTH,
      'X-Request-Id': crypto.randomUUID(),
      'Content-Type': 'application/json'
    },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(5000)
  })
  const data = await response.json()
  const code = data.error?.code || data.code || data.error
  requireState(response.ok && data.ok, ['OUT_OF_STOCK', 'OWNER_MISMATCH', 'GRACE_EXPIRED', 'NODE_UNAVAILABLE'].includes(code) ? code : 'INVENTORY_ERROR')
  return data
}

function verifyOwner(item, user, id) {
  requireState(item?.externalUserId === user && item.skuCode === skuCode && item.allocationId && (!id || id === item.allocationId), 'OWNER_MISMATCH')
}

export async function allocation(env, user, id, includeLink = false) {
  const owned = await env.DB.prepare(`SELECT 1 FROM proxy_allocations a JOIN proxy_orders o ON o.id=a.parent_id
    WHERE a.allocation_id=? AND o.user_id=? AND a.status='fulfilled'`).bind(id, user).first()
  requireState(owned, 'OWNER_MISMATCH')
  const path = 'allocations/' + encodeURIComponent(id) + '?externalUserId=' + encodeURIComponent(user)
  const { allocation: item } = await inventory(env, path)
  verifyOwner(item, user, id)
  const active = item.status === 'active' && Number.isSafeInteger(item.expiresAt) && item.expiresAt > Date.now()
  return {
    id, region: item.regionLabel, timezone: item.timezone, expiresAt: item.expiresAt,
    active, renewable: ['active', 'expired'].includes(item.status) && Number.isSafeInteger(item.expiresAt) && Date.now() <= item.expiresAt + grace,
    proxyUrl: active && includeLink ? item.proxyUrl : null
  }
}

export async function reserve(env, user, input) {
  const { days, quantity, requestId, renewId = '' } = input
  requireState(Number.isInteger(days) && Number.isInteger(quantity) && quantity >= 1 && quantity <= 20)
  requireState(typeof requestId === 'string' && /^[a-f0-9-]{36}$/i.test(requestId))
  requireState(typeof renewId === 'string' && (renewId ? quantity === 1 : input.region === 'US'))
  const database = env.DB
  const price = await database.prepare('SELECT cents FROM proxy_catalog WHERE sku=? AND days=?').bind(skuCode, days).first()
  requireState(price)
  if (renewId) requireState((await allocation(env, user, renewId)).renewable, 'GRACE_EXPIRED')
  const parentOrderId = 'PX' + crypto.randomUUID().replaceAll('-', '')
  const deadline = Date.now() + 900000
  const claim = await database.prepare(`INSERT INTO proxy_orders(id,user_id,request_id,days,region,quantity,amount,renew_id,deadline)
    VALUES(?,?,?,?,'US',?,?,?,?) ON CONFLICT(user_id,request_id) DO NOTHING`)
    .bind(parentOrderId, user, requestId, days, quantity, quantity * price.cents, renewId, deadline).run()
  if (!claim.meta.changes) {
    const prior = await database.prepare('SELECT * FROM proxy_orders WHERE user_id=? AND request_id=?').bind(user, requestId).first()
    requireState(prior.days === days && prior.quantity === quantity && prior.renew_id === renewId && prior.status === 'pending' && prior.deadline > Date.now(), 'ORDER_CONFLICT')
    return prior.id
  }
  const held = []
  try {
    if (!renewId) {
      const { items } = await inventory(env, 'inventory?skuCode=' + skuCode)
      requireState(items.some(item => item.skuCode === skuCode && item.countryCode === 'US' && item.availableCount >= quantity), 'OUT_OF_STOCK')
    }
    for (let index = 1; index <= quantity; index++) {
      const orderId = parentOrderId + '#' + index
      let id = renewId
      if (!id) {
        const payload = { orderId, parentOrderId, externalUserId: user, skuCode, durationDays: days, ttlSeconds: 900 }
        const { allocation: item } = await inventory(env, 'allocations/reserve', payload).catch(error => {
          if (error.name === 'TimeoutError') return inventory(env, 'allocations/reserve', payload)
          throw error
        })
        verifyOwner(item, user)
        requireState(item.externalOrderId === orderId && item.status === 'reserved' && !held.some(entry => entry.id === item.allocationId))
        id = item.allocationId
        held.push({ id, orderId })
        requireState(!item.proxyUrl && item.reservedUntil >= deadline)
      }
      await database.prepare('INSERT INTO proxy_allocations(sub_id,parent_id,allocation_id) VALUES(?,?,?)').bind(orderId, parentOrderId, id).run()
    }
    requireState(deadline > Date.now())
    await database.prepare("UPDATE proxy_orders SET status='pending' WHERE id=?").bind(parentOrderId).run()
    return parentOrderId
  } catch (error) {
    for (const { id, orderId } of held) {
      await inventory(env, 'allocations/' + encodeURIComponent(id) + '/release', { orderId, externalUserId: user })
        .catch(() => console.error('proxy release failed', orderId))
    }
    await database.prepare("UPDATE proxy_orders SET status='failed' WHERE id=? AND status='locking'").bind(parentOrderId).run()
    throw error
  }
}

export async function fulfill(env, values) {
  const database = env.DB
  const order = await database.prepare('SELECT * FROM proxy_orders WHERE id=?').bind(values.out_trade_no).first()
  requireState(order && order.user_id === values.param && values.trade_status === 'TRADE_SUCCESS' && values.trade_no?.trim())
  requireState(/^\d+(\.\d{1,2})?$/.test(values.money) && Number(values.money).toFixed(2) === (order.amount / 100).toFixed(2))
  const trade = values.trade_no.trim()
  await database.prepare("UPDATE proxy_orders SET status='paid_pending_fulfillment',trade=? WHERE id=? AND status='pending'").bind(trade, order.id).run()
  const paid = await database.prepare('SELECT trade,status FROM proxy_orders WHERE id=?').bind(order.id).first()
  requireState(paid.trade === trade)
  if (paid.status === 'fulfilled') return
  const { results } = await database.prepare("SELECT * FROM proxy_allocations WHERE parent_id=? AND status!='fulfilled'").bind(order.id).all()
  for (const entry of results) {
    const id = entry.allocation_id
    const payload = { orderId: entry.sub_id, externalUserId: order.user_id, durationDays: order.days }
    const path = order.renew_id ? 'allocations/' + encodeURIComponent(id) + '/renew' : 'allocations/confirm'
    if (!order.renew_id) payload.allocationId = id
    try {
      let item
      try {
        item = (await inventory(env, path, payload)).allocation
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error
        const current = await inventory(env, 'allocations/' + encodeURIComponent(id) + '?externalUserId=' + encodeURIComponent(order.user_id))
        item = order.renew_id ? (await inventory(env, path, payload)).allocation : current.allocation
      }
      verifyOwner(item, order.user_id, id)
      requireState(order.renew_id || item.externalOrderId === entry.sub_id)
      requireState(item.status === 'active' && item.expiresAt > Date.now() && item.proxyUrl)
      await database.prepare("UPDATE proxy_allocations SET status='fulfilled' WHERE sub_id=?").bind(entry.sub_id).run()
    } catch {
      await database.prepare("UPDATE proxy_allocations SET status='paid_pending_fulfillment' WHERE sub_id=? AND status!='fulfilled'").bind(entry.sub_id).run()
      console.error('proxy paid pending fulfillment', entry.sub_id)
    }
  }
  await database.prepare(`UPDATE proxy_orders SET status='fulfilled' WHERE id=? AND quantity=(
    SELECT COUNT(*) FROM proxy_allocations WHERE parent_id=? AND status='fulfilled')`).bind(order.id, order.id).run()
}
