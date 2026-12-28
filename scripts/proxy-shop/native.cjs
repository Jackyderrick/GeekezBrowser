const { app, BrowserWindow, ipcMain, session } = require('electron');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { mkdtempSync } = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const { registerProxyShop } = require('../../out/main/proxy-shop');
const { DEFAULT_API_BASE_URL } = require('../../out/main/cloud-auth');

const directory = mkdtempSync(join(tmpdir(), 'native-shop-'));
app.setPath('userData', directory);
app.setPath('sessionData', directory);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');

async function verify() {
    await app.whenReady();
    session.defaultSession.webRequest.onBeforeRequest((request, done) => done({ cancel: !request.url.startsWith('file:') }));
    const window = new BrowserWindow({
        show: false, width: 1280, height: 800,
        webPreferences: { preload: join(__dirname, '../../out/preload/index.js'), backgroundThrottling: false }
    });
    const auth = { authenticated: true, apiBaseUrl: DEFAULT_API_BASE_URL, user: { id: 'test', status: 'active' }, offlineGraceValid: true };
    const empty = { success: true, data: [] };
    const answers = {
        'get-settings': { lang: 'cn' }, 'get-app-info': { version: 'test', platform: process.platform },
        'get-profiles': [], 'get-running-ids': [], 'get-profile-runtime-state': { runningIds: [], windowSlots: {} },
        'get-user-extensions': [], 'account-vault-list-summaries': empty, 'list-recycle-bin': empty,
        'cloud-auth-get-state': { ok: true, data: auth },
        'set-title-bar-color': true, 'save-settings': true, 'get-kernel-status': {}, 'get-data-path-info': {},
        'config-sync-status': {}, 'get-fingerprint-baselines': [], 'get-api-status': {}
    };
    for (const [key, value] of Object.entries(answers)) ipcMain.handle(key, () => value);
    let reads = 0;
    let saves = 0;
    const sku = 'us_res_static';
    const order = { id: 'PXlocal', status: 'paid_pending_fulfillment', amountCents: 6000, quantity: 1, days: 30, createdAt: new Date().toISOString() };
    const allocation = { id: 'first', sku, status: 'active', uses: 0, expiresAt: new Date(Date.now() + 3600000).toISOString() };
    registerProxyShop({
        ipcMain, origin: DEFAULT_API_BASE_URL, isPackaged: false, demoEnabled: false,
        cloudAuth: { getState: () => auth, getValidAccessToken: randomUUID },
        isTrustedSender: event => event.senderFrame === window.webContents.mainFrame,
        listEnvironments: async () => [{ id: 'target', name: 'Profile', revision: 'original' }],
        bindAllocation: async payload => {
            assert.equal(payload.confirmed, true);
            assert.equal(payload.profileId, 'target');
            saves++;
            return { id: 'target' };
        },
        fetchImpl: async url => {
            if (url.endsWith('/items/first')) return Response.json({ id: 'first', proxyUrl: 'http://example.invalid', expiresAt: Date.parse(allocation.expiresAt) });
            assert.equal(url, DEFAULT_API_BASE_URL + '/api/proxy-shop/state');
            reads++;
            return Response.json({ catalog: [{ sku, days: 30, priceCents: 6000 }], orders: [order], available: 0, allocations: order.status === 'fulfilled' ? [allocation] : [] });
        }
    });
    await window.loadFile(join(__dirname, '../../out/renderer/index.html'));
    const run = script => window.webContents.executeJavaScript(script);
    const wait = async condition => {
        for (let count = 0; count < 100; count++) {
            if (await run('Boolean(' + condition + ')')) return;
            await delay(50);
        }
        throw new Error('Missing expected native state ' + condition);
    };
    const element = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
    const click = async selector => {
        await wait(element(selector));
        await run(element(selector) + '.click()');
    };
    const focus = () => run("window.dispatchEvent(new Event('focus'))");
    const open = () => click('[data-nav="proxy-shop"]');
    const close = () => click('#proxyShopModal .ui-modal-close');
    const assets = () => click('[data-tab="assets"]');
    await open();
    await click('[data-tab="orders"]');
    await wait(element('[data-status="paid_pending_fulfillment"]'));
    const initialReads = reads;
    await run('window.testNow = Date.now; Date.now = () => window.testNow() + 5000; void 0');
    for (let attempt = 0; attempt < 60 && reads === initialReads; attempt++) await delay(50);
    assert.equal(reads, initialReads + 1);
    await run('Date.now = () => window.testNow() + 121000; void 0');
    await wait(element('#proxyShopModal') + '.innerText.includes("自动刷新已暂停")');
    await run('Date.now = window.testNow; void 0');
    order.status = 'fulfilled';
    await focus();
    await wait(element('[data-status="fulfilled"]'));
    await assets();
    await wait(element('[data-asset]') + '?.innerText.includes("即将到期")');
    await run("const choice = document.querySelector('[data-asset] select'); choice.value='target'; choice.dispatchEvent(new Event('change'))");
    await click('[data-action="bind"]:enabled');
    await click('.confirmation[open] button[autofocus]');
    assert.equal(saves, 0);
    await click('[data-action="bind"]:enabled');
    await click('.confirmation[open] [data-action="confirm"]');
    await wait(element('#proxyShopModal') + '.innerText.includes("已保存绑定")');
    assert.equal(saves, 1);
    await close();
    const closedReads = reads;
    await focus();
    await delay(150);
    assert.equal(reads, closedReads);
    allocation.expiresAt = new Date(Date.now() - 1).toISOString();
    await open();
    await assets();
    await wait(element('[data-asset]') + '?.innerText.includes("已到期可续费")');
    assert.ok(reads > closedReads);
    assert.equal(await run(element('[data-action="bind"]') + '.disabled'), true);
    assert.equal(await run(element('[data-action="renew"]') + '.disabled'), false);
    allocation.expiresAt = new Date(Date.now() - 72 * 3600000).toISOString();
    await focus();
    await wait(element('[data-action="renew"]') + '.disabled');
    allocation.expiresAt = new Date(Date.now() + 10 * 86400000).toISOString();
    await focus();
    await wait('!' + element('[data-action="bind"]') + '.disabled');
    assert.equal(saves, 1);
    console.log('PASS Electron window, preload, timeout, focus, delivery, cancellation, confirmation, reopen, grace and renewal');
}

verify().then(() => app.exit(0), error => { console.error(error.message); app.exit(1); });
