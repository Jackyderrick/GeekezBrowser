import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_API_BASE_URL } from '../../src/main/cloud-auth.js';
import { registerProxyShop, monitorAllocation, isVlessProxyUrl } from '../../src/main/proxy-shop.js';

const sku = 'us_res_static';
const now = Date.parse('2026-01-01T00:00:00Z');
const dayMs = 86400000;
const iso = offset => new Date(now + offset).toISOString();
const vless = 'vless://11111111-2222-4333-8444-555555555555@node.example.test:443?type=tcp&security=reality&sni=example.test#synthetic';
const otherVless = 'vless://11111111-2222-4333-8444-555555555555@other.example.test:443?type=tcp#synthetic';
const order = { id: 'order_1', status: 'pending_payment', quantity: 1, days: 30, amountCents: 6000, createdAt: iso(-1000), payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_1' };
const allocation = (id, extra = {}) => ({ id, sku, status: 'active', expiresAt: iso(dayMs), uses: 0, ...extra });
const baseState = { available: 5, catalog: [{ sku, days: 30, priceCents: 6000 }], orders: [order], allocations: [] };
const json = (value, status = 200) => Response.json(value, { status });
const projectRoot = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, projectRoot), 'utf8');

function createProduction(overrides = {}) {
    const handlers = new Map();
    const trusted = {};
    const opened = [];
    const requests = [];
    const binds = [];
    const session = { apiBaseUrl: DEFAULT_API_BASE_URL, authenticated: true, offlineGraceValid: true, user: { id: 'buyer', status: 'active' } };
    const routes = { state: () => json(baseState), items: () => json({}), orders: () => json({ order }) };
    let time = now;
    const shop = registerProxyShop({
        isPackaged: true,
        origin: DEFAULT_API_BASE_URL,
        ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
        isTrustedSender: event => event === trusted,
        shell: { openExternal: url => opened.push(url) },
        cloudAuth: { getState: () => session, getValidAccessToken: async () => 'synthetic-access-token' },
        bindAllocation: async (input, item, checkOwner) => {
            binds.push({ input, proxyUrl: item.proxyUrl, expiresAt: item.expiresAt });
            checkOwner();
            return { id: 'profile-1' };
        },
        listEnvironments: async () => [{ id: 'profile-1', name: 'Profile', revision: 'r1', running: false, allocationId: null }],
        now: () => time,
        fetchImpl: async (url, init) => {
            requests.push({ url, method: init.method, headers: init.headers, redirect: init.redirect, credentials: init.credentials, body: init.body });
            const path = new URL(url).pathname;
            if (path === '/api/proxy-shop/state') return routes.state(url, init);
            if (path === '/api/proxy-shop/orders') return routes.orders(url, init);
            if (path.startsWith('/api/proxy-shop/items/')) return routes.items(url, init);
            throw new Error('Unexpected request');
        },
        ...overrides
    });
    const invoke = (name, payload, event = trusted) => handlers.get('proxy-shop-' + name)(event, payload);
    return { shop, handlers, session, routes, requests, opened, binds, invoke, trusted, advance: ms => { time += ms; } };
}

async function expectFailure(operation, code) {
    assert.deepEqual(await operation, { ok: false, error: { code } });
}

test('packaged production shop opens only for the production API origin', async () => {
    const accepted = createProduction();
    const result = await accepted.invoke('state');
    assert.equal(result.ok, true);
    assert.deepEqual([result.data.demo, result.data.local, result.data.synthetic, result.data.canBind], [false, false, false, true]);
    assert.deepEqual(result.data.environments.map(item => item.id), ['profile-1']);
    assert.equal(accepted.requests.length, 1);
    assert.equal(accepted.requests[0].url, 'https://api.linqiuscience.com/api/proxy-shop/state');
    assert.equal(accepted.requests[0].headers.Authorization, 'Bearer synthetic-access-token');
    assert.equal(accepted.requests[0].redirect, 'error');
    assert.equal(accepted.requests[0].credentials, 'omit');
    assert.deepEqual([...accepted.handlers.keys()].sort(),
        ['proxy-shop-bind', 'proxy-shop-checkout', 'proxy-shop-create-order', 'proxy-shop-state']);
    for (const rejected of [
        { origin: 'http://127.0.0.1:8765' }, { origin: 'http://localhost:8765' }, { origin: 'http://127.0.0.1:8787' },
        { origin: 'http://api.linqiuscience.com' }, { origin: 'https://api.linqiuscience.com/' },
        { origin: 'https://api.linqiuscience.com.example.test' }, { origin: 'https://example.invalid' },
        { origin: 'https://shop-demo.example.test' }, { origin: undefined }, { origin: '' },
        { origin: DEFAULT_API_BASE_URL, demoEnabled: true }, { isPackaged: undefined }, { isPackaged: 'true' }
    ]) {
        const shop = createProduction(rejected);
        for (const channel of ['state', 'create-order', 'checkout', 'bind']) {
            await expectFailure(shop.invoke(channel, {}), 'SHOP_UNAVAILABLE');
        }
        assert.equal(shop.handlers.has('proxy-shop-demo-link'), false);
        assert.deepEqual(shop.requests, []);
        assert.deepEqual(shop.opened, []);
    }
});

test('packaged shop keeps origin, account, window and synthetic-stock protections', async () => {
    const shop = createProduction();
    await expectFailure(shop.invoke('state', {}, {}), 'FORBIDDEN');
    shop.session.apiBaseUrl = 'http://127.0.0.1:8765';
    await expectFailure(shop.invoke('state'), 'ORIGIN_MISMATCH');
    shop.session.apiBaseUrl = 'https://other.example.test';
    await expectFailure(shop.invoke('state'), 'ORIGIN_MISMATCH');
    shop.session.apiBaseUrl = DEFAULT_API_BASE_URL;
    shop.session.authenticated = false;
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
    shop.session.authenticated = true;
    shop.session.user.status = 'banned';
    await expectFailure(shop.invoke('state'), 'FORBIDDEN');
    shop.session.user.status = 'active';
    assert.deepEqual(shop.requests, []);
    shop.routes.state = () => json({ ...baseState, synthetic: true });
    await expectFailure(shop.invoke('state'), 'SHOP_UNAVAILABLE');
    await expectFailure(shop.invoke('checkout', { orderId: order.id, expectedAmountCents: order.amountCents }), 'SHOP_UNAVAILABLE');
    assert.deepEqual(shop.opened, []);
    shop.session.user.id = 'switched';
    shop.routes.state = () => {
        shop.session.user.id = 'buyer';
        return json(baseState);
    };
    await expectFailure(shop.invoke('state'), 'AUTH_REQUIRED');
});

test('packaged ordering posts to the production API and checkout opens the real payment URL without simulation or token', async () => {
    const shop = createProduction();
    shop.routes.state = () => json({ ...baseState, allocations: [allocation('asset-1')] });
    const request = { requestId: '11111111-2222-4333-8444-555555555555', sku, days: 30, quantity: 1 };
    const created = await shop.invoke('create-order', { request, expectedAmountCents: 6000 });
    assert.equal(created.ok, true);
    assert.equal(created.data.order.canPay, true);
    const post = shop.requests.at(-1);
    assert.deepEqual([post.method, post.url], ['POST', 'https://api.linqiuscience.com/api/proxy-shop/orders']);
    assert.deepEqual(JSON.parse(post.body), request);
    await expectFailure(shop.invoke('checkout', { orderId: order.id, expectedAmountCents: 6000, simulate: true }), 'INVALID_INPUT');
    assert.deepEqual(shop.opened, []);
    assert.deepEqual(await shop.invoke('checkout', { orderId: order.id, expectedAmountCents: 6000 }), { ok: true, data: { demo: false } });
    assert.deepEqual(shop.opened, ['https://api.linqiuscience.com/pay/proxy/order_1']);
    assert.equal(shop.opened[0].includes('synthetic-access-token'), false);
    assert.equal(JSON.stringify(created).includes('synthetic-access-token'), false);
    for (const payUrl of [
        'http://api.linqiuscience.com/pay/proxy/order_1', 'https://api.linqiuscience.com/pay/proxy/order_1?token=x',
        'https://api.linqiuscience.com/pay/proxy/order_2', 'http://127.0.0.1:8765/pay/proxy/order_1',
        'https://demo.example.test/pay/proxy/order_1', null
    ]) {
        shop.routes.state = () => json({ ...baseState, orders: [{ ...order, payUrl }] });
        await expectFailure(shop.invoke('checkout', { orderId: order.id, expectedAmountCents: 6000 }), 'CHECKOUT_UNAVAILABLE');
    }
    assert.equal(shop.opened.length, 1);
});

test('packaged checkout reports recoverable external open failure separately from order validation failures', async () => {
    const shop = createProduction({ shell: { openExternal: async () => { throw new Error('Synthetic external open failure'); } } });
    const payload = { orderId: order.id, expectedAmountCents: 6000 };
    await expectFailure(shop.invoke('checkout', payload), 'CHECKOUT_OPEN_FAILED');
    shop.routes.state = () => json({ ...baseState, orders: [{ ...order, status: 'expired' }] });
    await expectFailure(shop.invoke('checkout', payload), 'ORDER_UNAVAILABLE');
    shop.routes.state = () => json({ ...baseState, orders: [{ ...order, payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_1?token=x' }] });
    await expectFailure(shop.invoke('checkout', payload), 'CHECKOUT_UNAVAILABLE');
});

test('state exposes a proxy link only for active, unexpired, valid VLESS allocations owned by the account', async () => {
    const shop = createProduction();
    shop.routes.state = () => json({ ...baseState, allocations: [
        allocation('active-linked', { proxyUrl: vless }),
        allocation('fulfilled-linked', { status: 'fulfilled', proxyUrl: otherVless }),
        allocation('active-legacy'),
        allocation('active-null', { proxyUrl: null }),
        allocation('expired-status', { status: 'expired', expiresAt: iso(-dayMs), proxyUrl: vless }),
        allocation('expired-time', { expiresAt: iso(-1), proxyUrl: vless }),
        allocation('revoked', { status: 'revoked', proxyUrl: vless }),
        allocation('unverified', { status: 'unverified', proxyUrl: vless }),
        allocation('wrong-scheme', { proxyUrl: 'socks5://user:pass@node.example.test:1080' }),
        allocation('wrong-uuid', { proxyUrl: 'vless://not-a-uuid@node.example.test:443' }),
        allocation('wrong-port', { proxyUrl: 'vless://11111111-2222-4333-8444-555555555555@node.example.test:70000' }),
        allocation('padded', { proxyUrl: ' ' + vless })
    ] });
    const result = await shop.invoke('state');
    assert.equal(result.ok, true);
    const assets = new Map(result.data.allocations.map(item => [item.id, item]));
    assert.equal(assets.get('active-linked').proxyUrl, vless);
    assert.equal(assets.get('fulfilled-linked').proxyUrl, otherVless);
    for (const id of ['active-legacy', 'active-null', 'expired-status', 'expired-time', 'revoked', 'unverified', 'wrong-scheme', 'wrong-uuid', 'wrong-port', 'padded']) {
        assert.equal(Object.hasOwn(assets.get(id), 'proxyUrl'), false, id);
    }
    assert.equal(assets.get('revoked').status, 'unavailable');
    assert.equal(assets.get('expired-time').status, 'expired');
    const serialized = JSON.stringify(result);
    assert.equal(serialized.split(vless).length - 1, 1);
    assert.equal(serialized.includes('socks5://'), false);
    assert.equal(serialized.includes('not-a-uuid'), false);
});

test('VLESS validation accepts only vless URLs with a UUID user, host and port', () => {
    assert.equal(isVlessProxyUrl(vless), true);
    assert.equal(isVlessProxyUrl('vless://11111111-2222-4333-8444-555555555555@[2001:db8::1]:443'), true);
    for (const value of [
        undefined, null, '', 5, 'vmess://x', 'http://example.test', vless + ' ', vless.replace('@', ':secret@'),
        'vless://11111111-2222-4333-8444-555555555555@node.example.test', 'vless://11111111-2222-4333-8444-555555555555@node.example.test:0',
        'vless://11111111-2222-4333-8444-555555555555@node.example.test:443/path', 'vless://@node.example.test:443',
        'vless://%E0%A4%A@node.example.test:443', 'vless://' + 'a'.repeat(5000)
    ]) {
        assert.equal(isVlessProxyUrl(value), false, String(value).slice(0, 60));
    }
});

test('binding requires confirmation and an owned, active, unexpired production allocation', async () => {
    const shop = createProduction();
    const item = { id: 'asset-1', expiresAt: now + dayMs, proxyUrl: vless };
    shop.routes.items = () => json(item);
    await expectFailure(shop.invoke('bind', { id: 'asset-1' }), 'INVALID_INPUT');
    await expectFailure(shop.invoke('bind', { id: 'asset-1', confirmed: false }), 'INVALID_INPUT');
    await expectFailure(shop.invoke('bind', { id: 'asset-1', confirmed: true, profileId: 'profile-1' }), 'INVALID_INPUT');
    await expectFailure(shop.invoke('bind', { id: '../x', confirmed: true }), 'INVALID_INPUT');
    await expectFailure(shop.invoke('bind', { id: 'asset-1', confirmed: true }, {}), 'FORBIDDEN');
    assert.deepEqual([shop.requests.length, shop.binds.length], [0, 0]);
    const saved = await shop.invoke('bind', { id: 'asset-1', confirmed: true, profileId: 'profile-1', revision: 'r1' });
    assert.deepEqual(saved, { ok: true, data: { id: 'profile-1' } });
    assert.equal(JSON.stringify(saved).includes(vless), false);
    assert.equal(shop.requests[0].url, 'https://api.linqiuscience.com/api/proxy-shop/items/asset-1');
    assert.equal(shop.requests[0].method, 'GET');
    assert.deepEqual(shop.binds.map(entry => [entry.proxyUrl, entry.input.profileId, entry.input.revision]), [[vless, 'profile-1', 'r1']]);
    const denied = [
        [403, { error: 'FORBIDDEN' }, 'FORBIDDEN'],
        [404, { error: 'ALLOCATION_NOT_FOUND' }, 'ASSET_UNAVAILABLE'],
        [409, { error: 'PROXY_UNAVAILABLE' }, 'ASSET_UNAVAILABLE'],
        [409, { error: 'GRACE_EXPIRED' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, expiresAt: now }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, id: 'other-asset' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, proxyUrl: undefined }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, proxyUrl: 'not a url' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, expiresAt: '2030-01-01' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, status: 'revoked' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, status: 'expired' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, sku: 'other_sku' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, userId: 'other-buyer' }, 'ASSET_UNAVAILABLE'],
        [200, { ...item, ownerId: 'other-buyer' }, 'ASSET_UNAVAILABLE']
    ];
    for (const [status, body, code] of denied) {
        shop.routes.items = () => json(body, status);
        const result = await shop.invoke('bind', { id: 'asset-1', confirmed: true });
        assert.deepEqual(result, { ok: false, error: { code } });
        assert.equal(JSON.stringify(result).includes('example.test'), false);
    }
    assert.equal(shop.binds.length, 1);
    shop.routes.items = () => {
        shop.session.user.id = 'switched';
        return json(item);
    };
    await expectFailure(shop.invoke('bind', { id: 'asset-1', confirmed: true }), 'AUTH_REQUIRED');
    assert.equal(shop.binds.length, 1);
});

test('local test origins cannot bind or resolve allocations', async () => {
    const local = 'http://127.0.0.1:8765';
    const shop = createProduction({ isPackaged: false, origin: local });
    shop.session.apiBaseUrl = local;
    shop.routes.items = () => json({ id: 'asset-1', expiresAt: now + dayMs, proxyUrl: vless });
    await expectFailure(shop.invoke('bind', { id: 'asset-1', confirmed: true }), 'FORBIDDEN');
    await assert.rejects(shop.shop.resolveAllocation('asset-1'), /ASSET_UNAVAILABLE/);
    assert.deepEqual(shop.requests, []);
    assert.deepEqual(shop.binds, []);
});

async function flush() {
    for (let index = 0; index < 8; index++) await new Promise(resolve => setImmediate(resolve));
}

test('monitor survives renewal with an unchanged link, stops on link change and never calls a revoke endpoint', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
    const shop = createProduction({ now: undefined });
    let link = vless;
    let expiresAt = now + 90000;
    shop.routes.items = () => json({ id: 'asset-1', expiresAt, proxyUrl: link });
    const item = await shop.shop.resolveAllocation('asset-1');
    let stopped = 0;
    const cancel = monitorAllocation(item, shop.shop.resolveAllocation, () => { stopped++; });
    expiresAt = now + 400000;
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(stopped, 0);
    assert.equal(item.expiresAt, expiresAt);
    link = otherVless;
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(stopped, 1);
    const count = shop.requests.length;
    cancel();
    t.mock.timers.tick(600000);
    await flush();
    assert.equal(shop.requests.length, count);
    for (const request of shop.requests) {
        assert.equal(request.method, 'GET');
        assert.match(request.url, /^https:\/\/api\.linqiuscience\.com\/api\/proxy-shop\/items\/asset-1$/);
    }
});

test('monitor disconnects on server denial and local cancel makes no server call', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
    const shop = createProduction({ now: undefined });
    shop.routes.items = () => json({ id: 'asset-1', expiresAt: now + 600000, proxyUrl: vless });
    const first = await shop.shop.resolveAllocation('asset-1');
    let stopped = 0;
    const cancelFirst = monitorAllocation(first, shop.shop.resolveAllocation, () => { stopped++; });
    const afterResolve = shop.requests.length;
    cancelFirst();
    t.mock.timers.tick(300000);
    await flush();
    assert.equal(stopped, 0);
    assert.equal(shop.requests.length, afterResolve);
    const second = await shop.shop.resolveAllocation('asset-1');
    monitorAllocation(second, shop.shop.resolveAllocation, () => { stopped++; });
    shop.routes.items = () => json({ error: 'PROXY_UNAVAILABLE' }, 409);
    t.mock.timers.tick(60000);
    await flush();
    assert.equal(stopped, 1);
});

test('shop module has no revoke, delete or demo behavior and no logging', () => {
    const source = read('src/main/proxy-shop.js');
    assert.equal(/revoke|['\"](?:DELETE|PUT|PATCH)['\"]/i.test(source), false);
    assert.equal(/console\./.test(source), false);
    assert.equal(/SHOP_DEMO|openDemo|demo-admin|clipboard/.test(source), false);
    assert.match(source, /if \(demo\) \{\s*handleChannel\('proxy-shop-demo-link'/);
});

test('production wiring passes the production origin, ignores demo switches and exposes no demo channel', () => {
    const main = read('src/main/index.js');
    assert.match(main, /origin: app\.isPackaged \? DEFAULT_API_BASE_URL : process\.env\.GEEKEZ_PROXY_SHOP_ORIGIN/);
    assert.match(main, /demoEnabled: !app\.isPackaged && process\.env\.GEEKEZ_PROXY_SHOP_DEMO === '1'/);
    assert.equal(/SHOP_DEMO_ORIGIN|openDemoCheckout|demo-admin|openDemoAdmin/.test(main), false);
    const config = read('electron.vite.config.js');
    assert.equal(/SHOP_DEMO|GEEKEZ_PROXY_SHOP|demoEnabled/.test(config), false);
    const preload = read('src/preload/index.js');
    assert.match(preload, /if \(typeof process !== 'undefined' && process\.env\.NODE_ENV === 'development'\) allowedIpcChannels\.add\('proxy-shop-demo-link'\)/);
    assert.equal(preload.includes("'proxy-shop-demo-admin'"), false);
    const files = [];
    const walk = directory => {
        for (const name of readdirSync(directory)) {
            const path = join(directory, name);
            if (statSync(path).isDirectory()) walk(path);
            else if (/\.(vue|js)$/.test(name)) files.push(path);
        }
    };
    walk(fileURLToPath(new URL('src/renderer/src/', projectRoot)));
    assert.ok(files.length > 10);
    for (const file of files) assert.equal(/demo-admin|openDemoAdmin|SHOP_DEMO_ORIGIN/.test(readFileSync(file, 'utf8')), false, file);
});

test('shop i18n keys match in Chinese and English and cover every shop error code', () => {
    const keys = path => new Set([...read(path).matchAll(/^\s{4}(shop[A-Za-z0-9_]*):/gm)].map(match => match[1]));
    const english = keys('src/renderer/i18n.js');
    const chinese = keys('src/renderer/locales/zh-CN.js');
    assert.deepEqual([...english].filter(key => !chinese.has(key)), []);
    assert.deepEqual([...chinese].filter(key => !english.has(key)), []);
    for (const key of ['shopProxyUrl', 'shopError_PAYMENT_NOT_CONFIGURED', 'shopError_PRICING_UNAVAILABLE', 'shopError_INVENTORY_UNAVAILABLE']) {
        assert.ok(chinese.has(key), key);
    }
    const serverOnly = new Set(['INSUFFICIENT_STOCK', 'STOCK_INSUFFICIENT', 'PRODUCT_NOT_FOUND', 'ALLOCATION_NOT_FOUND', 'GRACE_EXPIRED', 'PROXY_UNAVAILABLE']);
    const codes = new Set([...read('src/main/proxy-shop.js').matchAll(/'([A-Z]+(?:_[A-Z]+)+)'/g)].map(match => match[1]).filter(code => !serverOnly.has(code)));
    assert.ok(codes.size >= 14);
    for (const code of codes) assert.ok(chinese.has('shopError_' + code) && english.has('shopError_' + code), code);
});
