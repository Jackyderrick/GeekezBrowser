import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { createFixture } from './proxy-shop-fixture.mjs'

const migrations = new URL('../migrations/', import.meta.url)
const names = readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()
const read = name => readFileSync(new URL(name, migrations), 'utf8')
const oldFeat = `CREATE TABLE proxy_catalog (
  sku TEXT NOT NULL,
  days INTEGER NOT NULL,
  cents INTEGER NOT NULL,
  PRIMARY KEY (sku, days)
);
INSERT INTO proxy_catalog VALUES ('us_res_static',30,6000),('us_res_static',90,15000),('us_res_static',365,50000);

CREATE TABLE proxy_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  days INTEGER NOT NULL,
  region TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  renew_id TEXT,
  status TEXT NOT NULL DEFAULT 'locking',
  trade TEXT UNIQUE,
  deadline INTEGER NOT NULL,
  UNIQUE(user_id,request_id)
);
CREATE TABLE proxy_allocations (
  sub_id TEXT PRIMARY KEY,
  parent_id TEXT NOT NULL REFERENCES proxy_orders(id),
  allocation_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved'
);
CREATE INDEX proxy_parent ON proxy_allocations(parent_id);
CREATE INDEX proxy_owner ON proxy_orders(user_id,deadline);`
const sameName = '0006_proxy_shop.sql'

for (const path of ['empty', 'from-0005', 'old-v1', 'old-feat']) {
  test(path + ' migrates with the original ledger and accepts new orders', async t => {
    const fixture = await createFixture(t, 2, database => {
      database.exec('CREATE TABLE d1_migrations (name TEXT PRIMARY KEY)')
      const apply = (name, sql = read(name)) => {
        if (database.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').get(name)) return
        database.exec('BEGIN')
        database.exec(sql)
        database.prepare('INSERT INTO d1_migrations VALUES (?)').run(name)
        database.exec('COMMIT')
      }
      if (path !== 'empty') {
        for (const name of names.slice(0, 5)) apply(name)
        database.exec("INSERT INTO users(id,email,password_hash,created_at,updated_at) VALUES('old','old@example.test','unused',1,1)")
      }
      if (path === 'old-v1') {
        apply(sameName)
        database.exec(`UPDATE proxy_products SET price_cents = 7300 WHERE days = 30;
          INSERT INTO proxy_orders VALUES ('PXold','old','req','{}','us_res_static',30,1,7300,'CNY','fulfilled','cashier','trade',2,3,2,NULL,NULL,901,1,3);
          INSERT INTO proxy_orders VALUES ('PXdue','old','retry','{"sku":"us_res_static","days":30,"quantity":1,"allocationId":"asset"}','us_res_static',30,1,7300,'CNY','paid_pending_fulfillment','cashier','due',4,NULL,1,5,'FULFILLMENT_FAILED',902,2,4);
          INSERT INTO proxy_order_lines VALUES ('line','PXold','line','us_res_static',30,'fulfilled',NULL,'asset',NULL,NULL,1,3);
          INSERT INTO proxy_order_lines VALUES ('PXdue-01','PXdue','PXdue-01','us_res_static',30,'failed',NULL,'asset','FULFILLMENT_FAILED',NULL,2,4);
          INSERT INTO proxy_allocations VALUES ('asset','PXold','line','old','us_res_static','active','2030-01-01T00:00:00.000Z',3,1,3)`)
      }
      if (path === 'old-feat') {
        apply(sameName, oldFeat)
        database.exec(`UPDATE proxy_catalog SET cents = 7300 WHERE days = 30;
          INSERT INTO proxy_orders VALUES ('PXold','old','req',30,'US',1,7300,'','fulfilled','trade',901000);
          INSERT INTO proxy_orders VALUES ('PXrenew','old','req2',30,'US',1,7300,'asset','fulfilled','trade2',902000);
          INSERT INTO proxy_orders VALUES ('PXdue','old','retry',30,'US',1,7300,'asset','paid_pending_fulfillment','due',903000);
          INSERT INTO proxy_allocations VALUES ('PXold#1','PXold','asset','fulfilled');
          INSERT INTO proxy_allocations VALUES ('PXdue#1','PXdue','asset','paid_pending_fulfillment');
          INSERT INTO proxy_allocations VALUES ('PXrenew#1','PXrenew','asset','fulfilled')`)
      }
      for (const name of names) apply(name)
      for (const name of names) apply(name)
      assert.equal(database.prepare('SELECT COUNT(*) n FROM d1_migrations').get().n, names.length)
      assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), [])
      assert.equal(database.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table' AND (name LIKE 'proxy_%' OR name LIKE 'previous_shop_%')").get().n, 4)
      if (path !== 'empty') assert.equal(database.prepare("SELECT email FROM users WHERE id='old'").get().email, 'old@example.test')
      if (path.startsWith('old-')) {
        const row = database.prepare("SELECT * FROM proxy_orders WHERE id='PXold'").get()
        assert.equal(row.provider_trade_no, 'trade')
        assert.equal(row.amount_cents, 7300)
        assert.equal(row.expires_at, 901)
        assert.equal(row.fulfillment_attempts, path === 'old-v1' ? 2 : 0)
        assert.equal(database.prepare("SELECT COUNT(*) n FROM proxy_order_lines WHERE allocation_id='asset'").get().n, path === 'old-v1' ? 2 : 3)
        const allocation = database.prepare("SELECT * FROM proxy_allocations WHERE id='asset'").get()
        assert.equal(allocation.user_id, 'old')
        assert.equal(allocation.uses, path === 'old-v1' ? 3 : 1)
        assert.equal(allocation.status, path === 'old-v1' ? 'active' : 'unverified')
      }
    })
    if (path.startsWith('old-')) {
      const retry = fixture.getOrder('PXdue')
      assert.equal(retry.request_fingerprint, JSON.stringify({ sku: 'us_res_static', days: 30, quantity: 1, allocationId: 'asset' }))
      assert.equal(retry.provider_trade_no, 'due')
      assert.equal(retry.status, 'paid_pending_fulfillment')
      const binding = fixture.env.INVENTORY_SERVICE
      const original = binding.fetch
      const renewals = []
      binding.fetch = async (url, options) => {
        assert.ok(url.endsWith('/internal/renew'))
        renewals.push(JSON.parse(options.body))
        return Response.json({ allocationId: 'asset', expiresAt: '2031-01-01T00:00:00.000Z' })
      }
      await fixture.tick()
      assert.equal(fixture.getOrder('PXdue').status, 'fulfilled')
      const replay = await fixture.notify({ id: 'PXdue', amountCents: 7300 }, { trade_no: 'due' })
      assert.equal(replay.text, 'success')
      assert.deepEqual(renewals, [{ userId: 'old', lineId: path === 'old-v1' ? 'PXdue-01' : 'PXdue#1', days: 30, allocationId: 'asset' }])
      const renewed = fixture.sqlite.prepare("SELECT * FROM proxy_allocations WHERE id='asset'").get()
      assert.equal(renewed.uses, path === 'old-v1' ? 4 : 2)
      assert.equal(renewed.status, 'active')
      binding.fetch = original
    }
    const buyer = await fixture.register()
    const state = (await buyer.state()).json
    assert.equal(state.catalog[0].priceCents, path.startsWith('old-') ? 7300 : 6000)
    const response = await buyer.order()
    assert.equal(response.status, 201)
    assert.equal((await fixture.notify(response.json.order)).text, 'success')
    assert.equal((await buyer.state()).json.allocations.length, 1)
    await fixture.tick()
  })
}
