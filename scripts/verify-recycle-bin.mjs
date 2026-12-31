import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createProfileRecycleBin, maskProxySummary, DEFAULT_RETENTION_DAYS } = require('../src/main/profile-recycle-bin.js');

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DAY_MS = 24 * 60 * 60 * 1000;
const FORWARD_SLASH = String.fromCharCode(47);
const SLASH_SLASH = FORWARD_SLASH + FORWARD_SLASH;
const BLOCK_OPEN = FORWARD_SLASH + '*';
const BLOCK_CLOSE = '*' + FORWARD_SLASH;
const HTML_OPEN = '<!' + '--';
const HTML_CLOSE = '--' + '>';
const COMMENT_LINE_PATTERN = new RegExp('^\\s*(?:\\/\\/|\\/\\*|\\*\\/|\\*(?:\\s|\\/)|\\*$|' + HTML_OPEN + ')');

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
    if (!condition) {
        failures.push(detail ? `${name}: ${detail}` : name);
        console.error(`FAIL | ${name}${detail ? ` | ${detail}` : ''}`);
        return false;
    }
    passed += 1;
    return true;
}

function equal(name, actual, expected) {
    return check(name, Object.is(actual, expected), `expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
}

function deepEqual(name, actual, expected) {
    try {
        assert.deepStrictEqual(actual, expected);
        return check(name, true);
    } catch (error) {
        return check(name, false, error.message);
    }
}

function readRepoFile(relativePath) {
    return fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
}

function cloneValue(value) {
    return JSON.parse(JSON.stringify(value));
}

function sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

function removeTree(target) {
    let stat;
    try {
        stat = fs.lstatSync(target);
    } catch (error) {
        if (error?.code === 'ENOENT') return;
        throw error;
    }
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
        for (const name of fs.readdirSync(target)) removeTree(path.join(target, name));
        fs.rmdirSync(target);
        return;
    }
    fs.unlinkSync(target);
}

function snapshotTree(root) {
    const files = {};
    const directories = [];
    function walk(current, relative) {
        const entries = fs.readdirSync(current, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));
        for (const entry of entries) {
            const absolute = path.join(current, entry.name);
            const itemRelative = relative ? `${relative}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
                directories.push(itemRelative);
                walk(absolute, itemRelative);
                continue;
            }
            if (entry.isFile()) {
                files[itemRelative] = {
                    size: fs.statSync(absolute).size,
                    sha256: sha256(fs.readFileSync(absolute))
                };
            }
        }
    }
    walk(root, '');
    return { directories, files };
}

function writeProfiles(profilesFile, profiles) {
    fs.mkdirSync(path.dirname(profilesFile), { recursive: true });
    fs.writeFileSync(profilesFile, JSON.stringify(profiles, null, 2), 'utf8');
}

function readProfilesFile(profilesFile) {
    return JSON.parse(fs.readFileSync(profilesFile, 'utf8'));
}

function createProfileDirectory(dataPath, profileId) {
    const directory = path.join(dataPath, profileId);
    fs.mkdirSync(path.join(directory, 'browser_data', 'Default', 'Cache'), { recursive: true });
    fs.mkdirSync(path.join(directory, 'browser_data', 'Default', 'Session Storage'), { recursive: true });
    fs.mkdirSync(path.join(directory, 'empty-folder'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'browser_data', 'Default', 'Cookies'), Buffer.from(`cookie:${profileId}:中文内容`, 'utf8'));
    fs.writeFileSync(
        path.join(directory, 'browser_data', 'Default', 'Bookmarks'),
        JSON.stringify({ roots: { bookmark_bar: { children: [{ name: '亚马逊', url: 'https://example.com' }] } }, id: profileId })
    );
    fs.writeFileSync(
        path.join(directory, 'browser_data', 'Default', 'Cache', 'data_0'),
        crypto.createHash('sha256').update(profileId).digest()
    );
    fs.writeFileSync(path.join(directory, 'browser_data', 'Default', 'Session Storage', '000003.log'), `session:${profileId}`);
    fs.writeFileSync(path.join(directory, 'passwords.json'), JSON.stringify({ encrypted: true, id: profileId }));
    fs.writeFileSync(path.join(directory, 'ip-base-cache.json'), JSON.stringify({ ip: '1.2.3.4' }));
    return snapshotTree(directory);
}

function createMockCloudAuth(maxProfiles) {
    const mock = {
        maxProfiles,
        assertCalls: 0,
        assertCanCreateProfile(count) {
            mock.assertCalls += 1;
            if (count >= mock.maxProfiles) {
                return { allowed: false, code: 'PROFILE_LIMIT_EXCEEDED', message: '环境数量已达当前套餐上限' };
            }
            return { allowed: true };
        },
        getState() {
            return { entitlement: { maxProfiles: mock.maxProfiles } };
        }
    };
    return mock;
}

const VMESS_PAYLOAD = Buffer.from(JSON.stringify({
    v: '2',
    ps: '节点备注',
    add: 'node.example.com',
    port: '443',
    id: '11111111-2222-3333-4444-555555555555',
    aid: '0',
    scy: 'auto',
    net: 'ws',
    type: 'none',
    host: '',
    path: '/',
    tls: 'tls'
})).toString('base64');

const PROFILE_ALPHA = {
    id: 'profile_alpha_01',
    name: 'Amazon-US-主号',
    proxyStr: 'socks5://alice:SuperSecretPassXYZ@1.2.3.4:1080',
    tags: ['Amazon', 'US'],
    notes: 'keep',
    fingerprint: { userAgent: 'UA-A', webgl: { vendor: 'x' } },
    preProxyOverride: 'default',
    debugPort: 9222,
    customArgs: '--foo',
    startupUrls: ['https://example.com'],
    cookieCount: 42,
    isSetup: true,
    createdAt: 1700000000000
};

const PROFILE_BETA = {
    id: 'profile_beta_02',
    name: 'Facebook-老号',
    proxyStr: `vmess://${VMESS_PAYLOAD}`,
    tags: ['Facebook'],
    notes: '',
    fingerprint: { userAgent: 'UA-B' },
    preProxyOverride: 'default',
    debugPort: 9223,
    customArgs: '',
    startupUrls: [],
    cookieCount: 7,
    isSetup: true,
    createdAt: 1700000001000
};

const PROFILE_GAMMA = {
    id: 'profile_gamma_03',
    name: 'Direct-环境',
    proxyStr: '',
    tags: [],
    notes: '',
    fingerprint: { userAgent: 'UA-C' },
    preProxyOverride: 'default',
    debugPort: 9224,
    customArgs: '',
    startupUrls: [],
    cookieCount: 0,
    isSetup: false,
    createdAt: 1700000002000
};

const BOM_FILES = [
    'src/main/profile-recycle-bin.js',
    'electron.vite.config.js',
    'src/main/index.js',
    'src/preload/index.js',
    'src/renderer/src/components/RecycleBinModal.vue',
    'src/renderer/i18n.js',
    'src/renderer/locales/zh-CN.js',
    'scripts/verify-recycle-bin.mjs'
];

const NEW_FILES = [
    'src/main/profile-recycle-bin.js',
    'src/renderer/src/components/RecycleBinModal.vue',
    'scripts/verify-recycle-bin.mjs'
];

const MODIFIED_FILES = [
    'electron.vite.config.js',
    'src/main/index.js',
    'src/preload/index.js',
    'src/renderer/i18n.js',
    'src/renderer/locales/zh-CN.js'
];

for (const relativePath of BOM_FILES) {
    const buffer = fs.readFileSync(path.join(REPO_ROOT, relativePath));
    const hasBom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
    check(`UTF-8 without BOM: ${relativePath}`, !hasBom);
    check(`no replacement characters: ${relativePath}`, !buffer.toString('utf8').includes('\uFFFD'));
}

for (const relativePath of NEW_FILES) {
    const text = readRepoFile(relativePath);
    const lines = text.split(/\r?\n/);
    const commentLines = lines.filter((line) => COMMENT_LINE_PATTERN.test(line));
    check(`zero comment lines: ${relativePath}`, commentLines.length === 0, commentLines.slice(0, 3).join(' | '));
    check(
        `zero block or HTML comment markers: ${relativePath}`,
        !text.includes(BLOCK_OPEN) && !text.includes(BLOCK_CLOSE) && !text.includes(HTML_OPEN) && !text.includes(HTML_CLOSE)
    );
}

const moduleText = readRepoFile('src/main/profile-recycle-bin.js');
const componentText = readRepoFile('src/renderer/src/components/RecycleBinModal.vue');
check('module has zero slash-slash sequences', !moduleText.includes(SLASH_SLASH));
check('component has zero slash-slash sequences', !componentText.includes(SLASH_SLASH));

for (const relativePath of MODIFIED_FILES) {
    const diff = spawnSync('git', ['diff', '--unified=0', '--no-color', '--', relativePath], {
        cwd: REPO_ROOT,
        encoding: 'utf8'
    });
    if (!check(`git diff available: ${relativePath}`, diff.status === 0, diff.stderr || '')) continue;
    const addedLines = diff.stdout.split(/\r?\n/).filter((line) => line.startsWith('+') && !line.startsWith('+++'));
    const commentAdded = addedLines.filter((line) => COMMENT_LINE_PATTERN.test(line.slice(1)));
    check(`no added comment lines: ${relativePath}`, commentAdded.length === 0, commentAdded.slice(0, 3).join(' | '));
    check(
        `no added block or HTML comment markers: ${relativePath}`,
        !addedLines.some((line) => line.includes(BLOCK_OPEN) || line.includes(BLOCK_CLOSE) || line.includes(HTML_OPEN) || line.includes(HTML_CLOSE))
    );
}

function collectTranslations(relativePath) {
    const lines = readRepoFile(relativePath).split(/\r?\n/);
    const entries = [];
    const duplicates = [];
    const pattern = /^\s*(recycleBin[A-Za-z0-9_]*):\s*"(.*)",?\s*$/;
    for (const line of lines) {
        const matched = line.match(pattern);
        if (!matched) continue;
        if (entries.some(([key]) => key === matched[1])) duplicates.push(matched[1]);
        entries.push([matched[1], matched[2]]);
    }
    return { entries, duplicates };
}

const englishTranslations = collectTranslations('src/renderer/i18n.js');
const chineseTranslations = collectTranslations('src/renderer/locales/zh-CN.js');
const englishKeys = englishTranslations.entries.map(([key]) => key).sort();
const chineseKeys = chineseTranslations.entries.map(([key]) => key).sort();
deepEqual('recycleBin i18n keys are symmetric', englishKeys, chineseKeys);
check('recycleBin i18n keys are unique in English', englishTranslations.duplicates.length === 0);
check('recycleBin i18n keys are unique in Chinese', chineseTranslations.duplicates.length === 0);
check('recycleBin i18n key count is complete', englishKeys.length >= 40, `count=${englishKeys.length}`);
check(
    'recycleBin i18n values are non-empty',
    englishTranslations.entries.every(([, value]) => value.length > 0) &&
    chineseTranslations.entries.every(([, value]) => value.length > 0)
);
const chineseValueMap = new Map(chineseTranslations.entries);
const englishValueMap = new Map(englishTranslations.entries);
const componentLiteralKeys = Array.from(new Set(Array.from(componentText.matchAll(/\bt\(\s*'([^']+)'/g)).map((match) => match[1])));
check('component exposes at least one translated key', componentLiteralKeys.length > 0);
for (const key of componentLiteralKeys) {
    check(`component translation key exists in English: ${key}`, englishValueMap.has(key));
    check(`component translation key exists in Chinese: ${key}`, chineseValueMap.has(key));
}

const configText = readRepoFile('electron.vite.config.js');
check(
    'vite config registers profile-recycle-bin input',
    configText.includes("'profile-recycle-bin': resolve(__dirname, 'src/main/profile-recycle-bin.js')")
);

const mainText = readRepoFile('src/main/index.js');
check('main requires profile-recycle-bin module', mainText.includes("require('./profile-recycle-bin')"));
check('main creates recycle bin instance with data path', mainText.includes('createProfileRecycleBin({') && mainText.includes('dataPath: DATA_PATH'));
check('main creates recycle bin with quota guard', mainText.includes('getCloudAuth: () => readCloudGuard()'));
check('main creates recycle bin with active profile guard', mainText.includes('isProfileActive:'));
check('main cleans expired recycle entries at startup', mainText.includes('profileRecycleBin.cleanupExpired()'));
for (const channel of ['list-recycle-bin', 'restore-recycled-profile', 'purge-recycled-profile', 'empty-recycle-bin']) {
    check(`main registers IPC channel: ${channel}`, mainText.includes(`ipcMain.handle('${channel}'`));
}
const deleteStart = mainText.indexOf("ipcMain.handle('delete-profile'");
const listStart = mainText.indexOf("ipcMain.handle('list-recycle-bin'");
const deleteBlock = deleteStart >= 0 && listStart > deleteStart ? mainText.slice(deleteStart, listStart) : '';
check('delete-profile routes to recycle bin soft delete', deleteBlock.includes('profileRecycleBin.deleteProfile(id)'));
check('delete-profile supports optional permanent cleanup for rollback', deleteBlock.includes('options.permanent === true') && deleteBlock.includes('profileRecycleBin.deleteProfilePermanent(id)'));
check('delete-profile notifies UI after soft delete', deleteBlock.includes('notifyUIRefresh()'));
const batchModalText = readRepoFile('src/renderer/src/components/BatchImportProfilesModal.vue');
const createModalText = readRepoFile('src/renderer/src/components/CreateProfileModal.vue');
check('batch import rollback uses permanent delete', batchModalText.includes('deleteProfile(createdProfile.id, { permanent: true })'));
check('create profile rollback uses permanent delete', createModalText.includes('deleteProfile(firstCreatedProfile.id, { permanent: true })'));
check('delete-profile no longer force stops running profiles', !deleteBlock.includes('stopRunningProfile'));
check('delete-profile no longer removes profile folders directly', !deleteBlock.includes('fs.remove') && !deleteBlock.includes('rmSync'));
check('recycle bin module never uses synchronous rmSync', !moduleText.includes('rmSync'));
check(
    'recycle bin module avoids fs rm helpers failing on Chinese paths',
    !moduleText.includes('promises.rm(') && !moduleText.includes('fs.rm(')
);

const preloadText = readRepoFile('src/preload/index.js');
for (const [method, channel] of [
    ['listRecycleBin', 'list-recycle-bin'],
    ['restoreRecycledProfile', 'restore-recycled-profile'],
    ['purgeRecycledProfile', 'purge-recycled-profile'],
    ['emptyRecycleBin', 'empty-recycle-bin']
]) {
    check(`preload exposes ${method}`, preloadText.includes(`${method}:`) && preloadText.includes(`invoke('${channel}'`));
}

check('component renders masked proxy summary', componentText.includes('proxySummary'));
check('component never reads raw proxy credentials', !componentText.includes('proxyStr') && !componentText.includes('profileSnapshot'));
check('component has restore action wiring', componentText.includes('restoreRecycledProfile') && componentText.includes("'restore-recycled-profile'"));
check('component has purge action wiring', componentText.includes('purgeRecycledProfile') && componentText.includes("'purge-recycled-profile'"));
check('component has empty action wiring', componentText.includes('emptyRecycleBin') && componentText.includes("'empty-recycle-bin'"));
check('component loads recycle list', componentText.includes('listRecycleBin') && componentText.includes("'list-recycle-bin'"));
check('component closes on Escape', componentText.includes('Escape') && componentText.includes("addEventListener('keydown'"));
check('component has two-step confirmations', componentText.includes('requestPurgeConfirm') && componentText.includes('requestEmptyConfirm') && componentText.includes('confirmState'));
check('component has empty state copy', componentText.includes('recycleBinEmptyTitle') && componentText.includes('recycleBinEmptyDesc'));
check('component uses modal overlay and shell classes', componentText.includes('modal-overlay') && componentText.includes('ui-modal-shell'));
check('component emits restore and change events', componentText.includes("emit('restored'") && componentText.includes("emit('changed'"));
const styleMatch = componentText.match(/<style[^>]*>([\s\S]*?)<\/style>/);
const styleText = styleMatch ? styleMatch[1] : '';
check('component scoped style exists', Boolean(styleMatch));
check(
    'component style has zero hardcoded color values',
    Boolean(styleText) && !/#[0-9a-fA-F]{3,8}\b/.test(styleText) && !/\brgba?\(/.test(styleText) && !/\bhsla?\(/.test(styleText)
);
check('component has no inline style attributes', !/\sstyle\s*=/.test(componentText));
check(
    'component uses design tokens',
    styleText.includes('var(--card-bg)') &&
    styleText.includes('var(--danger)') &&
    styleText.includes('var(--border)') &&
    styleText.includes('var(--text-primary)') &&
    styleText.includes('var(--surface-hover)')
);

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), '外贸指纹浏览器-回收站-'));
let caseCounter = 0;
function createCaseDir() {
    caseCounter += 1;
    const directory = path.join(tempRoot, `case-${caseCounter}`);
    fs.mkdirSync(directory, { recursive: true });
    return directory;
}

function recycleIndexPath(dataPath) {
    return path.join(dataPath, '.recycle-bin', 'index.json');
}

function recycleEntryDir(dataPath, entryId) {
    return path.join(dataPath, '.recycle-bin', 'entries', entryId);
}

try {
    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_BETA), cloneValue(PROFILE_GAMMA)]);
        const alphaTree = createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        createProfileDirectory(dataPath, PROFILE_BETA.id);
        createProfileDirectory(dataPath, PROFILE_GAMMA.id);
        let clock = Date.UTC(2026, 10, 20, 8, 0, 0);
        const activeIds = new Set();
        const cloudAuthMock = createMockCloudAuth(5);
        const bin = createProfileRecycleBin({
            dataPath,
            profilesFile,
            now: () => clock,
            isProfileActive: (id) => activeIds.has(id),
            getCloudAuth: () => cloudAuthMock
        });

        equal('default retention is 30 days', DEFAULT_RETENTION_DAYS, 30);
        equal('instance default retention is 30 days', bin.defaultRetentionDays, 30);
        deepEqual('fixture browser data tree captured', snapshotTree(path.join(dataPath, PROFILE_ALPHA.id)), alphaTree);

        activeIds.add(PROFILE_ALPHA.id);
        const runningResult = await bin.deleteProfile(PROFILE_ALPHA.id);
        equal('running profile deletion is refused', runningResult.success, false);
        equal('running profile refusal code', runningResult.code, 'PROFILE_RUNNING');
        equal('running profile refusal flag', runningResult.running, true);
        equal('running refusal keeps profiles.json length', readProfilesFile(profilesFile).length, 3);
        check('running refusal keeps profile data directory', fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id)));
        deepEqual('running refusal keeps all file bytes', snapshotTree(path.join(dataPath, PROFILE_ALPHA.id)), alphaTree);
        equal('running refusal writes no recycle entry', (await bin.list()).entries.length, 0);
        activeIds.delete(PROFILE_ALPHA.id);

        const deleted = await bin.deleteProfile(PROFILE_ALPHA.id);
        equal('soft delete succeeds', deleted.success, true);
        equal('soft delete public entry id', deleted.entry.id, PROFILE_ALPHA.id);
        equal('soft delete masks proxy summary', deleted.entry.proxySummary, 'SOCKS5 1.2.3.4:1080');
        equal('soft delete entry has no raw proxy string', Object.prototype.hasOwnProperty.call(deleted.entry, 'proxyStr'), false);
        equal('soft delete entry has no snapshot', Object.prototype.hasOwnProperty.call(deleted.entry, 'profileSnapshot'), false);
        equal('soft delete expires after 30 days', deleted.entry.expiresAt - deleted.entry.deletedAt, 30 * DAY_MS);
        equal('soft delete remaining days is 30', deleted.entry.remainingDays, 30);

        const profilesAfterDelete = readProfilesFile(profilesFile);
        check('profiles.json remains an array', Array.isArray(profilesAfterDelete));
        deepEqual('profiles.json drops deleted profile only', profilesAfterDelete, [PROFILE_BETA, PROFILE_GAMMA]);
        check('source profile directory moved out of active list', !fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id)));
        check('recycle index file exists', fs.existsSync(recycleIndexPath(dataPath)));
        const storedIndex = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8'));
        equal('recycle index stores one entry', storedIndex.entries.length, 1);
        const storedEntry = storedIndex.entries[0];
        deepEqual('recycle index preserves full profile metadata', storedEntry.profileSnapshot, PROFILE_ALPHA);
        const storedDataDir = path.join(recycleEntryDir(dataPath, storedEntry.entryId), 'profile-data');
        check('recycle entry data directory exists', fs.existsSync(storedDataDir));
        deepEqual('recycled browser data matches original bytes', snapshotTree(storedDataDir), alphaTree);

        const listed = await bin.list();
        equal('list shows recycled entry', listed.entries.length, 1);
        equal('list entry keeps masked proxy', listed.entries[0].proxySummary, 'SOCKS5 1.2.3.4:1080');
        const listedText = JSON.stringify(listed);
        check('list never exposes proxy password or username', !listedText.includes('SuperSecretPassXYZ') && !listedText.includes('alice'));
        check('list never exposes snapshot or raw proxy field', !listedText.includes('profileSnapshot') && !listedText.includes('proxyStr'));

        clock += 10 * DAY_MS;
        const listedLater = await bin.list();
        equal('remaining days countdown after 10 days', listedLater.entries[0].remainingDays, 20);

        cloudAuthMock.maxProfiles = 2;
        const guardCallsBefore = cloudAuthMock.assertCalls;
        const blockedRestore = await bin.restoreProfile(PROFILE_ALPHA.id);
        equal('quota-blocked restore returns failure', blockedRestore.success, false);
        equal('quota-blocked restore code', blockedRestore.code, 'PROFILE_LIMIT_EXCEEDED');
        equal('quota-blocked restore quota flag', blockedRestore.quotaExceeded, true);
        equal('quota-blocked restore reports current profiles', blockedRestore.currentProfiles, 2);
        equal('quota-blocked restore reports max profiles', blockedRestore.maxProfiles, 2);
        equal('quota-blocked restore reports required profiles', blockedRestore.requiredProfiles, 3);
        check('quota check invokes cloudAuth guard', cloudAuthMock.assertCalls > guardCallsBefore);
        equal('quota-blocked restore keeps recycle entry', (await bin.list()).entries.length, 1);
        check('quota-blocked restore keeps active directory absent', !fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id)));
        equal('quota-blocked restore keeps profiles.json length', readProfilesFile(profilesFile).length, 2);

        cloudAuthMock.maxProfiles = 3;
        const restored = await bin.restoreProfile(PROFILE_ALPHA.id);
        equal('restore succeeds within quota', restored.success, true);
        deepEqual('restore returns exact profile metadata', restored.profile, PROFILE_ALPHA);
        deepEqual('restore writes profile back to profiles.json', readProfilesFile(profilesFile), [PROFILE_BETA, PROFILE_GAMMA, PROFILE_ALPHA]);
        check('restore returns data directory to active location', fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id)));
        deepEqual('restored browser data matches original bytes', snapshotTree(path.join(dataPath, PROFILE_ALPHA.id)), alphaTree);
        equal('restore removes entry from recycle index', (await bin.list()).entries.length, 0);
        check('restore removes recycle entry directory', !fs.existsSync(recycleEntryDir(dataPath, storedEntry.entryId)));
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_BETA)]);
        const alphaTree = createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        createProfileDirectory(dataPath, PROFILE_BETA.id);
        const clock = Date.UTC(2026, 10, 21, 8, 0, 0);
        const cloudAuthMock = createMockCloudAuth(5);
        const crossBin = createProfileRecycleBin({
            dataPath,
            profilesFile,
            now: () => clock,
            getCloudAuth: () => cloudAuthMock,
            renameImpl: async () => {
                const error = new Error('EXDEV: cross-device link not permitted');
                error.code = 'EXDEV';
                throw error;
            }
        });
        const deleted = await crossBin.deleteProfile(PROFILE_ALPHA.id);
        equal('cross-volume delete falls back to verified copy', deleted.success, true);
        check('cross-volume delete removes source after verification', !fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id)));
        const crossIndex = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8'));
        deepEqual(
            'cross-volume copy preserves every nested file',
            snapshotTree(path.join(recycleEntryDir(dataPath, crossIndex.entries[0].entryId), 'profile-data')),
            alphaTree
        );
        const restored = await crossBin.restoreProfile(PROFILE_ALPHA.id);
        equal('cross-volume restore succeeds', restored.success, true);
        deepEqual('cross-volume restore preserves every nested file', snapshotTree(path.join(dataPath, PROFILE_ALPHA.id)), alphaTree);
        equal('cross-volume restore clears index', (await crossBin.list()).entries.length, 0);
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_BETA)]);
        const alphaTree = createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        const clock = Date.UTC(2026, 10, 22, 8, 0, 0);
        const failingBin = createProfileRecycleBin({
            dataPath,
            profilesFile,
            now: () => clock,
            renameImpl: async () => {
                const error = new Error('EIO: i/o failure');
                error.code = 'EIO';
                throw error;
            }
        });
        const failed = await failingBin.deleteProfile(PROFILE_ALPHA.id);
        equal('non cross-volume rename failure reports failure', failed.success, false);
        equal('non cross-volume rename failure code', failed.code, 'RECYCLE_DELETE_FAILED');
        equal('failed delete keeps profiles.json intact', readProfilesFile(profilesFile).length, 2);
        deepEqual('failed delete keeps profile data intact', snapshotTree(path.join(dataPath, PROFILE_ALPHA.id)), alphaTree);
        equal('failed delete stores no recycle entry', (await failingBin.list()).entries.length, 0);
        check('failed delete leaves no entry directories', fs.readdirSync(path.join(dataPath, '.recycle-bin', 'entries')).length === 0);
    }

    {
        const ssPayload = Buffer.from('aes-256-gcm:SuperSecretSS@ss.example.net:8388').toString('base64');
        const ssResult = maskProxySummary(`ss://${ssPayload}`);
        equal('ss masked summary keeps host and port', ssResult.summary, 'SS ss.example.net:8388');
        check(
            'ss masked summary hides password and payload',
            !ssResult.summary.includes('SuperSecretSS') && !ssResult.summary.includes('aes-256-gcm') && !ssResult.summary.includes(ssPayload)
        );
        const vmessResult = maskProxySummary(PROFILE_BETA.proxyStr);
        equal('vmess masked summary keeps host and port', vmessResult.summary, 'VMESS node.example.com:443');
        check(
            'vmess summary hides uuid and remark',
            !JSON.stringify(vmessResult).includes('11111111-2222-3333-4444-555555555555') && !JSON.stringify(vmessResult).includes('节点备注')
        );
        const trojanResult = maskProxySummary('trojan://SecretTrojanUUID@trojan.example.com:443?sni=example.com&password=HiddenPass#remark');
        equal('trojan masked summary keeps host and port', trojanResult.summary, 'TROJAN trojan.example.com:443');
        check(
            'trojan summary hides credentials and query',
            !JSON.stringify(trojanResult).includes('SecretTrojanUUID') &&
            !JSON.stringify(trojanResult).includes('HiddenPass') &&
            !JSON.stringify(trojanResult).includes('sni=')
        );
        const httpResult = maskProxySummary('http://user:PassWord123@proxy.example.org:8080/path?token=abc');
        equal('http masked summary keeps host and port', httpResult.summary, 'HTTP proxy.example.org:8080');
        check(
            'http summary hides password and token',
            !JSON.stringify(httpResult).includes('PassWord123') &&
            !JSON.stringify(httpResult).includes('token') &&
            !JSON.stringify(httpResult).includes('user')
        );
        equal('empty proxy reports unset', maskProxySummary('').summary, 'UNSET');
        equal('explicit direct reports direct', maskProxySummary('direct').summary, 'DIRECT');
        equal('opaque unsupported payload only shows protocol', maskProxySummary('foo://dXNlcjpwYXNzd29yZA==').summary, 'FOO');
        equal('malformed vmess only shows protocol', maskProxySummary('vmess://not-a-valid-json').summary, 'VMESS');
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_BETA), cloneValue(PROFILE_GAMMA)]);
        createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        createProfileDirectory(dataPath, PROFILE_BETA.id);
        createProfileDirectory(dataPath, PROFILE_GAMMA.id);
        let clock = Date.UTC(2026, 9, 1, 8, 0, 0);
        const bin = createProfileRecycleBin({ dataPath, profilesFile, now: () => clock });

        const deletedAlpha = await bin.deleteProfile(PROFILE_ALPHA.id, { retentionDays: 7 });
        equal('custom retention accepted', deletedAlpha.entry.retentionDays, 7);
        equal('custom retention sets expiry', deletedAlpha.entry.expiresAt - deletedAlpha.entry.deletedAt, 7 * DAY_MS);
        equal('custom retention remaining days', deletedAlpha.entry.remainingDays, 7);

        const traversalIds = ['../escape', '..\\escape', 'a/b', '..', '', 'profile.with.dot', '/abs/path'];
        for (const badId of traversalIds) {
            const deleteBad = await bin.deleteProfile(badId);
            equal(`delete rejects invalid id ${JSON.stringify(badId)}`, deleteBad.code, 'INVALID_PROFILE_ID');
            const restoreBad = await bin.restoreProfile(badId);
            equal(`restore rejects invalid id ${JSON.stringify(badId)}`, restoreBad.code, 'INVALID_PROFILE_ID');
            const purgeBad = await bin.purgeProfile(badId);
            equal(`purge rejects invalid id ${JSON.stringify(badId)}`, purgeBad.code, 'INVALID_PROFILE_ID');
        }
        deepEqual('invalid operations leave profiles unchanged', readProfilesFile(profilesFile), [PROFILE_BETA, PROFILE_GAMMA]);
        check('invalid operations create no escaped directory', !fs.existsSync(path.join(path.dirname(dataPath), 'escape')));
        const missingPurge = await bin.purgeProfile('profile_missing_99');
        equal('purge missing entry reports not found', missingPurge.code, 'RECYCLE_ENTRY_NOT_FOUND');

        const middleIndex = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8'));
        const alphaEntryDir = recycleEntryDir(dataPath, middleIndex.entries[0].entryId);
        check('purge target data exists before purge', fs.existsSync(alphaEntryDir));
        const purged = await bin.purgeProfile(PROFILE_ALPHA.id);
        equal('single purge succeeds', purged.success, true);
        check('single purge removes entry directory permanently', !fs.existsSync(alphaEntryDir));
        equal('single purge clears index', (await bin.list()).entries.length, 0);
        deepEqual('single purge leaves remaining profiles untouched', readProfilesFile(profilesFile), [PROFILE_BETA, PROFILE_GAMMA]);

        const deletedBeta = await bin.deleteProfile(PROFILE_BETA.id);
        equal('second soft delete succeeds', deletedBeta.success, true);
        clock += 1000;
        const deletedGamma = await bin.deleteProfile(PROFILE_GAMMA.id);
        equal('third soft delete succeeds', deletedGamma.success, true);
        const emptied = await bin.emptyRecycleBin();
        equal('empty recycle bin succeeds', emptied.success, true);
        equal('empty recycle bin reports removed count', emptied.removedCount, 2);
        equal('empty recycle bin removes all entries', (await bin.list()).entries.length, 0);
        equal('empty recycle bin removes entry directories', fs.readdirSync(path.join(dataPath, '.recycle-bin', 'entries')).length, 0);
        deepEqual('empty recycle bin keeps profiles.json as empty array', readProfilesFile(profilesFile), []);
        const emptyAgain = await bin.emptyRecycleBin();
        check('empty on empty recycle bin succeeds with zero count', emptyAgain.success === true && emptyAgain.removedCount === 0);
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_BETA)]);
        createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        createProfileDirectory(dataPath, PROFILE_BETA.id);
        let clock = Date.UTC(2026, 5, 1, 0, 0, 0);
        const bin = createProfileRecycleBin({ dataPath, profilesFile, now: () => clock });

        const deletedAlpha = await bin.deleteProfile(PROFILE_ALPHA.id, { retentionDays: 5 });
        equal('5-day retention remaining', deletedAlpha.entry.remainingDays, 5);
        const alphaEntryId = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8')).entries[0].entryId;
        const alphaEntryDir = recycleEntryDir(dataPath, alphaEntryId);
        clock += 2 * DAY_MS;
        const midList = await bin.list();
        equal('remaining days decreases to 3', midList.entries[0].remainingDays, 3);
        equal('no premature cleanup', midList.cleanedExpiredCount, 0);
        clock += 4 * DAY_MS;
        const expiredList = await bin.list();
        equal('expired entry auto-cleanup count on list', expiredList.cleanedExpiredCount, 1);
        equal('expired entry removed from list', expiredList.entries.length, 0);
        check('expired entry directory removed', !fs.existsSync(alphaEntryDir));
        deepEqual('expired cleanup keeps remaining profile', readProfilesFile(profilesFile), [PROFILE_BETA]);

        const deletedBeta = await bin.deleteProfile(PROFILE_BETA.id, { retentionDays: 1 });
        check('second entry stored for startup cleanup', deletedBeta.success === true);
        const betaEntryId = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8')).entries[0].entryId;
        const betaEntryDir = recycleEntryDir(dataPath, betaEntryId);
        clock += 1 * DAY_MS;
        const cleanup = await bin.cleanupExpired();
        equal('startup cleanup removes expired entry', cleanup.removedCount, 1);
        deepEqual('startup cleanup reports removed ids', cleanup.removedIds, [PROFILE_BETA.id]);
        check('startup cleanup removes expired directory', !fs.existsSync(betaEntryDir));
        equal('list empty after startup cleanup', (await bin.list()).entries.length, 0);
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_GAMMA)]);
        const clock = Date.UTC(2026, 8, 9, 8, 0, 0);
        const bin = createProfileRecycleBin({
            dataPath,
            profilesFile,
            now: () => clock,
            getCloudAuth: () => createMockCloudAuth(5)
        });
        const deleted = await bin.deleteProfile(PROFILE_GAMMA.id);
        equal('delete profile without browser data succeeds', deleted.success, true);
        equal('delete without data marks hasData false', deleted.entry.hasData, false);
        equal('entry without data listed with hasData false', (await bin.list()).entries[0].hasData, false);
        const restored = await bin.restoreProfile(PROFILE_GAMMA.id);
        equal('restore profile without data succeeds', restored.success, true);
        deepEqual('restore without data returns profile metadata', restored.profile, PROFILE_GAMMA);
        check('restore without data creates no empty directory', !fs.existsSync(path.join(dataPath, PROFILE_GAMMA.id)));
        deepEqual('profiles.json restored without data profile', readProfilesFile(profilesFile), [PROFILE_GAMMA]);
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_GAMMA)]);
        const originalAlphaTree = createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        createProfileDirectory(dataPath, PROFILE_GAMMA.id);
        const clock = Date.UTC(2026, 8, 10, 8, 0, 0);
        const bin = createProfileRecycleBin({
            dataPath,
            profilesFile,
            now: () => clock,
            getCloudAuth: () => createMockCloudAuth(5)
        });
        await bin.deleteProfile(PROFILE_ALPHA.id);

        writeProfiles(profilesFile, [cloneValue(PROFILE_GAMMA), { id: PROFILE_ALPHA.id, name: 'duplicate' }]);
        const duplicateRestore = await bin.restoreProfile(PROFILE_ALPHA.id);
        equal('restore blocks duplicate profile id', duplicateRestore.code, 'PROFILE_ALREADY_EXISTS');
        equal('duplicate id block keeps recycle entry', (await bin.list()).entries.length, 1);
        equal('duplicate id block keeps profiles.json untouched', readProfilesFile(profilesFile).length, 2);

        writeProfiles(profilesFile, [cloneValue(PROFILE_GAMMA)]);
        fs.mkdirSync(path.join(dataPath, PROFILE_ALPHA.id), { recursive: true });
        fs.writeFileSync(path.join(dataPath, PROFILE_ALPHA.id, 'existing-marker.txt'), 'do-not-overwrite');
        const directoryConflict = await bin.restoreProfile(PROFILE_ALPHA.id);
        equal('restore blocks existing data directory', directoryConflict.code, 'PROFILE_DIRECTORY_CONFLICT');
        check(
            'directory conflict keeps existing marker intact',
            fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id, 'existing-marker.txt')) &&
            fs.readFileSync(path.join(dataPath, PROFILE_ALPHA.id, 'existing-marker.txt'), 'utf8') === 'do-not-overwrite'
        );
        removeTree(path.join(dataPath, PROFILE_ALPHA.id));
        const restored = await bin.restoreProfile(PROFILE_ALPHA.id);
        equal('restore succeeds after conflict cleared', restored.success, true);
        deepEqual('restored data matches original not conflict marker', snapshotTree(path.join(dataPath, PROFILE_ALPHA.id)), originalAlphaTree);

        const deletedAgain = await bin.deleteProfile(PROFILE_ALPHA.id);
        equal('profile soft deleted again for missing-data check', deletedAgain.success, true);
        const missingIndex = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8'));
        const missingEntryDir = recycleEntryDir(dataPath, missingIndex.entries[0].entryId);
        removeTree(path.join(missingEntryDir, 'profile-data'));
        const missingRestore = await bin.restoreProfile(PROFILE_ALPHA.id);
        equal('restore stops when recycled data is missing', missingRestore.code, 'RECYCLE_DATA_MISSING');
        equal('missing-data block keeps entry listed', (await bin.list()).entries.length, 1);
        check(
            'missing-data block keeps profile out of profiles.json',
            !readProfilesFile(profilesFile).some((profile) => profile.id === PROFILE_ALPHA.id)
        );
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA)]);
        createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        const bin = createProfileRecycleBin({ dataPath, profilesFile, now: () => Date.UTC(2026, 8, 11, 8, 0, 0) });
        const deleted = await bin.deleteProfile(PROFILE_ALPHA.id);
        equal('soft delete before index tamper succeeds', deleted.success, true);
        const outsideDir = path.join(dataPath, '.recycle-bin', 'outside-target');
        fs.mkdirSync(outsideDir, { recursive: true });
        fs.writeFileSync(path.join(outsideDir, 'sentinel.txt'), 'keep');
        const tampered = JSON.parse(fs.readFileSync(recycleIndexPath(dataPath), 'utf8'));
        tampered.entries[0].entryId = '../../outside-target';
        fs.writeFileSync(recycleIndexPath(dataPath), JSON.stringify(tampered, null, 2));
        equal('tampered entry id is ignored by list', (await bin.list()).entries.length, 0);
        const tamperedPurge = await bin.purgeProfile(PROFILE_ALPHA.id);
        equal('tampered entry id cannot be purged through traversal', tamperedPurge.code, 'RECYCLE_ENTRY_NOT_FOUND');
        const tamperedEmpty = await bin.emptyRecycleBin();
        check('tampered entry id is skipped by empty', tamperedEmpty.success === true && tamperedEmpty.removedCount === 0);
        check('tampered entry never touches outside target', fs.existsSync(path.join(outsideDir, 'sentinel.txt')));
    }

    {
        const dataPath = createCaseDir();
        const profilesFile = path.join(dataPath, 'profiles.json');
        writeProfiles(profilesFile, [cloneValue(PROFILE_ALPHA), cloneValue(PROFILE_BETA)]);
        createProfileDirectory(dataPath, PROFILE_ALPHA.id);
        createProfileDirectory(dataPath, PROFILE_BETA.id);
        const activeIds = new Set([PROFILE_ALPHA.id]);
        const bin = createProfileRecycleBin({
            dataPath,
            profilesFile,
            now: () => Date.UTC(2026, 8, 12, 8, 0, 0),
            isProfileActive: (id) => activeIds.has(id)
        });
        const runningPermanent = await bin.deleteProfilePermanent(PROFILE_ALPHA.id);
        equal('permanent rollback delete refuses running profile', runningPermanent.code, 'PROFILE_RUNNING');
        const badPermanent = await bin.deleteProfilePermanent('../escape');
        equal('permanent rollback delete rejects invalid id', badPermanent.code, 'INVALID_PROFILE_ID');
        activeIds.delete(PROFILE_ALPHA.id);
        const permanentDeleted = await bin.deleteProfilePermanent(PROFILE_ALPHA.id);
        equal('permanent rollback delete succeeds', permanentDeleted.success, true);
        equal('permanent rollback delete flags permanent', permanentDeleted.permanent, true);
        check('permanent rollback delete removes profile data directory', !fs.existsSync(path.join(dataPath, PROFILE_ALPHA.id)));
        deepEqual('permanent rollback delete removes only target from profiles.json', readProfilesFile(profilesFile), [PROFILE_BETA]);
        equal('permanent rollback delete adds zero entries to recycle bin', (await bin.list()).entries.length, 0);
    }
} finally {
    removeTree(tempRoot);
}

if (failures.length > 0) {
    console.error(`verify-recycle-bin failed: ${failures.length} failures, ${passed} passed`);
    process.exit(1);
}

console.log(`verify-recycle-bin passed ${passed} checks`);
console.log(JSON.stringify({ ok: true, passed, failed: 0 }));
