import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createFixture } from '../../cloud/test/proxy-shop-fixture.mjs'
import { verifyEpaySignature } from '../../cloud/src/epay-crypto.js'
import { createCloudAuth } from '../../src/main/cloud-auth.js'
import { launchPreview } from './preview.mjs'

test('local desktop, authenticated Worker, signed offline cashier, persistent inventory and hosted admin', async t => {
    const fixture = await createFixture(t, 0);
    const origin = await fixture.startLocalCloud();
    const localFetch = (url, options) => {
        assert.equal(new URL(url).origin, origin);
        return fetch(url, { ...options, redirect: 'error' });
    };
    const channels = new Map();
    const cloudAuth = createCloudAuth({
        app: { getPath: () => fixture.temporary },
        ipcMain: { handle: (channel, handler) => channels.set(channel, handler) },
        fetchImpl: localFetch
    });
    await cloudAuth.init();
    assert.equal((await channels.get('cloud-auth-set-api-url')({}, origin)).ok, true);
    const registration = await channels.get('cloud-auth-register')({}, {
        email: `${randomUUID()}@example.test`, password: randomUUID()
    });
    assert.equal(registration.ok, true);
    const opened = [];
    const { browser, page, errors, blockedRequests } = await launchPreview({
        options: {
            origin, cloudAuth, demoEnabled: false, fetchImpl: localFetch,
            shell: { openExternal: url => opened.push(url) }
        }
    });
    t.after(() => browser.close());
    page.setDefaultTimeout(8000);
    const admin = await browser.newPage();
    admin.setDefaultTimeout(8000);
    await admin.setRequestInterception(true);
    admin.on('request', request => {
        if (request.url().startsWith(fixture.inventoryOrigin + '/admin/') || request.url().startsWith('data:')) {
            return request.continue();
        }
        blockedRequests.push(request.resourceType());
        return request.abort();
    });
    admin.on('pageerror', error => errors.push(error.message));
    await admin.goto(fixture.inventoryOrigin + '/admin/');
    await admin.waitForSelector('#add:enabled');
    await admin.click('#add');
    await admin.click('#increase');
    await admin.click('#submit');
    await admin.waitForSelector('#confirmation:not([hidden])');
    await admin.click('#submit');
    const waitCount = (id, value) => admin.waitForFunction(
        (id, value) => document.getElementById(id)?.textContent === String(value), {}, id, value
    );
    await waitCount('count-available', 2);
    await page.bringToFront();
    const click = async selector => {
        await page.waitForSelector(selector, { visible: true });
        await page.click(selector);
    };
    const action = name => click(`[data-action="${name}"]:enabled`);
    const confirm = async () => {
        await action('confirm');
        await page.waitForSelector('.confirmation[open]', { hidden: true });
    };
    const placeOrder = async () => {
        await action('review');
        await confirm();
        await page.waitForSelector('[data-status="pending_payment"]');
        await action('checkout');
        await confirm();
        assert.equal(opened.length, 1);
        const destination = opened.shift();
        assert.equal(new URL(destination).origin, origin);
        assert.match(new URL(destination).pathname, /^\/pay\/proxy\/PX[A-Z0-9]+$/);
        return destination;
    };
    const simulateSignedPayment = async (destination, amountCents, completed) => {
        const cashier = await browser.newPage();
        await cashier.setRequestInterception(true);
        const gateway = fixture.env.PAYMENT_API_BASE + '/submit.php';
        cashier.on('request', request => {
            if (request.url() === destination) return request.continue();
            if (request.url() === gateway && request.method() === 'POST') {
                return request.respond({ contentType: 'text/plain', body: 'Offline test' });
            }
            if (!request.url().endsWith('/favicon.ico')) blockedRequests.push(request.resourceType());
            return request.abort();
        });
        const submission = cashier.waitForRequest(request => request.url() === gateway, { timeout: 6000 });
        await cashier.goto(destination, { waitUntil: 'domcontentloaded' });
        const fields = Object.fromEntries(new URLSearchParams((await submission).postData()));
        assert.ok(verifyEpaySignature(fields, fixture.env.PAYMENT_KEY));
        assert.equal(fields.money, (amountCents / 100).toFixed(2));
        assert.equal(fields.notify_url, origin + '/api/payment/notify');
        assert.equal(destination, origin + '/pay/proxy/' + fields.out_trade_no);
        const callback = fixture.signedPayment({ id: fields.out_trade_no, amountCents });
        for (let index = 0; index < 2; index++) {
            const result = await localFetch(fields.notify_url, { method: 'POST', body: new URLSearchParams(callback) });
            assert.equal(await result.text(), 'success');
        }
        await cashier.close();
        await page.bringToFront();
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(count => document.querySelectorAll('[data-status="fulfilled"]').length === count, {}, completed);
        await click('[data-tab="assets"]');
        await page.waitForSelector('[data-asset]');
        assert.equal(await page.$$eval('[data-asset]', items => items.length), 2);
    };

    await action('refresh');
    await click('.stepper button:last-child:enabled');
    await click('[data-days="90"]');
    const purchase = await placeOrder();
    await admin.bringToFront();
    await admin.reload();
    await waitCount('count-reserved', 2);
    await simulateSignedPayment(purchase, 30000, 1);
    await action('renew');
    await click('[data-days="30"]');
    const renewal = await placeOrder();
    await simulateSignedPayment(renewal, 6000, 2);
    await admin.bringToFront();
    await admin.reload();
    await waitCount('count-active', 2);
    await waitCount('count-available', 0);
    const allocations = fixture.sqlite.prepare('SELECT uses FROM proxy_allocations ORDER BY uses').all();
    assert.deepEqual(allocations.map(row => row.uses), [0, 1]);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM proxy_orders WHERE status = 'fulfilled'").get().n, 2);
    assert.deepEqual(errors, []);
    assert.deepEqual(blockedRequests, []);
});
