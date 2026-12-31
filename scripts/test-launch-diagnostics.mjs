import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
    sanitizeXrayDiagnosticText,
    buildProxyStartupErrorDetail
} from '../src/main/utils.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MAIN_INDEX_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');
const I18N_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'i18n.js');
const ZH_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'locales', 'zh-CN.js');

const cloudMessages = {
    cloudAuthRequired: 'Sign in to your account first.',
    cloudUserBanned: 'This account is banned.',
    cloudOfflineExpired: 'Sign-in expired. Connect to the network to refresh.',
    cloudProfileLimit: 'Environment count reached the plan limit.'
};
globalThis.window = {
    t: (key) => cloudMessages[key] || key
};

function loadRendererEsm(relativePath, deps = {}) {
    let source = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
    source = source.replace(/^import .*?;\s*$/gm, '');
    source = source.replace(/^export function /gm, 'function ');
    source = source.replace(/^export const /gm, 'const ');
    const exportNames = Array.from(source.matchAll(/^function ([A-Za-z0-9_]+)\(/gm)).map((match) => match[1]);
    const sandbox = {
        ...deps,
        window: globalThis.window,
        console
    };
    vm.createContext(sandbox);
    vm.runInContext(`${source}\nthis.__exports = { ${exportNames.join(', ')} };`, sandbox);
    return sandbox.__exports;
}

const cloudGuardExports = loadRendererEsm('src/renderer/src/utils/cloudGuard.js');
const ipGuardExports = loadRendererEsm('src/renderer/src/utils/ipGuard.js');
const batchLaunchExports = loadRendererEsm('src/renderer/src/utils/batchLaunch.js', {
    ...cloudGuardExports,
    ...ipGuardExports
});
const {
    buildBatchLaunchDisplayItems,
    buildLaunchDiagnosticText,
    buildLaunchFailureDisplayItem,
    buildProxySummary,
    classifyBatchLaunchFailure,
    classifyLaunchFailure,
    mergeBatchLaunchReport,
    parseLaunchFailureMessage,
    sanitizeDiagnosticText
} = batchLaunchExports;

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
    const openParenIndex = fileContent.indexOf('(', startIndex);
    assert.notEqual(openParenIndex, -1, `Opening paren not found for: ${signature}`);
    let parenDepth = 0;
    let parenQuote = '';
    let parenEscaped = false;
    let closeParenIndex = -1;
    for (let index = openParenIndex; index < fileContent.length; index++) {
        const ch = fileContent[index];
        if (parenEscaped) {
            parenEscaped = false;
            continue;
        }
        if (parenQuote) {
            if (ch === '\\') {
                parenEscaped = true;
                continue;
            }
            if (ch === parenQuote) parenQuote = '';
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') {
            parenQuote = ch;
            continue;
        }
        if (ch === '(') parenDepth += 1;
        if (ch === ')') {
            parenDepth -= 1;
            if (parenDepth === 0) {
                closeParenIndex = index;
                break;
            }
        }
    }
    assert.notEqual(closeParenIndex, -1, `Closing paren not found for: ${signature}`);
    const openBraceIndex = fileContent.indexOf('{', closeParenIndex);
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

const translate = (key) => key;
const SECRET_URL = 'vless://aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee@proxy.example.com:443?security=reality&pbk=SUPERSECRETPBK&sid=abcd1234&password=TopSecretPass#MyNode';
const SECRET_UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const SECRET_DETAIL = `proxy failed: ${SECRET_URL} user:TopSecretPass@1.2.3.4:443 password=TopSecretPass`;
const SECRET_LOG_TAIL = `Failed to start: proxy_main: dial tcp user:TopSecretPass@1.2.3.4:443: timeout uuid=${SECRET_UUID} key=SUPERSECRETPBK password="TopSecretPass"`;
const SECRET_TOKENS = ['TopSecretPass', 'SUPERSECRETPBK', SECRET_UUID, 'vless://', 'user:TopSecretPass', 'abcd1234'];

function assertNoSecrets(name, text) {
    const value = String(text || '');
    for (const token of SECRET_TOKENS) {
        check(`${name} hides secret ${token}`, !value.includes(token), value);
    }
}

function loadMainDiagnosticHelpers() {
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    const markerMatch = mainSource.match(/const LAUNCH_DIAGNOSTIC_MARKER = .*;/);
    assert.ok(markerMatch, 'LAUNCH_DIAGNOSTIC_MARKER not found');
    const helperNames = [
        'buildLaunchDiagnosticPayload',
        'resolveLaunchFailureClassification',
        'attachLaunchDiagnostic',
        'serializeLaunchFailureForIpc'
    ];
    const sources = [
        markerMatch[0],
        ...helperNames.map((name) => extractFunctionSource(mainSource, `function ${name}(`)),
        extractFunctionSource(mainSource, 'function createProxyStartupError(')
    ];
    const sandbox = {
        sanitizeXrayDiagnosticText,
        buildProxyStartupErrorDetail,
        readFileTailSafe: () => SECRET_LOG_TAIL,
        console: { error: () => { } },
        Error,
        String,
        JSON,
        RegExp
    };
    vm.createContext(sandbox);
    vm.runInContext(
        `${sources.join('\n')}\nthis.__exports = { LAUNCH_DIAGNOSTIC_MARKER, buildLaunchDiagnosticPayload, resolveLaunchFailureClassification, attachLaunchDiagnostic, serializeLaunchFailureForIpc, createProxyStartupError };`,
        sandbox
    );
    return { exports: sandbox.__exports, mainSource };
}

function verifyMainStructuredErrors() {
    const { exports: mainHelpers, mainSource } = loadMainDiagnosticHelpers();
    const proxyError = mainHelpers.createProxyStartupError('Test Profile', SECRET_DETAIL, 'unused.log', 'en');
    equalValue('proxy error code', proxyError.code, 'XRAY_STARTUP_FAILED');
    check('proxy error has diagnostic payload', Boolean(proxyError.diagnostic));
    equalValue('proxy error category', proxyError.diagnostic.category, 'proxy');
    equalValue('proxy error stage', proxyError.diagnostic.stage, 'proxy');
    equalValue('proxy error profileName', proxyError.diagnostic.profileName, 'Test Profile');
    assertNoSecrets('proxy error message', proxyError.message);
    assertNoSecrets('proxy error detail', proxyError.diagnostic.detail);
    assertNoSecrets('proxy error logTail', proxyError.diagnostic.logTail);
    check('proxy error detail redacted url', proxyError.diagnostic.detail.includes('[REDACTED_URL]') || proxyError.diagnostic.detail.includes('[REDACTED]'));
    check('proxy error logTail redacted uuid', !proxyError.diagnostic.logTail.includes(SECRET_UUID) && proxyError.diagnostic.logTail.includes('[REDACTED'));

    const inputError = new Error('Xray proxy failed to start');
    inputError.code = 'XRAY_STARTUP_FAILED';
    inputError.diagnostic = mainHelpers.buildLaunchDiagnosticPayload({
        code: 'XRAY_STARTUP_FAILED',
        category: 'proxy',
        stage: 'proxy',
        profileId: 'profile-12345678',
        profileName: 'Case Profile',
        detail: SECRET_DETAIL,
        logTail: SECRET_LOG_TAIL,
        retryable: true
    });
    const serialized = mainHelpers.serializeLaunchFailureForIpc(inputError, {});
    check('serialized message keeps marker', String(serialized.message).includes(mainHelpers.LAUNCH_DIAGNOSTIC_MARKER));
    const parsed = parseLaunchFailureMessage(serialized.message);
    equalValue('parsed human message', parsed.message, 'Xray proxy failed to start');
    check('parsed diagnostic exists', Boolean(parsed.diagnostic));
    equalValue('parsed code', parsed.diagnostic.code, 'XRAY_STARTUP_FAILED');
    equalValue('parsed category', parsed.diagnostic.category, 'proxy');
    equalValue('parsed stage', parsed.diagnostic.stage, 'proxy');
    equalValue('parsed profileId', parsed.diagnostic.profileId, 'profile-12345678');
    equalValue('parsed profileName', parsed.diagnostic.profileName, 'Case Profile');
    equalValue('parsed retryable', parsed.diagnostic.retryable, true);
    assertNoSecrets('parsed detail', parsed.diagnostic.detail);
    assertNoSecrets('parsed logTail', parsed.diagnostic.logTail);

    const electronWrapped = parseLaunchFailureMessage(`Error invoking remote method 'launch-profile': Error: ${serialized.message}`);
    equalValue('electron prefix stripped', electronWrapped.message, 'Xray proxy failed to start');
    equalValue('electron wrapped diagnostic code', electronWrapped.diagnostic.code, 'XRAY_STARTUP_FAILED');

    const driftMessage = `[IP_DRIFT_BLOCKED]{"severity":"high","reason":"country","previous":{"ip":"1.1.1.1","country":"US","city":"LA"},"current":{"ip":"2.2.2.2","country":"JP","city":"TK"}}`;
    const driftError = new Error(driftMessage);
    driftError.code = 'IP_DRIFT_BLOCKED';
    const serializedDrift = mainHelpers.serializeLaunchFailureForIpc(driftError, { profileId: 'profile-drift0001', profileName: 'Drift Profile' });
    const parsedDrift = parseLaunchFailureMessage(serializedDrift.message);
    equalValue('drift category', parsedDrift.diagnostic.category, 'ip-drift');
    equalValue('drift stage', parsedDrift.diagnostic.stage, 'ip-guard');
    equalValue('drift retryable false', parsedDrift.diagnostic.retryable, false);
    check('drift message preserved for guard parser', parsedDrift.message.includes('[IP_DRIFT_BLOCKED]'));

    check('launch ipc wrapper registered', mainSource.includes("ipcMain.handle('launch-profile', launchProfileIpcHandler)"));
    check('handler catch attaches profile name', mainSource.includes('err?.diagnostic?.profileName || profile?.name'));
}

function verifyBatchLaunchClassification() {
    const authItem = classifyLaunchFailure('Error invoking remote method \'launch-profile\': Error: AUTH_REQUIRED: Sign in to your account first.', translate, {
        profileExists: true,
        diagnostic: { code: 'AUTH_REQUIRED', category: 'auth', stage: 'auth', detail: 'Sign in to your account first.', retryable: true }
    });
    equalValue('auth category', authItem.category, 'auth');
    equalValue('auth action', authItem.actionType, 'open-account');
    check('auth next step', authItem.nextStep.length > 0);

    const kernelLegacy = classifyLaunchFailure('Chrome binary not found.', translate, { profileExists: true });
    equalValue('kernel legacy category', kernelLegacy.category, 'kernel');
    equalValue('kernel legacy action', kernelLegacy.actionType, 'open-kernel-settings');

    const kernelStructured = classifyBatchLaunchFailure('Kernel unavailable', translate, {
        profileExists: true,
        diagnostic: { code: 'KERNEL_DOWNLOAD_FAILED', category: 'kernel', stage: 'kernel', detail: 'Kernel download failed.', retryable: true }
    });
    equalValue('kernel structured category', kernelStructured.category, 'kernel');
    equalValue('kernel structured stage', kernelStructured.stage, 'kernel');

    const proxyLegacy = classifyLaunchFailure(`proxy startup failed: ${SECRET_DETAIL}`, translate, { profileExists: true });
    equalValue('proxy legacy category', proxyLegacy.category, 'proxy');
    equalValue('proxy legacy action', proxyLegacy.actionType, 'edit-profile');
    assertNoSecrets('proxy legacy reason', proxyLegacy.reason);
    assertNoSecrets('proxy legacy detail', proxyLegacy.detail);

    const driftItem = classifyLaunchFailure('[IP_DRIFT_BLOCKED]{"severity":"high","reason":"country","previous":{"ip":"1.1.1.1","country":"US","city":"LA"},"current":{"ip":"2.2.2.2","country":"JP","city":"TK"}}', translate, { profileExists: true });
    equalValue('ip drift category', driftItem.category, 'ip-drift');
    equalValue('ip drift allow flag', driftItem.allowIpDrift, true);
    equalValue('ip drift action', driftItem.actionType, 'edit-profile');
    check('ip drift reason has transition', driftItem.reason.includes('US') && driftItem.reason.includes('JP') && driftItem.reason.includes('->'));

    const geoItem = classifyLaunchFailure('[IP_GEO_UNAVAILABLE] exit ip lookup timeout', translate, { profileExists: true });
    equalValue('ip geo category', geoItem.category, 'ip-geo');
    equalValue('ip geo stage', geoItem.stage, 'ip-guard');

    const missingItem = classifyLaunchFailure('Profile not found', translate, { profileExists: true });
    equalValue('missing category', missingItem.category, 'missing');
    equalValue('missing action empty', missingItem.actionType, '');
    equalValue('missing retryable false', missingItem.retryable, false);

    const busyItem = classifyLaunchFailure('Profile data is being updated; retry launching shortly', translate, {
        profileExists: true,
        diagnostic: { code: 'PROFILE_BUSY', category: 'profile', stage: 'profile', detail: 'Profile data is being updated; retry launching shortly', retryable: true }
    });
    equalValue('profile busy category', busyItem.category, 'profile');
    equalValue('profile busy next step', busyItem.nextStep, 'diagNextStepProfile');

    const browserItem = classifyLaunchFailure('Failed to launch browser window', translate, {
        profileExists: true,
        diagnostic: { code: 'BROWSER_LAUNCH_FAILED', category: 'browser', stage: 'browser', detail: 'Failed to launch browser window', retryable: true }
    });
    equalValue('browser category', browserItem.category, 'browser');
    equalValue('browser next step', browserItem.nextStep, 'diagNextStepBrowser');

    const sanitized = sanitizeDiagnosticText(SECRET_DETAIL);
    assertNoSecrets('sanitizeDiagnosticText', sanitized);
}

function verifyBatchReportAndCopyText() {
    const profile = {
        id: 'profile-12345678',
        name: 'Store Account',
        proxyStr: 'socks5://user:TopSecretPass@1.2.3.4:1080',
        preProxyRemark: ''
    };
    const diagnostic = {
        code: 'XRAY_STARTUP_FAILED',
        category: 'proxy',
        stage: 'proxy',
        profileId: profile.id,
        profileName: profile.name,
        detail: SECRET_DETAIL,
        logTail: SECRET_LOG_TAIL,
        retryable: true
    };
    const failedResult = {
        id: profile.id,
        success: false,
        message: `Store Account proxy failed to start\n[[GEEK_LAUNCH_DIAGNOSTIC]]${JSON.stringify(diagnostic)}`,
        diagnostic
    };
    const report = mergeBatchLaunchReport(null, [profile.id], [failedResult], new Map([[profile.id, profile.name]]));
    equalValue('failed item count', report.failedItems.length, 1);
    check('failed item keeps diagnostic', Boolean(report.failedItems[0].diagnostic));
    equalValue('failed item code', report.failedItems[0].diagnostic.code, 'XRAY_STARTUP_FAILED');

    const displayItems = buildBatchLaunchDisplayItems(report, [profile], translate);
    equalValue('display item count', displayItems.length, 1);
    const item = displayItems[0];
    equalValue('display item name', item.name, 'Store Account');
    equalValue('display item shortId', item.shortId, 'profile-');
    equalValue('display item category', item.category, 'proxy');
    check('proxy summary masks credentials', item.proxySummary.includes('SOCKS5') && item.proxySummary.includes('1.2.3.4:1080'));
    assertNoSecrets('proxy summary', item.proxySummary);
    assertNoSecrets('display reason', item.reason);
    assertNoSecrets('display detail', item.detail);
    assertNoSecrets('display logTail', item.logTail);

    const copyText = buildLaunchDiagnosticText(displayItems, translate);
    check('copy text has profile name', copyText.includes('Store Account'));
    check('copy text has profile id', copyText.includes(profile.id));
    check('copy text has proxy summary', copyText.includes('SOCKS5 1.2.3.4:1080'));
    check('copy text has stage', copyText.includes('diagFieldStage') || copyText.includes('proxy'));
    check('copy text has next step', copyText.includes('diagFieldNextStep'));
    check('copy text has detail label', copyText.includes('diagDetailLabel'));
    check('copy text has log tail label', copyText.includes('diagLogTailLabel'));
    assertNoSecrets('copy text', copyText);

    const directSummary = buildProxySummary({ id: 'direct-1', name: 'Direct', proxyStr: 'direct' }, translate);
    equalValue('direct proxy summary', directSummary, 'diagProxyDirect');
    const unsetSummary = buildProxySummary({ id: 'unset-1', name: 'Unset', proxyStr: '' }, translate);
    equalValue('unset proxy summary', unsetSummary, 'diagProxyUnset');
    const unknownSummary = buildProxySummary(null, translate);
    equalValue('unknown proxy summary', unknownSummary, 'diagProxyUnknown');
    const vmessSummary = buildProxySummary({ id: 'vmess-1', name: 'VMess', proxyStr: 'vmess://RVZJQ0sxMjM0NTY3ODkwU0VDUkVU', preProxyRemark: 'US Node' }, translate);
    check('vmess summary hides encoded payload', vmessSummary.includes('US Node') && !vmessSummary.includes('RVZJQ0s'));
    assertNoSecrets('vmess summary', vmessSummary);

    const singleItem = buildLaunchFailureDisplayItem({
        id: profile.id,
        name: profile.name,
        rawMessage: failedResult.message,
        diagnostic
    }, profile, translate);
    equalValue('single item category', singleItem.category, 'proxy');
    assertNoSecrets('single item copy', buildLaunchDiagnosticText(singleItem, translate));
}

function lineHasComment(line) {
    let quote = '';
    let escaped = false;
    let index = 0;
    while (index < line.length) {
        const ch = line[index];
        const next = line[index + 1];
        if (escaped) {
            escaped = false;
            index += 1;
            continue;
        }
        if (quote) {
            if (ch === '\\') {
                escaped = true;
                index += 1;
                continue;
            }
            if (ch === quote) quote = '';
            index += 1;
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') {
            quote = ch;
            index += 1;
            continue;
        }
        if (ch === '/' && next === '/') return true;
        if (ch === '/' && next === '*') return true;
        if (line.slice(index, index + 4) === '<!--') return true;
        index += 1;
    }
    return false;
}

function verifyZeroCommentsAndEncoding() {
    const newFixtureFiles = [
        'src/renderer/src/components/LaunchFailureModal.vue',
        'src/renderer/src/components/AlertModal.vue',
        'src/renderer/src/components/ProgressModal.vue',
        'src/renderer/src/utils/batchLaunch.js',
        'src/renderer/src/services/profile.service.js',
        'src/renderer/src/store/useUIStore.js',
        'scripts/test-launch-diagnostics.mjs'
    ];
    const modifiedCodeFiles = [
        'src/main/index.js',
        'src/renderer/src/App.vue',
        'src/renderer/src/components/ProfileCard.vue',
        'src/renderer/src/components/ProfileList.vue',
        'src/renderer/src/components/Toolbar.vue',
        'src/renderer/index.html',
        'src/renderer/i18n.js',
        'src/renderer/locales/zh-CN.js'
    ];

    for (const relativePath of [...newFixtureFiles, ...modifiedCodeFiles]) {
        const absolutePath = path.join(REPO_ROOT, relativePath);
        const buffer = fs.readFileSync(absolutePath);
        const hasBom = buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF;
        check(`no BOM ${relativePath}`, !hasBom);
    }

    for (const relativePath of newFixtureFiles) {
        const content = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
        const lines = content.split(/\r?\n/);
        const offending = lines.findIndex((line) => lineHasComment(line));
        equalValue(`zero comments ${relativePath}`, offending, -1);
    }

    const diffResult = spawnSync('git', ['diff', '--unified=0', 'HEAD', '--', ...modifiedCodeFiles], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
    });
    const diffLines = String(diffResult.stdout || '').split(/\r?\n/);
    const offendingDiffLines = diffLines.filter((line) => {
        if (!line.startsWith('+') || line.startsWith('+++')) return false;
        return lineHasComment(line.slice(1));
    });
    equalValue('zero added comment lines in modified code files', offendingDiffLines.length, 0);
    check('git diff readable for comment check', diffResult.status === 0, String(diffResult.stderr || ''));
}

function verifyI18nSymmetry() {
    const i18nSource = fs.readFileSync(I18N_PATH, 'utf8');
    const enSandbox = {
        window: {},
        navigator: { language: 'en-US' },
        localStorage: { getItem: () => null, setItem: () => { } },
        location: { reload: () => { } }
    };
    vm.createContext(enSandbox);
    vm.runInContext(`${i18nSource}\n;this.__enKeys = Object.keys(enTranslations);`, enSandbox);
    const enKeys = enSandbox.__enKeys;

    const zhSource = fs.readFileSync(ZH_PATH, 'utf8');
    const zhSandbox = { window: {} };
    vm.createContext(zhSandbox);
    vm.runInContext(`${zhSource}\n;this.__zhKeys = Object.keys(window.zhCN);`, zhSandbox);
    const zhKeys = zhSandbox.__zhKeys;

    const enSet = new Set(enKeys);
    const zhSet = new Set(zhKeys);
    const missingInZh = enKeys.filter((key) => !zhSet.has(key));
    const missingInEn = zhKeys.filter((key) => !enSet.has(key));
    equalValue('i18n missing keys in zh-CN', missingInZh.length, 0);
    equalValue('i18n missing keys in en', missingInEn.length, 0);

    const prefixedKeys = enKeys.filter((key) => /^(diag|alertKind|progressTask)/.test(key));
    check('i18n appended diagnostic keys exist', prefixedKeys.length >= 60, String(prefixedKeys.length));
    check('alertKind keys symmetric', ['alertKindInfo', 'alertKindSuccess', 'alertKindWarning', 'alertKindError'].every((key) => enSet.has(key) && zhSet.has(key)));
    check('progressTask keys symmetric', ['progressTaskLaunch', 'progressTaskImport', 'progressTaskExport', 'progressTaskBatch'].every((key) => enSet.has(key) && zhSet.has(key)));
}

function run() {
    verifyMainStructuredErrors();
    verifyBatchLaunchClassification();
    verifyBatchReportAndCopyText();
    verifyZeroCommentsAndEncoding();
    verifyI18nSymmetry();
    console.log(`launch diagnostics tests passed: ${passed}`);
}

run();
