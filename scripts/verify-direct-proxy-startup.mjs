import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { generateXrayConfig, parseProxyLink } from '../src/main/utils.js';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const MAIN_INDEX_PATH = path.join(REPO_ROOT, 'src', 'main', 'index.js');

function extractFunction(source, signature) {
    const start = source.indexOf(signature);
    assert.notEqual(start, -1, 'missing ' + signature);
    const openBrace = source.indexOf('{', start);
    let depth = 0;
    let quote = '';
    let escaped = false;
    for (let index = openBrace; index < source.length; index++) {
        const ch = source[index];
        if (escaped) { escaped = false; continue; }
        if (quote) {
            if (ch === '\\') { escaped = true; continue; }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}') {
            depth--;
            if (depth === 0) return source.slice(start, index + 1);
        }
    }
    throw new Error('unclosed ' + signature);
}

const mainSource = fs.readFileSync(MAIN_INDEX_PATH, 'utf8');
const createSource = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'CreateProfileModal.vue'), 'utf8');
const editSource = fs.readFileSync(path.join(REPO_ROOT, 'src', 'renderer', 'src', 'components', 'EditProfileModal.vue'), 'utf8');
const sandbox = { parseProxyLink, Error, String, console: { error() { } } };
vm.createContext(sandbox);
vm.runInContext(
    extractFunction(mainSource, 'function isDirectProxy(proxyStr)') + '\n' +
    extractFunction(mainSource, 'function ensureProxyStrValid(proxyStr)') + '\n' +
    'this.__proxyHelpers = { isDirectProxy, ensureProxyStrValid };',
    sandbox
);
const { isDirectProxy, ensureProxyStrValid } = sandbox.__proxyHelpers;

function validate(proxyStr) {
    try { ensureProxyStrValid(proxyStr); return 'OK'; }
    catch (error) { return 'ERR:' + error.message; }
}

let passed = 0;
function check(name, condition, detail = '') {
    assert.ok(condition, detail ? name + ': ' + detail : name);
    passed += 1;
}

for (const value of ['', '   ', null, undefined]) {
    check('rejects empty proxy ' + JSON.stringify(value), validate(value).startsWith('ERR:'), validate(value));
    check('empty is not direct ' + JSON.stringify(value), isDirectProxy(value) === false);
}

for (const value of ['direct', 'DIRECT', 'direct://', ' Direct:// ']) {
    check('accepts direct marker ' + JSON.stringify(value), validate(value) === 'OK', validate(value));
    check('treats as direct ' + JSON.stringify(value), isDirectProxy(value) === true);
}

for (const value of ['socks5://127.0.0.1:1080', 'http://127.0.0.1:8080', 'managed://asset-1']) {
    check('accepts configured proxy ' + value, validate(value) === 'OK', validate(value));
    check('never treats configured proxy as direct ' + value, isDirectProxy(value) === false);
}

for (const value of ['not-a-proxy', 'socks5://', 'http://', 'managed://bad/id', 'managed://']) {
    check('rejects malformed proxy ' + JSON.stringify(value), validate(value).startsWith('ERR:'), validate(value));
    check('never treats malformed proxy as direct ' + JSON.stringify(value), isDirectProxy(value) === false);
}

check('empty proxy is not a valid Xray upstream', (() => {
    try { generateXrayConfig('', 19876); return false; } catch { return true; }
})());
check('launch validates profile proxy through strict helper', mainSource.includes('validateLaunchProxyConfig(profile);'));
check('launch direct decision uses explicit direct marker only', mainSource.includes('const useDirectNetwork = isDirectProxy(profile.proxyStr);'));
check('launch has no empty-aware direct fallback', !mainSource.includes('isDirectOrEmptyProxy'));
check('launch keeps no silent direct fallback', !/useDirectNetwork\s*=\s*true/.test(mainSource));
check('unset launch error is bilingual and non-retryable', mainSource.includes('PROXY_NOT_CONFIGURED') && mainSource.includes('No proxy configured') && mainSource.includes('未配置代理'));
check('invalid launch error is bilingual', mainSource.includes('PROXY_CONFIG_INVALID') && mainSource.includes('Invalid proxy configuration'));
check('profile builder does not coerce empty proxy to direct', !/proxyStr\s*=\s*firstDefined\([^\n]*\|\|\s*'direct'/.test(mainSource));
check('create modal persists explicit direct marker', createSource.includes("if (proxyMode.value === 'direct') return ['direct'];"));
check('create modal defaults to direct mode', createSource.includes("const proxyMode = ref('direct');") && createSource.includes('proxyDirectDefaultHint'));
check('edit modal treats empty proxy as unset', editSource.includes("if (!rawProxy) return { mode: 'unset', customText: '', nodeId: '' };"));
check('edit modal persists explicit direct marker', editSource.includes("if (proxyMode.value === 'direct') return 'direct';"));
check('edit modal preserves unset value on ordinary save', editSource.includes("if (proxyMode.value === 'unset') return String(editingProfile.value?.proxyStr || '');"));

console.log(JSON.stringify({ ok: true, passed }, null, 2));
