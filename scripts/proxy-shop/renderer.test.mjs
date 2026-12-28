import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launchPreview } from './preview.mjs';

async function preview(t, options) {
    const { page, browser, errors, blockedRequests } = await launchPreview(options);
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
    const value = (selector, name) => page.$eval(selector, (element, property) => element[property], name);
    const wait = selector => page.waitForSelector(selector, { visible: true });
    const text = selector => value(selector, 'innerText');
    const action = name => click(`[data-action="${name}"]:enabled`);
    const selectTab = name => click(`[data-tab="${name}"]`);
    const confirm = async () => {
        await action('confirm');
        await page.waitForSelector('.confirmation[open]', { hidden: true });
    };
    const setQuantity = async number => page.$eval('#shop-quantity', (input, value) => {
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, number);
    return { page, click, value, wait, text, action, selectTab, confirm, setQuantity };
}

test('Chinese desktop, quantity limits, review and cancel, checkout, fulfillment, single renewal and linking', async t => {
    const calls = [];
    let offset = 0;
    const ui = await preview(t, {
        width: 1040, height: 640, options: { now: () => Date.now() + offset },
        intercept: (name, payload, invoke) => {
            if (name.startsWith('proxy-shop-')) calls.push({ name, payload });
            return invoke();
        }
    });
    const { page, click, value, wait, text, action, selectTab, confirm, setQuantity } = ui;
    await wait('[data-days="30"]');
    assert.equal(await text('#shop-title'), '代理商城');
    assert.equal(await value('[data-nav="proxy-shop"]', 'ariaCurrent'), 'page');
    assert.equal(await page.$$eval('button.plan', items => items.length), 3);
    assert.equal(await page.$eval('#proxyShopModal main', main => main.scrollHeight <= main.clientHeight), true);
    await selectTab('orders');
    assert.match(await text('#proxyShopModal main'), /暂无订单/);
    await selectTab('assets');
    assert.match(await text('#proxyShopModal main'), /暂无已购项/);
    await selectTab('buy');
    await click('[data-days="90"]');
    for (const invalid of ['', 0, 21, -1, 1.2]) {
        await setQuantity(invalid);
        assert.equal(await value('[data-action="review"]', 'disabled'), true);
        assert.equal(await text('[data-total]'), '—');
    }
    await setQuantity(20);
    assert.equal(await text('[data-total]'), '¥3,000.00');
    assert.equal(await value('.stepper button:last-child', 'disabled'), true);
    await setQuantity(1);
    await click('.stepper button:last-child');
    assert.equal(await text('[data-total]'), '¥300.00');
    await action('review');
    assert.match(await text('.confirmation'), /¥300\.00/);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.confirmation[open]', { hidden: true });
    assert.equal(calls.filter(call => call.name === 'proxy-shop-create-order').length, 0);
    await action('review');
    await confirm();
    await wait('[data-status="pending_payment"]');
    assert.equal(calls.filter(call => call.name === 'proxy-shop-create-order').length, 1);
    await action('checkout');
    assert.match(await text('.confirmation'), /模拟付款/);
    await confirm();
    await wait('[data-status="paid_pending_fulfillment"]');
    assert.match(await text('.notice'), /请勿重复付款/);
    assert.equal(await page.$('[data-action="checkout"]'), null);
    await page.waitForSelector('[data-status="fulfilled"]', { timeout: 8500 });
    await selectTab('assets');
    assert.equal(await page.$$eval('[data-asset]', items => items.length), 2);
    const assetId = await text('[data-asset] code');
    await action('renew');
    assert.equal(await value('#shop-quantity', 'disabled'), true);
    assert.equal(await value('#shop-quantity', 'value'), '1');
    await click('[data-days="365"]');
    await action('review');
    assert.equal(await text('.confirmation code'), assetId);
    await confirm();
    const renewal = calls.filter(call => call.name === 'proxy-shop-create-order').at(-1).payload;
    assert.equal(renewal.request.allocationId, assetId);
    assert.equal(renewal.request.quantity, 1);
    assert.equal(renewal.expectedAmountCents, 50000);
    await action('checkout');
    await confirm();
    offset += 4000;
    await action('refresh');
    await wait('[data-status="fulfilled"]');
    await selectTab('links');
    const selectors = await page.$$('[data-environment] select');
    assert.equal(await selectors[2].evaluate(select => select.disabled), true);
    const ids = await selectors[0].evaluate(select => Array.from(select.options, option => option.value));
    assert.equal(ids.length, 3);
    await selectors[0].select(ids[1]);
    await click('[data-environment] button');
    await confirm();
    assert.equal(await text('[data-environment] code'), ids[1]);
    await selectors[0].select(ids[2]);
    await click('[data-environment] button');
    assert.match(await text('#shop-confirm'), /更改原关联/);
    assert.deepEqual(await page.$$eval('.confirmation code', elements => elements.map(node => node.innerText)), ids.slice(1));
    await page.keyboard.press('Escape');
    assert.equal(await text('[data-environment] code'), ids[1]);
    await click('[data-environment] button');
    await confirm();
    assert.equal(await text('[data-environment] code'), ids[2]);
    offset += 500 * 86400000;
    await action('refresh');
    await page.waitForSelector('[data-environment] option[disabled]');
    await selectors[0].select('');
    await click('[data-environment] button');
    await confirm();
    assert.equal(await page.$('[data-environment] code'), null);
    await selectTab('assets');
    await wait('[data-asset]');
    assert.equal(await page.$$eval('[data-action="renew"]', items => items.every(item => item.disabled)), true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#proxyShopModal', { hidden: true });
    assert.equal(await value('[data-nav="profiles"]', 'ariaCurrent'), 'page');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.nav), 'proxy-shop');
    await click('[data-nav="proxy-shop"]');
    await selectTab('orders');
    assert.equal(await page.$$eval('[data-status="fulfilled"]', items => items.length), 2);
});

test('English loading, failed refresh, empty catalog, sold-out state and session isolation', async t => {
    let release;
    let attempt = 0;
    const pending = new Promise(resolve => { release = resolve; });
    const { page, wait, text, click, value, action } = await preview(t, {
        language: 'en',
        intercept: async (name, payload, invoke) => {
            if (name !== 'proxy-shop-state') return invoke();
            attempt++;
            if (attempt === 1) {
                await pending;
                return { ok: false, error: { code: 'NETWORK_ERROR' } };
            }
            const reply = await invoke();
            if (attempt === 2) reply.data.catalog = [];
            if (attempt === 3) reply.data.available = 0;
            return reply;
        }
    });
    assert.match(await text('#proxyShopModal'), /Loading plans/);
    release();
    await wait('.empty button');
    assert.match(await text('#proxyShopModal'), /Local service unreachable/);
    await click('.empty button');
    await wait('.empty.compact');
    assert.match(await text('#proxyShopModal'), /No plans available/);
    await action('refresh');
    await wait('.stock.warning');
    assert.equal(await text('.stock'), 'Out of stock');
    assert.equal(await value('[data-action="review"]', 'disabled'), true);
    await action('refresh');
    await wait('.stock.success');
    assert.equal(await text('#shop-title'), 'Proxy shop');
    await action('review');
    await page.evaluate(() => window.changeTestSession({ authenticated: true, user: { id: 'different-test-user' } }));
    await page.waitForSelector('#proxyShopModal', { hidden: true });
    assert.equal(await page.$('dialog[open]'), null);
});

test('missing configuration keeps the shop unavailable and forbids purchase', async t => {
    const { page, wait, text } = await preview(t, { options: { demoEnabled: false } });
    await wait('.empty button');
    assert.match(await text('#proxyShopModal'), /未启用本地商城/);
    assert.equal(await page.$('[data-action="review"]'), null);
});

test('lost response blocks stale purchase and retry preserves request ID across explicit refresh', async t => {
    const ids = [];
    const { page, wait, action, value, confirm } = await preview(t, {
        intercept: async (name, payload, invoke) => {
            if (name === 'proxy-shop-create-order') {
                ids.push(payload.request.requestId);
                if (ids.length === 1) {
                    await invoke();
                    return { ok: false, error: { code: 'NETWORK_ERROR' } };
                }
            }
            return invoke();
        }
    });
    await action('review');
    await confirm();
    await wait('[role="alert"]');
    assert.equal(await value('[data-action="review"]', 'disabled'), true);
    await action('refresh');
    await action('review');
    await confirm();
    await wait('[data-status="pending_payment"]');
    assert.equal(ids.length, 2);
    assert.equal(ids[0], ids[1]);
    assert.equal(await page.$$eval('[data-status]', orders => orders.length), 1);
});

test('local checkout waits for server status, refreshes on focus and renders failures and expired assets', async t => {
    const origin = 'http://127.0.0.1:8765';
    const opened = [];
    const pending = {
        id: 'synthetic-order', amountCents: 6000, days: 30, quantity: 1, status: 'pending_payment',
        createdAt: new Date().toISOString(), payUrl: origin + '/pay/proxy/synthetic-order'
    };
    const snapshot = {
        available: 10, catalog: [{ sku: 'us_res_static', priceCents: 6000, days: 30 }],
        orders: [pending, { ...pending, id: 'failed-order', status: 'failed' }, { ...pending, id: 'expired-order', status: 'expired' }],
        allocations: [{ id: 'expired-asset', sku: 'us_res_static', status: 'active', expiresAt: new Date(0).toISOString(), uses: 0 }]
    };
    const { page, text, wait, selectTab, action, confirm, value } = await preview(t, { options: {
        origin, demoEnabled: false,
        cloudAuth: {
            getState: () => ({ authenticated: true, apiBaseUrl: origin, user: { id: 'test-user', status: 'active' }, offlineGraceValid: true }),
            getValidAccessToken: async () => crypto.randomUUID()
        },
        fetchImpl: async () => Response.json(snapshot),
        shell: { openExternal: url => opened.push(url) }
    } });
    await selectTab('orders');
    assert.equal(await page.$('[data-tab="links"]'), null);
    await wait('[data-status="failed"]');
    await wait('[data-status="expired"]');
    await action('checkout');
    assert.match(await text('.confirmation'), /本机测试收银台/);
    await confirm();
    await wait('[data-status="pending_payment"]');
    assert.deepEqual(opened, [pending.payUrl]);
    assert.equal((await text('#proxyShopModal')).includes(origin), false);
    pending.status = 'paid_pending_fulfillment';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await wait('[data-status="paid_pending_fulfillment"]');
    pending.status = 'fulfilled';
    await action('refresh');
    await wait('[data-status="fulfilled"]');
    await selectTab('assets');
    assert.equal(await value('[data-action="renew"]', 'disabled'), true);
    await assert.rejects(page.evaluate(() => window.electronAPI.invoke('proxy-shop-arbitrary')), /Unsupported IPC channel/);
});
