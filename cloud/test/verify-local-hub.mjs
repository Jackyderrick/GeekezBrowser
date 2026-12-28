import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildEpaySignature } from '../src/epay-crypto.js'
import { inventory } from '../src/proxy-shop.js'

export async function verifyLocalHub(callWorker, env, headers) {
  const root = process.env.LOCAL_PROXY_HUB
  const requireHub = createRequire(resolve(root, 'package.json'))
  const { Miniflare, convertV4MiniflareOptions } = requireHub('miniflare')
  const bundle = requireHub('esbuild').buildSync({
    entryPoints: [resolve(root, 'src/index.ts')], bundle: true, format: 'esm', write: false
  })
  const hub = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 8788, cf: false,
    modules: true, script: bundle.outputFiles[0].text,
    compatibilityDate: '2025-04-01', d1Databases: ['DB'],
    bindings: { INTERNAL_S2S_TOKEN: env.PROXY_INTERNAL_AUTH }
  }))
  const originalFetch = globalThis.fetch
  try {
    assert.equal((await hub.ready).port, '8788')
    const db = await hub.getD1Database('DB')
    const migration = readFileSync(resolve(root, 'migrations/0001_init.sql'), 'utf8')
    for (const statement of migration.replace(/--.*/g, '').split(';')) {
      if (statement.trim()) await db.prepare(statement).run()
    }
    for (let i = 1; i <= 3; i++) {
      await db.prepare(`INSERT INTO proxy_nodes(id,sku_code,protocol,proxy_url,link_hash,created_at,updated_at)
        VALUES(?,'us_res_static','http',?,?,0,0)`).bind('fixture' + i, 'http://127.0.0.1:' + (8100 + i), crypto.randomUUID()).run()
    }
    const buy = input => callWorker('/api/proxy-shop/orders', {
      env, headers, method: 'POST', jsonBody: { requestId: crypto.randomUUID(), region: 'US', quantity: 2, days: 30, ...input }
    })
    let reservations = 0
    globalThis.fetch = async (target, options) => {
      if (target.endsWith('/reserve') && ++reservations === 2) {
        await db.prepare("UPDATE proxy_nodes SET status='disabled' WHERE status='available'").run()
      }
      return originalFetch(target, options)
    }
    assert.equal((await buy()).json.error.code, 'OUT_OF_STOCK')
    globalThis.fetch = originalFetch
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM proxy_allocations WHERE status='released'").first('n'), 1)
    await db.prepare("UPDATE proxy_nodes SET status='available' WHERE status='disabled'").run()
    const purchase = await buy()
    assert.equal(purchase.status, 200, purchase.json.error?.code)
    const id = purchase.json.data.id
    const row = await db.prepare('SELECT * FROM proxy_allocations WHERE parent_order_id=?').bind(id).first()
    const path = 'allocations/' + row.id
    const read = () => callWorker('/api/proxy-shop/items/' + row.id, { env, headers })
    const notify = async (order, money, param = row.external_user_id) => {
      const fields = { pid: env.PAYMENT_PID, trade_status: 'TRADE_SUCCESS', trade_no: order, money, param, out_trade_no: order }
      fields.sign = buildEpaySignature(fields, env.PAYMENT_KEY)
      return (await callWorker('/api/payment/notify', { env, method: 'POST', formBody: fields })).status
    }
    assert.equal(await notify(id, '120.00', 'other'), 400)
    assert.equal(await notify(id, '119.99'), 400)
    assert.deepEqual(await Promise.all([notify(id, '120.00'), notify(id, '120.00')]), [200, 200])
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM proxy_allocations WHERE status='active'").first('n'), 2)
    await assert.rejects(inventory(env, path + '?externalUserId=other'), /OWNER_MISMATCH/)
    const before = (await read()).json.data
    assert.ok(before.active && before.proxyUrl)
    const payload = { externalUserId: row.external_user_id, orderId: crypto.randomUUID() }
    await inventory(env, path + '/replace', payload)
    const after = (await read()).json.data
    assert.ok(after.proxyUrl && before.proxyUrl !== after.proxyUrl && before.expiresAt === after.expiresAt)
    const expire = async age => {
      const time = Date.now() - age
      for (const [table, key] of [['proxy_nodes', 'current_allocation_id'], ['proxy_allocations', 'id']]) {
        await db.prepare('UPDATE ' + table + ' SET expires_at=?, grace_until=? WHERE ' + key + '=?').bind(time, time + 259200000, row.id).run()
      }
      assert.ok(!(await inventory(env, path)).allocation.proxyUrl)
      assert.ok(!(await read()).json.data.proxyUrl)
    }
    const renew = () => buy({ renewId: row.id, quantity: 1, days: 365 })
    await expire(259190000)
    const renewal = (await renew()).json.data.id
    assert.equal(await notify(renewal, '500.00'), 200)
    assert.equal(await notify(renewal, '500.00'), 200)
    const restored = (await read()).json.data
    assert.ok(restored.active && restored.proxyUrl === after.proxyUrl)
    assert.ok(Math.abs(restored.expiresAt - Date.now() - 365 * 86400000) < 10000)
    await expire(259200001)
    assert.equal((await renew()).json.error.code, 'GRACE_EXPIRED')
    await assert.rejects(inventory(env, path + '/renew', { ...payload, orderId: crypto.randomUUID(), durationDays: 30 }), /GRACE_EXPIRED/)
    await db.prepare("UPDATE proxy_nodes SET status='available' WHERE status='faulty'").run()
    const late = (await buy({ quantity: 1 })).json.data.id
    const hold = await db.prepare('SELECT * FROM proxy_allocations WHERE parent_order_id=?').bind(late).first()
    await inventory(env, 'allocations/' + hold.id + '/release', { orderId: hold.external_order_id, externalUserId: row.external_user_id })
    await db.prepare("UPDATE proxy_nodes SET status='disabled' WHERE status='available'").run()
    const lateStatus = () => env.DB.prepare('SELECT status FROM proxy_orders WHERE id=?').bind(late).first()
    assert.equal(await notify(late, '60.00'), 200)
    assert.equal((await lateStatus()).status, 'paid_pending_fulfillment')
    await db.prepare("UPDATE proxy_nodes SET status='available' WHERE status='disabled'").run()
    assert.equal(await notify(late, '60.00'), 200)
    assert.equal((await lateStatus()).status, 'fulfilled')
    console.log('PASS local hub 8788 rollback, parallel callbacks, owner, replacement, expiry, renewal')
  } finally {
    globalThis.fetch = originalFetch
    await hub.dispose()
  }
}
