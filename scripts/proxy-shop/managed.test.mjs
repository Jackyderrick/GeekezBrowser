import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import fs from 'fs-extra';
import { DEFAULT_API_BASE_URL } from '../../src/main/cloud-auth.js';
import { registerProxyShop, monitorAllocation } from '../../src/main/proxy-shop.js';

const source = readFileSync(new URL('../../src/main/index.js', import.meta.url), 'utf8');
const bindingSource = source.slice(source.indexOf('const shopRevisionKey'), source.indexOf("ipcMain.handle('update-profile'"));
const link = 'http://example.invalid';
const item = { id: 'allocation', proxyUrl: link, expiresAt: Date.now() + 86400000 };

async function setup(t) {
    const directory = await fs.mkdtemp(join(tmpdir(), 'shop-bind-'));
    t.after(() => fs.remove(directory));
    const file = join(directory, 'profiles.json');
    const original = [{ id: 'target', name: 'First', proxyStr: 'direct', changeIpUrl: 'local', autoRefreshIpOnLaunch: true },
        { id: 'other', name: 'Second', proxyStr: 'direct' }];
    await fs.writeJson(file, original);
    const context = {
        fs: { ...fs }, crypto: await import('node:crypto'), uuidv4: randomUUID, PROFILES_FILE: file,
        runProfileApiTask: action => action(), profileResourceWrites: new Set(), activeProcesses: {}, launchingProfiles: new Set(),
        allocateLocalProxyPort: () => 1, generateXrayConfig: () => ({}),
        spawnXrayProcess: () => ({ exitCode: null, kill() {} }), waitForLocalPortReady: () => true,
        fetchExitIpSnapshot: () => ({ country: 'US', timezone: 'America/New_York' }),
        isValidTimezoneId: Boolean, DEFAULT_API_BASE_URL, createSocksProxyAgent: null,
        resolveIpLanguage: null, normalizeLanguageList: null,
        clearAutoIpBaseCache() {}, notifyUIRefresh() {}, cloudAuth: { assertCanCreateProfile: () => ({ allowed: true }) },
        buildProfileFromInput: data => ({ ...data, id: 'created' }), readSettingsSync: () => ({})
    };
    const session = { authenticated: true, user: { id: 'buyer', status: 'active' }, offlineGraceValid: true, apiBaseUrl: DEFAULT_API_BASE_URL };
    let current = item;
    const restart = () => {
        const handlers = new Map();
        const main = runInNewContext('(() => {' + bindingSource + '\nreturn {bindAllocation, listEnvironments}; })()', context);
        const shop = registerProxyShop({
            ...main, isPackaged: false, origin: DEFAULT_API_BASE_URL, isTrustedSender: event => event === 'main',
            ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
            cloudAuth: { getState: () => session, getValidAccessToken: () => randomUUID() },
            fetchImpl: async url => {
                assert.equal(url, DEFAULT_API_BASE_URL + '/api/proxy-shop/items/allocation');
                return Response.json(current);
            }
        });
        return { ...shop, ...main, bind: (payload, event = 'main') => handlers.get('proxy-shop-bind')(event, payload) };
    };
    const runtime = restart();
    const payload = { id: item.id, profileId: 'target', revision: (await runtime.listEnvironments())[0].revision, confirmed: true };
    return { ...runtime, context, session, payload, file, original, restart, replace: value => { current = value; } };
}

test('cancellation, stale confirmation, running, denied, expired, probe and save failures preserve every profile', async t => {
    const { bind, payload, context, file, original, replace } = await setup(t);
    const unchanged = async result => {
        assert.equal((await result).ok, false);
        assert.deepEqual(await fs.readJson(file), original);
        assert.deepEqual(await fs.readdir(join(file, '..')), ['profiles.json']);
    };
    await unchanged(bind({ ...payload, confirmed: false }));
    await unchanged(bind({ ...payload, revision: 'old' }));
    await unchanged(bind(payload, 'untrusted'));
    context.activeProcesses.target = {};
    await unchanged(bind(payload));
    delete context.activeProcesses.target;
    context.launchingProfiles.add('target');
    await unchanged(bind(payload));
    context.launchingProfiles.clear();
    replace({ ...item, id: 'other' });
    await unchanged(bind(payload));
    replace({ ...item, expiresAt: Date.now() });
    await unchanged(bind(payload));
    replace(item);
    const geo = context.fetchExitIpSnapshot;
    context.fetchExitIpSnapshot = () => ({ country: 'CA' });
    await unchanged(bind(payload));
    context.fetchExitIpSnapshot = geo;
    context.fs.rename = async () => { throw new Error('write failed'); };
    await unchanged(bind(payload));
    assert.equal(context.profileResourceWrites.size, 0);
});

test('account changes during a pending save and blocked profile creation leave the original file intact', async t => {
    const { bind, payload, context, session, file, original } = await setup(t);
    context.cloudAuth.assertCanCreateProfile = () => ({ allowed: false });
    context.cloudGuardError = () => new Error('quota');
    assert.equal((await bind({ id: item.id, confirmed: true })).ok, false);
    context.fs.writeJson = async (...args) => {
        await fs.writeJson(...args);
        session.user.id = 'changed';
    };
    assert.equal((await bind(payload)).error.code, 'AUTH_REQUIRED');
    assert.deepEqual(await fs.readJson(file), original);
    assert.deepEqual(await fs.readdir(join(file, '..')), ['profiles.json']);
});

test('confirmed binding persists only an ID, reloads on restart and rejects expiry before launch', async t => {
    const { bind, payload, file, original, replace, restart } = await setup(t);
    assert.equal((await bind(payload)).data.id, 'target');
    const stored = await fs.readJson(file);
    assert.equal(stored[0].proxyStr, 'managed://allocation');
    assert.equal(stored[0].changeIpUrl, '');
    assert.equal(stored[0].autoRefreshIpOnLaunch, false);
    assert.deepEqual(stored[1], original[1]);
    assert.ok(!JSON.stringify(stored).includes(link));
    const runtime = restart();
    const managedId = (await runtime.listEnvironments())[0].allocationId;
    assert.equal((await runtime.resolveAllocation(managedId)).proxyUrl, link);
    replace({ ...item, expiresAt: Date.now() });
    await assert.rejects(runtime.resolveAllocation(managedId), /ASSET_UNAVAILABLE/);
    replace(item);
    assert.equal((await runtime.bind({ id: item.id, confirmed: true })).data.id, 'created');
    assert.equal((await fs.readJson(file))[2].proxyStr, 'managed://allocation');
});

for (const reason of ['expiry', 'digest', 'timeout', 'renewal', 'closed']) {
    test('running profile monitor handles ' + reason, async t => {
        t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
        let stopped = 0;
        let reads = 0;
        const cancel = monitorAllocation({ ...item, expiresAt: reason === 'expiry' ? 2000 : 81000 }, async () => {
            reads++;
            if (reason === 'timeout') return new Promise(() => {});
            return { ...item, expiresAt: 101000, proxyUrl: reason === 'digest' ? link + '/changed' : link };
        }, () => { stopped++; });
        if (reason === 'closed') cancel();
        t.mock.timers.tick(59999);
        assert.equal(reads, 0);
        t.mock.timers.tick(1);
        await Promise.resolve();
        assert.equal(reads, ['closed', 'expiry'].includes(reason) ? 0 : 1);
        if (reason === 'timeout') t.mock.timers.tick(15000);
        if (reason === 'renewal') {
            t.mock.timers.tick(20000);
            assert.equal(stopped, 0);
            t.mock.timers.tick(20000);
        }
        assert.equal(stopped, reason === 'closed' ? 0 : 1);
        cancel();
    });
}
