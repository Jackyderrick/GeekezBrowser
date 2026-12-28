import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MAIN_INDEX_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');
const ACCOUNT_VAULT_PATH = path.join(REPO_ROOT, 'src', 'main', 'account-vault.js');
const RECYCLE_BIN_PATH = path.join(REPO_ROOT, 'src', 'main', 'profile-recycle-bin.js');
const GUARD_DIR = path.join(REPO_ROOT, 'src', 'main', 'guard');
const BACKGROUND_PATH = path.join(GUARD_DIR, 'background.js');
const CONTENT_PATH = path.join(GUARD_DIR, 'content-human-typing.js');
const CONTENT_PW_PATH = path.join(GUARD_DIR, 'content-passwords.js');
const POPUP_HTML_PATH = path.join(GUARD_DIR, 'popup.html');
const POPUP_JS_PATH = path.join(GUARD_DIR, 'popup.js');
const JSQR_PATH = require.resolve('jsqr');
const I18N_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'i18n.js');
const ZH_LOCALE_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'locales', 'zh-CN.js');
const ELECTRON_CONFIG_PATH = path.join(REPO_ROOT, 'electron.vite.config.js');
const PRELOAD_PATH = path.join(REPO_ROOT, 'src', 'preload', 'index.js');
const KERNEL_CANDIDATES = [
    process.env.VAULT_TEST_KERNEL,
    path.join(REPO_ROOT, 'resources', 'kernels', 'fingerprint-chromium-148.0.7778.215-win32-x64', 'ungoogled-chromium_148.0.7778.215-1.1_windows_x64', 'chrome.exe'),
    'E:/Users/Administrator/AppData/Local/Programs/外贸指纹浏览器/resources/kernels/fingerprint-chromium-148.0.7778.215-win32-x64/ungoogled-chromium_148.0.7778.215-1.1_windows_x64/chrome.exe',
    'E:/Users/Administrator/AppData/Local/Programs/外贸指纹浏览器/resources/kernels/fingerprint-chromium-148.0.7778.215-win32-x64/chrome.exe'
].filter(Boolean);
const KERNEL_PATH = KERNEL_CANDIDATES.find(candidate => fs.existsSync(candidate)) || KERNEL_CANDIDATES[0];
const INSTALLED_XRAY_PATH = 'E:/Users/Administrator/AppData/Local/Programs/外贸指纹浏览器/resources/bin/win32-x64/xray.exe';
const PACKAGED_XRAY_CANDIDATES = [
    process.env.XRAY_BIN_NEW,
    path.join(REPO_ROOT, 'dist', 'build-v186', 'win-unpacked', 'resources', 'bin', 'win32-x64', 'xray.exe'),
    path.join(REPO_ROOT, 'dist', 'win-unpacked', 'resources', 'bin', 'win32-x64', 'xray.exe'),
    path.join(REPO_ROOT, 'resources', 'bin', 'win32-x64', 'xray.exe')
].filter(Boolean);
const PACKAGED_XRAY_PATH = PACKAGED_XRAY_CANDIDATES.find(candidate => fs.existsSync(candidate)) || '';

const accountVaultModule = require('../src/main/account-vault.js');
const recycleBinModule = require('../src/main/profile-recycle-bin.js');
const localApiSecurity = require('../src/main/local-api-security.js');
const { parseTotpInput, validateTotpSecret, generateTotp, createAccountVault } = accountVaultModule;
const { createProfileRecycleBin } = recycleBinModule;

function loadProductionFingerprintModule() {
    const filePath = path.join(REPO_ROOT, 'src', 'main', 'fingerprint.js');
    const source = fs.readFileSync(filePath, 'utf8')
        .replace(/export\s*\{([^}]+)\}\s*;?\s*$/, 'module.exports = {$1};');
    const mod = { exports: {} };
    const localRequire = createRequire(filePath);
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', source);
    fn(localRequire, mod, mod.exports, filePath, path.dirname(filePath));
    return mod.exports;
}

const fingerprintModule = loadProductionFingerprintModule();

let passed = 0;
let failed = 0;
const failures = [];
const groupResults = {};
let activeGroup = 'general';

function startGroup(name) {
    activeGroup = name;
    groupResults[name] = { passed: 0, failed: 0 };
}

function check(name, condition, detail = '') {
    if (condition) {
        passed += 1;
        groupResults[activeGroup].passed += 1;
        console.log(`PASS | ${name}`);
        return true;
    }
    failed += 1;
    groupResults[activeGroup].failed += 1;
    failures.push(`[${activeGroup}] ${name}`);
    console.log(`FAIL | ${name}${detail ? ` | ${detail}` : ''}`);
    return false;
}

function equalValue(name, actual, expected) {
    return check(name, Object.is(actual, expected), `expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`);
}

function encodeBase32(buffer) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    let output = '';
    for (const byte of buffer) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            output += alphabet[(value >> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
    return output;
}

function hasBom(buffer) {
    return buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF;
}

function hasCodeComments(source) {
    const lines = String(source).split(/\r?\n/);
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return true;
        if (line.includes('<' + '!--')) return true;
        for (const token of ['//', '/*']) {
            let index = line.indexOf(token);
            while (index >= 0) {
                const before = index === 0 ? '' : line[index - 1];
                if (index === 0 || ![':', "'", '"', '`'].includes(before)) return true;
                index = line.indexOf(token, index + 1);
            }
        }
    }
    return false;
}

function extractObjectKeys(source, startMarker) {
    const startIndex = source.indexOf(startMarker);
    if (startIndex === -1) return [];
    const endIndex = source.indexOf('\n};', startIndex);
    if (endIndex === -1) return [];
    const block = source.slice(startIndex, endIndex);
    const keys = [];
    for (const match of block.matchAll(/^\s{4}([A-Za-z0-9_]+):/gm)) keys.push(match[1]);
    return keys;
}

function extractFunctionSource(fileContent, signature) {
    const startIndex = fileContent.indexOf(signature);
    assert.notEqual(startIndex, -1, `Function signature not found: ${signature}`);
    const openBraceIndex = fileContent.indexOf('{', startIndex + signature.length);
    assert.notEqual(openBraceIndex, -1, `Opening brace not found for: ${signature}`);
    let depth = 0;
    let inSingleQuote = false;
    let inDoubleQuote = false;
    let inTemplate = false;
    let escaped = false;
    for (let index = openBraceIndex; index < fileContent.length; index += 1) {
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

function loadProductionGenerateExtension(sandbox) {
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    const generateSource = extractFunctionSource(
        mainSource,
        'async function generateExtension(profilePath, fingerprint, profileName, watermarkStyle, profileId, options = {})'
    );
    return vm.runInNewContext(`(${generateSource})`, sandbox);
}

function createProductionFsBridge() {
    return {
        ensureDir: async dir => { fs.mkdirSync(dir, { recursive: true }); },
        realpath: async value => fs.realpathSync(value),
        existsSync: value => fs.existsSync(value),
        readJson: async filePath => JSON.parse(fs.readFileSync(filePath, 'utf8')),
        writeFile: async (filePath, content) => { fs.writeFileSync(filePath, String(content), 'utf8'); },
        writeJson: async (filePath, value) => { fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8'); },
        copy: async (source, destination) => { fs.copyFileSync(source, destination); },
        readdir: async dir => fs.readdirSync(dir),
        remove: async target => { fs.rmSync(target, { force: true, recursive: true }); }
    };
}

async function verifyRfcTotp() {
    startGroup('rfc6238-totp');
    const sha1Secret = encodeBase32(Buffer.from('12345678901234567890', 'utf8'));
    const sha256Secret = encodeBase32(Buffer.from('12345678901234567890123456789012', 'utf8'));
    const sha512Secret = encodeBase32(Buffer.from('1234567890123456789012345678901234567890123456789012345678901234', 'utf8'));
    equalValue('base32 helper encodes RFC SHA1 secret', sha1Secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');

    const vectors = [
        { time: 59, expected: '94287082' },
        { time: 1111111109, expected: '07081804' },
        { time: 1111111111, expected: '14050471' },
        { time: 1234567890, expected: '89005924' },
        { time: 2000000000, expected: '69279037' },
        { time: 20000000000, expected: '65353130' }
    ];
    for (const vector of vectors) {
        const generated = generateTotp(sha1Secret, vector.time * 1000, { digits: 8, period: 30, algorithm: 'SHA1' });
        equalValue(`RFC6238 SHA1 T=${vector.time}`, generated.code, vector.expected);
    }
    equalValue('RFC6238 SHA256 T=59', generateTotp(sha256Secret, 59000, { digits: 8, algorithm: 'SHA256' }).code, '46119246');
    equalValue('RFC6238 SHA512 T=59', generateTotp(sha512Secret, 59000, { digits: 8, algorithm: 'SHA512' }).code, '90693936');

    const defaultResult = generateTotp(sha1Secret, 59000);
    equalValue('default TOTP digits is 6', defaultResult.code.length, 6);
    equalValue('default TOTP period is 30', defaultResult.period, 30);
    check('default TOTP returns code and remaining seconds', /^\d{6}$/.test(defaultResult.code) && Number.isInteger(defaultResult.remainingSeconds));

    const mixedSecret = `${sha1Secret.slice(0, 16).toLowerCase()} ${sha1Secret.slice(16, 20)}-${sha1Secret.slice(20)}`;
    const mixedResult = generateTotp(mixedSecret, 59000, { digits: 8 });
    equalValue('Base32 accepts lowercase, spaces and hyphens', mixedResult.code, '94287082');
    equalValue('validateTotpSecret accepts spaced lowercase secret', validateTotpSecret(mixedSecret), true);
    equalValue('validateTotpSecret rejects invalid characters', validateTotpSecret('NOT-BASE32-SECRET!'), false);
    equalValue('validateTotpSecret rejects short secret', validateTotpSecret('GEZDGNBV'), false);
    equalValue('validateTotpSecret rejects digit characters', validateTotpSecret('11111111111111111111'), false);
    equalValue('validateTotpSecret rejects non-string input', validateTotpSecret(null), false);

    const uri = 'otpauth://totp/ACME%20Co:john.doe@email.com?secret=gezd%20gnbv-gy3t%20qojq%20gezd%20gnbv%20gy3t%20qojq&issuer=ACME%20Co&algorithm=SHA256&digits=8&period=60';
    const parsed = parseTotpInput(uri);
    equalValue('otpauth URI normalizes secret', parsed.secret, sha1Secret);
    equalValue('otpauth URI extracts issuer', parsed.issuer, 'ACME Co');
    equalValue('otpauth URI extracts account', parsed.account, 'john.doe@email.com');
    equalValue('otpauth URI extracts label', parsed.label, 'ACME Co:john.doe@email.com');
    equalValue('otpauth URI extracts digits', parsed.digits, 8);
    equalValue('otpauth URI extracts period', parsed.period, 60);
    equalValue('otpauth URI extracts algorithm', parsed.algorithm, 'SHA256');
    equalValue('otpauth URI type is totp', parsed.type, 'totp');

    const rawParsed = parseTotpInput(` ${sha1Secret.toLowerCase()} `);
    equalValue('raw Base32 parse returns normalized secret', rawParsed.secret, sha1Secret);
    equalValue('raw Base32 parse defaults to 6 digits', rawParsed.digits, 6);
    equalValue('raw Base32 parse defaults to 30 seconds', rawParsed.period, 30);
    equalValue('raw Base32 parse defaults to SHA1', rawParsed.algorithm, 'SHA1');

    const uriGenerated = generateTotp(uri.replace('SHA256', 'SHA1').replace('digits=8', 'digits=8').replace('period=60', 'period=30'), 59000);
    equalValue('generateTotp accepts otpauth URI input', uriGenerated.code, '94287082');
    equalValue('generateTotp respects URI period', uriGenerated.period, 30);

    const rejectedCases = [
        ['otpauth://hotp/Example:acct?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'UNSUPPORTED_OTP_TYPE'],
        ['otpauth://totp/Example:acct?secret=ABC', 'INVALID_TOTP_SECRET'],
        ['otpauth://totp/Example:acct?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&digits=7', 'INVALID_TOTP_DIGITS'],
        ['otpauth://totp/Example:acct?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&period=0', 'INVALID_TOTP_PERIOD'],
        ['otpauth://totp/Example:acct?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=MD5', 'INVALID_TOTP_ALGORITHM'],
        ['not-base32!', 'INVALID_TOTP_SECRET']
    ];
    for (const [input, expectedCode] of rejectedCases) {
        let errorCode = '';
        try {
            parseTotpInput(input);
        } catch (error) {
            errorCode = error?.code || '';
        }
        equalValue(`reject invalid input ${expectedCode}`, errorCode, expectedCode);
    }

    const boundaryBefore = generateTotp(sha1Secret, 29999);
    const boundaryAfter = generateTotp(sha1Secret, 30000);
    equalValue('countdown at 29999ms is 1 second', boundaryBefore.remainingSeconds, 1);
    equalValue('countdown at 30000ms resets to 30 seconds', boundaryAfter.remainingSeconds, 30);
    check('TOTP code changes at 30 second boundary', boundaryBefore.code !== boundaryAfter.code);
    equalValue('countdown at 31499ms is 29 seconds', generateTotp(sha1Secret, 31499).remainingSeconds, 29);
    const period60Before = generateTotp(sha1Secret, 59999, { period: 60 });
    const period60After = generateTotp(sha1Secret, 60000, { period: 60 });
    equalValue('period 60 countdown at 59999ms is 1 second', period60Before.remainingSeconds, 1);
    equalValue('period 60 countdown at 60000ms resets to 60 seconds', period60After.remainingSeconds, 60);
    equalValue('8 digit option keeps padding', generateTotp(sha1Secret, 59000, { digits: 8 }).code.length, 8);
}

async function verifyVaultEncryptionAndLifecycle() {
    startGroup('vault-encryption-lifecycle');
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'geekez-vault-unit-'));
    try {
        const storageDir = path.join(tempRoot, 'BrowserProfiles');
        const secret = encodeBase32(Buffer.from('GeekezVaultSecret20', 'utf8'));
        const password = 'UniquePass-98765!alpha';
        const username = 'buyer.alpha@example.test';
        const fixedNow = 1700000000000;
        const vault = createAccountVault({ storageDir, now: () => fixedNow });
        const saved = await vault.saveAccount('profile-alpha', {
            platform: 'Amazon',
            username,
            password,
            totpSecret: secret,
            totpDigits: 6,
            totpPeriod: 30,
            totpIssuer: 'Amazon',
            note: 'primary seller account'
        });
        equalValue('saveAccount returns success', saved.success, true);
        equalValue('saveAccount returns summary hasAccount', saved.summary.hasAccount, true);
        equalValue('saveAccount returns summary hasPassword', saved.summary.hasPassword, true);
        equalValue('saveAccount returns summary hasTotp', saved.summary.hasTotp, true);
        equalValue('saveAccount hides password in summary', Object.prototype.hasOwnProperty.call(saved.summary, 'password'), false);
        equalValue('saveAccount hides totpSecret in summary', Object.prototype.hasOwnProperty.call(saved.summary, 'totpSecret'), false);
        equalValue('summary platform matches input', saved.summary.platform, 'Amazon');
        equalValue('summary username matches input', saved.summary.username, username);
        equalValue('summary updatedAt uses injected clock', saved.summary.updatedAt, fixedNow);

        const vaultFile = path.join(storageDir, 'account-vault.json');
        const keyFile = path.join(storageDir, 'account-vault.key');
        check('vault file is written in storageDir', fs.existsSync(vaultFile));
        check('fallback key file is written in storageDir', fs.existsSync(keyFile));
        const rawVault = fs.readFileSync(vaultFile, 'utf8');
        check('vault file contains no plaintext password', !rawVault.includes(password));
        check('vault file contains no plaintext totpSecret', !rawVault.includes(secret) && !rawVault.includes(secret.toLowerCase()));
        check('vault file contains no plaintext username', !rawVault.includes(username));
        const parsedVault = JSON.parse(rawVault);
        const storedRecord = parsedVault.records['profile-alpha'];
        check('fallback protection mode recorded', storedRecord?.protection === 'local-aes-256-gcm');
        const cipherParts = String(storedRecord?.ciphertext || '').split(':');
        check('AES-GCM ciphertext has version, iv, tag and payload', cipherParts.length === 4 && cipherParts[0] === 'v1');
        equalValue('AES-GCM iv length is 12 bytes', Buffer.from(cipherParts[1] || '', 'base64').length, 12);
        equalValue('AES-GCM authTag length is 16 bytes', Buffer.from(cipherParts[2] || '', 'base64').length, 16);
        const keyBytes = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
        equalValue('fallback key length is 32 bytes', keyBytes.length, 32);
        equalValue('vault describes fallback protection', createAccountVault({ storageDir }).describeProtection(), 'local-aes-256-gcm');

        const details = await vault.getAccountDetails('profile-alpha');
        equalValue('details round-trip password', details.password, password);
        equalValue('details round-trip totpSecret', details.totpSecret, secret);
        equalValue('details round-trip username', details.username, username);
        equalValue('details round-trip note', details.note, 'primary seller account');
        equalValue('details round-trip issuer', details.totpIssuer, 'Amazon');
        equalValue('details round-trip digits', details.totpDigits, 6);
        equalValue('details round-trip period', details.totpPeriod, 30);

        const summaryKeys = Object.keys(await vault.getAccountSummary('profile-alpha')).sort();
        equalValue('summary keys are non-sensitive allowlist', summaryKeys.join(','), 'hasAccount,hasPassword,hasTotp,platform,profileId,updatedAt,username');
        const totpResult = await vault.getTotpCode('profile-alpha', 59000);
        equalValue('getTotpCode success', totpResult.success, true);
        equalValue('getTotpCode matches backend generateTotp', totpResult.code, generateTotp(secret, 59000).code);
        equalValue('getTotpCode returns 6 digit code', totpResult.code.length, 6);
        equalValue('getTotpCode response omits totpSecret', Object.prototype.hasOwnProperty.call(totpResult, 'totpSecret'), false);
        check('getTotpCode response serialization has no secret', !JSON.stringify(totpResult).includes(secret));
        equalValue('getTotpCode response period', totpResult.period, 30);

        const allSummaries = await vault.getAllAccountSummaries();
        equalValue('getAllAccountSummaries returns one entry', allSummaries.length, 1);
        equalValue('getAllAccountSummaries entry profile id', allSummaries[0].profileId, 'profile-alpha');
        check('getAllAccountSummaries never exposes secrets', !JSON.stringify(allSummaries).includes(password) && !JSON.stringify(allSummaries).includes(secret));

        const reopenedVault = createAccountVault({ storageDir });
        const reopenedDetails = await reopenedVault.getAccountDetails('profile-alpha');
        equalValue('reopened vault decrypts same password', reopenedDetails.password, password);
        equalValue('reopened vault decrypts same secret', reopenedDetails.totpSecret, secret);

        const loggedFragments = [];
        const originalConsole = { log: console.log, error: console.error, warn: console.warn };
        let tamperError = null;
        let restoredDetails = null;
        console.log = (...args) => loggedFragments.push(args.map(String).join(' '));
        console.error = (...args) => loggedFragments.push(args.map(String).join(' '));
        console.warn = (...args) => loggedFragments.push(args.map(String).join(' '));
        try {
            await reopenedVault.saveAccount('profile-alpha', { platform: 'Amazon', username, password: 'UpdatedPass-111!', totpSecret: secret });
            const originalVaultText = fs.readFileSync(vaultFile, 'utf8');
            const tamperedDocument = JSON.parse(originalVaultText);
            const record = tamperedDocument.records['profile-alpha'];
            const parts = record.ciphertext.split(':');
            const payloadBytes = Buffer.from(parts[3], 'base64');
            payloadBytes[0] = payloadBytes[0] ^ 0x01;
            parts[3] = payloadBytes.toString('base64');
            record.ciphertext = parts.join(':');
            fs.writeFileSync(vaultFile, JSON.stringify(tamperedDocument, null, 2), 'utf8');
            try {
                await reopenedVault.getAccountDetails('profile-alpha');
            } catch (error) {
                tamperError = error;
            }
            fs.writeFileSync(vaultFile, originalVaultText, 'utf8');
            restoredDetails = await reopenedVault.getAccountDetails('profile-alpha');
        } finally {
            console.log = originalConsole.log;
            console.error = originalConsole.error;
            console.warn = originalConsole.warn;
        }
        check('tampered ciphertext is rejected', Boolean(tamperError) && tamperError.code === 'VAULT_TAMPERED', tamperError?.code || '');
        check('tamper error message hides secrets', !String(tamperError?.message || '').includes(secret) && !String(tamperError?.message || '').includes('UpdatedPass-111!'));
        equalValue('restoring untouched ciphertext decrypts successfully', restoredDetails?.password, 'UpdatedPass-111!');
        const logOutput = loggedFragments.join('\n');
        check('vault operations write no logs', loggedFragments.length === 0, logOutput);
        check('captured diagnostics contain no secrets', !logOutput.includes(password) && !logOutput.includes(secret));

        const safeStorageDir = path.join(tempRoot, 'safe-storage');
        const mockSafeStorage = {
            isEncryptionAvailable: () => true,
            encryptString: value => Buffer.from(`MOCKSECURE:${Buffer.from(String(value), 'utf8').toString('base64')}`, 'utf8'),
            decryptString: buffer => {
                const text = Buffer.from(buffer).toString('utf8');
                if (!text.startsWith('MOCKSECURE:')) throw new Error('mock decrypt failure');
                return Buffer.from(text.slice('MOCKSECURE:'.length), 'base64').toString('utf8');
            }
        };
        const safeVault = createAccountVault({ storageDir: safeStorageDir, safeStorage: mockSafeStorage });
        equalValue('safeStorage available selects safeStorage protection', safeVault.describeProtection(), 'safeStorage');
        await safeVault.saveAccount('profile-safe', { platform: 'Google', username: 'safe@example.test', password: 'SafePass-555!', totpSecret: secret });
        const safeRaw = fs.readFileSync(path.join(safeStorageDir, 'account-vault.json'), 'utf8');
        check('safeStorage vault file has no plaintext password', !safeRaw.includes('SafePass-555!'));
        check('safeStorage vault file has no plaintext secret', !safeRaw.includes(secret));
        check('safeStorage vault records protection mode', JSON.parse(safeRaw).records['profile-safe']?.protection === 'safeStorage');
        equalValue('safeStorage decrypts account', (await safeVault.getAccountDetails('profile-safe')).password, 'SafePass-555!');

        const fallbackFromDisabledSafeStorage = createAccountVault({
            storageDir: path.join(tempRoot, 'disabled-safe-storage'),
            safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' }
        });
        equalValue('unavailable safeStorage falls back to local AES', fallbackFromDisabledSafeStorage.describeProtection(), 'local-aes-256-gcm');

        await vault.saveAccount('profile-empty', { username: 'temp-user' });
        equalValue('temporary account exists', (await vault.getAccountSummary('profile-empty')).hasAccount, true);
        const cleared = await vault.saveAccount('profile-empty', {});
        equalValue('saving empty sensitive payload deletes account', cleared.deleted, true);
        equalValue('deleted account details return null', await vault.getAccountDetails('profile-empty'), null);
        const deletedResult = await vault.deleteAccount('profile-alpha');
        equalValue('deleteAccount removes record', deletedResult.deleted, true);
        equalValue('deleted profile summary hasAccount false', (await vault.getAccountSummary('profile-alpha')).hasAccount, false);
        await vault.deleteAccount('profile-safe').catch(() => {});

        const recycleDataPath = path.join(tempRoot, 'recycle-data');
        fs.mkdirSync(recycleDataPath, { recursive: true });
        const profilesFile = path.join(recycleDataPath, 'profiles.json');
        const recycleSecret = encodeBase32(Buffer.from('RecycleVaultSecret20', 'utf8'));
        const recyclePassword = 'RecyclePass-777!';
        const lifecycleVault = createAccountVault({ storageDir: recycleDataPath });
        const seedProfiles = ['profile-a', 'profile-b', 'profile-c'].map(id => ({ id, name: id, tags: [], proxyStr: '', createdAt: 1 }));
        fs.writeFileSync(profilesFile, JSON.stringify(seedProfiles, null, 2), 'utf8');
        for (const seed of seedProfiles) {
            fs.mkdirSync(path.join(recycleDataPath, seed.id), { recursive: true });
            fs.writeFileSync(path.join(recycleDataPath, seed.id, 'data.txt'), seed.id, 'utf8');
            await lifecycleVault.saveAccount(seed.id, {
                platform: 'TikTok',
                username: `${seed.id}@example.test`,
                password: `${recyclePassword}-${seed.id}`,
                totpSecret: recycleSecret
            });
        }
        const recycleBin = createProfileRecycleBin({
            dataPath: recycleDataPath,
            profilesFile,
            retentionDays: 30,
            onProfilesPurged: async profileIds => {
                await lifecycleVault.purgeProfiles(profileIds);
            }
        });
        const softDelete = await recycleBin.deleteProfile('profile-a');
        equalValue('soft delete succeeds', softDelete.success, true);
        check('soft delete keeps vault account details', Boolean(await lifecycleVault.getAccountDetails('profile-a')));
        const recycleIndexRaw = fs.readFileSync(path.join(recycleDataPath, '.recycle-bin', 'index.json'), 'utf8');
        check('recycle metadata contains no plaintext password', !recycleIndexRaw.includes(recyclePassword));
        check('recycle metadata contains no plaintext totpSecret', !recycleIndexRaw.includes(recycleSecret));
        const profilesAfterSoftDelete = fs.readFileSync(profilesFile, 'utf8');
        check('profiles.json contains no plaintext password', !profilesAfterSoftDelete.includes(recyclePassword));
        check('profiles.json contains no plaintext totpSecret', !profilesAfterSoftDelete.includes(recycleSecret));
        const restored = await recycleBin.restoreProfile('profile-a');
        equalValue('restore succeeds', restored.success, true);
        check('restore keeps vault account details', Boolean(await lifecycleVault.getAccountDetails('profile-a')));
        await recycleBin.deleteProfile('profile-a');
        const purged = await recycleBin.purgeProfile('profile-a');
        equalValue('purge succeeds', purged.success, true);
        equalValue('purge removes vault account', await lifecycleVault.getAccountDetails('profile-a'), null);

        await recycleBin.deleteProfile('profile-b');
        const emptied = await recycleBin.emptyRecycleBin();
        equalValue('empty recycle bin succeeds', emptied.success, true);
        equalValue('empty recycle bin removes vault account', await lifecycleVault.getAccountDetails('profile-b'), null);

        const permanent = await recycleBin.deleteProfilePermanent('profile-c');
        equalValue('permanent delete succeeds', permanent.success, true);
        equalValue('permanent delete removes vault account', await lifecycleVault.getAccountDetails('profile-c'), null);
        const remainingSummaries = await lifecycleVault.getAllAccountSummaries();
        equalValue('vault has no accounts after permanent lifecycle cleanup', remainingSummaries.length, 0);

        const nonDefaultSecret = encodeBase32(Buffer.from('12345678901234567890123456789012', 'utf8'));
        const nonDefaultUri = `otpauth://totp/CustomCorp:ops@example.test?secret=${nonDefaultSecret}&issuer=CustomCorp&algorithm=SHA256&digits=8&period=60`;
        const nonDefaultVault = createAccountVault({ storageDir: path.join(tempRoot, 'non-default-totp') });
        await nonDefaultVault.saveAccount('profile-sha256', {
            platform: 'Custom',
            username: 'ops@example.test',
            password: 'NonDefaultPass!123',
            totpSecret: nonDefaultUri,
            note: 'initial note'
        });
        const beforeEditDetails = await nonDefaultVault.getAccountDetails('profile-sha256');
        equalValue('non-default TOTP digits saved as 8', beforeEditDetails.totpDigits, 8);
        equalValue('non-default TOTP period saved as 60', beforeEditDetails.totpPeriod, 60);
        equalValue('non-default TOTP algorithm saved as SHA256', beforeEditDetails.totpAlgorithm, 'SHA256');
        equalValue('non-default TOTP issuer saved as CustomCorp', beforeEditDetails.totpIssuer, 'CustomCorp');
        const expectedSha256Code = generateTotp(nonDefaultSecret, 59000, { digits: 8, period: 60, algorithm: 'SHA256' }).code;
        equalValue('non-default TOTP initial code matches RFC SHA256 8-digit', (await nonDefaultVault.getTotpCode('profile-sha256', 59000)).code, expectedSha256Code);
        await nonDefaultVault.saveAccount('profile-sha256', {
            platform: beforeEditDetails.platform,
            username: beforeEditDetails.username,
            password: beforeEditDetails.password,
            totpSecret: beforeEditDetails.totpSecret,
            note: 'edited note only'
        });
        const afterEditDetails = await nonDefaultVault.getAccountDetails('profile-sha256');
        equalValue('re-save bare Base32 preserves 8 digits', afterEditDetails.totpDigits, 8);
        equalValue('re-save bare Base32 preserves 60s period', afterEditDetails.totpPeriod, 60);
        equalValue('re-save bare Base32 preserves SHA256 algorithm', afterEditDetails.totpAlgorithm, 'SHA256');
        equalValue('re-save bare Base32 preserves issuer', afterEditDetails.totpIssuer, 'CustomCorp');
        equalValue('re-save bare Base32 updates note', afterEditDetails.note, 'edited note only');
        equalValue('re-save bare Base32 keeps identical SHA256 8-digit code', (await nonDefaultVault.getTotpCode('profile-sha256', 59000)).code, expectedSha256Code);

        const protoVault = createAccountVault({ storageDir: path.join(tempRoot, 'proto-defense') });
        for (const forbiddenId of ['__proto__', 'constructor', 'prototype']) {
            let rejectedCode = '';
            try {
                await protoVault.saveAccount(forbiddenId, { username: 'bad@example.test' });
            } catch (error) {
                rejectedCode = error?.code || '';
            }
            equalValue(`reject forbidden profile id ${forbiddenId} on save`, rejectedCode, 'INVALID_PROFILE_ID');
            let getRejectedCode = '';
            try {
                await protoVault.getAccountDetails(forbiddenId);
            } catch (error) {
                getRejectedCode = error?.code || '';
            }
            equalValue(`reject forbidden profile id ${forbiddenId} on get`, getRejectedCode, 'INVALID_PROFILE_ID');
        }

        const corruptRecordsDir = path.join(tempRoot, 'corrupt-records');
        fs.mkdirSync(corruptRecordsDir, { recursive: true });
        const corruptVaultPath = path.join(corruptRecordsDir, 'account-vault.json');
        const originalCorruptPayload = JSON.stringify({ version: 1, records: ['invalid-array'] });
        fs.writeFileSync(corruptVaultPath, originalCorruptPayload, 'utf8');
        const corruptVault = createAccountVault({ storageDir: corruptRecordsDir });
        let corruptReadCode = '';
        try {
            await corruptVault.saveAccount('profile-new', { username: 'x@example.test' });
        } catch (error) {
            corruptReadCode = error?.code || '';
        }
        equalValue('corrupt records array throws VAULT_CORRUPT instead of silent wipe', corruptReadCode, 'VAULT_CORRUPT');
        equalValue('corrupt vault file preserved untouched on disk', fs.readFileSync(corruptVaultPath, 'utf8'), originalCorruptPayload);

        const isolateDir = path.join(tempRoot, 'summary-isolation');
        const isolateVault = createAccountVault({ storageDir: isolateDir });
        await isolateVault.saveAccount('healthy-one', { platform: 'Amazon', username: 'ok@example.test', password: 'OkPassword!1' });
        await isolateVault.saveAccount('broken-one', { platform: 'Google', username: 'bad@example.test', password: 'BadPassword!1' });
        const isolateVaultPath = path.join(isolateDir, 'account-vault.json');
        const isolateDoc = JSON.parse(fs.readFileSync(isolateVaultPath, 'utf8'));
        isolateDoc.records['broken-one'].ciphertext = 'v1:AAAA:BBBB:CCCC';
        fs.writeFileSync(isolateVaultPath, JSON.stringify(isolateDoc, null, 2), 'utf8');
        const isolatedSummaries = await isolateVault.getAllAccountSummaries();
        equalValue('getAllAccountSummaries returns both healthy and degraded entries', isolatedSummaries.length, 2);
        const healthySummary = isolatedSummaries.find(item => item.profileId === 'healthy-one');
        const brokenSummary = isolatedSummaries.find(item => item.profileId === 'broken-one');
        check('healthy summary stays intact alongside corrupted record', Boolean(healthySummary && healthySummary.hasAccount === true && healthySummary.username === 'ok@example.test'));
        check('corrupted record degrades cleanly without aborting summary list', Boolean(brokenSummary && brokenSummary.corrupted === true && brokenSummary.hasAccount === false));

        const failRecycleDir = path.join(tempRoot, 'recycle-purge-error');
        fs.mkdirSync(failRecycleDir, { recursive: true });
        const failProfilesFile = path.join(failRecycleDir, 'profiles.json');
        let failClock = 1700000000000;
        const failSeeds = ['fail-purge', 'fail-empty', 'fail-perm', 'fail-expired'].map(id => ({ id, name: id, tags: [], proxyStr: '', createdAt: 1 }));
        fs.writeFileSync(failProfilesFile, JSON.stringify(failSeeds, null, 2), 'utf8');
        for (const seed of failSeeds) {
            fs.mkdirSync(path.join(failRecycleDir, seed.id), { recursive: true });
            fs.writeFileSync(path.join(failRecycleDir, seed.id, 'data.txt'), seed.id, 'utf8');
        }
        const throwingRecycleBin = createProfileRecycleBin({
            dataPath: failRecycleDir,
            profilesFile: failProfilesFile,
            retentionDays: 1,
            now: () => failClock,
            onProfilesPurged: async () => {
                throw new Error('simulated vault purge IO error');
            }
        });
        await throwingRecycleBin.deleteProfile('fail-purge');
        const failedPurge = await throwingRecycleBin.purgeProfile('fail-purge');
        equalValue('purgeProfile surfaces onProfilesPurged error as success false', failedPurge.success, false);
        equalValue('purgeProfile returns ACCOUNT_VAULT_CLEANUP_FAILED code', failedPurge.code, 'ACCOUNT_VAULT_CLEANUP_FAILED');
        check('purgeProfile includes accountCleanupError detail', String(failedPurge.accountCleanupError || '').includes('simulated vault purge IO error'));

        await throwingRecycleBin.deleteProfile('fail-empty');
        const failedEmpty = await throwingRecycleBin.emptyRecycleBin();
        equalValue('emptyRecycleBin surfaces onProfilesPurged error as success false', failedEmpty.success, false);
        equalValue('emptyRecycleBin returns ACCOUNT_VAULT_CLEANUP_FAILED code', failedEmpty.code, 'ACCOUNT_VAULT_CLEANUP_FAILED');
        check('emptyRecycleBin includes accountCleanupError detail', String(failedEmpty.accountCleanupError || '').includes('simulated vault purge IO error'));

        const failedPermanent = await throwingRecycleBin.deleteProfilePermanent('fail-perm');
        equalValue('deleteProfilePermanent surfaces onProfilesPurged error as success false', failedPermanent.success, false);
        equalValue('deleteProfilePermanent returns ACCOUNT_VAULT_CLEANUP_FAILED code', failedPermanent.code, 'ACCOUNT_VAULT_CLEANUP_FAILED');
        check('deleteProfilePermanent includes accountCleanupError detail', String(failedPermanent.accountCleanupError || '').includes('simulated vault purge IO error'));

        await throwingRecycleBin.deleteProfile('fail-expired');
        failClock += 2 * 24 * 60 * 60 * 1000;
        const failedExpiredList = await throwingRecycleBin.list();
        equalValue('expired cleanup in list surfaces onProfilesPurged error as success false', failedExpiredList.success, false);
        equalValue('expired cleanup returns ACCOUNT_VAULT_CLEANUP_FAILED code', failedExpiredList.code, 'ACCOUNT_VAULT_CLEANUP_FAILED');
        check('expired cleanup includes accountCleanupError detail', String(failedExpiredList.accountCleanupError || '').includes('simulated vault purge IO error'));

        const orphanGuardDir = path.join(tempRoot, 'recycle-expired-orphan-guard');
        fs.mkdirSync(orphanGuardDir, { recursive: true });
        const orphanProfilesFile = path.join(orphanGuardDir, 'profiles.json');
        const orphanVault = createAccountVault({ storageDir: orphanGuardDir });
        const hourMs = 60 * 60 * 1000;
        let orphanClock = 1700000000000;
        const orphanSeeds = ['expired-a', 'fresh-b', 'fresh-c'].map(id => ({ id, name: id, tags: [], proxyStr: '', createdAt: 1 }));
        fs.writeFileSync(orphanProfilesFile, JSON.stringify(orphanSeeds, null, 2), 'utf8');
        for (const seed of orphanSeeds) {
            fs.mkdirSync(path.join(orphanGuardDir, seed.id), { recursive: true });
            fs.writeFileSync(path.join(orphanGuardDir, seed.id, 'data.txt'), seed.id, 'utf8');
            await orphanVault.saveAccount(seed.id, {
                platform: 'Amazon',
                username: `${seed.id}@example.test`,
                password: `OrphanGuard!${seed.id}`,
                totpSecret: recycleSecret
            });
        }
        let failExpiredA = true;
        const orphanRecycleBin = createProfileRecycleBin({
            dataPath: orphanGuardDir,
            profilesFile: orphanProfilesFile,
            retentionDays: 1,
            now: () => orphanClock,
            onProfilesPurged: async (profileIds) => {
                if (failExpiredA && profileIds.includes('expired-a')) {
                    throw new Error('vault locked for expired-a');
                }
                await orphanVault.purgeProfiles(profileIds);
            }
        });
        await orphanRecycleBin.deleteProfile('expired-a');
        orphanClock += 12 * hourMs;
        await orphanRecycleBin.deleteProfile('fresh-b');
        await orphanRecycleBin.deleteProfile('fresh-c');
        orphanClock += 14 * hourMs;
        const purgeBWhileAFails = await orphanRecycleBin.purgeProfile('fresh-b');
        equalValue('purgeProfile fresh-b succeeds while surfacing expired-a failure', purgeBWhileAFails.success, true);
        check('purgeProfile fresh-b exposes expiredCleanupError for expired-a', String(purgeBWhileAFails.expiredCleanupError || '').includes('vault locked for expired-a'));
        check('purgeProfile fresh-b includes expired-a in expiredFailedIds', Array.isArray(purgeBWhileAFails.expiredFailedIds) && purgeBWhileAFails.expiredFailedIds.includes('expired-a'));
        equalValue('fresh-b account purged from vault', await orphanVault.getAccountDetails('fresh-b'), null);
        check('expired-a remains in vault when callback failed', Boolean(await orphanVault.getAccountDetails('expired-a')));
        const indexAfterPurgeB = JSON.parse(fs.readFileSync(path.join(orphanGuardDir, '.recycle-bin', 'index.json'), 'utf8'));
        check('expired-a stays in recycle index for retry instead of becoming orphan', indexAfterPurgeB.entries.some(entry => entry.id === 'expired-a'));

        const restoreCWhileAFails = await orphanRecycleBin.restoreProfile('fresh-c');
        equalValue('restoreProfile fresh-c succeeds while surfacing expired-a failure', restoreCWhileAFails.success, true);
        check('restoreProfile fresh-c exposes expiredCleanupError for expired-a', String(restoreCWhileAFails.expiredCleanupError || '').includes('vault locked for expired-a'));
        check('expired-a still stays in recycle index after restore fresh-c', JSON.parse(fs.readFileSync(path.join(orphanGuardDir, '.recycle-bin', 'index.json'), 'utf8')).entries.some(entry => entry.id === 'expired-a'));

        failExpiredA = false;
        const retryAfterRecovery = await orphanRecycleBin.list();
        equalValue('expired-a cleanup succeeds automatically once callback recovers', retryAfterRecovery.success, true);
        equalValue('expired-a removed from recycle index on retry', retryAfterRecovery.entries.length, 0);
        equalValue('expired-a account removed from vault on retry', await orphanVault.getAccountDetails('expired-a'), null);
    } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
    }
}

class CdpClient {
    constructor(url) {
        this.url = url;
        this.nextId = 1;
        this.pending = new Map();
        this.listeners = new Map();
        this.closed = false;
    }
    async open() {
        this.ws = new WebSocket(this.url);
        await new Promise((resolve, reject) => {
            this.ws.addEventListener('open', () => resolve(), { once: true });
            this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket connection failed')), { once: true });
        });
        this.ws.addEventListener('error', () => {
            this.rejectPending(new Error('CDP WebSocket error'));
        });
        this.ws.addEventListener('close', () => {
            this.closed = true;
            this.rejectPending(new Error('CDP WebSocket closed'));
        });
        this.ws.addEventListener('message', event => {
            try {
                const text = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
                const data = JSON.parse(text);
                if (data.id && this.pending.has(data.id)) {
                    const entry = this.pending.get(data.id);
                    this.pending.delete(data.id);
                    if (data.error) entry.reject(new Error(data.error.message || 'CDP command failed'));
                    else entry.resolve(data.result);
                    return;
                }
                if (data.method) {
                    const handlers = this.listeners.get(data.method) || [];
                    for (const handler of handlers) {
                        try {
                            handler(data.params);
                        } catch {}
                    }
                }
            } catch {}
        });
    }
    rejectPending(error) {
        for (const [id, entry] of this.pending) {
            this.pending.delete(id);
            entry.reject(error);
        }
    }
    send(method, params = {}, sessionId) {
        if (this.closed || !this.ws || this.ws.readyState !== 1) {
            return Promise.reject(new Error('CDP WebSocket is not open'));
        }
        const id = this.nextId;
        this.nextId += 1;
        const pendingPromise = new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            const payload = { id, method, params };
            if (sessionId) payload.sessionId = sessionId;
            try {
                this.ws.send(JSON.stringify(payload));
            } catch (error) {
                this.pending.delete(id);
                reject(error);
            }
        });
        pendingPromise.catch(() => {});
        return pendingPromise;
    }
    close() {
        this.closed = true;
        this.rejectPending(new Error('CDP client closed'));
        try {
            this.ws.close();
        } catch {}
    }
}

function getFreePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port;
            server.close(() => resolve(port));
        });
    });
}

async function waitForDebugger(port, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const response = await fetch(`http://127.0.0.1:${port}/json/version`);
            if (response.ok) return await response.json();
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 120));
    }
    throw new Error('Chrome remote debugging endpoint did not become ready');
}

async function waitForTarget(cdp, predicate, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const result = await cdp.send('Target.getTargets');
            const target = (result.targetInfos || []).find(predicate);
            if (target) return target;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 150));
    }
    throw new Error('Expected CDP target not found');
}

async function evaluate(cdp, sessionId, expression) {
    const result = await cdp.send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true
    }, sessionId);
    if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.text || result.exceptionDetails.exception?.description || 'Runtime.evaluate failed');
    }
    return result.result ? result.result.value : undefined;
}

async function evaluateOptional(cdp, sessionId, expression) {
    try {
        return await evaluate(cdp, sessionId, expression);
    } catch {
        return undefined;
    }
}

async function waitForDocumentComplete(cdp, sessionId, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const state = await evaluate(cdp, sessionId, 'document.readyState');
            if (state === 'complete') return;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 120));
    }
    throw new Error('Document did not finish loading');
}

async function waitForPageReady(cdp, pageSession, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const ready = await evaluate(cdp, pageSession, 'document.readyState === "complete" && Boolean(window.__baseline && Array.isArray(window.__baseline.windowKeys))');
            if (ready === true) return;
        } catch {}
        await new Promise(resolve => setTimeout(resolve, 120));
    }
    throw new Error('Test page did not finish loading');
}

function requestJson(port, requestPath, options = {}) {
    const method = options.method || 'POST';
    const headers = { ...(options.headers || {}) };
    const body = options.body === undefined ? '' : String(options.body);
    if (method === 'POST') {
        headers['Content-Type'] = headers['Content-Type'] || 'application/json';
        headers['Content-Length'] = Buffer.byteLength(body);
    }
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                let json = null;
                try {
                    json = JSON.parse(text);
                } catch {}
                resolve({ status: res.statusCode, text, json });
            });
        });
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

function createRealKernelPageHtml() {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Account Vault Guard Real Kernel Test</title>
</head>
<body>
<input id="plain" type="text">
<input id="controlled" type="text">
<script>
window.__logs = {};
function attachLog(name, element) {
    const log = { keydown: [], beforeinput: [], input: [], keyup: [], inputValues: [] };
    window.__logs[name] = log;
    element.addEventListener('keydown', event => { log.keydown.push(event.key); });
    element.addEventListener('beforeinput', event => { log.beforeinput.push({ data: event.data, inputType: event.inputType }); });
    element.addEventListener('input', event => {
        log.input.push({ data: event.data, inputType: event.inputType });
        log.inputValues.push(element.value !== undefined ? element.value : element.textContent);
    });
    element.addEventListener('keyup', event => { log.keyup.push(event.key); });
    return log;
}
attachLog('plain', document.getElementById('plain'));
const controlled = document.getElementById('controlled');
const nativeValueDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
let trackedControlledValue = '';
Object.defineProperty(controlled, 'value', {
    configurable: true,
    get() { return nativeValueDescriptor.get.call(this); },
    set(value) {
        trackedControlledValue = String(value);
        nativeValueDescriptor.set.call(this, value);
    }
});
window.__logs.controlledModel = [];
attachLog('controlled', controlled);
controlled.addEventListener('input', () => {
    if (trackedControlledValue !== controlled.value) {
        trackedControlledValue = controlled.value;
        window.__logs.controlledModel.push(trackedControlledValue);
    }
});
window.__baseline = {};
document.addEventListener('DOMContentLoaded', () => {
    window.__baseline = {
        html: document.documentElement.outerHTML,
        windowKeys: Object.getOwnPropertyNames(window).sort(),
        functionToString: Function.prototype.toString.toString(),
        inputProto: Object.getOwnPropertyNames(HTMLInputElement.prototype).sort(),
        styleSheets: document.styleSheets.length
    };
});
</script>
</body>
</html>`;
}

async function verifyRealKernelGuardFlow() {
    startGroup('real-kernel-guard-flow');
    if (!fs.existsSync(KERNEL_PATH)) {
        check('real kernel executable exists', false, KERNEL_PATH);
        return;
    }
    check('real kernel executable exists', true, KERNEL_PATH);
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'geekez-2fa-vault-e2e-'));
    const profileDir = path.join(tempRoot, 'profile');
    const extensionDir = path.join(tempRoot, 'extension');
    const vaultStorageDir = path.join(tempRoot, 'BrowserProfiles');
    fs.mkdirSync(profileDir, { recursive: true });
    fs.mkdirSync(extensionDir, { recursive: true });
    const testHtml = createRealKernelPageHtml();
    let pageServer = null;
    let apiServer = null;
    let chromeProcess = null;
    let cdp = null;
    const apiRequestLog = [];
    const apiResponseLog = [];
    let lastTotpIssued = null;
    try {
        const vaultSecret = encodeBase32(Buffer.from('GeekezGuardTotpKey20', 'utf8'));
        const vaultUsername = 'guard.user@example.test';
        const vaultPassword = 'GuardPass!24680';
        const legacyPassword = 'LegacyStoredPassword!999';
        const legacyTotpSecret = encodeBase32(Buffer.from('LegacyGuardTotpKey20', 'utf8'));
        const profileId = 'e2e-profile';
        const seededLegacyPasswords = [{
            id: 'legacy-pw-1',
            name: 'Legacy Seller Portal',
            url: 'https://seller.example.test/login',
            origin: 'https://seller.example.test',
            username: 'legacy.seller@example.test',
            password: legacyPassword,
            notes: 'legacy note',
            twoFactorEnabled: true,
            twoFactorSecret: legacyTotpSecret
        }];
        const seededPasskeys = [{
            credentialId: 'pk-cred-1',
            rpId: 'passkey.example.test',
            userName: 'pk.user@example.test',
            userDisplayName: 'Passkey Seller',
            signCount: 3
        }];
        const vault = createAccountVault({ storageDir: vaultStorageDir });
        await vault.saveAccount(profileId, {
            platform: 'Google',
            username: vaultUsername,
            password: vaultPassword,
            totpSecret: vaultSecret,
            totpDigits: 6,
            totpPeriod: 30,
            totpIssuer: 'Google'
        });
        const vaultFileRaw = fs.readFileSync(path.join(vaultStorageDir, 'account-vault.json'), 'utf8');
        check('real kernel vault file has no plaintext password', !vaultFileRaw.includes(vaultPassword));
        check('real kernel vault file has no plaintext totpSecret', !vaultFileRaw.includes(vaultSecret));

        const extensionOrigin = localApiSecurity.extensionOriginForPath(fs.realpathSync(extensionDir));
        const apiToken = localApiSecurity.createApiToken();
        const handleApiRequest = async (request, response) => {
            localApiSecurity.setJsonSecurityHeaders(response);
            const origin = localApiSecurity.getRequestOrigin(request);
            if (request.method === 'OPTIONS') {
                if (!localApiSecurity.isAllowedInternalPreflight(request, [extensionOrigin])) {
                    localApiSecurity.sendForbidden(response);
                    return;
                }
                localApiSecurity.setInternalCorsHeaders(response, origin);
                response.writeHead(204);
                response.end();
                return;
            }
            const authorization = localApiSecurity.authorizeLocalRequest(request, apiToken, {
                allowChromeExtension: true,
                extensionOrigin
            });
            if (!authorization.ok) {
                apiRequestLog.push({ path: request.url, authorized: false, status: 403 });
                localApiSecurity.sendForbidden(response);
                return;
            }
            localApiSecurity.setInternalCorsHeaders(response, origin);
            let requestUrl;
            try {
                requestUrl = new URL(request.url, 'http://127.0.0.1');
            } catch {
                localApiSecurity.sendForbidden(response);
                return;
            }
            const sendJson = (status, payload) => {
                const text = JSON.stringify(payload);
                apiResponseLog.push({ path: requestUrl.pathname, status, text });
                response.writeHead(status);
                response.end(text);
            };
            if (request.method !== 'POST') return sendJson(404, { success: false, error: 'Not Found' });
            let data;
            try {
                data = JSON.parse(await localApiSecurity.readRequestBody(request, 256 * 1024) || '{}');
            } catch (error) {
                return sendJson(400, { success: false, error: error.message });
            }
            if (data.profileId !== profileId) return sendJson(403, { success: false, error: 'Forbidden' });
            if (requestUrl.pathname === '/api/passwords/list') {
                apiRequestLog.push({ path: requestUrl.pathname, authorized: true, status: 200 });
                return sendJson(200, { success: true, passwords: seededLegacyPasswords, snapshotRevision: 'e2e-revision' });
            }
            if (requestUrl.pathname === '/api/passwords/sync') {
                apiRequestLog.push({ path: requestUrl.pathname, authorized: true, status: 200 });
                return sendJson(200, { success: true, count: Array.isArray(data.passwords) ? data.passwords.length : 0 });
            }
            if (requestUrl.pathname === '/api/passkeys/manage') {
                apiRequestLog.push({ path: requestUrl.pathname, authorized: true, status: 200, action: data.action });
                return sendJson(200, { success: true, enabled: true, credentials: seededPasskeys, pages: [] });
            }
            if (requestUrl.pathname === '/generate-totp') {
                const now = Date.now();
                const generated = generateTotp(data.secret, now, { digits: 6, period: 30, algorithm: 'SHA1' });
                const expiresAt = (Math.floor(now / 30000) + 1) * 30 * 1000;
                apiRequestLog.push({ path: requestUrl.pathname, authorized: true, status: 200 });
                return sendJson(200, { success: true, code: generated.code, expiresAt });
            }
            if (requestUrl.pathname === '/api/account-vault/guard-totp') {
                const issuedAt = Date.now();
                const result = await vault.getTotpCode(profileId);
                if (!result.success) return sendJson(404, { success: false, code: result.code, error: result.code });
                lastTotpIssued = { code: result.code, issuedAt, issuedAtAfter: Date.now() };
                apiRequestLog.push({ path: requestUrl.pathname, authorized: true, status: 200, issuedAt });
                return sendJson(200, result);
            }
            if (requestUrl.pathname === '/api/account-vault/guard-credential') {
                const field = data.field === 'username' ? 'username' : (data.field === 'password' ? 'password' : '');
                if (!field) return sendJson(400, { success: false, code: 'INVALID_FIELD', error: 'INVALID_FIELD' });
                const details = await vault.getAccountDetails(profileId);
                const value = details ? String(details[field] || '') : '';
                if (!value) {
                    const code = field === 'username' ? 'NO_USERNAME' : 'NO_PASSWORD';
                    return sendJson(404, { success: false, code, error: code });
                }
                apiRequestLog.push({ path: requestUrl.pathname, authorized: true, status: 200, field });
                return sendJson(200, { success: true, field, value });
            }
            return sendJson(404, { success: false, error: 'Not Found' });
        };
        apiServer = http.createServer((request, response) => {
            request.on('error', () => {});
            response.on('error', () => {});
            Promise.resolve()
                .then(() => handleApiRequest(request, response))
                .catch(() => {
                    try {
                        if (!response.headersSent) {
                            response.writeHead(500);
                            response.end(JSON.stringify({ success: false, error: 'Internal Server Error' }));
                            return;
                        }
                        response.end();
                    } catch {}
                });
        });
        apiServer.on('clientError', (error, socket) => {
            try {
                socket.destroy();
            } catch {}
        });
        await new Promise((resolve, reject) => {
            apiServer.once('error', reject);
            apiServer.listen(0, '127.0.0.1', resolve);
        });
        apiServer.on('error', () => {});
        const apiPort = apiServer.address().port;
        const productionGuardSources = {
            guardBackground: fs.readFileSync(BACKGROUND_PATH, 'utf8'),
            guardPasswordContent: fs.readFileSync(CONTENT_PW_PATH, 'utf8'),
            guardHumanTypingContent: fs.readFileSync(CONTENT_PATH, 'utf8'),
            guardPopupHtml: fs.readFileSync(POPUP_HTML_PATH, 'utf8'),
            guardPopupScript: fs.readFileSync(POPUP_JS_PATH, 'utf8')
        };
        const generateExtension = loadProductionGenerateExtension({
            fs: createProductionFsBridge(),
            path,
            passkeyRuntimes: new Map([[profileId, { token: apiToken }]]),
            extensionOriginForPath: localApiSecurity.extensionOriginForPath,
            DATA_PATH: tempRoot,
            internalApiPort: apiPort,
            readSettingsSync: () => ({ humanTypingSpeed: 'fast' }),
            getInjectScript: fingerprintModule.getInjectScript,
            ...productionGuardSources,
            require: { resolve: () => JSQR_PATH }
        });
        const generatedExtensionDir = await generateExtension(
            tempRoot,
            fingerprintModule.generateFingerprint(),
            'E2E Vault',
            'off',
            profileId,
            { windowIndex: 1, nativeFingerprintEngine: true }
        );
        equalValue('production generateExtension writes into extension directory', path.resolve(generatedExtensionDir), path.resolve(extensionDir));
        const manifest = JSON.parse(fs.readFileSync(path.join(extensionDir, 'manifest.json'), 'utf8'));
        check('real kernel extension manifest has no declarativeNetRequest', !JSON.stringify(manifest).includes('declarativeNetRequest'));
        check('production manifest keeps four permissions', Array.isArray(manifest.permissions) && manifest.permissions.length === 4, JSON.stringify(manifest.permissions));
        check('production manifest registers production guard files', JSON.stringify(manifest.content_scripts || []).includes('content-human-typing.js') &&
            JSON.stringify(manifest.content_scripts || []).includes('content_pw.js') && manifest.background?.service_worker === 'background.js');
        check('production extension writes real guard background', fs.readFileSync(path.join(extensionDir, 'background.js'), 'utf8') === productionGuardSources.guardBackground);
        check('production extension writes real guard password content', fs.readFileSync(path.join(extensionDir, 'content_pw.js'), 'utf8') === productionGuardSources.guardPasswordContent);
        check('production extension writes real guard human typing content', fs.readFileSync(path.join(extensionDir, 'content-human-typing.js'), 'utf8') === productionGuardSources.guardHumanTypingContent);
        check('production extension writes real guard popup html', fs.readFileSync(path.join(extensionDir, 'popup.html'), 'utf8') === productionGuardSources.guardPopupHtml);
        check('production extension writes real guard popup script', fs.readFileSync(path.join(extensionDir, 'popup.js'), 'utf8') === productionGuardSources.guardPopupScript);
        const productionContentScript = fs.readFileSync(path.join(extensionDir, 'content.js'), 'utf8');
        check('production extension writes non-empty MAIN inject script', productionContentScript.trim().length > 0 && productionContentScript !== 'void 0;\n');
        check('production MAIN inject script comes from production fingerprint module', productionContentScript.includes('geekez-watermark'));
        check('production extension copies jsqr', fs.existsSync(path.join(extensionDir, 'jsqr.js')));
        const guardConfig = JSON.parse(fs.readFileSync(path.join(extensionDir, 'guard-config.json'), 'utf8'));
        equalValue('production guard config profile id', guardConfig.profileId, profileId);
        equalValue('production guard config api port', guardConfig.apiPort, apiPort);
        equalValue('production guard config api token', guardConfig.apiToken, apiToken);
        equalValue('production guard config window index', guardConfig.windowIndex, 1);
        equalValue('production guard config profile name', guardConfig.profileName, 'E2E Vault');
        equalValue('production guard config enables account vault', guardConfig.accountVaultAvailable, true);
        equalValue('production guard config human typing speed', guardConfig.humanTypingSpeed, 'fast');
        const guardConfigText = JSON.stringify(guardConfig);
        check('real kernel guard config omits passwords array', !Object.prototype.hasOwnProperty.call(guardConfig, 'passwords'));
        check('real kernel guard config has no plaintext password', !guardConfigText.includes(vaultPassword) && !guardConfigText.includes(legacyPassword));
        check('real kernel guard config has no plaintext totpSecret', !guardConfigText.includes(vaultSecret) && !guardConfigText.includes(legacyTotpSecret));

        const unauthorizedNoToken = await requestJson(apiPort, '/api/account-vault/guard-totp', {
            body: JSON.stringify({ profileId })
        });
        check('guard API rejects request without bearer token', [401, 403].includes(unauthorizedNoToken.status), `status=${unauthorizedNoToken.status}`);
        check('guard API unauthorized body has no secret', !unauthorizedNoToken.text.includes(vaultSecret));
        const unauthorizedWrongToken = await requestJson(apiPort, '/api/account-vault/guard-totp', {
            headers: { Authorization: 'Bearer wrong-token' },
            body: JSON.stringify({ profileId })
        });
        check('guard API rejects request with wrong bearer token', [401, 403].includes(unauthorizedWrongToken.status), `status=${unauthorizedWrongToken.status}`);
        const unauthorizedEvilOrigin = await requestJson(apiPort, '/api/account-vault/guard-totp', {
            headers: { Authorization: `Bearer ${apiToken}`, Origin: 'http://evil.example' },
            body: JSON.stringify({ profileId })
        });
        check('guard API rejects unknown web origin even with token', [401, 403].includes(unauthorizedEvilOrigin.status), `status=${unauthorizedEvilOrigin.status}`);
        const authorizedApi = await requestJson(apiPort, '/api/account-vault/guard-totp', {
            headers: { Authorization: `Bearer ${apiToken}` },
            body: JSON.stringify({ profileId })
        });
        equalValue('authenticated guard API returns 200', authorizedApi.status, 200);
        equalValue('authenticated guard API returns success', authorizedApi.json?.success, true);
        check('authenticated guard API returns six digit code', /^\d{6}$/.test(String(authorizedApi.json?.code || '')));
        check('authenticated guard API response contains no totpSecret', !authorizedApi.text.includes('totpSecret') && !authorizedApi.text.includes(vaultSecret));
        const apiCodeMatchesBackend = [authorizedApi.json?.code === generateTotp(vaultSecret, Date.now()).code,
            authorizedApi.json?.code === generateTotp(vaultSecret, Date.now() - 1000).code].some(Boolean);
        check('authenticated guard API code matches backend generateTotp', apiCodeMatchesBackend, `code=${authorizedApi.json?.code}`);
        const authorizedPassword = await requestJson(apiPort, '/api/account-vault/guard-credential', {
            headers: { Authorization: `Bearer ${apiToken}` },
            body: JSON.stringify({ profileId, field: 'password' })
        });
        equalValue('authenticated credential API returns password value', authorizedPassword.json?.value, vaultPassword);
        check('credential API response contains no totpSecret', !authorizedPassword.text.includes('totpSecret') && !authorizedPassword.text.includes(vaultSecret));

        pageServer = http.createServer((request, response) => {
            request.on('error', () => {});
            response.on('error', () => {});
            try {
                if (request.url === '/test.html') {
                    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
                    response.end(testHtml);
                    return;
                }
                response.writeHead(404, { 'Content-Type': 'text/plain' });
                response.end('not found');
            } catch {}
        });
        pageServer.on('clientError', (error, socket) => {
            try {
                socket.destroy();
            } catch {}
        });
        await new Promise(resolve => pageServer.listen(0, '127.0.0.1', resolve));
        pageServer.on('error', () => {});
        const pagePort = pageServer.address().port;
        const pageUrl = `http://127.0.0.1:${pagePort}/test.html`;
        const debugPort = await getFreePort();
        const chromeArgs = [
            '--headless=new',
            `--remote-debugging-port=${debugPort}`,
            `--user-data-dir=${profileDir}`,
            `--load-extension=${extensionDir}`,
            `--disable-extensions-except=${extensionDir}`,
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-background-networking',
            '--disable-background-timer-throttling',
            '--disable-component-update',
            '--disable-sync',
            '--disable-gpu',
            '--no-sandbox',
            '--window-size=1024,768',
            pageUrl
        ];
        chromeProcess = spawn(KERNEL_PATH, chromeArgs, { stdio: 'ignore', windowsHide: true });
        chromeProcess.on('error', () => {});
        const versionInfo = await waitForDebugger(debugPort, 20000);
        cdp = new CdpClient(versionInfo.webSocketDebuggerUrl);
        await cdp.open();
        const pageTarget = await waitForTarget(cdp, target => target.type === 'page' && target.url.startsWith(`http://127.0.0.1:${pagePort}/`), 15000);
        const workerTarget = await waitForTarget(cdp, target => target.type === 'service_worker' && target.url.startsWith('chrome-extension://'), 15000);
        const pageAttach = await cdp.send('Target.attachToTarget', { targetId: pageTarget.targetId, flatten: true });
        const workerAttach = await cdp.send('Target.attachToTarget', { targetId: workerTarget.targetId, flatten: true });
        const pageSession = pageAttach.sessionId;
        const workerSession = workerAttach.sessionId;
        await waitForPageReady(cdp, pageSession, 15000);
        await new Promise(resolve => setTimeout(resolve, 900));

        const baselineCheck = await evaluate(cdp, pageSession, `(() => {
            const baseline = window.__baseline;
            const currentKeys = Object.getOwnPropertyNames(window).sort();
            const addedKeys = currentKeys.filter(key => !baseline.windowKeys.includes(key));
            const removedKeys = baseline.windowKeys.filter(key => !currentKeys.includes(key));
            const currentHtml = document.documentElement.outerHTML;
            return {
                htmlSame: currentHtml === baseline.html,
                windowKeysSame: JSON.stringify(currentKeys) === JSON.stringify(baseline.windowKeys),
                functionToStringSame: Function.prototype.toString.toString() === baseline.functionToString,
                inputProtoSame: JSON.stringify(Object.getOwnPropertyNames(HTMLInputElement.prototype).sort()) === JSON.stringify(baseline.inputProto),
                styleSheetsSame: document.styleSheets.length === baseline.styleSheets,
                hasWatermark: Boolean(document.querySelector('#geekez-watermark')),
                hasStatusNode: Boolean(document.querySelector('[role="status"]')),
                addedKeys,
                removedKeys
            };
        })()`);
        check('real kernel pre-trigger DOM unchanged', baselineCheck.htmlSame === true);
        check('real kernel pre-trigger zero watermark node', baselineCheck.hasWatermark === false);
        check('real kernel pre-trigger zero overlay status node', baselineCheck.hasStatusNode === false);
        check('real kernel pre-trigger window keys unchanged', baselineCheck.windowKeysSame === true, JSON.stringify({ added: baselineCheck.addedKeys, removed: baselineCheck.removedKeys }));
        check('real kernel pre-trigger Function.prototype.toString unchanged', baselineCheck.functionToStringSame === true);
        check('real kernel pre-trigger input prototype unchanged', baselineCheck.inputProtoSame === true);
        check('real kernel pre-trigger CSS unchanged', baselineCheck.styleSheetsSame === true);
        const pageHtmlBefore = await evaluate(cdp, pageSession, 'document.documentElement.outerHTML');
        check('real kernel page DOM contains no vault password before trigger', !pageHtmlBefore.includes(vaultPassword));
        check('real kernel page DOM contains no vault totpSecret before trigger', !pageHtmlBefore.includes(vaultSecret));

        const triggerGuardMenu = async (menuItemId) => {
            const expression = `(async () => {
                const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
                const allTabs = tabs.length ? tabs : await chrome.tabs.query({});
                const tab = allTabs.find(item => typeof item.id === 'number');
                if (!tab) return { success: false, reason: 'tab-not-found', tabCount: allTabs.length };
                try {
                    await handleAccountVaultMenuClick(${JSON.stringify(menuItemId)}, { frameId: 0 }, tab);
                    return { success: true, tabId: tab.id };
                } catch (error) {
                    return { success: false, error: String(error && error.message ? error.message : error) };
                }
            })()`;
            return await evaluate(cdp, workerSession, expression);
        };

        const focusInput = async (inputId) => {
            await evaluate(cdp, pageSession, `document.getElementById(${JSON.stringify(inputId)}).focus()`);
        };

        const waitForInputValue = async (inputId, expected, timeoutMs = 4000) => {
            const deadline = Date.now() + timeoutMs;
            let value;
            while (Date.now() < deadline) {
                value = await evaluateOptional(cdp, pageSession, `document.getElementById(${JSON.stringify(inputId)}).value`);
                if (value === expected) return value;
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            return await evaluateOptional(cdp, pageSession, `document.getElementById(${JSON.stringify(inputId)}).value`);
        };

        await focusInput('plain');
        const plainTrigger = await triggerGuardMenu('geekez_fill_totp');
        check('guard menu handler triggers for plain input', plainTrigger?.success === true, JSON.stringify(plainTrigger));
        check('guard fetch issued TOTP code', Boolean(lastTotpIssued && /^\d{6}$/.test(lastTotpIssued.code)));
        const plainValue = await waitForInputValue('plain', lastTotpIssued?.code || '');
        equalValue('real kernel plain input receives exact 6 digit TOTP code', plainValue, lastTotpIssued?.code || '');
        const plainLog = await evaluate(cdp, pageSession, 'window.__logs.plain');
        equalValue('real kernel plain input keydown per typed digit', plainLog.keydown.length, String(lastTotpIssued?.code || '').length);
        equalValue('real kernel plain input event per typed digit', plainLog.input.length, String(lastTotpIssued?.code || '').length);
        check('guard issued TOTP matches backend generateTotp at issue time', Boolean(lastTotpIssued) && (
            lastTotpIssued.code === generateTotp(vaultSecret, lastTotpIssued.issuedAt).code ||
            lastTotpIssued.code === generateTotp(vaultSecret, lastTotpIssued.issuedAtAfter || lastTotpIssued.issuedAt).code
        ));

        await focusInput('controlled');
        const controlledTrigger = await triggerGuardMenu('geekez_fill_totp');
        check('guard menu handler triggers for controlled input', controlledTrigger?.success === true, JSON.stringify(controlledTrigger));
        const expectedControlledCode = lastTotpIssued?.code || '';
        const controlledValue = await waitForInputValue('controlled', expectedControlledCode);
        equalValue('real kernel controlled input receives exact 6 digit TOTP code', controlledValue, expectedControlledCode);
        const controlledLog = await evaluate(cdp, pageSession, 'window.__logs.controlled');
        const controlledModel = await evaluate(cdp, pageSession, 'window.__logs.controlledModel');
        equalValue('real kernel controlled input event per typed digit', controlledLog.input.length, expectedControlledCode.length);
        check('real kernel controlled input listener receives every digit', controlledModel.length === expectedControlledCode.length &&
            controlledModel.every((value, index) => value === expectedControlledCode.slice(0, index + 1)), JSON.stringify(controlledModel));

        await evaluate(cdp, pageSession, 'document.getElementById("plain").value = ""');
        await focusInput('plain');
        const usernameTrigger = await triggerGuardMenu('geekez_type_username');
        check('guard menu handler triggers username typing', usernameTrigger?.success === true, JSON.stringify(usernameTrigger));
        const typedUsername = await waitForInputValue('plain', vaultUsername);
        equalValue('real kernel guard types vault username', typedUsername, vaultUsername);

        await evaluate(cdp, pageSession, 'document.getElementById("controlled").value = ""');
        await focusInput('controlled');
        const passwordTrigger = await triggerGuardMenu('geekez_type_password');
        check('guard menu handler triggers password typing', passwordTrigger?.success === true, JSON.stringify(passwordTrigger));
        const typedPassword = await waitForInputValue('controlled', vaultPassword);
        equalValue('real kernel guard types vault password', typedPassword, vaultPassword);

        const extensionId = (() => {
            try {
                return new URL(String(workerTarget.url || '')).host;
            } catch {
                return '';
            }
        })();
        check('real kernel extension id resolved for popup test', Boolean(extensionId), String(workerTarget.url || ''));
        const popupUrl = `chrome-extension://${extensionId}/popup.html`;
        const popupCreated = await cdp.send('Target.createTarget', { url: popupUrl });
        const popupTarget = await waitForTarget(cdp, target => target.type === 'page' && target.url === popupUrl, 10000);
        const popupAttach = await cdp.send('Target.attachToTarget', { targetId: popupTarget.targetId, flatten: true });
        const popupSession = popupAttach.sessionId;
        await waitForDocumentComplete(cdp, popupSession, 10000);
        const popupDeadline = Date.now() + 8000;
        let popupState = null;
        while (Date.now() < popupDeadline) {
            popupState = await evaluateOptional(cdp, popupSession, `(() => {
                const bar = document.getElementById('vaultTotpBar');
                const code = document.getElementById('vaultTotpCode')?.textContent?.trim() || '';
                const countdown = document.getElementById('vaultTotpCountdown')?.textContent?.trim() || '';
                const badge = document.getElementById('windowBadge')?.textContent?.trim() || '';
                const name = document.getElementById('windowProfileName')?.textContent?.trim() || '';
                if (!bar || bar.hidden || !/^\\d{6}$/.test(code)) return null;
                return { code, countdown, badge, name, html: document.documentElement.outerHTML };
            })()`);
            if (popupState) break;
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        check('guard popup displays window badge alongside 2FA bar', Boolean(popupState && popupState.badge === '#1' && popupState.name === 'E2E Vault'), JSON.stringify(popupState ? { badge: popupState.badge, name: popupState.name } : null));
        check('guard popup displays live 6 digit TOTP code and countdown', Boolean(popupState && /^\d{6}$/.test(popupState.code) && /^\d+s$/.test(popupState.countdown)), JSON.stringify(popupState ? { code: popupState.code, countdown: popupState.countdown } : null));
        check('guard popup DOM never contains plaintext password or totpSecret', Boolean(popupState && !popupState.html.includes(vaultPassword) && !popupState.html.includes(vaultSecret) && !popupState.html.includes(legacyPassword) && !popupState.html.includes(legacyTotpSecret)));
        const legacyPasswordDeadline = Date.now() + 6000;
        let legacyPopupState = null;
        while (Date.now() < legacyPasswordDeadline) {
            legacyPopupState = await evaluateOptional(cdp, popupSession, `(() => {
                const count = document.getElementById('count')?.textContent?.trim() || '';
                const itemName = document.querySelector('#list .item-name')?.textContent?.trim() || '';
                const itemUser = document.querySelector('#list .item-user')?.textContent?.trim() || '';
                if (!itemName) return null;
                return { count, itemName, itemUser };
            })()`);
            if (legacyPopupState) break;
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        check('guard popup loads legacy passwords via authenticated internal API', Boolean(legacyPopupState && legacyPopupState.itemName === 'Legacy Seller Portal' && legacyPopupState.itemUser === 'legacy.seller@example.test'), JSON.stringify(legacyPopupState));
        await evaluate(cdp, popupSession, `(() => {
            const buttons = Array.from(document.querySelectorAll('#list .actions button'));
            const viewButton = buttons.find(btn => btn.textContent.trim() === '查看验证码');
            if (viewButton) viewButton.click();
        })()`);
        const legacyTotpDeadline = Date.now() + 5000;
        let legacyTotpCode = '';
        while (Date.now() < legacyTotpDeadline) {
            legacyTotpCode = await evaluateOptional(cdp, popupSession, 'document.querySelector("#list .code-value")?.textContent?.trim() || ""') || '';
            if (/^\d{6}$/.test(legacyTotpCode)) break;
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        check('guard popup legacy password 2FA code renders via authenticated API', /^\d{6}$/.test(legacyTotpCode), legacyTotpCode);
        await evaluate(cdp, popupSession, 'document.getElementById("passkeyTab").click()');
        const passkeyDeadline = Date.now() + 5000;
        let passkeyPopupState = null;
        while (Date.now() < passkeyDeadline) {
            passkeyPopupState = await evaluateOptional(cdp, popupSession, `(() => {
                const site = document.querySelector('#passkeyCredentials .passkey-entry-site')?.textContent?.trim() || '';
                const name = document.querySelector('#passkeyCredentials .passkey-entry-name')?.textContent?.trim() || '';
                if (!site) return null;
                return { name, site };
            })()`);
            if (passkeyPopupState) break;
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        check('guard popup Passkey view loads credentials alongside 2FA bar', Boolean(passkeyPopupState && passkeyPopupState.name === 'Passkey Seller' && passkeyPopupState.site.includes('passkey.example.test')), JSON.stringify(passkeyPopupState));
        await evaluate(cdp, popupSession, 'document.getElementById("passwordTab").click()');
        await evaluate(cdp, pageSession, 'document.getElementById("plain").value = ""; document.getElementById("plain").focus();');
        await evaluate(cdp, popupSession, 'document.getElementById("vaultTotpFill").click()');
        const popupFilledValue = await waitForInputValue('plain', popupState?.code || '', 8000);
        equalValue('guard popup fill button types live 6 digit TOTP into focused page input', popupFilledValue, popupState?.code || '');
        await vault.deleteAccount(profileId);
        await evaluateOptional(cdp, popupSession, 'location.reload()');
        await new Promise(resolve => setTimeout(resolve, 700));
        await waitForDocumentComplete(cdp, popupSession, 10000);
        const unboundDeadline = Date.now() + 6000;
        let unboundPopupHidden = false;
        while (Date.now() < unboundDeadline) {
            const hidden = await evaluateOptional(cdp, popupSession, 'Boolean(document.getElementById("vaultTotpBar")?.hidden)');
            if (hidden === true) {
                unboundPopupHidden = true;
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        check('guard popup hides 2FA bar cleanly when profile has no bound 2FA', unboundPopupHidden === true);
        await cdp.send('Target.closeTarget', { targetId: popupCreated.targetId }).catch(() => {});

        const afterHtml = await evaluate(cdp, pageSession, 'document.documentElement.outerHTML');
        check('real kernel page DOM never contains totpSecret after guard flow', !afterHtml.includes(vaultSecret));
        const allResponsesText = apiResponseLog.map(item => item.text).join('\n');
        check('guard API responses never contain plaintext totpSecret', !allResponsesText.includes(vaultSecret));
        const authorizedTotpRequests = apiRequestLog.filter(item => item.path === '/api/account-vault/guard-totp' && item.authorized === true);
        check('guard background called authenticated TOTP endpoint', authorizedTotpRequests.length >= 2);
        const unauthorizedRequests = apiRequestLog.filter(item => item.authorized === false);
        check('guard API recorded rejected unauthenticated requests', unauthorizedRequests.length >= 3, `count=${unauthorizedRequests.length}`);
    } finally {
        if (cdp) cdp.close();
        if (chromeProcess) {
            if (process.platform === 'win32') {
                spawnSync('taskkill', ['/PID', String(chromeProcess.pid), '/T', '/F'], { stdio: 'ignore' });
            } else {
                try {
                    chromeProcess.kill('SIGKILL');
                } catch {}
            }
        }
        if (pageServer) await new Promise(resolve => pageServer.close(resolve));
        if (apiServer) await new Promise(resolve => apiServer.close(resolve));
        await new Promise(resolve => setTimeout(resolve, 500));
        fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
        check('real kernel temporary directory cleaned', !fs.existsSync(tempRoot));
    }
}

function extractVueScript(source, filePath) {
    const match = String(source).match(/<script(?:\s+setup)?[^>]*>([\s\S]*?)<\/script>/);
    assert.ok(match, `script block not found in ${filePath}`);
    return match[1];
}

async function verifyCreateProfileRollbackBehavior(createModalSource) {
    startGroup('create-profile-rollback-behavior');
    const rollbackSource = extractFunctionSource(createModalSource, 'const rollbackCreatedProfiles = async () =>');
    const runRollback = async (deleteImpl, firstCreatedProfile, createdProfiles) => {
        const deleteCalls = [];
        const sandbox = {
            profileService: {
                deleteProfile: async (id, options) => {
                    deleteCalls.push({ id, options });
                    return await deleteImpl(id, options);
                }
            },
            profileStore: { loadProfiles: async () => ({ success: true }) },
            firstCreatedProfile,
            createdProfiles
        };
        const rollbackCreatedProfiles = vm.runInNewContext(`(() => { ${rollbackSource}; return rollbackCreatedProfiles; })()`, sandbox);
        const result = await rollbackCreatedProfiles();
        return { result, deleteCalls };
    };

    const firstProfile = { id: 'rollback-first' };
    const secondProfile = { id: 'rollback-second' };

    const allSucceed = await runRollback(async () => ({ success: true }), firstProfile, [firstProfile, secondProfile]);
    equalValue('rollback reports ok when every permanent delete succeeds', allSucceed.result.ok, true);
    equalValue('rollback reports empty failedIds on success', allSucceed.result.failedIds.length, 0);
    equalValue('rollback deletes every created profile permanently', allSucceed.deleteCalls.length, 2);
    check('rollback passes permanent delete option', allSucceed.deleteCalls.every(call => call.options?.permanent === true));

    const serviceReturnsFailure = await runRollback(async id => (
        id === 'rollback-second' ? { success: false, message: 'Delete failed' } : { success: true }
    ), firstProfile, [firstProfile, secondProfile]);
    equalValue('rollback reports not ok when deleteProfile returns success false', serviceReturnsFailure.result.ok, false);
    check('rollback collects failed id from success false result', serviceReturnsFailure.result.failedIds.includes('rollback-second'));
    check('rollback does not collect succeeded id', !serviceReturnsFailure.result.failedIds.includes('rollback-first'));

    const serviceReturnsUndefined = await runRollback(async () => undefined, firstProfile, [firstProfile]);
    equalValue('rollback reports not ok when deleteProfile returns undefined', serviceReturnsUndefined.result.ok, false);
    check('rollback collects failed id from undefined result', serviceReturnsUndefined.result.failedIds.includes('rollback-first'));

    const serviceThrows = await runRollback(async () => {
        throw new Error('ipc failure');
    }, firstProfile, [firstProfile]);
    equalValue('rollback reports not ok when deleteProfile throws', serviceThrows.result.ok, false);
    check('rollback collects failed id from thrown error', serviceThrows.result.failedIds.includes('rollback-first'));

    check('CreateProfileModal blocks duplicate submit after rollback failure',
        createModalSource.includes('if (isSaving.value || rollbackBlocked.value) return;') &&
        createModalSource.includes(':disabled="isSaving || rollbackBlocked"'));
    check('CreateProfileModal resets rollback lock when modal reopens',
        /rollbackBlocked\.value = false;/.test(createModalSource));
    check('CreateProfileModal alerts user when rollback fails',
        createModalSource.includes('createRollbackFailed') && createModalSource.includes("uiStore.showAlert({ message: alertMessage, kind: 'error' })"));
}

function checkSyntax(tempDir, label, content, extension) {
    const filePath = path.join(tempDir, `${label.replace(/[^a-zA-Z0-9]+/g, '_')}${extension}`);
    fs.writeFileSync(filePath, content, 'utf8');
    const result = spawnSync(process.execPath, ['--check', filePath], { encoding: 'utf8' });
    check(`syntax check ${label}`, result.status === 0, (result.stderr || result.stdout || '').slice(0, 800));
}

async function verifyComplianceAndRegression() {
    startGroup('compliance-regression');
    const changedFiles = [
        'electron.vite.config.js',
        'src/main/account-vault.js',
        'src/main/index.js',
        'src/main/profile-recycle-bin.js',
        'src/main/guard/background.js',
        'src/main/guard/content-human-typing.js',
        'src/main/guard/popup.html',
        'src/main/guard/popup.js',
        'src/preload/index.js',
        'src/renderer/i18n.js',
        'src/renderer/locales/zh-CN.js',
        'src/renderer/src/App.vue',
        'src/renderer/src/store/useUIStore.js',
        'src/renderer/src/store/useAccountVaultStore.js',
        'src/renderer/src/components/AccountVaultModal.vue',
        'src/renderer/src/components/PlatformAccountFields.vue',
        'src/renderer/src/components/CreateProfileModal.vue',
        'src/renderer/src/components/EditProfileModal.vue',
        'src/renderer/src/components/ProfileCard.vue',
        'src/renderer/src/components/ProfileList.vue',
        'scripts/verify-2fa-vault.mjs'
    ];
    for (const relativePath of changedFiles) {
        const absolutePath = path.join(REPO_ROOT, relativePath);
        check(`changed file exists ${relativePath}`, fs.existsSync(absolutePath));
        const buffer = fs.readFileSync(absolutePath);
        check(`no BOM ${relativePath}`, !hasBom(buffer));
    }

    const newFiles = [
        'src/main/account-vault.js',
        'src/renderer/src/store/useAccountVaultStore.js',
        'src/renderer/src/components/AccountVaultModal.vue',
        'src/renderer/src/components/PlatformAccountFields.vue',
        'scripts/verify-2fa-vault.mjs'
    ];
    for (const relativePath of newFiles) {
        const source = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
        check(`new file zero comments ${relativePath}`, !hasCodeComments(source));
    }
    const trackedRelativePaths = changedFiles.filter(relativePath => relativePath !== 'scripts/verify-2fa-vault.mjs');
    const diffResult = spawnSync('git', ['diff', '--unified=0', 'HEAD', '--', ...trackedRelativePaths], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
    });
    check('git diff inspection succeeds', diffResult.status === 0, diffResult.stderr);
    const addedLines = String(diffResult.stdout || '')
        .split(/\r?\n/)
        .filter(line => line.startsWith('+') && !line.startsWith('+++'))
        .map(line => line.slice(1))
        .filter(line => line.trim().length > 0);
    const commentedAddedLines = addedLines.filter(line => hasCodeComments(line));
    check('all added source lines have zero comments', commentedAddedLines.length === 0, commentedAddedLines.slice(0, 5).join(' || '));
    const batchActionBar = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/src/components/BatchActionBar.vue'), 'utf8');
    check('BatchActionBar uses shared proxy latency formatting', batchActionBar.includes('formatProxyLatency(node, resolveProxyLatencyState(node))'));
    check('BatchActionBar stays independent of the account vault', !/useAccountVaultStore|accountVault|account-vault/i.test(batchActionBar));

    const enSource = fs.readFileSync(I18N_PATH, 'utf8');
    const zhSource = fs.readFileSync(ZH_LOCALE_PATH, 'utf8');
    const enKeys = extractObjectKeys(enSource, 'const enTranslations = {');
    const zhKeys = extractObjectKeys(zhSource, 'window.zhCN = {');
    equalValue('i18n english and chinese key count matches', enKeys.length, zhKeys.length);
    const enSet = new Set(enKeys);
    const zhSet = new Set(zhKeys);
    const missingZh = enKeys.filter(key => !zhSet.has(key));
    const missingEn = zhKeys.filter(key => !enSet.has(key));
    check('i18n keys symmetric both directions', missingZh.length === 0 && missingEn.length === 0, `missingZh=${missingZh.join(',')} missingEn=${missingEn.join(',')}`);
    const accountVaultEnKeys = enKeys.filter(key => key.startsWith('accountVault'));
    const accountVaultZhKeys = zhKeys.filter(key => key.startsWith('accountVault'));
    check('i18n has accountVault keys', accountVaultEnKeys.length >= 38, `count=${accountVaultEnKeys.length}`);
    equalValue('i18n accountVault keys symmetric', accountVaultZhKeys.join(','), accountVaultEnKeys.join(','));
    check('i18n accountVault block has no windowGrid keys', !accountVaultEnKeys.some(key => key.includes('WindowGrid') || key.includes('windowGrid')));

    const electronConfigSource = fs.readFileSync(ELECTRON_CONFIG_PATH, 'utf8');
    check('electron vite config registers account-vault entry', electronConfigSource.includes("'account-vault': resolve(__dirname, 'src/main/account-vault.js')"));
    const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
    check('main registers account vault module', mainSource.includes("require('./account-vault')") && mainSource.includes('createAccountVault'));
    check('main stores account vault in DATA_PATH', mainSource.includes('storageDir: DATA_PATH'));
    check('main wires recycle purge cleanup', mainSource.includes('onProfilesPurged') && mainSource.includes('accountVault.purgeProfiles(profileIds)'));
    for (const channel of [
        'account-vault-list-summaries',
        'account-vault-get',
        'account-vault-save',
        'account-vault-delete',
        'account-vault-totp',
        'account-vault-parse-totp'
    ]) {
        check(`main registers IPC channel ${channel}`, mainSource.includes(`ipcMain.handle('${channel}'`));
    }
    check('main exposes guard totp endpoint', mainSource.includes('/api/account-vault/guard-totp'));
    check('main exposes guard credential endpoint', mainSource.includes('/api/account-vault/guard-credential'));
    check('main exposes authenticated passwords list endpoint', mainSource.includes('/api/passwords/list'));
    check('main guard config enables account vault flag', mainSource.includes('accountVaultAvailable: true'));
    check('main guard config block avoids plaintext passwords and secrets', !/backgroundConfig\s*=\s*\{[^}]*(passwords,|passwords\s*:|totpSecret|accountPassword|accountVaultSecret)/.test(mainSource));
    const modalSource = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'AccountVaultModal.vue'), 'utf8');
    check('AccountVaultModal preserves non-default TOTP params for bare Base32', modalSource.includes('isOtpAuthUri') && modalSource.includes('digits: accountForm.totpDigits') && modalSource.includes('algorithm: accountForm.totpAlgorithm'));
    const createModalSource = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'CreateProfileModal.vue'), 'utf8');
    check('CreateProfileModal rolls back profile when account vault save fails', createModalSource.includes('rollbackCreatedProfiles') && createModalSource.includes('catch (accountError)'));
    check('CreateProfileModal checks rollback deleteResult success and locks duplicate submit', createModalSource.includes('deleteResult.success !== true') && createModalSource.includes('rollbackBlocked'));
    const toolbarSource = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'Toolbar.vue'), 'utf8');
    check('Toolbar displays failedCount when window arrangement reports move failures', toolbarSource.includes('result.failedCount') && toolbarSource.includes('windowGridArrangeDoneFailed'));
    check('main keeps minimal guard permissions literal', mainSource.includes('permissions: ["storage", "activeTab"]'));
    check('main keeps contextMenus permission push', mainSource.includes('manifest.permissions.push("contextMenus")'));
    check('main keeps clipboardRead permission push', mainSource.includes('manifest.permissions.push("clipboardRead")'));
    check('main has no declarativeNetRequest reference', !mainSource.includes('declarativeNetRequest') && !mainSource.includes('declarative_net_request'));
    check('main uses built-in TOTP module rather than otplib', !mainSource.includes("require('otplib')"));
    check('account vault module uses only built-in crypto', !fs.readFileSync(ACCOUNT_VAULT_PATH, 'utf8').includes('otplib'));
    const preloadSource = fs.readFileSync(PRELOAD_PATH, 'utf8');
    for (const methodName of ['listAccountVaultSummaries', 'getAccountVault', 'saveAccountVault', 'deleteAccountVault', 'getAccountVaultTotp', 'parseAccountVaultTotp']) {
        check(`preload exposes ${methodName}`, preloadSource.includes(`${methodName}:`));
    }
    const settingsStoreSource = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useSettingsStore.js'), 'utf8');
    check('watermarkStyle default remains off in renderer store', /watermarkStyle:\s*'off'/.test(settingsStoreSource));
    check('main settings default watermark remains off',
        mainSource.includes("settings.watermarkStyle === 'banner' || settings.watermarkStyle === 'enhanced' ? settings.watermarkStyle : 'off'") &&
        mainSource.includes("watermarkStyle === 'banner' || watermarkStyle === 'enhanced' ? watermarkStyle : 'off'"));
    const backgroundSource = fs.readFileSync(BACKGROUND_PATH, 'utf8');
    check('guard background adds three account context menu entries', ['geekez_fill_totp', 'geekez_type_username', 'geekez_type_password'].every(id => backgroundSource.includes(id)));
    check('guard background restricts menus to editable context', (backgroundSource.match(/contexts: \['editable'\]/g) || []).length >= 2);
    check('guard background context menu titles are present', backgroundSource.includes('填入 2FA 验证码') && backgroundSource.includes('模拟输入账号') && backgroundSource.includes('模拟输入密码'));
    const contentSource = fs.readFileSync(CONTENT_PATH, 'utf8');
    check('content script supports directText typing', contentSource.includes('message.directText'));
    check('content script supports guard notice toast', contentSource.includes('GEEKEZ_HUMAN_TYPING_NOTICE'));
    check('content script has no pre-trigger DOM append', !/^\s*document\.(?:body|documentElement)\.appendChild/m.test(contentSource));
    check('content script has no prototype mutation', !contentSource.includes('Object.defineProperty(window') && !contentSource.includes('Table.prototype'));
    const popupHtmlSource = fs.readFileSync(POPUP_HTML_PATH, 'utf8');
    const popupJsSource = fs.readFileSync(POPUP_JS_PATH, 'utf8');
    check('guard popup html defines 2FA shortcut bar controls', popupHtmlSource.includes('id="vaultTotpBar"') && popupHtmlSource.includes('id="vaultTotpCopy"') && popupHtmlSource.includes('id="vaultTotpFill"'));
    check('guard popup js uses authenticated guard-totp API and human typing bridge', popupJsSource.includes('/api/account-vault/guard-totp') && popupJsSource.includes('GEEKEZ_HUMAN_TYPING_START') && !popupJsSource.includes('totpSecret'));

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'geekez-vault-syntax-'));
    try {
        checkSyntax(outDir, 'main-account-vault', fs.readFileSync(ACCOUNT_VAULT_PATH, 'utf8'), '.cjs');
        checkSyntax(outDir, 'main-recycle-bin', fs.readFileSync(RECYCLE_BIN_PATH, 'utf8'), '.cjs');
        checkSyntax(outDir, 'main-local-api-security', fs.readFileSync(path.join(REPO_ROOT, 'src', 'main', 'local-api-security.js'), 'utf8'), '.cjs');
        checkSyntax(outDir, 'main-index', fs.readFileSync(MAIN_INDEX_PATH, 'utf8'), '.mjs');
        checkSyntax(outDir, 'electron-vite-config', electronConfigSource, '.mjs');
        checkSyntax(outDir, 'preload-index', preloadSource, '.cjs');
        checkSyntax(outDir, 'guard-background', backgroundSource, '.cjs');
        checkSyntax(outDir, 'guard-content-human-typing', contentSource, '.cjs');
        checkSyntax(outDir, 'guard-popup', popupJsSource, '.cjs');
        checkSyntax(outDir, 'renderer-i18n', enSource, '.cjs');
        checkSyntax(outDir, 'renderer-zh-CN', zhSource, '.cjs');
        checkSyntax(outDir, 'store-useAccountVaultStore', fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useAccountVaultStore.js'), 'utf8'), '.mjs');
        checkSyntax(outDir, 'store-useUIStore', fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'store', 'useUIStore.js'), 'utf8'), '.mjs');
        for (const component of ['App.vue', 'AccountVaultModal.vue', 'PlatformAccountFields.vue', 'CreateProfileModal.vue', 'EditProfileModal.vue', 'ProfileCard.vue', 'ProfileList.vue']) {
            const componentPath = path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', component);
            const actualPath = component === 'App.vue' ? path.join(REPO_ROOT, 'src', 'renderer', 'src', 'App.vue') : componentPath;
            const scriptContent = extractVueScript(fs.readFileSync(actualPath, 'utf8'), component);
            checkSyntax(outDir, `vue-script-${component.replace('.vue', '')}`, scriptContent, '.mjs');
        }
    } finally {
        fs.rmSync(outDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
    }

    const humanTypingResult = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'verify-human-typing.mjs')], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 240000
    });
    check('existing verify-human-typing.mjs exits zero', humanTypingResult.status === 0, (humanTypingResult.stderr || humanTypingResult.stdout || '').slice(-1200));
    const humanPassedMatch = String(humanTypingResult.stdout || '').match(/"passed":\s*(\d+)/);
    const humanFailedMatch = String(humanTypingResult.stdout || '').match(/"failed":\s*(\d+)/);
    check('existing verify-human-typing.mjs reports zero failures', Boolean(humanPassedMatch) && Number(humanFailedMatch?.[1] || 0) === 0,
        `passed=${humanPassedMatch?.[1]} failed=${humanFailedMatch?.[1]}`);

    const xrayEnv = { ...process.env };
    if (PACKAGED_XRAY_PATH) {
        xrayEnv.XRAY_BIN_NEW = PACKAGED_XRAY_PATH;
    } else if (fs.existsSync(INSTALLED_XRAY_PATH)) {
        xrayEnv.XRAY_BIN_NEW = INSTALLED_XRAY_PATH;
    }
    const localNodeModules = path.join(REPO_ROOT, 'node_modules');
    const neighborNodeModules = path.resolve(REPO_ROOT, '..', 'release-1.8.5', 'node_modules');
    if (!fs.existsSync(localNodeModules) && fs.existsSync(neighborNodeModules)) {
        xrayEnv.NODE_PATH = xrayEnv.NODE_PATH ? `${xrayEnv.NODE_PATH}${path.delimiter}${neighborNodeModules}` : neighborNodeModules;
    }
    const hardeningResult = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'verify-fingerprint-hardening.mjs')], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 120000,
        env: xrayEnv
    });
    check('existing verify-fingerprint-hardening.mjs exits zero', hardeningResult.status === 0, (hardeningResult.stderr || hardeningResult.stdout || '').slice(-1200));
    const hardeningPassedMatch = String(hardeningResult.stdout || '').match(/"passed":\s*(\d+)/);
    check('existing verify-fingerprint-hardening.mjs reports ok true', /"ok":\s*true/.test(hardeningResult.stdout || '') && Boolean(hardeningPassedMatch),
        `passed=${hardeningPassedMatch?.[1]}`);
}

async function main() {
    await verifyRfcTotp();
    await verifyVaultEncryptionAndLifecycle();
    await verifyRealKernelGuardFlow();
    await verifyComplianceAndRegression();
    await verifyCreateProfileRollbackBehavior(
        fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'CreateProfileModal.vue'), 'utf8')
    );
    const summary = {
        ok: failed === 0,
        passed,
        failed,
        failures,
        groups: groupResults,
        realKernelPath: KERNEL_PATH,
        xrayBinaryUsed: PACKAGED_XRAY_PATH || INSTALLED_XRAY_PATH,
        xrayFallbackUsed: !PACKAGED_XRAY_PATH && fs.existsSync(INSTALLED_XRAY_PATH)
    };
    console.log(JSON.stringify(summary, null, 2));
    if (failed > 0) process.exitCode = 1;
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
