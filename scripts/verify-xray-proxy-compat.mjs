import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
    generateXrayConfig,
    parseProxyLink,
    sanitizeXrayDiagnosticText,
    extractXrayStartupFailureSummary,
    buildProxyStartupErrorDetail
} from '../src/main/utils.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MAIN_INDEX_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');

const XRAY_BINARIES = [
    {
        label: 'installed',
        expectedVersion: '26.12.22',
        binPath: process.env.XRAY_BIN_OLD || 'E:\\Users\\Administrator\\AppData\\Local\\Programs\\外贸指纹浏览器\\resources\\bin\\win32-x64\\xray.exe'
    },
    {
        label: 'packaged',
        expectedVersion: '26.12.22',
        binPath: process.env.XRAY_BIN_NEW || path.join(REPO_ROOT, 'dist', 'win-unpacked', 'resources', 'bin', 'win32-x64', 'xray.exe')
    }
];

function encodeBase64(value) {
    return Buffer.from(value, 'utf8').toString('base64');
}

function buildVmessLink(payload) {
    return `vmess://${encodeBase64(JSON.stringify(payload))}`;
}

function assertFlatOutbound(outbound, caseName) {
    assert.ok(outbound && typeof outbound === 'object', `${caseName}: missing outbound`);
    assert.ok(outbound.settings && typeof outbound.settings === 'object', `${caseName}: missing settings`);
    assert.equal('vnext' in outbound.settings, false, `${caseName}: forbidden settings.vnext`);
    assert.equal('servers' in outbound.settings, false, `${caseName}: forbidden settings.servers`);
}

function extractFunctionSource(fileContent, signature) {
    const startIndex = fileContent.indexOf(signature);
    assert.notEqual(startIndex, -1, `Function signature not found: ${signature}`);
    const openBraceIndex = fileContent.indexOf('{', startIndex);
    assert.notEqual(openBraceIndex, -1, `Opening brace not found for: ${signature}`);
    let depth = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inTemplate = false;
    let escaped = false;
    for (let i = openBraceIndex; i < fileContent.length; i++) {
        const ch = fileContent[i];
        if (escaped) {
            escaped = false;
            continue;
        }
        if (ch === '\\' && (inSingleQuote || inDoubleQuote || inTemplate)) {
            escaped = true;
            continue;
        }
        if (!inDoubleQuote && !inTemplate && ch === '\'') {
            inSingleQuote = !inSingleQuote;
            continue;
        }
        if (!inSingleQuote && !inTemplate && ch === '"') {
            inDoubleQuote = !inDoubleQuote;
            continue;
        }
        if (!inSingleQuote && !inDoubleQuote && ch === '`') {
            inTemplate = !inTemplate;
            continue;
        }
        if (inSingleQuote || inDoubleQuote || inTemplate) continue;
        if (ch === '{') depth += 1;
        if (ch === '}') {
            depth -= 1;
            if (depth === 0) {
                return fileContent.slice(startIndex, i + 1);
            }
        }
    }
    throw new Error(`Closing brace not found for: ${signature}`);
}

const VALID_CONFIG_CASES = [
    {
        name: 'vless-tls-vision',
        main: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?security=tls&flow=xtls-rprx-vision&sni=example.com&fp=chrome#vless-tls'
    },
    {
        name: 'vless-reality',
        main: 'vless://11111111-1111-1111-1111-111111111111@1.2.3.4:443?security=reality&flow=xtls-rprx-vision&sni=www.microsoft.com&pbk=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&sid=1234abcd&spx=%2F&fp=chrome#vless-reality'
    },
    {
        name: 'vless-ws-tls',
        main: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=ws&security=tls&path=%2Fws&host=cdn.example.com&sni=example.com'
    },
    {
        name: 'vless-grpc-tls',
        main: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=grpc&security=tls&serviceName=grpcSvc&sni=example.com'
    },
    {
        name: 'vless-xhttp-tls',
        main: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=xhttp&security=tls&path=%2Fxhttp&host=example.com&mode=stream-up&sni=example.com'
    },
    {
        name: 'vless-splithttp-tls',
        main: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=splithttp&security=tls&path=%2Fsplit&host=example.com&sni=example.com'
    },
    {
        name: 'vless-private-ip-notls',
        main: 'vless://11111111-1111-1111-1111-111111111111@192.168.1.10:80?security=none&type=tcp'
    },
    {
        name: 'vmess-ws-tls',
        main: buildVmessLink({
            v: '2',
            ps: 'vmess-ws',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            aid: '0',
            scy: 'auto',
            net: 'ws',
            host: 'cdn.example.com',
            path: '/vmess',
            tls: 'tls',
            sni: 'example.com'
        })
    },
    {
        name: 'vmess-grpc-tls',
        main: buildVmessLink({
            v: '2',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            scy: 'none',
            net: 'grpc',
            path: 'vmessGrpc',
            tls: 'tls',
            sni: 'example.com'
        })
    },
    {
        name: 'vmess-xhttp-tls',
        main: buildVmessLink({
            v: '2',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            scy: 'auto',
            net: 'xhttp',
            host: 'example.com',
            path: '/vx',
            tls: 'tls',
            sni: 'example.com'
        })
    },
    {
        name: 'vmess-kcp',
        main: buildVmessLink({
            v: '2',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            scy: 'auto',
            net: 'kcp',
            type: 'srtp',
            path: 'kcp-seed',
            tls: ''
        })
    },
    {
        name: 'trojan-tcp-tls',
        main: 'trojan://testpass@example.com:443?sni=example.com#trojan-tcp'
    },
    {
        name: 'trojan-ws-tls',
        main: 'trojan://testpass@example.com:443?type=ws&path=%2Ftr&host=cdn.example.com&sni=example.com'
    },
    {
        name: 'trojan-grpc-tls',
        main: 'trojan://testpass@example.com:443?type=grpc&serviceName=trgrpc&sni=example.com'
    },
    {
        name: 'trojan-xhttp-tls',
        main: 'trojan://testpass@example.com:443?type=xhttp&path=%2Ftrx&host=example.com&sni=example.com'
    },
    {
        name: 'trojan-reality',
        main: 'trojan://testpass@1.2.3.4:443?security=reality&sni=www.microsoft.com&pbk=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&sid=1234abcd'
    },
    {
        name: 'shadowsocks-sip002',
        main: `ss://${encodeBase64('aes-256-gcm:testpass')}@example.com:8388#ss-sip002`
    },
    {
        name: 'shadowsocks-plain-uot',
        main: 'ss://aes-256-gcm:testpass@example.com:8388?uot=1#ss-uot'
    },
    {
        name: 'shadowsocks-2022',
        main: 'ss://2022-blake3-aes-128-gcm:AAAAAAAAAAAAAAAAAAAAAA==@example.com:8388#ss-2022'
    },
    {
        name: 'shadowsocks-legacy-b64',
        main: `ss://${encodeBase64('aes-256-gcm:testpass@example.com:8388')}`
    },
    {
        name: 'shadowsocks-obfs-http',
        main: 'ss://aes-256-gcm:testpass@example.com:8388?plugin=obfs-local%3Bobfs%3Dhttp%3Bobfs-host%3Dexample.com'
    },
    {
        name: 'shadowsocks-obfs-tls',
        main: 'ss://aes-256-gcm:testpass@example.com:8388?plugin=obfs-local%3Bobfs%3Dtls%3Bobfs-host%3Dexample.com'
    },
    {
        name: 'socks-auth',
        main: 'socks5://testuser:testpass@1.2.3.4:1080#socks-auth',
        verify(outbound) {
            assert.equal(outbound.settings.user, 'testuser');
            assert.equal(outbound.settings.pass, 'testpass');
        }
    },
    {
        name: 'socks-noauth',
        main: 'socks5://1.2.3.4:1080#socks-noauth',
        verify(outbound) {
            assert.equal('user' in outbound.settings, false);
            assert.equal('pass' in outbound.settings, false);
        }
    },
    {
        name: 'socks-v2rayn-b64',
        main: `socks://${encodeBase64('testuser:testpass')}@1.2.3.4:1080#socks-b64`,
        verify(outbound) {
            assert.equal(outbound.settings.user, 'testuser');
            assert.equal(outbound.settings.pass, 'testpass');
        }
    },
    {
        name: 'socks-shorthand-auth',
        main: '1.2.3.4:1080:testuser:testpass',
        verify(outbound) {
            assert.equal(outbound.settings.user, 'testuser');
            assert.equal(outbound.settings.pass, 'testpass');
        }
    },
    {
        name: 'socks-shorthand-noauth',
        main: '1.2.3.4:1080',
        verify(outbound) {
            assert.equal('user' in outbound.settings, false);
            assert.equal('pass' in outbound.settings, false);
        }
    },
    {
        name: 'http-auth',
        main: 'http://testuser:testpass@1.2.3.4:8080',
        verify(outbound) {
            assert.equal(outbound.settings.user, 'testuser');
            assert.equal(outbound.settings.pass, 'testpass');
        }
    },
    {
        name: 'http-noauth',
        main: 'http://1.2.3.4:8080',
        verify(outbound) {
            assert.equal('user' in outbound.settings, false);
            assert.equal('pass' in outbound.settings, false);
        }
    },
    {
        name: 'https-proxy-tls',
        main: 'https://testuser:testpass@example.com',
        verify(outbound) {
            assert.equal(outbound.settings.port, 443);
            assert.equal(outbound.streamSettings?.security, 'tls');
        }
    },
    {
        name: 'hysteria-basic',
        main: 'hy2://testauth@example.com:443?sni=example.com#hy2-basic'
    },
    {
        name: 'hysteria-full',
        main: 'hysteria2://testauth@example.com:443?sni=example.com&alpn=h3&obfs=salamander&obfs-password=obfspass&congestion=brutal&up=50%20mbps&down=100%20mbps&mport=20000-30000&hopInterval=30&udpIdleTimeout=60&pinSHA256=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
    },
    {
        name: 'chain-vless-to-socks',
        main: 'socks5://testuser:testpass@5.6.7.8:1080',
        pre: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?security=tls&sni=example.com'
    },
    {
        name: 'chain-hysteria-to-http',
        main: 'http://5.6.7.8:8080',
        pre: 'hy2://testauth@example.com:443?sni=example.com'
    },
    {
        name: 'chain-trojan-to-vmess',
        main: buildVmessLink({
            v: '2',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            scy: 'auto',
            net: 'ws',
            host: 'example.com',
            path: '/vmess',
            tls: 'tls',
            sni: 'example.com'
        }),
        pre: 'trojan://testpass@example.com:443?sni=example.com'
    }
];

const REJECTED_CASES = [
    {
        name: 'vless-public-ip-notls',
        link: 'vless://11111111-1111-1111-1111-111111111111@1.2.3.4:80?security=none&type=tcp',
        pattern: /VLESS without TLS/i
    },
    {
        name: 'vless-public-domain-notls',
        link: 'vless://11111111-1111-1111-1111-111111111111@example.com:80?security=none&type=ws',
        pattern: /VLESS without TLS/i
    },
    {
        name: 'vless-removed-h2',
        link: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=h2&security=tls',
        pattern: /Unsupported Xray transport: h2/i
    },
    {
        name: 'vmess-removed-quic',
        link: buildVmessLink({
            v: '2',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            net: 'quic',
            tls: ''
        }),
        pattern: /Unsupported Xray transport: quic/i
    },
    {
        name: 'vmess-removed-h2',
        link: buildVmessLink({
            v: '2',
            add: 'example.com',
            port: '443',
            id: '11111111-1111-1111-1111-111111111111',
            net: 'h2',
            tls: 'tls'
        }),
        pattern: /Unsupported Xray transport: h2/i
    },
    {
        name: 'trojan-removed-h2',
        link: 'trojan://testpass@example.com:443?type=h2&sni=example.com',
        pattern: /Unsupported Xray transport: h2/i
    },
    {
        name: 'shadowsocks-none-cipher',
        link: 'ss://none:testpass@example.com:8388',
        pattern: /Unsupported Shadowsocks cipher/i
    },
    {
        name: 'hysteria-insecure-without-pin',
        link: 'hy2://testauth@example.com:443?insecure=1',
        pattern: /requires pinSHA256/i
    }
];

function verifyXrayBinariesAvailable() {
    for (const entry of XRAY_BINARIES) {
        assert.ok(fs.existsSync(entry.binPath), `Xray binary not found for ${entry.label}: ${entry.binPath}`);
        const verRes = spawnSync(entry.binPath, ['-version'], { encoding: 'utf8' });
        assert.equal(verRes.status, 0, `Xray -version failed for ${entry.label}`);
        assert.ok(verRes.stdout.includes(entry.expectedVersion), `Unexpected Xray version output for ${entry.label}: ${verRes.stdout}`);
    }
}

function runXrayConfigMatrixTests() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-compat-matrix-'));
    const stats = Object.fromEntries(XRAY_BINARIES.map((entry) => [entry.label, { passed: 0, failed: 0 }]));
    try {
        for (const testCase of VALID_CONFIG_CASES) {
            const preConfig = testCase.pre ? { preProxies: [{ url: testCase.pre }] } : null;
            const config = generateXrayConfig(testCase.main, 19876, preConfig, { browserType: 'chrome', browserMajorVersion: 148 });
            const mainOutbound = config.outbounds.find((item) => item.tag === 'proxy_main');
            assertFlatOutbound(mainOutbound, testCase.name);
            if (testCase.pre) {
                const preOutbound = config.outbounds.find((item) => item.tag === 'proxy_pre');
                assertFlatOutbound(preOutbound, `${testCase.name}:pre`);
                assert.equal(mainOutbound.streamSettings?.sockopt?.dialerProxy, 'proxy_pre');
            }
            if (testCase.verify) {
                testCase.verify(mainOutbound);
            }

            const configPath = path.join(tmpDir, `${testCase.name}.json`);
            fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');

            for (const binary of XRAY_BINARIES) {
                const runRes = spawnSync(binary.binPath, ['run', '-test', '-c', configPath], { encoding: 'utf8' });
                const combinedOutput = `${runRes.stdout || ''}\n${runRes.stderr || ''}`.trim();
                if (runRes.status !== 0) {
                    stats[binary.label].failed += 1;
                    throw new Error(`Xray ${binary.label} failed case ${testCase.name} (exit ${runRes.status}): ${combinedOutput}`);
                }
                assert.ok(combinedOutput.includes('Configuration OK'), `Xray ${binary.label} missing Configuration OK on ${testCase.name}`);
                stats[binary.label].passed += 1;
            }
        }
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return stats;
}

function runRejectedBoundaryTests() {
    for (const rejectedCase of REJECTED_CASES) {
        assert.throws(
            () => parseProxyLink(rejectedCase.link, 'proxy_reject'),
            rejectedCase.pattern,
            `Expected rejection for ${rejectedCase.name}`
        );
    }
    return REJECTED_CASES.length;
}

function runStartupErrorRedactionTests(mainSource) {
    const createErrorSrc = extractFunctionSource(mainSource, 'function createProxyStartupError(');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-log-redact-'));
    try {
        const logPath = path.join(tmpDir, 'xray_run.log');
        const sensitiveLog = [
            'Xray 26.12.22 (Xray, Penetrates Everything.)',
            'Failed to start: old failure from earlier boot',
            'Xray 26.12.22 (Xray, Penetrates Everything.)',
            'Failed to start: main: failed to load config files: [C:\\Users\\Alice\\AppData\\Roaming\\geekez-browser\\profiles\\p1\\config.json] > infra/conf: failed to build outbound config with tag proxy_main > infra/conf: invalid credentials vless://550e8400-e29b-41d4-a716-446655440000@1.2.3.4:443?pbk=SECRET_PBK_VAL&sid=abcd1234 user: alice pass: TopSecret99 alice:TopSecret99@1.2.3.4:1080'
        ].join('\n');
        fs.writeFileSync(logPath, sensitiveLog, 'utf8');

        const loggedErrors = [];
        const sandbox = {
            console: { error: (...args) => loggedErrors.push(args.join(' ')) },
            readFileTailSafe: (filePath, maxLength = 500) => {
                const text = fs.readFileSync(filePath, 'utf8');
                return text.length > maxLength ? text.slice(-maxLength) : text;
            },
            sanitizeXrayDiagnosticText,
            buildProxyStartupErrorDetail
        };
        const createProxyStartupError = vm.runInNewContext(`(${createErrorSrc})`, sandbox);

        const cnErr = createProxyStartupError('Shop-A', 'xray exited before ready (code: 23)', logPath, 'cn');
        const enErr = createProxyStartupError('Shop-A', 'xray exited before ready (code: 23)', logPath, 'en');

        assert.equal(cnErr.code, 'XRAY_STARTUP_FAILED');
        assert.ok(cnErr.message.includes('code: 23'), `CN error missing exit code: ${cnErr.message}`);
        assert.ok(enErr.message.includes('code: 23'), `EN error missing exit code: ${enErr.message}`);
        assert.ok(cnErr.message.includes('invalid credentials'), `CN error missing failure root cause: ${cnErr.message}`);
        assert.equal(cnErr.message.includes('old failure'), false, 'Should only pick the latest Failed to start line');

        const forbiddenSecrets = [
            '550e8400-e29b-41d4-a716-446655440000',
            'TopSecret99',
            'SECRET_PBK_VAL',
            'vless://',
            'C:\\Users\\Alice',
            'alice:TopSecret99'
        ];
        const allSurfaces = [cnErr.message, cnErr.detail, enErr.message, enErr.detail, ...loggedErrors].join('\n');
        for (const secret of forbiddenSecrets) {
            assert.equal(allSurfaces.includes(secret), false, `Secret leaked in diagnostics: ${secret}`);
        }

        const bindLogPath = path.join(tmpDir, 'bind_fail.log');
        fs.writeFileSync(
            bindLogPath,
            'Failed to start: app/proxyman/inbound: failed to listen TCP on 127.0.0.1:10809 > transport/internet: failed to listen on address: 127.0.0.1:10809 > listen tcp 127.0.0.1:10809: bind: address already in use',
            'utf8'
        );
        const bindErr = createProxyStartupError('Shop-B', 'xray exited before ready (code: 23)', bindLogPath, 'cn');
        assert.ok(bindErr.message.includes('address already in use'), `Bind error summary missing: ${bindErr.message}`);

        const ss2022LogPath = path.join(tmpDir, 'ss2022_key_fail.log');
        const ss2022KeySecret = 'SS2022_PLAINTEXT_SECRET_KEY==';
        fs.writeFileSync(
            ss2022LogPath,
            `Failed to start: main: failed to load config files: [C:\\Users\\Alice\\config.json] > infra/conf: failed to build outbound config with tag proxy_main > proxy/shadowsocks_2022: invalid key: ${ss2022KeySecret}`,
            'utf8'
        );
        const ss2022Err = createProxyStartupError('Shop-C', 'xray exited before ready (code: 23)', ss2022LogPath, 'cn');
        const ss2022Summary = extractXrayStartupFailureSummary(fs.readFileSync(ss2022LogPath, 'utf8'));
        const ss2022Surfaces = [ss2022Err.message, ss2022Err.detail, ss2022Summary, ...loggedErrors].join('\n');
        assert.equal(ss2022Surfaces.includes(ss2022KeySecret), false, 'Shadowsocks-2022 key leaked in diagnostics');
        assert.ok(ss2022Err.message.includes('invalid key: [REDACTED]'), `SS-2022 redaction summary missing: ${ss2022Err.message}`);

        const directSummary = extractXrayStartupFailureSummary(
            'Failed to start: main: failed to load config files: [C:\\tmp\\config.json] > infra/conf: failed to build outbound config with tag proxy_main > common/errors: The feature VLESS outbound "settings.vnext" has been removed'
        );
        assert.ok(directSummary.includes('settings.vnext'), `Summary missing settings.vnext: ${directSummary}`);
        assert.equal(directSummary.includes('C:\\tmp\\config.json'), false, 'Config path should be stripped');
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return 5;
}

async function runLatencyTestCleanupTests(mainSource) {
    const latencyFnSrc = extractFunctionSource(mainSource, 'async function runProxyLatencyTest(');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-latency-cleanup-'));

    const buildRunner = ({ spawnBehavior, readyResult, measureBehavior }) => {
        const killedPids = [];
        let nextPid = 40000;
        const fsAdapter = {
            writeJson: async (targetPath, data) => {
                fs.writeFileSync(targetPath, JSON.stringify(data), 'utf8');
            },
            existsSync: (targetPath) => fs.existsSync(targetPath),
            unlinkSync: (targetPath) => fs.unlinkSync(targetPath)
        };
        const sandbox = {
            path,
            process,
            fs: fsAdapter,
            BIN_PATH: 'xray.exe',
            BIN_DIR: tmpDir,
            RESOURCES_BIN: tmpDir,
            app: { getPath: () => tmpDir },
            getAvailablePort: async () => 19901,
            parseProxyLink,
            extractXrayStartupFailureSummary,
            sanitizeXrayDiagnosticText,
            spawn: () => {
                const proc = new EventEmitter();
                proc.pid = ++nextPid;
                proc.stdout = new EventEmitter();
                proc.stderr = new EventEmitter();
                proc.exitCode = spawnBehavior === 'crash' ? 23 : null;
                if (spawnBehavior === 'crash') {
                    setImmediate(() => {
                        proc.stderr.emit('data', Buffer.from('Failed to start: main: failed to load config files: [C:\\tmp\\test_config_1.json] > common/errors: invalid outbound password=Secret123\n'));
                    });
                }
                return proc;
            },
            waitForLocalPortReady: async () => {
                await new Promise((resolve) => setTimeout(resolve, 10));
                return readyResult;
            },
            measureSocksConnectLatency: async () => {
                if (measureBehavior === 'throw') {
                    throw new Error('probe exploded key: LeakyProbeSecret== ss://aes-256-gcm:LeakyPass@1.2.3.4:8388');
                }
                return { success: true, latency: 42 };
            },
            forceKill: async (pid) => {
                killedPids.push(pid);
            }
        };
        const fn = vm.runInNewContext(`(${latencyFnSrc})`, sandbox);
        return { fn, killedPids };
    };

    try {
        const validLink = 'socks5://testuser:testpass@1.2.3.4:1080';

        const formatCase = buildRunner({ spawnBehavior: 'ok', readyResult: true, measureBehavior: 'ok' });
        const formatRes = await formatCase.fn('vless://11111111-1111-1111-1111-111111111111@1.2.3.4:80?security=none');
        assert.equal(formatRes.success, false);
        assert.equal(fs.readdirSync(tmpDir).length, 0, 'Format Err should not leave temp files');

        const crashCase = buildRunner({ spawnBehavior: 'crash', readyResult: false, measureBehavior: 'ok' });
        const crashRes = await crashCase.fn(validLink);
        assert.equal(crashRes.success, false);
        assert.equal(crashRes.msg.includes('Secret123'), false, 'Crash msg must redact secrets');
        assert.equal(fs.readdirSync(tmpDir).length, 0, 'Xray crash early return must remove temp_config file');
        assert.equal(crashCase.killedPids.length, 0, 'Already-exited process does not need forceKill');

        const hangCase = buildRunner({ spawnBehavior: 'hang', readyResult: false, measureBehavior: 'ok' });
        const hangRes = await hangCase.fn(validLink);
        assert.equal(hangRes.success, false);
        assert.equal(hangCase.killedPids.length, 1, 'Hung Xray process must be forceKilled in finally');
        assert.equal(fs.readdirSync(tmpDir).length, 0, 'Hung Xray early return must remove temp_config file');

        const throwCase = buildRunner({ spawnBehavior: 'ok', readyResult: true, measureBehavior: 'throw' });
        const throwRes = await throwCase.fn(validLink);
        assert.equal(throwRes.success, false);
        assert.equal(throwRes.msg.includes('LeakyProbeSecret=='), false, 'Thrown error msg must redact key');
        assert.equal(throwRes.msg.includes('LeakyPass'), false, 'Thrown error msg must redact proxy URL');
        assert.equal(throwCase.killedPids.length, 1, 'Thrown probe must forceKill Xray in finally');
        assert.equal(fs.readdirSync(tmpDir).length, 0, 'Thrown probe must remove temp_config file');

        const okCase = buildRunner({ spawnBehavior: 'ok', readyResult: true, measureBehavior: 'ok' });
        const okRes = await okCase.fn(validLink);
        assert.equal(okRes.success, true);
        assert.equal(okCase.killedPids.length, 1, 'Successful test must forceKill Xray in finally');
        assert.equal(fs.readdirSync(tmpDir).length, 0, 'Successful test must remove temp_config file');
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return 5;
}

async function main() {
    verifyXrayBinariesAvailable();
    const matrixStats = runXrayConfigMatrixTests();
    const rejectedCount = runRejectedBoundaryTests();
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    const redactionCount = runStartupErrorRedactionTests(mainSource);
    const cleanupCount = await runLatencyTestCleanupTests(mainSource);

    console.log(JSON.stringify({
        ok: true,
        validCases: VALID_CONFIG_CASES.length,
        xrayMatrix: matrixStats,
        rejectedBoundaryCases: rejectedCount,
        startupErrorRedactionCases: redactionCount,
        latencyCleanupCases: cleanupCount
    }, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
