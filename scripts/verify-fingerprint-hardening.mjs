import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { generateXrayConfig } from '../src/main/utils.js';

const require = createRequire(import.meta.url);
const kernelManager = require('../src/main/kernel-manager.js');
const syncFormat = require('../src/main/sync-format.js');

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MAIN_INDEX_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');
const FINGERPRINT_PATH = path.join(REPO_ROOT, 'src', 'main', 'fingerprint.js');
const PROFILE_SERVICE_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'services', 'profile.service.js');
const SETTINGS_STORE_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useSettingsStore.js');
const GUARD_DIR = path.join(REPO_ROOT, 'src', 'main', 'guard');

const PACKAGED_XRAY_CANDIDATES = [
    process.env.XRAY_BIN_NEW,
    path.join(REPO_ROOT, 'dist', 'build-v186', 'win-unpacked', 'resources', 'bin', 'win32-x64', 'xray.exe'),
    path.join(REPO_ROOT, 'dist', 'win-unpacked', 'resources', 'bin', 'win32-x64', 'xray.exe'),
    path.join(REPO_ROOT, 'resources', 'bin', 'win32-x64', 'xray.exe')
].filter(Boolean);
const PACKAGED_XRAY_PATH = PACKAGED_XRAY_CANDIDATES.find(candidate => fs.existsSync(candidate)) || PACKAGED_XRAY_CANDIDATES[PACKAGED_XRAY_CANDIDATES.length - 1];

const XRAY_BINARIES = [
    {
        label: 'installed',
        expectedVersion: '26.12.22',
        binPath: process.env.XRAY_BIN_OLD || 'E:\\Users\\Administrator\\AppData\\Local\\Programs\\外贸指纹浏览器\\resources\\bin\\win32-x64\\xray.exe'
    },
    {
        label: 'packaged',
        expectedVersion: '26.12.22',
        binPath: PACKAGED_XRAY_PATH
    }
];

let passed = 0;

function check(name, condition, detail = '') {
    assert.ok(condition, detail ? `${name}: ${detail}` : name);
    passed += 1;
}

function equalValue(name, actual, expected) {
    assert.equal(actual, expected, `${name}: expected ${expected} but got ${actual}`);
    passed += 1;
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
    for (let index = openBraceIndex; index < fileContent.length; index++) {
        const ch = fileContent[index];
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
            if (depth === 0) return fileContent.slice(startIndex, index + 1);
        }
    }
    throw new Error(`Closing brace not found for: ${signature}`);
}

function extractBraceBlock(fileContent, anchor) {
    const startIndex = fileContent.indexOf(anchor);
    assert.notEqual(startIndex, -1, `Block anchor not found: ${anchor}`);
    const openBraceIndex = fileContent.indexOf('{', startIndex);
    let depth = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inTemplate = false;
    let escaped = false;
    for (let index = openBraceIndex; index < fileContent.length; index++) {
        const ch = fileContent[index];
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
            if (depth === 0) return fileContent.slice(startIndex, index + 1);
        }
    }
    throw new Error(`Block closing brace not found for: ${anchor}`);
}

function verifySpeechAndBypassFlags(mainSource) {
    const launchArgsStart = mainSource.indexOf('const launchArgs = [');
    const launchArgsEnd = mainSource.indexOf('];', launchArgsStart);
    check('launch args array located', launchArgsStart !== -1 && launchArgsEnd > launchArgsStart);
    const launchArgsBlock = mainSource.slice(launchArgsStart, launchArgsEnd + 2);
    check('launch args omit disable-speech-synthesis-api', !launchArgsBlock.includes('--disable-speech-synthesis-api'));
    check('launch args merge ScriptedSpeechSynthesis into AutomationControlled',
        launchArgsBlock.includes("'--disable-blink-features=AutomationControlled,ScriptedSpeechSynthesis'"));
    check('launch args keep single disable-blink-features flag',
        launchArgsBlock.split('--disable-blink-features=').length - 1 === 1);
    check('main process keeps single disable-blink-features literal',
        mainSource.split('--disable-blink-features=').length - 1 === 1);

    const proxyBlockMatch = mainSource.match(/if \(localPort\) \{[\s\S]*?launchArgs\.unshift\('--no-proxy-server'\);\s*\}/);
    check('proxy launch block located', Boolean(proxyBlockMatch));
    const proxyBlock = proxyBlockMatch[0];
    const proxiedSandbox = { launchArgs: [], localPort: 19876, internalApiPort: 41234 };
    vm.runInNewContext(proxyBlock, proxiedSandbox);
    check('proxy launch arg prepended', proxiedSandbox.launchArgs.includes('--proxy-server=socks5://127.0.0.1:19876'));
    check('proxy bypass disables loopback bypass', proxiedSandbox.launchArgs.includes('--proxy-bypass-list=<-loopback>;127.0.0.1:41234'));

    const directSandbox = { launchArgs: [], localPort: null, internalApiPort: 41234 };
    vm.runInNewContext(proxyBlock, directSandbox);
    check('direct mode uses no-proxy-server', directSandbox.launchArgs.includes('--no-proxy-server'));
    check('direct mode omits proxy bypass', directSandbox.launchArgs.every(item => !String(item).startsWith('--proxy-bypass-list')));

    const bypassWithoutApiPort = { launchArgs: [], localPort: 19877, internalApiPort: 0 };
    vm.runInNewContext(proxyBlock, bypassWithoutApiPort);
    check('proxy bypass without api port keeps loopback mode', bypassWithoutApiPort.launchArgs.includes('--proxy-bypass-list=<-loopback>'));
}

function verifyXrayLoopbackBlackhole() {
    const config = generateXrayConfig('socks5://testuser:testpass@1.2.3.4:1080', 19876, null, { browserType: 'chrome', browserMajorVersion: 148 });
    const blackhole = config.outbounds.find(item => item.tag === 'block_local_loopback');
    check('blackhole outbound exists', Boolean(blackhole && blackhole.protocol === 'blackhole'));
    const rules = config.routing.rules;
    check('routing keeps three ordered rules', rules.length === 3, `got ${rules.length}`);
    const ipRule = rules[0];
    const domainRule = rules[1];
    const proxyRule = rules[2];
    check('first rule blackholes loopback ip ranges', ipRule.outboundTag === 'block_local_loopback' &&
        Array.isArray(ipRule.ip) && ipRule.ip.includes('127.0.0.0/8') &&
        ipRule.ip.includes('0.0.0.0/8') && ipRule.ip.includes('::1/128'));
    check('first rule has no duplicate ip ranges', new Set(ipRule.ip).size === ipRule.ip.length);
    check('second rule blackholes localhost domains', domainRule.outboundTag === 'block_local_loopback' &&
        Array.isArray(domainRule.domain) && domainRule.domain.includes('domain:localhost'));
    check('second rule has no redundant localhost domain entries',
        domainRule.domain.length === 1 && !domainRule.domain.includes('full:localhost'));
    check('third rule sends all ports to proxy_main', proxyRule.outboundTag === 'proxy_main' && proxyRule.port === '0-65535');
    check('inbound listen address unchanged', config.inbounds[0].listen === '127.0.0.1' && config.inbounds[0].port === 19876);

    const chainedConfig = generateXrayConfig(
        'socks5://testuser:testpass@5.6.7.8:1080',
        19878,
        { preProxies: [{ url: 'vless://11111111-1111-1111-1111-111111111111@example.com:443?security=tls&sni=example.com' }] },
        { browserType: 'chrome', browserMajorVersion: 148 }
    );
    check('chained config keeps blackhole outbound', chainedConfig.outbounds.some(item => item.protocol === 'blackhole' && item.tag === 'block_local_loopback'));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xray-loopback-blackhole-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
        for (const binary of XRAY_BINARIES) {
            check(`xray binary exists ${binary.label}`, fs.existsSync(binary.binPath), binary.binPath);
            const versionRes = spawnSync(binary.binPath, ['-version'], { encoding: 'utf8' });
            check(`xray version matches ${binary.label} ${binary.expectedVersion}`,
                versionRes.status === 0 && versionRes.stdout.includes(binary.expectedVersion));
            const testRes = spawnSync(binary.binPath, ['run', '-test', '-c', configPath], { encoding: 'utf8' });
            const combinedOutput = `${testRes.stdout || ''}\n${testRes.stderr || ''}`;
            check(`xray ${binary.label} accepts blackhole routing`, testRes.status === 0 && combinedOutput.includes('Configuration OK'),
                `exit=${testRes.status} output=${combinedOutput.trim()}`);
        }
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

function verifyBrandVersionArgs() {
    const defaultArgs = kernelManager.buildFingerprintChromiumArgs(
        { id: 'profile-a', fingerprint: { noiseSeed: 7, platform: 'Windows 11' } },
        { hostPlatform: 'win32' }
    );
    check('default brand version falls back to kernel 148.0.7778.215',
        defaultArgs.includes('--fingerprint-brand-version=148.0.7778.215'));
    check('fingerprint seed and brand arguments remain', defaultArgs.some(arg => arg === '--fingerprint=7') &&
        defaultArgs.includes('--fingerprint-brand=Chrome') && defaultArgs.includes('--fingerprint-platform=windows'));

    const dynamicArgs = kernelManager.buildFingerprintChromiumArgs(
        { id: 'profile-b', fingerprint: { noiseSeed: 9, platform: 'Windows 11' } },
        { hostPlatform: 'win32', kernelVersion: '148.0.7778.999' }
    );
    check('dynamic kernel version passed to brand version',
        dynamicArgs.includes('--fingerprint-brand-version=148.0.7778.999'));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-meta-version-'));
    try {
        fs.writeFileSync(path.join(tmpDir, 'kernel-meta.json'), JSON.stringify({ version: '148.0.7778.321' }), 'utf8');
        const nestedExecutable = path.join(tmpDir, 'browser', 'chrome.exe');
        fs.mkdirSync(path.dirname(nestedExecutable), { recursive: true });
        const metaArgs = kernelManager.buildFingerprintChromiumArgs(
            { id: 'profile-c', fingerprint: { noiseSeed: 11, platform: 'Windows 11' } },
            { hostPlatform: 'win32', executablePath: nestedExecutable }
        );
        check('brand version reads installed kernel-meta.json', metaArgs.includes('--fingerprint-brand-version=148.0.7778.321'));
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

function verifyNativeCanvasGpuArgs() {
    const defaultArgs = kernelManager.buildFingerprintChromiumArgs(
        { id: 'profile-a', fingerprint: { noiseSeed: 7, platform: 'Windows 11' } },
        { hostPlatform: 'win32' }
    );
    check('default args include disable-spoofing canvas,gpu', defaultArgs.includes('--disable-spoofing=canvas,gpu'));
    check('default args have single disable-spoofing flag',
        defaultArgs.filter(arg => arg.startsWith('--disable-spoofing=')).length === 1);
    equalValue('default args have no duplicates', new Set(defaultArgs).size, defaultArgs.length);

    const fullArgs = kernelManager.buildFingerprintChromiumArgs(
        {
            id: 'profile-d',
            fingerprint: {
                noiseSeed: 13,
                platform: 'Windows 11',
                hardwareConcurrency: 8,
                timezone: 'Asia/Shanghai'
            }
        },
        { hostPlatform: 'win32', kernelVersion: '148.0.7778.215' }
    );
    check('full args keep disable-spoofing canvas,gpu', fullArgs.includes('--disable-spoofing=canvas,gpu'));
    check('full args keep hardware concurrency and timezone',
        fullArgs.includes('--fingerprint-hardware-concurrency=8') && fullArgs.includes('--timezone=Asia/Shanghai'));
    check('full args have single disable-spoofing flag',
        fullArgs.filter(arg => arg.startsWith('--disable-spoofing=')).length === 1);
    equalValue('full args have no duplicates', new Set(fullArgs).size, fullArgs.length);

    const fingerprintSource = fs.readFileSync(FINGERPRINT_PATH, 'utf8');
    check('native inject script returns watermark script only',
        /if \(options && options\.nativeFingerprintEngine === true\) \{\s*return getWatermarkScript\(profileName, watermarkStyle\);\s*\}/.test(fingerprintSource));
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    check('worker fingerprint injection is skipped on native engine',
        /if \(!isNativeFingerprintEngine\) \{\s*await installWorkerFingerprint\(/.test(mainSource));
}

function verifyWatermarkDefaults() {
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    const normalizeSource = extractFunctionSource(mainSource, 'function normalizeSettingsSnapshot(settings)');
    const normalizeSandbox = {
        normalizeUserExtensions: value => value,
        normalizeCloseBehavior: value => value,
        normalizeDefaultBookmarks: value => value,
        normalizeTagScope: value => value,
        kernelManager: { normalizeKernelEngine: value => value }
    };
    const normalizeSettingsSnapshot = vm.runInNewContext(`(${normalizeSource})`, normalizeSandbox);
    equalValue('main settings default watermark off', normalizeSettingsSnapshot({}).watermarkStyle, 'off');
    equalValue('main settings keeps explicit enhanced', normalizeSettingsSnapshot({ watermarkStyle: 'enhanced' }).watermarkStyle, 'enhanced');
    equalValue('main settings keeps explicit banner', normalizeSettingsSnapshot({ watermarkStyle: 'banner' }).watermarkStyle, 'banner');
    equalValue('main settings rejects unknown watermark', normalizeSettingsSnapshot({ watermarkStyle: 'unknown' }).watermarkStyle, 'off');

    equalValue('sync format portable settings default off', syncFormat.portableSettings({}, []).watermarkStyle, 'off');
    equalValue('sync format keeps explicit enhanced', syncFormat.portableSettings({ watermarkStyle: 'enhanced' }, []).watermarkStyle, 'enhanced');

    const fingerprintSource = fs.readFileSync(FINGERPRINT_PATH, 'utf8');
    check('fingerprint inject script defaults watermark to off',
        fingerprintSource.includes("const style = watermarkStyle === 'banner' || watermarkStyle === 'enhanced' ? watermarkStyle : 'off';"));
    check('fingerprint inject script has no enhanced fallback', !fingerprintSource.includes("watermarkStyle === 'banner' || watermarkStyle === 'off' ? watermarkStyle : 'enhanced'"));

    const storeSource = fs.readFileSync(SETTINGS_STORE_PATH, 'utf8');
    check('renderer settings store initial watermark off', /watermarkStyle:\s*'off'/.test(storeSource));
    check('renderer settings store fallback watermark off', /\?\s*settings\.watermarkStyle\s*:\s*'off';/.test(storeSource) &&
        storeSource.includes("const nextStyle = style === 'banner' || style === 'enhanced' ? style : 'off';"));

    const profileServiceSource = fs.readFileSync(PROFILE_SERVICE_PATH, 'utf8');
    check('renderer profile service defaults watermark off',
        profileServiceSource.includes("localStorage.getItem('geekez_watermark_style') || 'off'") &&
        profileServiceSource.includes("rawWatermarkStyle === 'banner' || rawWatermarkStyle === 'enhanced' ? rawWatermarkStyle : 'off'"));
    check('renderer profile service has no enhanced fallback', !profileServiceSource.includes(": 'enhanced'"));

    const indexEnhancedFallbacks = mainSource.match(/watermarkStyle === 'banner' \|\| (?:settings\.)?watermarkStyle === 'off' \? (?:settings\.)?watermarkStyle : 'enhanced'/g) || [];
    equalValue('main process has no enhanced watermark fallback', indexEnhancedFallbacks.length, 0);
    const settingsStyleResolvers = mainSource.match(/settings\.watermarkStyle === 'banner' \|\| settings\.watermarkStyle === 'enhanced' \? settings\.watermarkStyle : 'off'/g) || [];
    equalValue('main process settings resolvers keep enhanced option', settingsStyleResolvers.length, 4);
    const styleResolvers = mainSource.match(/watermarkStyle === 'banner' \|\| watermarkStyle === 'enhanced' \? watermarkStyle : 'off'/g) || [];
    equalValue('main process style resolvers keep enhanced option', styleResolvers.length, 2);
}

function verifyGuardDnrRemoved() {
    check('guard loopback dnr rules file removed',
        !fs.existsSync(path.join(GUARD_DIR, 'loopback-port-block-rules.json')));
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    check('guard manifest restores minimal permissions',
        mainSource.includes('permissions: ["storage", "activeTab"]'));
    check('guard manifest omits declarativeNetRequest permission',
        !mainSource.includes('declarativeNetRequest'));
    check('guard manifest omits static rule resource declaration',
        !mainSource.includes('declarative_net_request') &&
        !mainSource.includes('loopback-port-block-rules.json'));
    check('guard extension omits dnr rule file copy',
        !mainSource.includes('guardLoopbackBlockRules') &&
        !mainSource.includes("writeFile(path.join(extDir, 'loopback-port-block-rules.json')"));
    for (const requiredFile of ['background.js', 'content-passwords.js', 'popup.html', 'popup.js']) {
        check(`guard asset preserved ${requiredFile}`, fs.existsSync(path.join(GUARD_DIR, requiredFile)));
    }
    for (const requiredWrite of ['guard-config.json', 'content.js', 'content_pw.js', 'popup.html', 'popup.js', 'jsqr.js', 'manifest.json']) {
        check(`guard extension write preserved ${requiredWrite}`, mainSource.includes(requiredWrite));
    }
}

function verifyEncodingAndNoComments() {
    const checkedFiles = [
        path.join(REPO_ROOT, 'src', 'main', 'utils.js'),
        path.join(REPO_ROOT, 'src', 'main', 'kernel-manager.js'),
        path.join(REPO_ROOT, 'src', 'main', 'index.js'),
        path.join(REPO_ROOT, 'src', 'main', 'fingerprint.js'),
        path.join(REPO_ROOT, 'src', 'main', 'profile-sync.js'),
        path.join(REPO_ROOT, 'src', 'main', 'sync-format.js'),
        path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useSettingsStore.js'),
        path.join(REPO_ROOT, 'src', 'renderer', 'src', 'services', 'profile.service.js'),
        path.join(SCRIPT_DIR, 'verify-fingerprint-hardening.mjs')
    ];
    for (const filePath of checkedFiles) {
        const buffer = fs.readFileSync(filePath);
        check(`no BOM ${path.basename(filePath)}`, !(buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf));
    }
}

function main() {
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    verifySpeechAndBypassFlags(mainSource);
    verifyXrayLoopbackBlackhole();
    verifyBrandVersionArgs();
    verifyNativeCanvasGpuArgs();
    verifyWatermarkDefaults();
    verifyGuardDnrRemoved();
    verifyEncodingAndNoComments();
    console.log(JSON.stringify({ ok: true, passed }, null, 2));
}

main();
