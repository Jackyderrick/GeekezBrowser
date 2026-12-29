import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCloudAuth } from '../../src/main/cloud-auth.js';
import { registerProxyShop } from '../../src/main/proxy-shop.js';

const sku = 'us_res_static';
const now = Date.now();
const origin = 'http://127.0.0.1:8765';
const catalog = [{ sku, days: 30, priceCents: 6000 }];
const baseOrder = {
    id: 'order_1', days: 30, quantity: 1, amountCents: 6000, status: 'pending_payment',
    createdAt: new Date(now).toISOString(), payUrl: origin + '/pay/proxy/order_1'
};
const baseState = { available: 7, catalog, orders: [baseOrder], allocations: [] };
const json = (value, status = 200) => Response.json(value, { status });
const quote = (quantity = 1, allocationId, days = 30) => ({
    request: { requestId: randomUUID(), sku, days, quantity, ...(allocationId ? { allocationId } : {}) },
    expectedAmountCents: ({ 30: 6000, 90: 15000, 365: 50000 })[days] * quantity
});

function createShop(options = {}) {
    const handlers = new Map();
    const trusted = {};
    const opened = [];
    const session = {
        apiBaseUrl: options.origin || origin, user: { id: randomUUID(), status: 'active' },
        authenticated: true, offlineGraceValid: true
    };
    let time = now;
    registerProxyShop({
        isPackaged: false,
        ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
        isTrustedSender: event => event === trusted,
        shell: { openExternal: url => opened.push(url) },
        cloudAuth: { getState: () => session, getValidAccessToken: async () => randomUUID() },
        fetchImpl: async () => { throw new Error('Unexpected request'); },
        now: () => time,
        ...options
    });
    const invoke = (name, payload, event = trusted) => handlers.get('proxy-shop-' + name)(event, payload);
    return {
        session, opened, invoke, handlers, advance: milliseconds => { time += milliseconds; },
        state: async () => (await invoke('state')).data,
        create: async payload => (await invoke('create-order', payload)).data?.order,
        pay: async orderId => {
            const { orders } = (await invoke('state')).data;
            const expectedAmountCents = orders.find(order => order.id === orderId)?.amountCents;
            return invoke('checkout', { orderId, expectedAmountCents, simulate: true });
        }
    };
}

async function expectFailure(operation, code) {
    assert.deepEqual(await operation, { ok: false, error: { code } });
}

test('shop is closed by default, for ambiguous settings, for packaged apps and for other windows', async () => {
    for (const options of [
        {}, { demoEnabled: true, origin }, { demoEnabled: true, isPackaged: true },
        { origin, isPackaged: true }, { origin: 'https://example.invalid' }, { origin: origin + '/test' },
        { origin: 'http://127.0.0.1:65536' }, { origin: 'http://localhost:8765' }
    ]) {
        const shop = createShop(options);
        for (const channel of ['state', 'create-order', 'checkout']) {
            await expectFailure(shop.invoke(channel), 'SHOP_UNAVAILABLE');
        }
        assert.equal(shop.handlers.has('proxy-shop-demo-link'), options.demoEnabled === true && !options.origin && options.isPackaged !== true);
    }
    const shop = createShop({ demoEnabled: true });
    for (const channel of ['state', 'create-order', 'checkout', 'demo-link']) {
        await expectFailure(shop.invoke(channel, {}, {}), 'FORBIDDEN');
    }
});

test('IPC rejects malformed orders, tampered quotes and renewals of unknown assets', async () => {
    const shop = createShop({ demoEnabled: true });
    for (const changed of [
        { quantity: 0 }, { quantity: '1' }, { quantity: 21 }, { quantity: 1.25 }, { days: 7 },
        { sku: 'unknown' }, { requestId: '' }, { quantity: 2, allocationId: 'asset' }, { allocationId: '../' }
    ]) {
        const order = quote();
        Object.assign(order.request, changed);
        await expectFailure(shop.invoke('create-order', order), 'INVALID_INPUT');
    }
    await expectFailure(shop.invoke('create-order', { ...quote(), expectedAmountCents: 1 }), 'QUOTE_CHANGED');
    await expectFailure(shop.invoke('create-order', quote(1, 'missing')), 'ASSET_UNAVAILABLE');
    assert.equal((await shop.state()).orders.length, 0);
});

test('demo reserves exactly once, enforces stock, expires unpaid orders and releases reservations', async () => {
    const shop = createShop({ demoEnabled: true });
    const initial = await shop.state();
    assert.equal(initial.demo, true);
    assert.deepEqual(initial.catalog.map(row => [row.days, row.priceCents]), [[30, 6000], [90, 15000], [365, 50000]]);
    const payload = quote(20, null, 365);
    const [first, second] = await Promise.all([shop.create(payload), shop.create(payload)]);
    assert.equal(first.id, second.id);
    assert.equal(first.amountCents, 1000000);
    assert.equal((await shop.state()).available, initial.available - 20);
    await expectFailure(shop.invoke('create-order', quote(5)), 'OUT_OF_STOCK');
    await expectFailure(shop.invoke('create-order', { ...payload, request: { ...payload.request, quantity: 2 } }), 'INVALID_INPUT');
    await expectFailure(shop.invoke('checkout', { orderId: first.id, expectedAmountCents: first.amountCents }), 'INVALID_INPUT');
    await expectFailure(shop.invoke('checkout', { orderId: first.id, expectedAmountCents: 1, simulate: true }), 'QUOTE_CHANGED');
    shop.advance(900000);
    await expectFailure(shop.pay(first.id), 'ORDER_UNAVAILABLE');
    const snapshot = await shop.state();
    assert.equal(snapshot.orders[0].status, 'expired');
    assert.equal(snapshot.available, initial.available);
    assert.equal(snapshot.allocations.length, 0);
});

test('demo payment requires explicit action, fulfills once and renews one asset without new stock', async () => {
    const shop = createShop({ demoEnabled: true });
    const first = await shop.create(quote(20));
    await shop.create(quote(4));
    assert.equal((await shop.state()).available, 0);
    assert.equal((await shop.pay(first.id)).ok, true);
    const pending = await shop.state();
    assert.equal(pending.orders.find(item => item.id === first.id).status, 'paid_pending_fulfillment');
    assert.equal(pending.allocations.length, 0);
    await expectFailure(shop.pay(first.id), 'ORDER_UNAVAILABLE');
    shop.advance(3000);
    const assets = (await shop.state()).allocations;
    assert.equal(assets.length, 20);
    const renewal = await shop.create(quote(1, assets[0].id, 90));
    assert.equal(renewal.amountCents, 15000);
    await shop.pay(renewal.id);
    shop.advance(3000);
    const updated = await shop.state();
    assert.equal(updated.allocations.length, 20);
    assert.equal(updated.available, 0);
    assert.equal(Date.parse(updated.allocations[0].expiresAt) - Date.parse(assets[0].expiresAt), 90 * 86400000);
    assert.deepEqual(updated.allocations.slice(1), assets.slice(1));
    assert.equal((await shop.state()).orders.filter(order => order.status === 'fulfilled').length, 2);
    assert.deepEqual(shop.opened, []);
});

test('only synthetic environments can link active IDs, with running and stale replacement guards', async () => {
    const shop = createShop({ demoEnabled: true });
    await shop.pay((await shop.create(quote(2))).id);
    shop.advance(3000);
    const [first, second] = (await shop.state()).allocations;
    const link = payload => shop.invoke('demo-link', { environmentId: '01', previousId: null, allocationId: first.id, ...payload });
    await expectFailure(link({ environmentId: '03' }), 'ENVIRONMENT_BUSY');
    await expectFailure(link({ environmentId: 'unknown' }), 'ENVIRONMENT_BUSY');
    await expectFailure(link({ allocationId: 'unknown' }), 'ASSET_UNAVAILABLE');
    assert.equal((await link()).data.allocations[0].uses, 1);
    const change = { allocationId: second.id, previousId: first.id };
    await expectFailure(link(change), 'LINK_CHANGED');
    await expectFailure(link({ ...change, previousId: null, confirmed: true }), 'LINK_CHANGED');
    assert.deepEqual((await link({ ...change, confirmed: true })).data.allocations.map(item => item.uses), [0, 1]);
    const unlink = { previousId: second.id, allocationId: null, confirmed: true };
    assert.equal((await link(unlink)).data.environments[0].allocationId, null);
    shop.advance(31 * 86400000);
    assert.equal((await shop.state()).allocations[0].status, 'expired');
    await expectFailure(link(), 'ASSET_UNAVAILABLE');
    assert.ok(await shop.create(quote(1, first.id)));
    shop.advance(2 * 86400000);
    await expectFailure(shop.invoke('create-order', quote(1, first.id)), 'ASSET_UNAVAILABLE');
});

test('requires the same signed-in account, valid session, active user and matching configured origin', async () => {
    let requests = 0;
    const shop = createShop({ origin, fetchImpl: async () => {
        requests++;
        shop.session.user.id = randomUUID();
        return json(baseState);
    } });
    shop.session.authenticated = false;
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
    shop.session.authenticated = true;
    shop.session.offlineGraceValid = false;
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
    shop.session.offlineGraceValid = true;
    shop.session.user.status = 'banned';
    await expectFailure(shop.invoke('state'), 'FORBIDDEN');
    shop.session.user.status = 'active';
    shop.session.apiBaseUrl = origin + '/other';
    await expectFailure(shop.invoke('state'), 'ORIGIN_MISMATCH');
    shop.session.apiBaseUrl = origin;
    assert.equal(shop.handlers.has('proxy-shop-demo-link'), false);
    assert.equal(requests, 0);
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
    assert.equal(requests, 1);
});

test('top-level local HTTP contract uses existing auth, strips private fields, and sends only agreed keys', async t => {
    const calls = [];
    const allocation = { id: 'test-asset', sku, status: 'active', expiresAt: new Date(now + 86400000).toISOString(), uses: [] };
    const server = createServer(async (request, response) => {
        let body = '';
        for await (const chunk of request) body += chunk;
        calls.push([request.method, request.url, Boolean(request.headers.authorization), body && JSON.parse(body)]);
        response.setHeader('Content-Type', 'application/json');
        const order = { ...baseOrder, payUrl: localOrigin + '/pay/proxy/order_1', unexpected: 'omitted' };
        response.end(JSON.stringify(request.method === 'POST' ? { order } : {
            ...baseState, orders: [order], allocations: [allocation], unexpected: 'omitted'
        }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const localOrigin = 'http://127.0.0.1:' + server.address().port;
    const shop = createShop({ origin: localOrigin, fetchImpl: fetch });
    const snapshot = await shop.state();
    assert.equal(snapshot.demo, false);
    assert.equal(snapshot.orders[0].canPay, true);
    assert.equal(snapshot.allocations[0].uses, 0);
    assert.deepEqual(snapshot.environments, []);
    assert.equal(JSON.stringify(snapshot).includes('omitted'), false);
    assert.equal(JSON.stringify(snapshot).includes(localOrigin), false);
    const purchase = quote(1, allocation.id);
    const expected = { ...purchase.request };
    purchase.request.unexpected = 'ignored';
    const created = await shop.create(purchase);
    assert.deepEqual(created, snapshot.orders[0]);
    assert.deepEqual(calls[0], ['GET', '/api/proxy-shop/state', true, '']);
    assert.deepEqual(calls.at(-1), ['POST', '/api/proxy-shop/orders', true, expected]);
    assert.equal((await shop.invoke('checkout', { orderId: created.id, expectedAmountCents: created.amountCents, url: 'https://example.invalid' })).ok, true);
    assert.deepEqual(shop.opened, [localOrigin + '/pay/proxy/order_1']);
});

test('checkout re-reads server order and refuses mismatched or malformed destinations and nonpending orders', async () => {
    const current = { ...baseOrder };
    const shop = createShop({ origin, fetchImpl: async (_, init) => {
        assert.equal(init.redirect, 'error');
        assert.equal(init.credentials, 'omit');
        return json({ ...baseState, orders: [current] });
    } });
    const payload = { orderId: baseOrder.id, expectedAmountCents: baseOrder.amountCents };
    await expectFailure(shop.invoke('checkout', { ...payload, expectedAmountCents: 1 }), 'QUOTE_CHANGED');
    assert.equal((await shop.state()).orders[0].canPay, true);
    await expectFailure(shop.pay(baseOrder.id), 'INVALID_INPUT');
    for (const payUrl of [
        origin + '/pay/order_1', origin + '/api/proxy-shop/pay/order_1', origin + '/api/proxy-shop/orders/order_1/pay',
        null, '', 'file:///local', 'https://example.invalid/pay/proxy/order_1', origin + '/pay/proxy/wrong',
        origin + '/pay/proxy/order_1?next=other', origin + '/pay/proxy/order_1#x', origin + '/other/../pay/proxy/order_1',
        origin + '/pay/proxy/order_1\n', 'http://127.0.0.1:8766/pay/proxy/order_1', 'http://test@127.0.0.1:8765/pay/proxy/order_1'
    ]) {
        current.payUrl = payUrl;
        await expectFailure(shop.invoke('checkout', payload), 'CHECKOUT_UNAVAILABLE');
    }
    current.payUrl = baseOrder.payUrl;
    for (const status of ['failed', 'fulfilled', 'expired', 'paid_pending_fulfillment']) {
        current.status = status;
        await expectFailure(shop.invoke('checkout', payload), 'ORDER_UNAVAILABLE');
    }
    assert.deepEqual(shop.opened, []);
});

test('invalid snapshots, server errors, changed prices and network failures do not fabricate success', async () => {
    let result;
    const shop = createShop({ origin, fetchImpl: async () => result });
    for (const body of [
        { data: baseState }, { ...baseState, available: -1 }, { ...baseState, catalog: [...catalog, ...catalog] },
        { ...baseState, orders: [{ ...baseOrder, createdAt: 'today' }] },
        { ...baseState, orders: [{ ...baseOrder, amountCents: 1.5 }] },
        { ...baseState, orders: [{ ...baseOrder, status: 'unknown' }] }
    ]) {
        result = json(body);
        await expectFailure(shop.invoke('state'), 'INVALID_RESPONSE');
    }
    for (const [status, code] of [[401, 'AUTH_REQUIRED'], [403, 'FORBIDDEN'], [404, 'SHOP_UNAVAILABLE'], [409, 'OUT_OF_STOCK'], [500, 'REQUEST_FAILED']]) {
        result = json({ error: status === 409 ? 'OUT_OF_STOCK' : 'other', message: 'do not display' }, status);
        await expectFailure(shop.invoke('state'), code);
    }
    result = json(baseState);
    await expectFailure(shop.invoke('create-order', { ...quote(), expectedAmountCents: 1 }), 'QUOTE_CHANGED');
    await expectFailure(createShop({ origin }).invoke('state'), 'NETWORK_ERROR');
});

test('existing desktop auth is required for local HTTP mode and logout immediately revokes shop access', async t => {
    const temporary = await mkdtemp(join(tmpdir(), 'desktop-shop-auth-'));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const handlers = new Map();
    const user = { id: randomUUID(), status: 'active' };
    const access = randomUUID();
    const auth = createCloudAuth({
        app: { getPath: () => temporary },
        ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
        fetchImpl: async url => {
            if (url === origin + '/api/auth/login') return json({ data: { accessToken: access, user } });
            if (url === origin + '/api/me') return json({ data: { user, entitlement: { planId: 'test' } } });
            throw new Error('Unexpected origin');
        }
    });
    await auth.init();
    const call = (name, payload) => handlers.get('cloud-auth-' + name)({}, payload);
    await call('set-api-url', origin);
    const shop = createShop({
        origin, cloudAuth: auth, fetchImpl: async (url, init) => {
            if (url !== origin + '/api/proxy-shop/state' || init.headers.Authorization !== 'Bearer ' + access) {
                return json({ error: 'AUTH_REQUIRED' }, 401);
            }
            return json(baseState);
        }
    });
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
    assert.equal((await call('login', {})).ok, true);
    const result = await shop.invoke('state');
    assert.equal(result.data.available, 7);
    assert.equal(JSON.stringify(result).includes(access), false);
    await call('logout');
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
});
