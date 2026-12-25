const crypto = require('crypto');
const path = require('path');
const fs = require('fs-extra');
const { syncError, contentHash, validId, validateRecord, deriveSyncKey, encryptSyncData, decryptSyncData } = require('./sync-format');
const { WebDavStore } = require('./webdav-store');
const { PlatformR2Store, ByocR2Store } = require('./r2-store');
const { SyncRevisions, planSync, mapConcurrent } = require('./sync-revisions');

const SYNC_PROVIDERS = ['webdav', 'platform-r2', 'byoc-r2'];
const SYNC_PHASES = ['idle', 'syncing', 'success', 'conflict', 'error', 'unauthenticated'];
const LOCAL_BACKUP_FOLDER = 'backups';
const ERROR_DETAIL_LIMIT = 240;
const uuid = () => crypto.randomUUID();
const baseline = versions => ({ revision: versions[0].id, heads: versions.map(version => version.id).sort(), hash: versions[0].hash });

function sanitizeErrorDetail(detail) {
    const text = String(detail ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    if (!text) return '';
    return text
        .replace(/https?:\/\/[^\s]+/gi, '[url]')
        .replace(/(?:[A-Za-z]:\\|\/(?:home|Users|root)\/)[^\s]+/g, '[path]')
        .replace(/\/\/[^@\s]+@/g, '//[redacted]@')
        .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [redacted]')
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
        .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[token]')
        .slice(0, ERROR_DETAIL_LIMIT);
}

function normalizeBusyProfiles(list) {
    const seen = new Set();
    const result = [];
    for (const item of Array.isArray(list) ? list : []) {
        const id = String(typeof item === 'string' ? item : item?.id || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const name = String(typeof item === 'string' ? '' : item?.name || '').trim();
        result.push({ id, name: name || id });
    }
    return result;
}

class WebDavSync {
    constructor({ directory, safeStorage, cloudAuth, readSnapshot, applyRecords, readBusyProfiles, notify = () => {}, fetchImpl }) {
        this.directory = directory;
        this.safeStorage = safeStorage;
        this.cloudAuth = cloudAuth;
        this.readSnapshot = readSnapshot;
        this.applyRecords = applyRecords;
        this.readBusyProfiles = readBusyProfiles;
        this.notify = notify;
        this.fetchImpl = fetchImpl;
        this.state = { deviceId: uuid(), bases: {}, lastSync: null };
        this.config = {
            provider: 'platform-r2', url: '', folder: 'GeekEZ-Sync', username: '',
            r2AccountId: '', r2BucketName: '', r2AccessKeyId: '', automatic: false, remember: false
        };
        this.credentials = null;
        this.connectionSaved = false;
        this.secureStorageAvailable = false;
        this.status = {
            phase: 'idle', stage: 'idle', error: '', errorDetail: '', conflicts: 0, conflictCount: 0,
            deferred: 0, busyProfiles: [], origin: 'manual', lastLocalBackup: null
        };
        this.plan = null;
        this.busy = false;
        this.timer = null;
        this.busyProfiles = [];
        this.lastLocalBackup = null;
    }

    canRemember() {
        return this.secureStorageAvailable;
    }

    isConnectionConfigured() {
        if (this.config.provider === 'platform-r2') return Boolean(this.config.folder);
        if (this.config.provider === 'byoc-r2') {
            return Boolean(this.config.r2AccountId && this.config.r2BucketName && this.config.r2AccessKeyId);
        }
        return Boolean(this.config.url);
    }

    async init() {
        try {
            this.secureStorageAvailable = Boolean(
                await this.safeStorage?.isAsyncEncryptionAvailable?.() &&
                this.safeStorage.getSelectedStorageBackend?.() !== 'basic_text'
            );
        } catch {
            this.secureStorageAvailable = false;
        }
        await fs.ensureDir(this.directory);
        const file = path.join(this.directory, 'connection.json');
        if (await fs.pathExists(file)) {
            const stored = await fs.readJson(file);
            const hasStoredProvider = stored && Object.prototype.hasOwnProperty.call(stored.config || {}, 'provider');
            this.config = { ...this.config, ...stored.config };
            if (!hasStoredProvider || !SYNC_PROVIDERS.includes(this.config.provider)) this.config.provider = 'webdav';
            this.connectionSaved = this.isConnectionConfigured();
            if (stored.credentials && this.canRemember()) {
                try { this.credentials = JSON.parse(await this.safeStorage.decryptStringAsync(Buffer.from(stored.credentials, 'base64'))); }
                catch {
                    this.status = { ...this.status, phase: 'unauthenticated', stage: 'error', error: 'syncUnlockRequired', errorDetail: '' };
                }
            }
        }
        const stateFile = path.join(this.directory, 'state-v3.json');
        if (await fs.pathExists(stateFile)) {
            const state = await fs.readJson(stateFile);
            if (!state || !validId(state.deviceId) || !state.bases || typeof state.bases !== 'object' || Array.isArray(state.bases)) throw syncError('syncLocalError');
            for (const base of Object.values(state.bases)) {
                if (!base || !validId(base.revision) || !/^[a-f0-9]{64}$/.test(base.hash) || !Array.isArray(base.heads) ||
                    !base.heads.length || !base.heads.includes(base.revision) || base.heads.some(id => !validId(id))) throw syncError('syncLocalError');
            }
            this.state = state;
        }
        return this.getStatus();
    }

    getStatus() {
        const conflictCount = Math.max(0, Number(this.status.conflictCount ?? this.status.conflicts ?? 0) || 0);
        return {
            config: { ...this.config }, canRemember: this.canRemember(), unlocked: !!this.credentials,
            configured: this.connectionSaved, lastSync: this.state.lastSync, ...this.status,
            phase: SYNC_PHASES.includes(this.status.phase) ? this.status.phase : 'idle',
            errorDetail: sanitizeErrorDetail(this.status.errorDetail),
            conflicts: conflictCount, conflictCount,
            busyProfiles: normalizeBusyProfiles(this.status.busyProfiles),
            busy: this.busy
        };
    }

    setStatus(patch) {
        const next = { ...patch };
        if (Object.prototype.hasOwnProperty.call(next, 'conflicts') && !Object.prototype.hasOwnProperty.call(next, 'conflictCount')) {
            next.conflictCount = next.conflicts;
        }
        if (Object.prototype.hasOwnProperty.call(next, 'conflictCount')) {
            next.conflictCount = Math.max(0, Number(next.conflictCount) || 0);
            next.conflicts = next.conflictCount;
        }
        if (Object.prototype.hasOwnProperty.call(next, 'errorDetail')) next.errorDetail = sanitizeErrorDetail(next.errorDetail);
        if (Object.prototype.hasOwnProperty.call(next, 'busyProfiles')) next.busyProfiles = normalizeBusyProfiles(next.busyProfiles);
        if (Object.prototype.hasOwnProperty.call(next, 'phase') && !SYNC_PHASES.includes(next.phase)) next.phase = 'idle';
        Object.assign(this.status, next);
        this.notify(this.getStatus());
    }

    applySnapshotBusy(snapshot) {
        const raw = Array.isArray(snapshot?.busyProfiles)
            ? snapshot.busyProfiles
            : (Array.isArray(snapshot?.busy) ? snapshot.busy : [])
                .filter(key => typeof key === 'string' && key.startsWith('profile:'))
                .map(key => ({ id: key.slice(8), name: '' }));
        this.busyProfiles = normalizeBusyProfiles(raw);
        return this.busyProfiles;
    }

    async collectBusyProfiles() {
        try {
            if (typeof this.readBusyProfiles === 'function') {
                return normalizeBusyProfiles(await this.readBusyProfiles());
            }
            if (typeof this.readSnapshot === 'function') {
                return normalizeBusyProfiles(this.applySnapshotBusy(await this.readSnapshot()));
            }
        } catch { }
        return this.busyProfiles;
    }

    async writeLocalBackup(records, passphraseOverride = '') {
        const passphrase = typeof passphraseOverride === 'string' && passphraseOverride.length >= 12
            ? passphraseOverride
            : this.credentials?.passphrase;
        if (typeof passphrase !== 'string' || passphrase.length < 12) throw syncError('syncUnlockRequired');
        const secret = await deriveSyncKey(passphrase);
        const createdAt = Date.now();
        const buffer = await encryptSyncData({ version: 1, kind: 'backup', records, createdAt }, secret);
        const directory = path.join(this.directory, LOCAL_BACKUP_FOLDER);
        await fs.ensureDir(directory);
        const file = `local-backup-${createdAt}-${uuid().slice(0, 8)}.gksync`;
        const target = path.join(directory, file);
        await fs.writeFile(target, buffer, { mode: 0o600 });
        const backup = { file, at: createdAt, recordCount: Object.keys(records).length };
        this.lastLocalBackup = backup;
        return backup;
    }

    async atomicJson(name, value) {
        await fs.ensureDir(this.directory);
        const target = path.join(this.directory, name);
        const tmp = `${target}.${uuid()}.tmp`;
        try { await fs.writeJson(tmp, value, { mode: 0o600 }); await fs.rename(tmp, target); }
        finally { await fs.remove(tmp); }
    }

    async saveConfig(input) {
        await this.operation(async () => {
            const provider = SYNC_PROVIDERS.includes(input.provider) ? input.provider : 'webdav';
            const config = {
                provider,
                url: String(input.url || '').trim(),
                folder: String(input.folder || 'GeekEZ-Sync').trim(),
                username: String(input.username || ''),
                r2AccountId: String(input.r2AccountId || '').trim(),
                r2BucketName: String(input.r2BucketName || '').trim(),
                r2AccessKeyId: String(input.r2AccessKeyId || '').trim(),
                automatic: input.automatic === true,
                remember: input.remember === true
            };
            const targetFields = ['provider', 'url', 'folder', 'username', 'r2AccountId', 'r2BucketName', 'r2AccessKeyId'];
            const same = targetFields.every(key => config[key] === this.config[key]);
            const credentials = {
                password: input.password || (same ? this.credentials?.password : '') || '',
                passphrase: input.passphrase || (same ? this.credentials?.passphrase : '') || '',
                r2SecretAccessKey: input.r2SecretAccessKey || (same ? this.credentials?.r2SecretAccessKey : '') || ''
            };
            this.createStore(config, credentials);
            await deriveSyncKey(credentials.passphrase);
            if (config.remember && !this.canRemember()) throw syncError('syncKeychainUnavailable');
            const stored = { config };
            if (config.remember) stored.credentials = (await this.safeStorage.encryptStringAsync(JSON.stringify(credentials))).toString('base64');
            await this.atomicJson('connection.json', stored);
            if (!same) {
                this.state = { deviceId: this.state.deviceId, bases: {}, lastSync: null };
                await this.atomicJson('state-v3.json', this.state);
            }
            this.config = config;
            this.credentials = credentials;
            this.connectionSaved = true;
            this.plan = null;
            this.importPlan = null;
            this.connectionTested = false;
            this.revisions = null;
            this.setStatus({ phase: 'idle', stage: 'idle', error: '', errorDetail: '', conflicts: 0, conflictCount: 0, deferred: 0, busyProfiles: [] });
        });
        this.schedule();
        return this.getStatus();
    }

    async disconnect() {
        await this.operation(async () => {
            clearTimeout(this.timer);
            const config = {
                provider: 'platform-r2', url: '', folder: 'GeekEZ-Sync', username: '',
                r2AccountId: '', r2BucketName: '', r2AccessKeyId: '', automatic: false, remember: false
            };
            const state = { deviceId: this.state.deviceId, bases: {}, lastSync: null };
            await this.atomicJson('connection.json', { config });
            await this.atomicJson('state-v3.json', state);
            this.config = config;
            this.state = state;
            this.credentials = this.plan = this.importPlan = null;
            this.connectionSaved = false;
            this.connectionTested = false;
            this.revisions = null;
            this.setStatus({ phase: 'idle', stage: 'disconnected', error: '', errorDetail: '', conflicts: 0, conflictCount: 0, deferred: 0, busyProfiles: [] });
        });
        return this.getStatus();
    }

    cancelPreview(id) {
        if (this.busy) throw syncError('syncBusy');
        if (this.plan?.id === id) this.plan = null;
        if (this.importPlan?.id === id) this.importPlan = null;
        this.setStatus({ phase: 'idle', stage: 'idle', error: '', errorDetail: '', conflicts: 0, conflictCount: 0, deferred: 0 });
        this.schedule();
    }

    createStore(config = this.config, credentials = this.credentials) {
        if (!credentials) throw syncError('syncUnlockRequired');
        if (config.provider === 'platform-r2') {
            return new PlatformR2Store({ folder: config.folder, cloudAuth: this.cloudAuth }, this.fetchImpl);
        }
        if (config.provider === 'byoc-r2') {
            return new ByocR2Store({ ...config, r2SecretAccessKey: credentials.r2SecretAccessKey }, this.fetchImpl);
        }
        return new WebDavStore({ ...config, ...credentials }, this.fetchImpl);
    }

    store() {
        if (!this.credentials) throw syncError('syncUnlockRequired');
        this.revisions ||= new SyncRevisions(this.createStore(), this.credentials.passphrase);
        return this.revisions.store;
    }

    async operation(task, origin = 'manual') {
        if (this.busy) throw syncError('syncBusy');
        this.busy = true;
        this.setStatus({ phase: 'syncing', stage: 'working', error: '', errorDetail: '', origin, busyProfiles: this.busyProfiles });
        try { return await task(); }
        catch (error) {
            const code = error.code?.startsWith('sync') ? error.code : 'syncLocalError';
            const busyError = code === 'syncProfilesBusy' || code === 'syncInitialProfilesBusy';
            const busyProfiles = busyError ? await this.collectBusyProfiles() : this.busyProfiles;
            const unauthenticated = code === 'syncAuthError' || code === 'syncUnlockRequired';
            this.setStatus({
                phase: unauthenticated ? 'unauthenticated' : 'error',
                stage: 'error',
                error: code,
                errorDetail: error.detail || '',
                busyProfiles,
                origin
            });
            throw error;
        } finally { this.busy = false; this.notify(this.getStatus()); }
    }

    async test() {
        return this.operation(async () => {
            await this.store().test();
            await this.revisions.read(this.state);
            this.connectionTested = true;
            this.setStatus({ phase: 'success', stage: 'connected', error: '', errorDetail: '', conflicts: 0, conflictCount: 0 });
            return this.getStatus();
        });
    }

    async makePlan() {
        this.plan = null;
        this.importPlan = null;
        const store = this.store();
        await store.mkdir();
        const graph = await this.revisions.read(this.state);
        const local = await this.readSnapshot();
        this.applySnapshotBusy(local);
        const remoteEmpty = Object.keys(graph.entries).length === 0;
        if (remoteEmpty && local.busy.length) throw syncError('syncInitialProfilesBusy');
        const rows = planSync(local, graph, this.state.bases);
        const conflicts = rows.filter(row => row.action === 'conflict').length;
        const deferred = rows.filter(row => row.action === 'deferred').length;
        this.plan = { id: uuid(), graph, rows, local, store, remoteEmpty };
        this.setStatus({
            phase: conflicts ? 'conflict' : 'idle',
            stage: 'preview',
            error: '',
            errorDetail: '',
            conflicts,
            conflictCount: conflicts,
            deferred,
            busyProfiles: this.busyProfiles
        });
        return {
            id: this.plan.id, rows, remoteEmpty,
            profileCount: Object.keys(local.records).filter(key => key.startsWith('profile:')).length,
            conflicts, deferred, busyProfiles: this.busyProfiles
        };
    }

    async preview() { return this.operation(() => this.makePlan()); }

    async getRemoteRecord(plan, key, version) {
        plan.remoteSnapshots ||= new Map();
        if (!plan.remoteSnapshots.has(version.id)) {
            plan.remoteSnapshots.set(version.id, this.revisions.configuration(plan.graph.byId.get(version.id)));
        }
        const records = await plan.remoteSnapshots.get(version.id);
        return records[key];
    }

    async execute(planId, choices = {}) {
        const plan = this.plan;
        if (!plan || plan.id !== planId) throw syncError('syncPlanExpired');
        const latest = await this.readSnapshot();
        this.applySnapshotBusy(latest);
        if (plan.remoteEmpty) {
            if (latest.busy.length) throw syncError('syncInitialProfilesBusy');
            if (contentHash(latest.records) !== contentHash(plan.local.records)) throw syncError('syncPlanExpired');
        }
        const uploads = new Map(), downloads = [], accepted = new Map(), selectedRemotes = new Map();
        const overwrittenKeys = new Set();
        let unresolvedBranches = false;
        for (const row of plan.rows) {
            let action = row.action;
            const choice = plan.remoteEmpty ? undefined : choices[row.key];
            if (choice === 'skip') action = 'skip';
            if (action === 'conflict' || action === 'removed') action = choice || 'skip';
            const competing = new Set(row.remotes.map(version => version.hash)).size > 1;
            if (action === 'skip' || action === 'deferred' || latest.busy.includes(row.key)) {
                if (competing) unresolvedBranches = true;
                continue;
            }
            let selected = row.remote;
            if (typeof action === 'string' && action.startsWith('download:')) {
                selected = row.remotes.find(version => version.id === action.slice(9));
                if (!selected) throw syncError('syncInvalidData');
                action = 'download';
            } else if (action === 'download' && competing) throw syncError('syncInvalidData');
            if (!['upload', 'download', 'unchanged'].includes(action)) throw syncError('syncInvalidData');
            let record = latest.records[row.key];
            if ((record ? contentHash(record) : null) !== row.hash) throw syncError('syncPlanExpired');
            if (action === 'download') {
                if (!selected) throw syncError('syncInvalidData');
                if (record !== undefined) overwrittenKeys.add(row.key);
                record = await this.getRemoteRecord(plan, row.key, selected);
                downloads.push({ key: row.key, record, expectedHash: row.hash });
                selectedRemotes.set(row.key, selected);
            }
            if (action === 'upload') {
                if (!record) throw syncError('syncInvalidData');
                uploads.set(row.key, record);
            }
            accepted.set(row.key, { hash: contentHash(record), remotes: action === 'download' ? [selected] : row.remotes });
        }
        const shouldPublish = uploads.size > 0 || downloads.length > 0 && plan.graph.heads.length > 1;
        if (shouldPublish && unresolvedBranches) throw syncError('syncResolveBranches');
        let localBackup = null;
        if (overwrittenKeys.size > 0) localBackup = await this.writeLocalBackup(latest.records);
        const records = {};
        if (shouldPublish) {
            await mapConcurrent(plan.rows, async row => {
                if (uploads.has(row.key)) { records[row.key] = uploads.get(row.key); return; }
                const selected = selectedRemotes.get(row.key) || row.remote;
                if (!selected) return;
                const local = latest.records[row.key];
                records[row.key] = local && contentHash(local) === selected.hash ? local : await this.getRemoteRecord(plan, row.key, selected);
            });
        }
        if (shouldPublish && !this.connectionTested) {
            await plan.store.test();
            this.connectionTested = true;
        }
        const current = await this.revisions.read(this.state);
        if (current.signature !== plan.graph.signature) throw syncError('syncRemoteChanged');
        const published = shouldPublish ? await this.revisions.publish(current, records, this.state.deviceId) : null;
        const confirmed = published ? await this.revisions.read(this.state, [published.id]) : current;
        if (downloads.length) await this.applyRecords(downloads);
        for (const [key, entry] of accepted) {
            this.state.bases[key] = published ? baseline([{ id: published.id, hash: entry.hash }]) : baseline(entry.remotes);
        }
        this.state.lastSync = Date.now();
        await this.atomicJson('state-v3.json', this.state);
        if (published) await this.revisions.prune(confirmed);
        const remaining = await this.readSnapshot();
        this.applySnapshotBusy(remaining);
        const conflicts = planSync(remaining, confirmed, this.state.bases).filter(row => row.action === 'conflict').length;
        this.plan = null;
        this.setStatus({
            phase: conflicts ? 'conflict' : 'success',
            stage: 'synced',
            error: '',
            errorDetail: '',
            conflicts,
            conflictCount: conflicts,
            deferred: remaining.busy.length,
            busyProfiles: this.busyProfiles,
            lastLocalBackup: localBackup || this.lastLocalBackup
        });
        return { uploaded: uploads.size, downloaded: downloads.length, conflicts, deferred: remaining.busy.length, localBackup, backupFile: localBackup?.file || '' };
    }

    async sync(planId, choices) { return this.operation(() => this.execute(planId, choices)); }

    schedule() {
        clearTimeout(this.timer);
        if (!this.config.automatic || !this.credentials) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            if (this.busy) { this.schedule(); return; }
            if (this.plan || this.importPlan) return;
            this.operation(async () => {
                try {
                    const plan = await this.makePlan();
                    if (plan.remoteEmpty) { this.setStatus({ phase: 'idle', stage: 'idle' }); return; }
                    return await this.execute(plan.id);
                } finally { this.plan = null; }
            }, 'auto').catch(() => {});
        }, 2500);
        this.timer.unref?.();
    }

    async history() {
        return this.operation(async () => {
            this.plan = this.importPlan = null;
            await this.store().mkdir();
            const graph = await this.revisions.read(this.state);
            const versions = this.revisions.history(graph).map(version => ({
                id: version.id, at: version.at, device: version.device, current: graph.heads.some(head => head.id === version.id),
                profileCount: Object.keys(version.records).filter(key => key.startsWith('profile:')).length
            }));
            this.setStatus({ phase: 'idle', stage: 'idle', error: '', errorDetail: '' });
            return versions;
        });
    }

    async restore(versionId) {
        return this.operation(async () => {
            try {
                await this.makePlan();
                const plan = this.plan;
                const version = this.revisions.history(plan.graph).find(item => item.id === versionId);
                if (!version) throw syncError('syncVersionMissing');
                if (plan.local.busy.length) throw syncError('syncProfilesBusy');
                const records = await this.revisions.configuration(version);
                const changes = Object.entries(records).map(([key, record]) => ({
                    key, record, expectedHash: plan.local.records[key] ? contentHash(plan.local.records[key]) : null
                }));
                const localBackup = Object.keys(plan.local.records).length ? await this.writeLocalBackup(plan.local.records) : null;
                await this.applyRecords(changes);
                for (const key of Object.keys(version.records)) this.state.bases[key] = baseline([plan.graph.entries[key].heads[0]]);
                await this.atomicJson('state-v3.json', this.state);
                this.setStatus({
                    phase: 'success', stage: 'restored', error: '', errorDetail: '',
                    conflicts: 0, conflictCount: 0, busyProfiles: this.busyProfiles,
                    lastLocalBackup: localBackup || this.lastLocalBackup
                });
                return { ...this.getStatus(), localBackup };
            } finally { this.plan = null; }
        });
    }

    async exportFile(passphrase) {
        return this.operation(async () => {
            const secret = await deriveSyncKey(passphrase || this.credentials?.passphrase);
            const snapshot = await this.readSnapshot();
            this.applySnapshotBusy(snapshot);
            if (snapshot.busy.length) throw syncError('syncProfilesBusy');
            const buffer = await encryptSyncData({ version: 1, kind: 'backup', records: snapshot.records, createdAt: Date.now() }, secret);
            this.setStatus({ phase: 'success', stage: 'exported', error: '', errorDetail: '', busyProfiles: this.busyProfiles });
            return buffer;
        });
    }

    async previewImport(buffer, passphrase) {
        return this.operation(async () => {
            this.plan = null;
            const password = passphrase || this.credentials?.passphrase;
            if (!password) throw syncError('syncPassphraseLength');
            const { data } = await decryptSyncData(buffer, password);
            if (data?.version !== 1 || data.kind !== 'backup' || !data.records || typeof data.records !== 'object' || Array.isArray(data.records)) throw syncError('syncInvalidData');
            const local = await this.readSnapshot();
            this.applySnapshotBusy(local);
            const rows = Object.entries(data.records).map(([key, record]) => {
                validateRecord(record, key);
                const hash = local.records[key] ? contentHash(local.records[key]) : null;
                const action = local.busy.includes(key) ? 'deferred' : hash === contentHash(record) ? 'unchanged' : hash ? 'conflict' : 'download';
                return { key, name: record.profile?.name || '', action, hash };
            });
            const conflicts = rows.filter(row => row.action === 'conflict').length;
            const deferred = rows.filter(row => row.action === 'deferred').length;
            this.importPlan = { id: uuid(), rows, records: data.records, passphrase: password };
            this.setStatus({
                phase: conflicts ? 'conflict' : 'idle', stage: 'preview', error: '', errorDetail: '',
                conflicts, conflictCount: conflicts, deferred, busyProfiles: this.busyProfiles
            });
            return { id: this.importPlan.id, rows, source: 'file', conflicts, deferred, busyProfiles: this.busyProfiles };
        });
    }

    async importFile(id, choices = {}) {
        return this.operation(async () => {
            const plan = this.importPlan;
            if (!plan || plan.id !== id) throw syncError('syncPlanExpired');
            const changes = plan.rows.filter(row => row.action === 'download' && choices[row.key] !== 'skip' || row.action === 'conflict' && choices[row.key] === 'download')
                .map(row => ({ key: row.key, record: plan.records[row.key], expectedHash: row.hash }));
            const current = await this.readSnapshot();
            this.applySnapshotBusy(current);
            const overwritesLocal = plan.rows.some(row => row.action === 'conflict' && choices[row.key] === 'download' && row.hash);
            const localBackup = overwritesLocal ? await this.writeLocalBackup(current.records, plan.passphrase) : null;
            await this.applyRecords(changes);
            this.importPlan = null;
            this.setStatus({
                phase: 'success', stage: 'imported', error: '', errorDetail: '',
                conflicts: 0, conflictCount: 0, busyProfiles: this.busyProfiles,
                lastLocalBackup: localBackup || this.lastLocalBackup
            });
            return { downloaded: changes.length, localBackup, backupFile: localBackup?.file || '' };
        });
    }
}

module.exports = { WebDavStore, WebDavSync, planSync, sanitizeErrorDetail, normalizeBusyProfiles };
