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

async function production(t, { language = 'cn', respond } = {}) {
    const opened = [];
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
                requests.push([init.method, url]);
                if (url.endsWith('/items/asset-linked')) return Response.json({ id: 'asset-linked', expiresAt: Date.now() + dayMs, proxyUrl: vless });
                return handler(url, init);
            },
            shell: { openExternal: url => opened.push(url) },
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
    return { page, click, text, confirm, opened, binds, requests };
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
    assert.match(await text('.confirmation'), /受信收银台/);
    assert.doesNotMatch(await text('.confirmation'), /模拟/);
    await confirm();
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
