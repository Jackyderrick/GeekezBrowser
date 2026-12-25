import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';
import { createRequire } from 'node:module';

const requireModule = createRequire(import.meta.url);

const fsExtraShim = {
    ensureDir: async directory => { await fs.mkdir(directory, { recursive: true }); },
    pathExists: async target => {
        try { await fs.access(target); return true; } catch { return false; }
    },
    readJson: async target => JSON.parse(await fs.readFile(target, 'utf8')),
    writeJson: async (target, value) => { await fs.writeFile(target, JSON.stringify(value), { encoding: 'utf8' }); },
    rename: (...args) => fs.rename(...args),
    remove: target => fs.rm(target, { recursive: true, force: true }),
    readFile: (...args) => fs.readFile(...args),
    writeFile: (...args) => fs.writeFile(...args),
    stat: (...args) => fs.stat(...args)
};

const xmlParserShim = {
    XMLParser: class XMLParser {
        parse() { return {}; }
    },
    XMLValidator: { validate: () => true }
};

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'fs-extra') return fsExtraShim;
    if (request === 'fast-xml-parser') return xmlParserShim;
    return originalLoad.call(this, request, parent, isMain);
};

const { WebDavSync, sanitizeErrorDetail, normalizeBusyProfiles } = requireModule('../src/main/webdav-sync.js');
const { buildBusyProfiles, createProfileSync } = requireModule('../src/main/profile-sync.js');
const { syncError, deriveSyncKey, encryptSyncData, decryptSyncData } = requireModule('../src/main/sync-format.js');

const PASSPHRASE = 'p0b-sync-ux-passphrase-2026';
let checkCount = 0;
let failureCount = 0;

function reportCheck(passed, label, detail) {
    checkCount += 1;
    if (!passed) failureCount += 1;
    console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`);
}

function reportValue(label, actual, expected) {
    reportCheck(actual === expected, label, `expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
}

class MemoryStore {
    constructor() {
        this.files = new Map();
    }
    async mkdir() {}
    async test() {}
    async verify() { return true; }
    async list() { return new Set(this.files.keys()); }
    async get(name) {
        const data = this.files.get(name);
        return data ? { status: 200, data: Buffer.from(data) } : null;
    }
    async put(name, data) { this.files.set(name, Buffer.from(data)); }
    async putVerified(name, data) {
        await this.put(name, data);
        await this.verify(name, data, true);
    }
    async remove(name) { this.files.delete(name); }
}

const buildSettingsRecord = () => ({
    version: 1,
    kind: 'settings',
    settings: {
        defaultPasswords: [],
        defaultBookmarks: [],
        preProxies: [],
        subscriptions: [],
        defaultBookmarkScope: { mode: 'all', tags: [] },
        defaultPasswordScope: { mode: 'all', tags: [] }
    }
});

const buildProfileRecord = (id, name) => ({
    version: 1,
    kind: 'profile',
    profile: { id, name, proxyStr: '', tags: [] },
    passwords: [],
    bookmarks: {}
});

const safeStorageStub = {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => 'dpapi',
    encryptStringAsync: async value => Buffer.from(value)
};

async function createEngine(directory, state, sharedStore, options = {}) {
    const initial = state;
    initial.applied = [];
    initial.events = [];
    initial.busy = Array.isArray(initial.busy) ? initial.busy : [];
    initial.busyProfiles = Array.isArray(initial.busyProfiles) ? initial.busyProfiles : [];
    const engine = new WebDavSync({
        directory,
        safeStorage: safeStorageStub,
        cloudAuth: options.cloudAuth || { getState: () => ({ authenticated: true }), getValidAccessToken: async () => 'token' },
        readSnapshot: async () => ({
            records: initial.records,
            busy: Array.isArray(initial.busy) ? initial.busy : [],
            busyProfiles: Array.isArray(initial.busyProfiles) ? initial.busyProfiles : []
        }),
        applyRecords: async changes => {
            for (const change of changes) {
                initial.records[change.key] = change.record;
                initial.applied.push(change.key);
            }
        },
        readBusyProfiles: options.readBusyProfiles,
        notify: status => { initial.events.push(status); }
    });
    await engine.init();
    engine.credentials = { passphrase: PASSPHRASE, password: '', r2SecretAccessKey: '' };
    engine.config = {
        provider: 'platform-r2', url: '', folder: 'TestSync', username: '',
        r2AccountId: '', r2BucketName: '', r2AccessKeyId: '', automatic: false, remember: false
    };
    engine.connectionSaved = true;
    engine.connectionTested = true;
    engine.createStore = () => sharedStore;
    return { engine, state: initial };
}

const main = async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'p0b-sync-ux-'));
    try {
        const sanitized = sanitizeErrorDetail('GET https://dav.example.com/private?token=abc user@example.com C:\\Users\\Alice\\secret.txt Bearer abcdefghijklmnopqrstuvwxyz');
        reportCheck(!sanitized.includes('https://'), 'sanitizeErrorDetail removes URL', sanitized);
        reportCheck(!sanitized.includes('@example.com'), 'sanitizeErrorDetail removes email', sanitized);
        reportCheck(!sanitized.includes('Alice'), 'sanitizeErrorDetail removes local path', sanitized);
        reportCheck(!sanitized.includes('abcdefghijklmnopqrstuvwxyz'), 'sanitizeErrorDetail removes bearer token', sanitized);
        reportCheck(sanitizeErrorDetail('x'.repeat(600)).length <= 240, 'sanitizeErrorDetail caps length');

        const normalizedBusy = normalizeBusyProfiles([
            'p1',
            { id: 'p1', name: 'Duplicate' },
            { id: 'p2', name: ' Beta ' },
            { id: '', name: 'blank' },
            { id: 'p3' }
        ]);
        reportValue('normalizeBusyProfiles dedupe count', normalizedBusy.length, 3);
        reportValue('normalizeBusyProfiles keeps first name', normalizedBusy[0].name, 'p1');
        reportValue('normalizeBusyProfiles trims name', normalizedBusy[1].name, 'Beta');
        reportValue('normalizeBusyProfiles falls back to id', normalizedBusy[2].name, 'p3');

        const busyFromProfileSync = buildBusyProfiles(
            [{ id: 'p1', name: 'Alpha 环境' }, { id: 'p2', name: '  ' }],
            ['p1', 'p2', 'p1', '']
        );
        reportValue('buildBusyProfiles count', busyFromProfileSync.length, 2);
        reportValue('buildBusyProfiles maps profile name', busyFromProfileSync[0].name, 'Alpha 环境');
        reportValue('buildBusyProfiles falls back to id', busyFromProfileSync[1].name, 'p2');

        const profileSyncRoot = path.join(tempRoot, 'profile-sync');
        const profileDataPath = path.join(profileSyncRoot, 'data');
        await fs.mkdir(profileDataPath, { recursive: true });
        const profilesFile = path.join(profileSyncRoot, 'profiles.json');
        const settingsFile = path.join(profileSyncRoot, 'settings.json');
        await fs.writeFile(profilesFile, JSON.stringify([
            { id: 'p1', name: 'Alpha 环境', proxyStr: '' },
            { id: 'p2', name: 'Beta', proxyStr: '' }
        ]), 'utf8');
        await fs.writeFile(settingsFile, '{}', 'utf8');
        const ipcHandlers = new Map();
        const profileSync = createProfileSync({
            app: { getPath: () => path.join(profileSyncRoot, 'user-data') },
            safeStorage: safeStorageStub,
            cloudAuth: { getState: () => ({ authenticated: true }), assertCanCreateProfile: () => ({ allowed: true }) },
            ipcMain: { handle: (name, handler) => { ipcHandlers.set(name, handler); } },
            dialog: {},
            paths: { DATA_PATH: profileDataPath, PROFILES_FILE: profilesFile, SETTINGS_FILE: settingsFile, DEFAULT_PASSWORDS_FILE: path.join(profileSyncRoot, 'default-passwords.json') },
            helpers: {
                runProfileApiTask: task => task(),
                readEncryptedPasswords: async () => [],
                readDefaultPasswordSettings: async () => ({ passwords: [] }),
                normalizeDefaultPasswords: value => Array.isArray(value) ? value : [],
                readPasskeyStore: async () => null,
                normalizeSettingsSnapshot: value => ({ defaultBookmarks: [], defaultBookmarkScope: { mode: 'all', tags: [] }, defaultPasswordScope: { mode: 'all', tags: [] }, ...(value || {}) }),
                normalizeBookmarksDocument: () => ({ roots: { bookmark_bar: { children: [] }, other: { children: [] }, synced: { children: [] } } }),
                buildProfileFromInput: async input => input,
                encryptData: value => Buffer.from(value),
                decryptData: value => JSON.parse(Buffer.from(value).toString('utf8')),
                commitProfileFiles: async () => {},
                profileResourceWrites: new Set(),
                busyProfileIds: () => ['p1'],
                notifyUIRefresh: () => {}
            },
            broadcast: () => {}
        });
        await profileSync.init();
        profileSync.credentials = { passphrase: PASSPHRASE, password: '', r2SecretAccessKey: '' };
        profileSync.config = { provider: 'platform-r2', url: '', folder: 'ProfileSyncTest', username: '', r2AccountId: '', r2BucketName: '', r2AccessKeyId: '', automatic: false, remember: false };
        profileSync.connectionSaved = true;
        profileSync.connectionTested = true;
        profileSync.createStore = () => new MemoryStore();
        const profileSyncBusy = await profileSync.preview().then(() => false).catch(error => error.code === 'syncInitialProfilesBusy');
        reportCheck(profileSyncBusy, 'profile-sync busy preview throws syncInitialProfilesBusy');
        const profileSyncStatus = profileSync.getStatus();
        reportValue('profile-sync busy status phase', profileSyncStatus.phase, 'error');
        reportValue('profile-sync busy status busyProfiles count', profileSyncStatus.busyProfiles.length, 1);
        reportValue('profile-sync busy status busyProfiles name', profileSyncStatus.busyProfiles[0].name, 'Alpha 环境');

        const sharedStore = new MemoryStore();

        const dirA = path.join(tempRoot, 'device-a');
        const stateA = { records: { settings: buildSettingsRecord(), 'profile:p1': buildProfileRecord('p1', 'Local A') } };
        const { engine: engineA } = await createEngine(dirA, stateA, sharedStore);
        const firstPlan = await engineA.preview();
        reportValue('initial preview reports remoteEmpty', firstPlan.remoteEmpty, true);
        reportValue('initial preview status phase idle', engineA.getStatus().phase, 'idle');
        const firstResult = await engineA.execute(firstPlan.id);
        const statusA = engineA.getStatus();
        reportValue('initial execute uploads settings and profile', firstResult.uploaded, 2);
        reportValue('successful execute status phase', statusA.phase, 'success');
        reportValue('successful execute status stage', statusA.stage, 'synced');
        reportValue('successful execute conflictCount zero', statusA.conflictCount, 0);
        reportValue('status payload exposes errorDetail', statusA.errorDetail, '');
        reportCheck(Array.isArray(statusA.busyProfiles), 'status payload exposes busyProfiles array');
        reportValue('successful execute has no overwrite backup', firstResult.localBackup, null);

        const dirB = path.join(tempRoot, 'device-b');
        const stateB = { records: { settings: buildSettingsRecord(), 'profile:p1': buildProfileRecord('p1', 'Cloud B') } };
        const { engine: engineB } = await createEngine(dirB, stateB, sharedStore);
        const conflictPlan = await engineB.preview();
        const conflictStatus = engineB.getStatus();
        reportValue('conflict preview status phase', conflictStatus.phase, 'conflict');
        reportValue('conflict preview conflictCount', conflictStatus.conflictCount, 1);
        const conflictRow = conflictPlan.rows.find(row => row.key === 'profile:p1');
        reportValue('conflict preview row action', conflictRow.action, 'conflict');
        const downloadChoice = `download:${conflictRow.remotes[0].id}`;
        const overwriteResult = await engineB.execute(conflictPlan.id, { 'profile:p1': downloadChoice });
        reportValue('cloud overwrite downloads one record', overwriteResult.downloaded, 1);
        reportCheck(Boolean(overwriteResult.localBackup?.file), 'cloud overwrite returns local backup metadata');
        reportValue('cloud overwrite applies remote record', stateB.records['profile:p1'].profile.name, 'Local A');
        const backupFile = path.join(dirB, 'backups', overwriteResult.localBackup.file);
        reportCheck(await fsExtraShim.pathExists(backupFile), 'local backup file exists on disk', backupFile);
        const decryptedBackup = await decryptSyncData(await fs.readFile(backupFile), PASSPHRASE);
        reportValue('backup file kind', decryptedBackup.data.kind, 'backup');
        reportValue('backup preserves overwritten local profile', decryptedBackup.data.records['profile:p1'].profile.name, 'Cloud B');
        reportCheck(Boolean(decryptedBackup.data.records.settings), 'backup preserves local settings');
        const statusB = engineB.getStatus();
        reportValue('overwrite status phase', statusB.phase, 'success');
        reportValue('overwrite status conflictCount', statusB.conflictCount, 0);
        reportValue('overwrite status lastLocalBackup file', statusB.lastLocalBackup?.file, overwriteResult.localBackup.file);

        const dirC = path.join(tempRoot, 'device-c');
        const stateC = { records: { settings: buildSettingsRecord(), 'profile:p1': buildProfileRecord('p1', 'Local C') } };
        const { engine: engineC } = await createEngine(dirC, stateC, sharedStore);
        const skipPlan = await engineC.preview();
        const skipRow = skipPlan.rows.find(row => row.key === 'profile:p1');
        reportValue('skip conflict preview row action', skipRow.action, 'conflict');
        const skipResult = await engineC.execute(skipPlan.id, { 'profile:p1': 'skip' });
        reportValue('skip conflict keeps local profile', stateC.records['profile:p1'].profile.name, 'Local C');
        reportValue('skip conflict applies nothing', stateC.applied.length, 0);
        reportValue('skip conflict keeps conflictCount', skipResult.conflicts, 1);
        const statusC = engineC.getStatus();
        reportValue('skip conflict status phase', statusC.phase, 'conflict');
        reportValue('skip conflict status conflictCount', statusC.conflictCount, 1);
        reportValue('skip conflict creates no overwrite backup', skipResult.localBackup, null);

        const dirD = path.join(tempRoot, 'device-d');
        const stateD = {
            records: { settings: buildSettingsRecord() },
            busy: ['profile:p1'],
            busyProfiles: [{ id: 'p1', name: 'Alpha 环境' }]
        };
        const { engine: engineD } = await createEngine(dirD, stateD, new MemoryStore());
        const busyPreviewFailed = await engineD.preview().then(() => false).catch(error => error.code === 'syncInitialProfilesBusy');
        reportCheck(busyPreviewFailed, 'busy preview throws syncInitialProfilesBusy');
        const busyStatus = engineD.getStatus();
        reportValue('busy error status phase', busyStatus.phase, 'error');
        reportValue('busy error status code', busyStatus.error, 'syncInitialProfilesBusy');
        reportValue('busy error status busyProfiles count', busyStatus.busyProfiles.length, 1);
        reportValue('busy error status busyProfiles name', busyStatus.busyProfiles[0].name, 'Alpha 环境');

        const dirE = path.join(tempRoot, 'device-e');
        const stateE = { records: { settings: buildSettingsRecord() }, busy: ['profile:p9'] };
        const { engine: engineE } = await createEngine(dirE, stateE, new MemoryStore(), {
            readBusyProfiles: async () => [{ id: 'p9', name: 'Beta 环境' }]
        });
        const readBusyFailed = await engineE.preview().then(() => false).catch(error => error.code === 'syncInitialProfilesBusy');
        reportCheck(readBusyFailed, 'readBusyProfiles fallback throws busy error');
        reportValue('readBusyProfiles supplies busy name', engineE.getStatus().busyProfiles[0].name, 'Beta 环境');

        const autoFailed = await engineD.operation(async () => {
            throw syncError('syncNetworkError', 'GET https://dav.example.com/secret?token=abcdef0123456789 user@example.com');
        }, 'auto').then(() => false).catch(() => true);
        reportCheck(autoFailed, 'auto operation propagates failure');
        const autoStatus = engineD.getStatus();
        reportValue('auto failure status origin', autoStatus.origin, 'auto');
        reportValue('auto failure status phase', autoStatus.phase, 'error');
        reportValue('auto failure status error', autoStatus.error, 'syncNetworkError');
        reportCheck(!autoStatus.errorDetail.includes('https://') && !autoStatus.errorDetail.includes('example.com'), 'auto failure errorDetail is sanitized', autoStatus.errorDetail);

        const authFailed = await engineD.operation(async () => {
            throw syncError('syncAuthError', 'AUTH_REQUIRED');
        }).then(() => false).catch(() => true);
        reportCheck(authFailed, 'auth failure propagates');
        const authStatus = engineD.getStatus();
        reportValue('auth failure status phase', authStatus.phase, 'unauthenticated');
        reportValue('auth failure status error', authStatus.error, 'syncAuthError');
        reportValue('auth failure status errorDetail', authStatus.errorDetail, 'AUTH_REQUIRED');

        const exportBuffer = await engineA.exportFile(PASSPHRASE);
        const exported = await decryptSyncData(exportBuffer, PASSPHRASE);
        const exportSecret = exported.secret;
        reportValue('export still produces backup payload', exported.data.kind, 'backup');
        reportValue('export status phase', engineA.getStatus().phase, 'success');
        reportValue('export status stage', engineA.getStatus().stage, 'exported');

        const roundTrip = await encryptSyncData({ version: 1, kind: 'backup', records: { settings: buildSettingsRecord() }, createdAt: Date.now() }, exportSecret);
        const importPreview = await engineA.previewImport(roundTrip, PASSPHRASE);
        reportValue('import preview source', importPreview.source, 'file');
        reportValue('import preview status phase', engineA.getStatus().phase, 'idle');
        reportValue('import preview status stage', engineA.getStatus().stage, 'preview');

        const dirF = path.join(tempRoot, 'device-f-offline');
        const stateF = {
            records: { settings: buildSettingsRecord(), 'profile:p1': buildProfileRecord('p1', 'Offline Local') },
            applied: [],
            busy: [],
            busyProfiles: []
        };
        const engineF = new WebDavSync({
            directory: dirF,
            safeStorage: safeStorageStub,
            cloudAuth: { getState: () => ({ authenticated: false }), getValidAccessToken: async () => '' },
            readSnapshot: async () => ({
                records: stateF.records,
                busy: stateF.busy,
                busyProfiles: stateF.busyProfiles
            }),
            applyRecords: async changes => {
                for (const change of changes) {
                    stateF.records[change.key] = change.record;
                    stateF.applied.push(change.key);
                }
            }
        });
        await engineF.init();
        reportValue('offline engine starts unconfigured without credentials', engineF.credentials, null);
        const offlinePreview = await engineF.previewImport(exportBuffer, PASSPHRASE);
        const offlineConflictRow = offlinePreview.rows.find(row => row.key === 'profile:p1');
        reportValue('offline conflict preview detects conflict', offlineConflictRow?.action, 'conflict');
        const offlineImportResult = await engineF.importFile(offlinePreview.id, { 'profile:p1': 'download' });
        reportValue('offline conflict import downloads record without syncUnlockRequired', offlineImportResult.downloaded, 1);
        reportCheck(Boolean(offlineImportResult.localBackup?.file), 'offline conflict import creates local backup');
        reportValue('offline conflict import overwrites target profile', stateF.records['profile:p1'].profile.name, 'Local A');
        const offlineBackupPath = path.join(dirF, 'backups', offlineImportResult.localBackup.file);
        reportCheck(await fsExtraShim.pathExists(offlineBackupPath), 'offline backup file exists on disk', offlineBackupPath);
        const offlineDecryptedBackup = await decryptSyncData(await fs.readFile(offlineBackupPath), PASSPHRASE);
        reportValue('offline backup preserves overwritten local profile', offlineDecryptedBackup.data.records['profile:p1'].profile.name, 'Offline Local');
        reportValue('offline conflict import status phase', engineF.getStatus().phase, 'success');
        reportValue('offline conflict import status stage', engineF.getStatus().stage, 'imported');
        reportValue('offline conflict import status lastLocalBackup', engineF.getStatus().lastLocalBackup?.file, offlineImportResult.localBackup.file);
    } finally {
        await fs.rm(tempRoot, { recursive: true, force: true });
    }
    console.log(`SUMMARY | checks=${checkCount} failed=${failureCount}`);
    if (failureCount > 0) process.exitCode = 1;
};

main().catch(error => {
    console.error('FATAL', error);
    process.exitCode = 1;
});
