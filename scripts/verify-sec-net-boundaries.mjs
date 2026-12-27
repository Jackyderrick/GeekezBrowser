import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { generateXrayConfig } from '../src/main/utils.js';

const require = createRequire(import.meta.url);
const { createCloudAuth, isValidApiBaseUrl } = require('../src/main/cloud-auth.js');
const { refreshProxyIp, createPinnedLookup } = require('../src/main/proxy-ip-refresh.js');
const { PlatformR2Store, ByocR2Store } = require('../src/main/r2-store.js');

let checks = 0;
const check = (label, condition) => {
    assert.ok(condition, label);
    checks += 1;
};

const files = [
    'src/main/proxy-ip-refresh.js',
    'src/main/r2-store.js',
    'src/main/cloud-auth.js',
    'src/main/utils.js',
    'scripts/verify-sec-net-boundaries.mjs'
];
const htmlCommentOpen = '<!' + '--';
for (const file of files) {
    const data = fs.readFileSync(file);
    check(`UTF-8 without BOM: ${file}`, !data.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])));
    const source = data.toString('utf8');
    const hasComment = source.split(/\r?\n/).some((line) => /^\s*(?:\/\/|\/\*|\*\/)/.test(line)) || source.includes(htmlCommentOpen);
    if (file !== 'src/main/utils.js') {
        check(`zero comments: ${file}`, !hasComment);
    }
}

const validApiUrls = [
    'https://api.linqiuscience.com',
    'https://api.example.com:8443',
    'http://localhost:8787',
    'http://127.0.0.1:8787',
    'http://[::1]:8787',
    'https://[::1]:8443'
];
for (const url of validApiUrls) {
    check(`cloud-auth accepts valid API URL: ${url}`, isValidApiBaseUrl(url) === true);
}

const invalidApiUrls = [
    'http://api.example.com',
    'https://10.0.0.1',
    'https://169.254.169.254',
    'https://172.16.0.1',
    'https://192.168.1.1',
    'https://100.64.0.1',
    'https://[fc00::1]',
    'https://[fd12::1]',
    'https://[fe80::1]',
    'https://[::ffff:127.0.0.1]',
    'https://[::ffff:169.254.169.254]',
    'https://user:pass@api.example.com',
    'https://api.linqiuscience.com?foo=1',
    'https://api.linqiuscience.com#section',
    'https://api.linqiuscience.com?',
    'https://api.linqiuscience.com#',
    'http://localhost:8787?debug=1',
    'http://127.0.0.1:8787#frag',
    'https://intranet',
    'https://printer.local',
    'file:///etc/passwd',
    'javascript:alert(1)'
];
for (const url of invalidApiUrls) {
    check(`cloud-auth blocks unsafe API URL: ${url}`, isValidApiBaseUrl(url) === false);
}

const authTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-cloud-auth-'));
try {
    const handlers = new Map();
    const auth = createCloudAuth({
        app: { getPath: () => authTempDir },
        safeStorage: { isEncryptionAvailable: () => false },
        ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
        shell: { openExternal: async () => {} },
        broadcast: () => {},
        fetchImpl: async () => new Response(JSON.stringify({ ok: true, data: { status: 'healthy', plansCount: 1 } }), { status: 200 })
    });
    await auth.init();
    const setUrl = handlers.get('cloud-auth-set-api-url');
    const rejectHttp = await setUrl({}, 'http://api.example.com');
    check('cloud-auth IPC rejects plaintext public HTTP', rejectHttp.ok === false && rejectHttp.error.code === 'INVALID_INPUT');
    const rejectImds = await setUrl({}, 'https://169.254.169.254');
    check('cloud-auth IPC rejects IMDS IP', rejectImds.ok === false && rejectImds.error.code === 'INVALID_INPUT');
    const acceptIpv6Loopback = await setUrl({}, 'http://[::1]:8787');
    check('cloud-auth IPC accepts IPv6 loopback', acceptIpv6Loopback.ok === true && acceptIpv6Loopback.data.apiBaseUrl === 'http://[::1]:8787');
    const rejectQuery = await setUrl({}, 'https://api.linqiuscience.com?foo=1');
    check('cloud-auth IPC rejects URL with query string', rejectQuery.ok === false && rejectQuery.error.code === 'INVALID_INPUT');
    const rejectHash = await setUrl({}, 'https://api.linqiuscience.com#frag');
    check('cloud-auth IPC rejects URL with hash fragment', rejectHash.ok === false && rejectHash.error.code === 'INVALID_INPUT');
    const acceptHttps = await setUrl({}, 'https://api.linqiuscience.com');
    check('cloud-auth IPC accepts HTTPS API domain', acceptHttps.ok === true && acceptHttps.data.apiBaseUrl === 'https://api.linqiuscience.com');
} finally {
    fs.rmSync(authTempDir, { recursive: true, force: true });
}

const seenRedirects = [];
const byocRedirectStore = new ByocR2Store(
    {
        r2AccountId: 'acct1234',
        r2BucketName: 'bucket-test',
        r2AccessKeyId: 'TESTKEY1234567890ABCD',
        r2SecretAccessKey: 'testsecret0123456789testsecret01'
    },
    async (_url, init) => {
        seenRedirects.push(init.redirect);
        return new Response('', { status: 302, headers: { location: 'https://evil.example/' } });
    }
);
await assert.rejects(
    () => byocRedirectStore.get('state.bin'),
    (error) => error && error.code === 'syncHttpError' && error.detail === 'redirect blocked'
);
checks += 1;
check('ByocR2Store sets redirect manual', seenRedirects[0] === 'manual');

const fakeCloudAuth = {
    getState: () => ({ apiBaseUrl: 'https://api.linqiuscience.com' }),
    getValidAccessToken: async () => 'token-placeholder'
};
const platformApiRedirectStore = new PlatformR2Store({ cloudAuth: fakeCloudAuth }, async (_url, init) => {
    seenRedirects.push(init.redirect);
    return new Response('', { status: 307, headers: { location: 'https://evil.example/' } });
});
await assert.rejects(
    () => platformApiRedirectStore.list(),
    (error) => error && error.code === 'syncHttpError' && error.detail === 'redirect blocked'
);
checks += 1;

const platformObjectRedirectStore = new PlatformR2Store({ cloudAuth: fakeCloudAuth }, async (url, init) => {
    seenRedirects.push(init.redirect);
    if (String(url).includes('/api/sync/presign')) {
        return new Response(JSON.stringify({ ok: true, data: { url: 'https://r2.example.com/signed-object' } }), { status: 200 });
    }
    return new Response('', { status: 302, headers: { location: 'https://evil.example/' } });
});
await assert.rejects(
    () => platformObjectRedirectStore.get('state.bin'),
    (error) => error && error.code === 'syncHttpError' && error.detail === 'redirect blocked'
);
checks += 1;

const platformObjectOkStore = new PlatformR2Store({ cloudAuth: fakeCloudAuth }, async (url) => {
    if (String(url).includes('/api/sync/presign')) {
        return new Response(JSON.stringify({ ok: true, data: { url: 'https://r2.example.com/signed-object' } }), { status: 200 });
    }
    return new Response('payload-ok', { status: 200 });
});
const okObject = await platformObjectOkStore.get('state.bin');
check('PlatformR2Store allows legitimate 200 object fetch', okObject && okObject.data.toString('utf8') === 'payload-ok');
check('R2 stores always use redirect manual', seenRedirects.every((mode) => mode === 'manual'));

const pinnedLookup = createPinnedLookup(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']);
const allResults = await new Promise((resolve, reject) => pinnedLookup('example.com', { all: true }, (err, list) => (err ? reject(err) : resolve(list))));
check('createPinnedLookup returns array when options.all is true', Array.isArray(allResults) && allResults.length === 2 && allResults[0].address === '93.184.216.34');
const ipv6Only = await new Promise((resolve, reject) => pinnedLookup('example.com', { family: 6 }, (err, addr, fam) => (err ? reject(err) : resolve({ addr, fam }))));
check('createPinnedLookup filters requested address family', ipv6Only.fam === 6 && ipv6Only.addr === '2606:2800:220:1:248:1893:25c8:1946');

const proxyRefreshSource = fs.readFileSync('src/main/proxy-ip-refresh.js', 'utf8');
check('performPinnedHttpRequest disables globalAgent pooling with agent false', /function performPinnedHttpRequest[\s\S]*?\bagent:\s*false\b/.test(proxyRefreshSource));

let observedHostHeader = '';
const observedClientPorts = [];
const pinnedServer = http.createServer((request, response) => {
    observedHostHeader = String(request.headers.host || '');
    observedClientPorts.push(request.socket.remotePort);
    if (request.url.startsWith('/redirect')) {
        response.writeHead(302, { Location: 'http://127.0.0.1:1/' });
        response.end('');
        return;
    }
    response.writeHead(200, { 'Content-Type': 'text/plain', Connection: 'keep-alive' });
    response.end('ok');
});
await new Promise((resolve) => pinnedServer.listen(0, '127.0.0.1', resolve));
const pinnedPort = pinnedServer.address().port;
try {
    let lookupCalls = 0;
    const pinnedOk = await refreshProxyIp(`http://rebind-pinned.invalid:${pinnedPort}/ok`, {
        allowPrivateNetwork: true,
        timeoutMs: 2000,
        lookupImpl: async () => {
            lookupCalls += 1;
            return [{ address: '127.0.0.1', family: 4 }];
        }
    });
    const pinnedSecond = await refreshProxyIp(`http://rebind-pinned.invalid:${pinnedPort}/ok`, {
        allowPrivateNetwork: true,
        timeoutMs: 2000,
        lookupImpl: async () => {
            lookupCalls += 1;
            return [{ address: '127.0.0.1', family: 4 }];
        }
    });
    check('default transport connects via pinned lookup without OS DNS', pinnedOk.ok === true && pinnedOk.status === 200 && pinnedSecond.ok === true);
    check('lookupImpl called on every request without keep-alive bypass', lookupCalls === 2);
    check('agent false opens fresh socket per request', observedClientPorts.length >= 2 && observedClientPorts[0] !== observedClientPorts[1]);
    check('pinned request preserves Host header', observedHostHeader === `rebind-pinned.invalid:${pinnedPort}`);

    const pinnedRedirect = await refreshProxyIp(`http://rebind-pinned.invalid:${pinnedPort}/redirect`, {
        allowPrivateNetwork: true,
        timeoutMs: 2000,
        lookupImpl: async () => [{ address: '127.0.0.1', family: 4 }]
    });
    check('default transport blocks 3xx redirect', pinnedRedirect.ok === false && pinnedRedirect.reasonCode === 'redirect_blocked' && pinnedRedirect.status === 302);

    const blockedPrivate = await refreshProxyIp(`http://rebind-pinned.invalid:${pinnedPort}/ok`, {
        allowPrivateNetwork: false,
        timeoutMs: 2000,
        lookupImpl: async () => [{ address: '127.0.0.1', family: 4 }]
    });
    check('default transport blocks private DNS resolution', blockedPrivate.ok === false && blockedPrivate.reasonCode === 'blocked_address');
} finally {
    if (typeof pinnedServer.closeAllConnections === 'function') pinnedServer.closeAllConnections();
    await new Promise((resolve) => pinnedServer.close(resolve));
}

const xrayConfig = generateXrayConfig('socks5://1.2.3.4:1080', 20000);
const ipRule = xrayConfig.routing.rules.find((rule) => rule.outboundTag === 'block_local_loopback' && Array.isArray(rule.ip));
for (const range of ['127.0.0.0/8', '0.0.0.0/8', '169.254.0.0/16', '::1/128', 'fe80::/10', 'fc00::/7']) {
    check(`Xray blackhole includes ${range}`, Boolean(ipRule && ipRule.ip.includes(range)));
}

console.log(`PASS | verify-sec-net-boundaries | checks=${checks}`);
