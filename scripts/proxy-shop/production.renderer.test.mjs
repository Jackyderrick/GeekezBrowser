import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DEFAULT_API_BASE_URL } from '../../src/main/cloud-auth.js';
import { launchPreview } from './preview.mjs';

const sku = 'us_res_static';
const vless = 'vless://11111111-2222-4333-8444-555555555555@node.example.test:443?type=tcp&security=reality#synthetic';
const dayMs = 86400000;
const iso = offset => new Date(Date.now() + offset).toISOString();
const pending = {
    id: 'order_1', status: 'pending_payment', quantity: 1, days: 30, amountCents: 6000,
    createdAt: iso(-1000), payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_1'
};
const asset = (id, extra = {}) => ({ id, sku, status: 'active', expiresAt: iso(30 * dayMs), uses: 0, ...extra });

function productionState(overrides = {}) {
    return {
        available: 4, catalog: [{ sku, days: 30, priceCents: 6000 }], orders: [pending],
        allocations: [asset('asset-linked', { proxyUrl: vless }), asset('asset-legacy'),
            asset('asset-expired', { status: 'expired', expiresAt: iso(-dayMs), proxyUrl: vless })],
        ...overrides
    };
}

async function waitFor(predicate, timeout = 9000) {
    const started = Date.now();
    while (!predicate()) {
        if (Date.now() - started > timeout) throw new Error('Timed out waiting for production shop condition');
        await new Promise(resolve => setTimeout(resolve, 25));
    }
}

async function production(t, { language = 'cn', respond, openExternal } = {}) {
    const opened = [];
    const attempts = [];
    const binds = [];
    const requests = [];
    const handler = respond || (() => Response.json(productionState()));
    const { page, browser, errors, blockedRequests } = await launchPreview({
        language,
        options: {
            isPackaged: true, origin: DEFAULT_API_BASE_URL, demoEnabled: false,
            cloudAuth: {
                getState: () => ({ authenticated: true, apiBaseUrl: DEFAULT_API_BASE_URL, user: { id: 'test-user', status: 'active' }, offlineGraceValid: true }),
                getValidAccessToken: async () => randomUUID()
            },
            fetchImpl: async (url, init) => {
                requests.push([init.method, url, init.body]);
                if (url.endsWith('/items/asset-linked')) return Response.json({ id: 'asset-linked', expiresAt: Date.now() + dayMs, proxyUrl: vless });
                return handler(url, init);
            },
            shell: {
                openExternal: url => {
                    attempts.push(url);
                    if (openExternal) return openExternal(url, attempts.length, () => opened.push(url));
                    opened.push(url);
                }
            },
            listEnvironments: async () => [{ id: 'profile-1', name: 'Synthetic profile', revision: 'r1', running: false, allocationId: null }],
            bindAllocation: async (input, item, checkOwner) => {
                binds.push({ input, proxyUrl: item.proxyUrl });
                checkOwner();
                return { id: 'profile-1' };
            }
        }
    });
    t.after(async () => {
        await browser.close();
        assert.deepEqual(errors, []);
        assert.deepEqual(blockedRequests, []);
    });
    page.setDefaultTimeout(6000);
    const click = async selector => {
        await page.waitForSelector(selector, { visible: true });
        await page.click(selector);
    };
    const text = selector => page.$eval(selector, element => element.innerText);
    const confirm = async () => {
        await click('[data-action="confirm"]:enabled');
        await page.waitForSelector('.confirmation[open]', { hidden: true });
    };
    return { page, click, text, confirm, opened, attempts, binds, requests };
}

test('Chinese production shop shows no demo markers and displays real VLESS links only on active purchases', async t => {
    const { page, click, text, confirm, opened, binds, requests } = await production(t);
    await page.waitForSelector('[data-days="30"]');
    assert.equal(await page.$('#proxyShopModal header .badge'), null);
    assert.equal(await page.$('[data-tab="links"]'), null);
    assert.equal(await page.$('[data-environment]'), null);
    assert.match(await text('#proxyShopModal footer'), /不会向服务商撤销节点/);
    assert.doesNotMatch(await text('#proxyShopModal'), /演示|模拟|测试/);
    await click('[data-tab="assets"]');
    await page.waitForSelector('[data-asset]');
    const cards = await page.$$eval('[data-asset]', items => items.map(item => ({
        label: item.innerText.includes('代理链接'),
        links: [...item.querySelectorAll('.proxy-url')].map(node => node.innerText),
        actions: [...item.querySelectorAll('button')].map(button => button.dataset.action),
        wordBreak: [...item.querySelectorAll('.proxy-url')].map(node => getComputedStyle(node).wordBreak)
    })));
    assert.deepEqual(cards.map(card => card.links), [[vless], [], []]);
    assert.deepEqual(cards.map(card => card.label), [true, false, false]);
    assert.deepEqual(cards[0].wordBreak, ['break-all']);
    for (const card of cards) assert.deepEqual(card.actions.filter(action => !['bind', 'renew'].includes(action)), []);
    assert.equal((await text('#proxyShopModal main')).split(vless).length - 1, 1);
    await click('[data-action="bind"]:enabled');
    assert.match(await text('.confirmation'), /绑定|新建环境/);
    assert.equal((await text('.confirmation')).includes(vless), false);
    await confirm();
    await page.waitForSelector('.notice.success');
    assert.deepEqual(binds, [{ input: { id: 'asset-linked', confirmed: true }, proxyUrl: vless }]);
    await click('[data-tab="orders"]');
    await click('[data-action="checkout"]:enabled');
    await waitFor(() => opened.length === 1);
    assert.equal(await page.$('.confirmation[open]'), null);
    assert.deepEqual(opened, [pending.payUrl]);
    for (const [, url] of requests) assert.equal(new URL(url).origin, DEFAULT_API_BASE_URL);
    assert.equal(requests.some(([method]) => method !== 'GET'), false);
});

test('English production shop labels the link and keeps legacy and expired assets link-free', async t => {
    const { page, click, text } = await production(t, { language: 'en' });
    await page.waitForSelector('[data-days="30"]');
    await click('[data-tab="assets"]');
    await page.waitForSelector('[data-asset]');
    assert.equal(await page.$$eval('.proxy-url', items => items.length), 1);
    assert.equal(await text('.proxy-url'), vless);
    assert.equal((await text('#proxyShopModal main')).split('Proxy link').length - 1, 1);
    assert.match(await text('#proxyShopModal footer'), /does not revoke the line at the provider/);
    assert.equal(await page.$eval('[data-asset]:nth-of-type(3)', item => item.innerText.includes('node.example.test')), false);
});

test('missing pricing, sold-out stock and unconfigured payment disable purchase with a Chinese reason', async t => {
    let mode = 'pricing';
    const { page, click, text } = await production(t, {
        respond: () => {
            if (mode === 'payment') return Response.json({ error: 'PAYMENT_NOT_CONFIGURED', message: 'internal' }, { status: 503 });
            if (mode === 'pricing') return Response.json(productionState({ catalog: [] }));
            return Response.json(productionState({ available: 0 }));
        }
    });
    await page.waitForSelector('.empty.compact');
    assert.match(await text('#proxyShopModal'), /价格尚未设置/);
    assert.equal(await page.$('[data-action="review"]'), null);
    mode = 'soldout';
    await click('[data-action="refresh"]:enabled');
    await page.waitForSelector('.stock.warning');
    assert.equal(await text('.stock'), '暂时缺货');
    assert.equal(await page.$eval('[data-action="review"]', button => button.disabled), true);
    mode = 'payment';
    await click('[data-action="refresh"]:enabled');
    await page.waitForSelector('.empty button');
    assert.match(await text('#proxyShopModal'), /支付通道尚未配置/);
    assert.equal((await text('#proxyShopModal')).includes('internal'), false);
    assert.equal(await page.$('[data-action="review"]'), null);
});

test('Chinese production order confirmation pays once, keeps the order and never reopens on refresh or polling', async t => {
    const orders = [];
    let created = null;
    const respond = (url, init) => {
        if (init.method === 'POST' && url.endsWith('/api/proxy-shop/orders')) {
            const request = JSON.parse(init.body);
            created = {
                id: 'order_new', status: 'pending_payment', quantity: request.quantity, days: request.days,
                amountCents: 6000 * request.quantity, createdAt: iso(0),
                payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_new'
            };
            orders.splice(0, orders.length, created);
            return Response.json({ order: created });
        }
        return Response.json(productionState({ orders: [...orders] }));
    };
    const { page, click, text, opened, requests } = await production(t, { respond });
    await page.waitForSelector('[data-days="30"]');
    await click('[data-action="review"]:enabled');
    assert.match(await text('.confirmation'), /确认下单并支付/);
    assert.match(await text('.confirmation'), /自动打开受信收银台/);
    await page.waitForSelector('.confirmation[open] [data-action="confirm"]:enabled');
    await page.evaluate(() => {
        const button = document.querySelector('.confirmation [data-action="confirm"]');
        button.click();
        button.click();
    });
    await page.waitForSelector('.confirmation[open]', { hidden: true });
    await page.waitForSelector('[data-status="pending_payment"]');
    await waitFor(() => opened.length === 1);
    const postOrders = () => requests.filter(([method, url]) => method === 'POST' && url.endsWith('/api/proxy-shop/orders')).length;
    const stateReads = () => requests.filter(([method, url]) => method === 'GET' && url.endsWith('/api/proxy-shop/state')).length;
    assert.equal(postOrders(), 1);
    assert.deepEqual(opened, [created.payUrl]);
    assert.equal(await page.$('.confirmation[open]'), null);
    const readsAfterOrder = stateReads();
    await click('[data-action="refresh"]:enabled');
    await waitFor(() => stateReads() > readsAfterOrder);
    await page.waitForFunction(() => document.querySelector('#proxyShopModal main')?.getAttribute('aria-busy') !== 'true');
    const readsBeforePoll = stateReads();
    await waitFor(() => stateReads() > readsBeforePoll, 11000);
    assert.equal(opened.length, 1);
    assert.equal(postOrders(), 1);
});

test('Chinese production renewal confirmation pays once with allocation and amount checks', async t => {
    const orders = [];
    let created = null;
    const respond = (url, init) => {
        if (init.method === 'POST' && url.endsWith('/api/proxy-shop/orders')) {
            const request = JSON.parse(init.body);
            created = {
                id: 'order_renew', status: 'pending_payment', quantity: 1, days: request.days, amountCents: 6000,
                createdAt: iso(0), payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_renew'
            };
            orders.splice(0, orders.length, created);
            return Response.json({ order: created });
        }
        return Response.json(productionState({ orders: [...orders], allocations: [asset('asset-renew', { proxyUrl: vless })] }));
    };
    const { page, click, text, opened, requests } = await production(t, { respond });
    await page.waitForSelector('[data-days="30"]');
    await click('[data-tab="assets"]');
    await page.waitForSelector('[data-asset]');
    await click('[data-action="renew"]:enabled');
    await click('[data-action="review"]:enabled');
    assert.match(await text('.confirmation'), /确认续费并支付/);
    assert.equal(await text('.confirmation code'), 'asset-renew');
    await click('[data-action="confirm"]:enabled');
    await page.waitForSelector('.confirmation[open]', { hidden: true });
    await page.waitForSelector('[data-status="pending_payment"]');
    await waitFor(() => opened.length === 1);
    const posts = requests.filter(([method, url]) => method === 'POST' && url.endsWith('/api/proxy-shop/orders'));
    assert.equal(posts.length, 1);
    const body = JSON.parse(posts[0][2]);
    assert.equal(body.allocationId, 'asset-renew');
    assert.equal(body.quantity, 1);
    assert.equal(body.sku, sku);
    assert.equal(body.days, 30);
    assert.deepEqual(opened, [created.payUrl]);
    assert.equal(await page.$('.confirmation[open]'), null);
});

test('production auto checkout failure shows a non-blocking notice and double-click retry opens once without reload or second order', async t => {
    const orders = [];
    let created = null;
    const respond = (url, init) => {
        if (init.method === 'POST' && url.endsWith('/api/proxy-shop/orders')) {
            const request = JSON.parse(init.body);
            created = {
                id: 'order_retry', status: 'pending_payment', quantity: request.quantity, days: request.days,
                amountCents: 6000, createdAt: iso(0), payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_retry'
            };
            orders.splice(0, orders.length, created);
            return Response.json({ order: created });
        }
        return Response.json(productionState({ orders: [...orders] }));
    };
    const { page, click, text, opened, attempts, requests } = await production(t, {
        respond,
        openExternal: (url, attempt, record) => {
            if (attempt === 1) throw new Error('Synthetic external open failure');
            record();
        }
    });
    const postOrders = () => requests.filter(([method, url]) => method === 'POST' && url.endsWith('/api/proxy-shop/orders')).length;
    const stateReads = () => requests.filter(([method, url]) => method === 'GET' && url.endsWith('/api/proxy-shop/state')).length;
    await page.waitForSelector('[data-days="30"]');
    await click('[data-action="review"]:enabled');
    await click('[data-action="confirm"]:enabled');
    await page.waitForSelector('.confirmation[open]', { hidden: true });
    await page.waitForSelector('[data-notice="checkout-open-failed"]');
    await page.waitForSelector('[data-status="pending_payment"]');
    await page.waitForFunction(() => document.querySelector('#proxyShopModal main')?.getAttribute('aria-busy') !== 'true');
    assert.equal(await page.$('[role="alert"]'), null);
    assert.equal(await page.$('[data-notice="checkout-open-failed"] button'), null);
    assert.match(await text('[data-notice="checkout-open-failed"]'), /未能自动打开收银台/);
    assert.deepEqual(opened, []);
    assert.equal(attempts.length, 1);
    assert.equal(await page.$$eval('[data-status]', items => items.length), 1);
    assert.equal(postOrders(), 1);
    const readsAtFailure = stateReads();
    await page.waitForSelector('[data-action="checkout"]:enabled');
    await page.evaluate(() => {
        const button = document.querySelector('[data-action="checkout"]');
        button.click();
        button.click();
    });
    await waitFor(() => opened.length === 1);
    await page.waitForFunction(() => document.querySelector('#proxyShopModal main')?.getAttribute('aria-busy') !== 'true');
    assert.equal(stateReads(), readsAtFailure + 2);
    assert.deepEqual(opened, [created.payUrl]);
    assert.equal(attempts.length, 2);
    assert.equal(postOrders(), 1);
    assert.equal(await page.$('.confirmation[open]'), null);
    assert.equal(await page.$('[data-notice="checkout-open-failed"]'), null);
    assert.equal(await page.$$eval('[data-status]', items => items.length), 1);
    const readsAfterRetry = stateReads();
    await click('[data-action="refresh"]:enabled');
    await waitFor(() => stateReads() > readsAfterRetry);
    await page.waitForFunction(() => document.querySelector('#proxyShopModal main')?.getAttribute('aria-busy') !== 'true');
    assert.equal(attempts.length, 2);
    assert.deepEqual(opened, [created.payUrl]);
    assert.equal(postOrders(), 1);
});

test('production expired and untrusted orders never expose checkout or open externally', async t => {
    const orders = [
        { id: 'order_expired', status: 'expired', quantity: 1, days: 30, amountCents: 6000, createdAt: iso(-3000), payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_expired' },
        { id: 'order_bad_query', status: 'pending_payment', quantity: 1, days: 30, amountCents: 6000, createdAt: iso(-2000), payUrl: DEFAULT_API_BASE_URL + '/pay/proxy/order_bad_query?token=x' },
        { id: 'order_bad_origin', status: 'pending_payment', quantity: 1, days: 30, amountCents: 6000, createdAt: iso(-1000), payUrl: 'https://evil.example.test/pay/proxy/order_bad_origin' }
    ];
    const { page, click, text, opened, attempts, requests } = await production(t, {
        respond: () => Response.json(productionState({ orders }))
    });
    await page.waitForSelector('[data-days="30"]');
    await click('[data-tab="orders"]');
    await page.waitForSelector('[data-status="expired"]');
    assert.equal(await page.$('[data-action="checkout"]'), null);
    assert.equal(await page.$$eval('[data-status="pending_payment"]', items => items.length), 2);
    assert.match(await text('#proxyShopModal main'), /收银地址不可用/);
    const expired = await page.evaluate(() => window.electronAPI.invoke('proxy-shop-checkout', {
        orderId: 'order_expired', expectedAmountCents: 6000, simulate: false
    }));
    const badLink = await page.evaluate(() => window.electronAPI.invoke('proxy-shop-checkout', {
        orderId: 'order_bad_query', expectedAmountCents: 6000, simulate: false
    }));
    assert.deepEqual(expired, { ok: false, error: { code: 'ORDER_UNAVAILABLE' } });
    assert.deepEqual(badLink, { ok: false, error: { code: 'CHECKOUT_UNAVAILABLE' } });
    assert.equal(attempts.length, 0);
    assert.deepEqual(opened, []);
    assert.equal(requests.some(([method]) => method !== 'GET'), false);
});

test('English production confirmation states order and payment and renewal label', async t => {
    const { page, click, text } = await production(t, { language: 'en' });
    await page.waitForSelector('[data-days="30"]');
    await click('[data-action="review"]:enabled');
    assert.match(await text('.confirmation'), /Confirm order and pay/);
    assert.match(await text('.confirmation'), /open the trusted checkout automatically/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.confirmation[open]', { hidden: true });
    await click('[data-tab="assets"]');
    await page.waitForSelector('[data-asset]');
    await click('[data-action="renew"]:enabled');
    await click('[data-action="review"]:enabled');
    assert.match(await text('.confirmation'), /Confirm renewal and pay/);
    await page.keyboard.press('Escape');
});
