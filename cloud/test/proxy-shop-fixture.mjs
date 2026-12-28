import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import workerApp from '../src/index.js'
import { buildEpaySignature } from '../src/epay-crypto.js'

const migrations = new URL('../migrations/', import.meta.url)
const serviceEntry = process.env.INVENTORY_SERVICE_DIR
  ? pathToFileURL(resolve(process.env.INVENTORY_SERVICE_DIR, 'src/server.js'))
  : new URL('../../inventory-service/src/server.js', import.meta.url)
const { createInventoryService } = await import(serviceEntry)

const memoryD1 = (sqlite) => ({
  prepare(sql, parameters = []) {
    const statement = sqlite.prepare(sql)
    return {
      bind: (...args) => this.prepare(sql, args),
      async first() { return statement.get(...parameters) ?? null },
      async all() { return { results: statement.all(...parameters) } },
      async run() { return this.executeSync() },
      executeSync() { return { meta: { changes: statement.run(...parameters).changes } } }
    }
  },
  async batch(statements) {
    sqlite.exec('BEGIN')
    try {
      const results = statements.map(statement => statement.executeSync())
      sqlite.exec('COMMIT')
      return results
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  }
})

export const createFixture = async (context, quantity = 25, initializeDatabase) => {
  const temporary = await mkdtemp(join(tmpdir(), 'geekez-shop-'))
  const sqlite = new DatabaseSync(':memory:')
  const internalAuth = randomUUID()
  let inventoryTimeOffset = 0
  const service = createInventoryService({
    environment: {}, demoEnabled: true, host: '127.0.0.1', port: 0, dataFile: join(temporary, 'inventory.json'),
    internalAuth, adminEnabled: true, now: () => new Date(Date.now() + inventoryTimeOffset)
  })
  let server
  context.after(async () => {
    if (server) await new Promise(resolveClose => {
      server.close(resolveClose)
      server.closeAllConnections()
    })
    service.server.closeAllConnections()
    await service.stop()
    sqlite.close()
    await rm(temporary, { recursive: true, force: true })
  })
  sqlite.exec('PRAGMA foreign_keys = ON')
  if (initializeDatabase) initializeDatabase(sqlite)
  else for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
  const { port } = await service.start()
  const inventoryOrigin = `http://127.0.0.1:${port}`
  if (quantity) await service.store.adminCreate('us_res_static', quantity)
  const inventoryFetch = async (url, options) => {
    const endpoint = new URL(url)
    assert.equal(endpoint.origin, 'https://inventory.test')
    assert.match(endpoint.pathname, /^\/internal\//)
    assert.equal(options.redirect, 'error')
    return fetch(inventoryOrigin + endpoint.pathname + endpoint.search, options)
  }
  const env = {
    DB: memoryD1(sqlite),
    JWT_SECRET: randomUUID(),
    PUBLIC_BASE_URL: 'https://proxy-shop.test',
    PAYMENT_API_BASE: 'https://cashier.test',
    PAYMENT_PID: String(Date.now()),
    PAYMENT_KEY: randomUUID(),
    INVENTORY_DEMO_ENABLED: 'true',
    INVENTORY_BASE_URL: 'https://inventory.test',
    INVENTORY_INTERNAL_AUTH: internalAuth,
    INVENTORY_SERVICE: { fetch: inventoryFetch }
  }
  const startLocalCloud = async () => {
    server = createServer(async (request, response) => {
      try {
        if (request.headers.host !== new URL(env.PUBLIC_BASE_URL).host ||
            !/^\/(?:api\/(?:auth\/register$|me$|proxy-shop\/(?:state|orders)$|payment\/(?:notify|return))|pay\/proxy\/PX)/.test(request.url)) {
          response.writeHead(404).end()
          return
        }
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const result = await workerApp.fetch(new Request(env.PUBLIC_BASE_URL + request.url, {
          method: request.method, headers: request.headers, body: chunks.length ? Buffer.concat(chunks) : undefined
        }), env)
        response.writeHead(result.status, Object.fromEntries(result.headers))
        response.end(Buffer.from(await result.arrayBuffer()))
      } catch {
        response.writeHead(500).end()
      }
    })
    await new Promise((resolveListen, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolveListen)
    })
    env.PUBLIC_BASE_URL = `http://127.0.0.1:${server.address().port}`
    return env.PUBLIC_BASE_URL
  }

  const call = async (path, { headers, json, form, method } = {}) => {
    const body = json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined
    const request = new Request((env.PUBLIC_BASE_URL || 'https://proxy-shop.test') + path, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: { ...headers, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body
    })
    const response = await workerApp.fetch(request, env)
    const text = await response.text()
    return {
      status: response.status,
      json: response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : null,
      text
    }
  }
  const register = async () => {
    const response = await call('/api/auth/register', {
      json: { email: `${randomUUID()}@example.test`, password: randomUUID(), deviceId: randomUUID(), deviceName: 'Test', os: 'test' }
    })
    assert.equal(response.status, 200)
    const headers = { Authorization: `Bearer ${response.json.data.accessToken}` }
    return {
      userId: response.json.data.user.id,
      item: id => call('/api/proxy-shop/items/' + id, { headers }),
      state: () => call('/api/proxy-shop/state', { headers }),
      retry: id => call(`/api/admin/proxy-orders/${id}/retry`, { method: 'POST', headers }),
      order: (overrides = {}) => call('/api/proxy-shop/orders', {
        headers, json: { requestId: randomUUID(), sku: 'us_res_static', days: 30, quantity: 1, ...overrides }
      })
    }
  }
  const signedPayment = (order, overrides = {}) => {
    const fields = {
      pid: env.PAYMENT_PID, out_trade_no: order.id, trade_no: `TEST-${order.id}`, trade_status: 'TRADE_SUCCESS',
      money: (order.amountCents / 100).toFixed(2), ...overrides
    }
    return { ...fields, sign: buildEpaySignature(fields, env.PAYMENT_KEY), sign_type: overrides.sign_type ?? 'MD5' }
  }
  return {
    env, sqlite, call, register, inventoryFetch, inventoryOrigin, signedPayment, temporary, startLocalCloud,
    advanceInventory: ms => { inventoryTimeOffset += ms },
    inventory: () => service.store.adminList(),
    notify: (order, overrides) => call('/api/payment/notify', { form: signedPayment(order, overrides) }),
    tick: () => workerApp.scheduled({}, env),
    makeDue: id => sqlite.prepare('UPDATE proxy_orders SET next_retry_at = 1 WHERE id = ?').run(id),
    getOrder: id => sqlite.prepare('SELECT * FROM proxy_orders WHERE id = ?').get(id)
  }
}
