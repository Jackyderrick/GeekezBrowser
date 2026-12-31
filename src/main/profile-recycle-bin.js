const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validId } = require('./sync-format');

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 3650;
const RECYCLE_ROOT_NAME = '.recycle-bin';
const INDEX_FILE_NAME = 'index.json';
const ENTRIES_DIR_NAME = 'entries';
const ENTRY_DATA_DIR_NAME = 'profile-data';
const INDEX_VERSION = 1;
const ENTRY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/;

function failResult(code, message, extra = {}) {
    return { success: false, code, message, ...extra };
}

function normalizeRetentionDays(value, fallback) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
    const floored = Math.floor(numeric);
    if (floored <= 0) return fallback;
    return Math.min(MAX_RETENTION_DAYS, floored);
}

function sanitizePort(value) {
    if (value === undefined || value === null || value === '') return '';
    const port = Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
    return String(port);
}

function isSafeHost(value) {
    const host = String(value || '').trim();
    if (!host || host.length > 253) return false;
    if (/^[0-9a-fA-F:]+$/.test(host) && host.includes(':')) return true;
    if (!/^[a-zA-Z0-9.-]+$/.test(host)) return false;
    if (host.includes('..') || host.startsWith('.') || host.endsWith('.')) return false;
    if (!host.includes('.')) {
        if (host.length > 24) return false;
        if (/^[a-zA-Z0-9+/_-]{24,}={0,2}$/.test(host)) return false;
    }
    return true;
}

function formatHost(value) {
    const host = String(value || '').trim();
    if (host.startsWith('[') && host.endsWith(']')) return host;
    return host.includes(':') ? `[${host}]` : host;
}

function buildEndpoint(host, port) {
    const normalizedHost = formatHost(host);
    if (!normalizedHost) return '';
    const normalizedPort = sanitizePort(port);
    return normalizedPort ? `${normalizedHost}:${normalizedPort}` : normalizedHost;
}

function parseHostPort(value) {
    const text = String(value || '').trim();
    if (!text) return null;
    const bracketMatch = text.match(/^\[([0-9a-fA-F:]+)\](?::(\d{1,5}))?$/);
    if (bracketMatch) {
        if (!isSafeHost(bracketMatch[1])) return null;
        if (bracketMatch[2] && !sanitizePort(bracketMatch[2])) return null;
        return { host: formatHost(bracketMatch[1]), port: sanitizePort(bracketMatch[2]) };
    }
    const plainMatch = text.match(/^([^:]+)(?::(\d{1,5}))?$/);
    if (!plainMatch) return null;
    if (!isSafeHost(plainMatch[1])) return null;
    if (plainMatch[2] && !sanitizePort(plainMatch[2])) return null;
    return { host: plainMatch[1], port: sanitizePort(plainMatch[2]) };
}

function decodeBase64Flexible(value) {
    const normalized = String(value || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    if (!normalized) return '';
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    try {
        return Buffer.from(padded, 'base64').toString('utf8');
    } catch (error) {
        return '';
    }
}

function extractEndpointFromUrl(rawUrl) {
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch (error) {
        return '';
    }
    const hostname = String(parsed.hostname || '').trim();
    if (!hostname) return '';
    const unwrapped = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
    if (!isSafeHost(unwrapped)) return '';
    return buildEndpoint(unwrapped, parsed.port);
}

function maskProxySummary(proxyStr) {
    const raw = String(proxyStr || '').trim();
    if (!raw) return { protocol: 'UNSET', endpoint: '', summary: 'UNSET' };
    if (raw.toLowerCase() === 'direct' || raw.toLowerCase() === 'direct:' + '/'.repeat(2)) return { protocol: 'DIRECT', endpoint: '', summary: 'DIRECT' };
    const schemeMatch = raw.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    const protocol = schemeMatch ? schemeMatch[1].toUpperCase() : 'PROXY';
    let body = schemeMatch ? raw.slice(schemeMatch[0].length) : raw;
    if (body[0] === '/' && body[1] === '/') body = body.slice(2);
    if (protocol === 'VMESS') {
        const payload = body.split('#')[0].trim();
        try {
            const config = JSON.parse(decodeBase64Flexible(payload));
            const host = String(config?.add || '').trim().replace(/^\[|\]$/g, '');
            if (isSafeHost(host)) {
                const endpoint = buildEndpoint(host, config?.port);
                return { protocol: 'VMESS', endpoint, summary: `VMESS ${endpoint}` };
            }
        } catch (error) {
            return { protocol: 'VMESS', endpoint: '', summary: 'VMESS' };
        }
        return { protocol: 'VMESS', endpoint: '', summary: 'VMESS' };
    }
    if (protocol === 'SS') {
        const payload = body.split('#')[0].trim();
        let hostSection = '';
        if (payload.includes('@')) {
            hostSection = payload.slice(payload.lastIndexOf('@') + 1);
        } else if (payload) {
            const decoded = decodeBase64Flexible(payload.split('?')[0]);
            if (decoded.includes('@')) hostSection = decoded.slice(decoded.lastIndexOf('@') + 1);
        }
        hostSection = hostSection.split('?')[0].split('/')[0].trim();
        const parsed = parseHostPort(hostSection);
        if (parsed) {
            const endpoint = buildEndpoint(parsed.host, parsed.port);
            return { protocol: 'SS', endpoint, summary: `SS ${endpoint}` };
        }
        return { protocol: 'SS', endpoint: '', summary: 'SS' };
    }
    const endpointFromUrl = extractEndpointFromUrl(raw);
    if (endpointFromUrl) {
        return { protocol, endpoint: endpointFromUrl, summary: `${protocol} ${endpointFromUrl}` };
    }
    const cleaned = body.split('#')[0].split('?')[0].split('/')[0].trim();
    const hostSection = cleaned.includes('@') ? cleaned.slice(cleaned.lastIndexOf('@') + 1) : cleaned;
    const parsed = parseHostPort(hostSection);
    if (parsed) {
        const endpoint = buildEndpoint(parsed.host, parsed.port);
        return { protocol, endpoint, summary: `${protocol} ${endpoint}` };
    }
    return { protocol, endpoint: '', summary: protocol };
}

function isStoredEntry(entry) {
    return Boolean(
        entry &&
        typeof entry === 'object' &&
        typeof entry.id === 'string' &&
        validId(entry.id) &&
        typeof entry.entryId === 'string' &&
        ENTRY_ID_PATTERN.test(entry.entryId) &&
        Number.isFinite(Number(entry.deletedAt)) &&
        Number.isFinite(Number(entry.expiresAt)) &&
        entry.profileSnapshot &&
        typeof entry.profileSnapshot === 'object' &&
        entry.profileSnapshot.id === entry.id
    );
}

function createProfileRecycleBin(options = {}) {
    const rawDataPath = String(options.dataPath || '').trim();
    if (!rawDataPath) throw new Error('dataPath is required');
    const dataPath = path.resolve(rawDataPath);
    const profilesFile = path.resolve(String(options.profilesFile || path.join(dataPath, 'profiles.json')));
    const recycleRoot = path.join(dataPath, RECYCLE_ROOT_NAME);
    const entriesRoot = path.join(recycleRoot, ENTRIES_DIR_NAME);
    const indexFile = path.join(recycleRoot, INDEX_FILE_NAME);
    const defaultRetentionDays = normalizeRetentionDays(options.retentionDays, DEFAULT_RETENTION_DAYS);
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const renameImpl = typeof options.renameImpl === 'function'
        ? options.renameImpl
        : (source, destination) => fs.promises.rename(source, destination);
    const copyFileImpl = typeof options.copyFileImpl === 'function'
        ? options.copyFileImpl
        : (source, destination) => fs.promises.copyFile(source, destination);
    const getCloudAuth = typeof options.getCloudAuth === 'function'
        ? options.getCloudAuth
        : () => options.cloudAuth || null;
    const isProfileActive = typeof options.isProfileActive === 'function'
        ? options.isProfileActive
        : () => false;
    const notifyPurgedProfiles = typeof options.onProfilesPurged === 'function'
        ? options.onProfilesPurged
        : null;

    async function purgeVaultRecords(profileIds) {
        if (!notifyPurgedProfiles || !Array.isArray(profileIds) || profileIds.length === 0) {
            return { ok: true, error: '' };
        }
        try {
            const result = await notifyPurgedProfiles([...new Set(profileIds)]);
            if (result && result.success === false) {
                return { ok: false, error: String(result.message || result.error || 'account vault cleanup failed') };
            }
            return { ok: true, error: '' };
        } catch (error) {
            return { ok: false, error: String(error?.message || error || 'account vault cleanup failed') };
        }
    }

    async function pathExists(target) {
        try {
            await fs.promises.lstat(target);
            return true;
        } catch (error) {
            if (error?.code === 'ENOENT') return false;
            throw error;
        }
    }

    async function removePathRecursive(target) {
        let stat;
        try {
            stat = await fs.promises.lstat(target);
        } catch (error) {
            if (error?.code === 'ENOENT') return;
            throw error;
        }
        if (stat.isSymbolicLink()) throw Object.assign(new Error('symbolic links are not allowed'), { code: 'RECYCLE_SYMLINK_REJECTED' });
        if (stat.isDirectory()) {
            const children = await fs.promises.readdir(target);
            for (const child of children) {
                await removePathRecursive(path.join(target, child));
            }
            await fs.promises.rmdir(target);
            return;
        }
        await fs.promises.unlink(target);
    }

    async function removePathResilient(target, attempts = 3) {
        let lastError = null;
        for (let attempt = 0; attempt < attempts; attempt += 1) {
            try {
                await removePathRecursive(target);
                return;
            } catch (error) {
                if (error?.code === 'ENOENT') return;
                if (error?.code === 'RECYCLE_SYMLINK_REJECTED') throw error;
                lastError = error;
                await new Promise((resolve) => setTimeout(resolve, 80 * (attempt + 1)));
            }
        }
        throw lastError;
    }

    function resolveEntryDir(entryId) {
        if (typeof entryId !== 'string' || !ENTRY_ID_PATTERN.test(entryId) || entryId.includes('..')) {
            throw new Error('invalid recycle entry id');
        }
        const entriesBase = path.resolve(entriesRoot);
        const resolved = path.resolve(entriesBase, entryId);
        if (path.dirname(resolved) !== entriesBase) throw new Error('recycle entry path escapes root');
        return resolved;
    }

    async function writeJsonAtomic(filePath, data) {
        const directory = path.dirname(filePath);
        await fs.promises.mkdir(directory, { recursive: true });
        const tempPath = path.join(
            directory,
            `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
        );
        try {
            await fs.promises.writeFile(tempPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
            await fs.promises.rename(tempPath, filePath);
        } catch (error) {
            try {
                await removePathResilient(tempPath, 1);
            } catch (cleanupError) {
            }
            throw error;
        }
    }

    async function readProfiles() {
        let raw;
        try {
            raw = await fs.promises.readFile(profilesFile, 'utf8');
        } catch (error) {
            if (error?.code === 'ENOENT') return [];
            throw error;
        }
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    }

    async function loadIndex() {
        let raw;
        try {
            raw = await fs.promises.readFile(indexFile, 'utf8');
        } catch (error) {
            if (error?.code === 'ENOENT') return { version: INDEX_VERSION, updatedAt: 0, entries: [] };
            throw error;
        }
        try {
            const parsed = JSON.parse(raw);
            const entries = Array.isArray(parsed?.entries) ? parsed.entries.filter(isStoredEntry) : [];
            return { version: INDEX_VERSION, updatedAt: Number(parsed?.updatedAt) || 0, entries };
        } catch (error) {
            const backupPath = `${indexFile}.corrupt-${Date.now()}.bak`;
            try {
                await fs.promises.copyFile(indexFile, backupPath);
            } catch (backupError) {
            }
            return { version: INDEX_VERSION, updatedAt: 0, entries: [] };
        }
    }

    async function hashFile(filePath) {
        return await new Promise((resolve, reject) => {
            const hash = crypto.createHash('sha256');
            const stream = fs.createReadStream(filePath);
            stream.on('error', reject);
            stream.on('data', (chunk) => hash.update(chunk));
            stream.on('end', () => resolve(hash.digest('hex')));
        });
    }

    async function collectTreeManifest(root) {
        const items = [];
        async function walk(current, relative) {
            const dirents = await fs.promises.readdir(current, { withFileTypes: true });
            dirents.sort((left, right) => left.name.localeCompare(right.name));
            for (const dirent of dirents) {
                const absolute = path.join(current, dirent.name);
                const itemRelative = relative ? `${relative}/${dirent.name}` : dirent.name;
                const stat = await fs.promises.lstat(absolute);
                if (stat.isSymbolicLink()) {
                    throw Object.assign(new Error('symbolic links are not allowed'), { code: 'RECYCLE_SYMLINK_REJECTED' });
                }
                if (stat.isDirectory()) {
                    items.push({ path: itemRelative, type: 'directory' });
                    await walk(absolute, itemRelative);
                    continue;
                }
                if (stat.isFile()) {
                    items.push({
                        path: itemRelative,
                        type: 'file',
                        size: stat.size,
                        sha256: await hashFile(absolute)
                    });
                    continue;
                }
                throw new Error(`unsupported file type: ${itemRelative}`);
            }
        }
        await walk(root, '');
        return items;
    }

    async function copyTreeVerified(source, destination) {
        await fs.promises.mkdir(destination, { recursive: true });
        async function walk(currentSource, currentDestination) {
            const dirents = await fs.promises.readdir(currentSource, { withFileTypes: true });
            for (const dirent of dirents) {
                const sourceItem = path.join(currentSource, dirent.name);
                const destinationItem = path.join(currentDestination, dirent.name);
                const stat = await fs.promises.lstat(sourceItem);
                if (stat.isSymbolicLink()) throw Object.assign(new Error('symbolic links are not allowed'), { code: 'RECYCLE_SYMLINK_REJECTED' });
                if (stat.isDirectory()) {
                    await fs.promises.mkdir(destinationItem, { recursive: true });
                    await walk(sourceItem, destinationItem);
                    continue;
                }
                if (stat.isFile()) {
                    await copyFileImpl(sourceItem, destinationItem);
                    continue;
                }
                throw new Error(`unsupported file type: ${dirent.name}`);
            }
        }
        await walk(source, destination);
        const sourceManifest = await collectTreeManifest(source);
        const destinationManifest = await collectTreeManifest(destination);
        if (JSON.stringify(sourceManifest) !== JSON.stringify(destinationManifest)) {
            throw Object.assign(new Error('directory copy verification failed'), { code: 'RECYCLE_COPY_VERIFY_FAILED' });
        }
        return sourceManifest;
    }

    async function validateTreeNoLinks(root) {
        const stat = await fs.promises.lstat(root);
        if (stat.isSymbolicLink()) throw Object.assign(new Error('symbolic links are not allowed'), { code: 'RECYCLE_SYMLINK_REJECTED' });
        if (!stat.isDirectory()) return;
        for (const child of await fs.promises.readdir(root)) await validateTreeNoLinks(path.join(root, child));
    }

    async function moveDirectory(source, destination) {
        await validateTreeNoLinks(source);
        await fs.promises.mkdir(path.dirname(destination), { recursive: true });
        if (await pathExists(destination)) {
            throw Object.assign(new Error('destination already exists'), { code: 'RECYCLE_DESTINATION_EXISTS' });
        }
        try {
            await renameImpl(source, destination);
            return 'rename';
        } catch (error) {
            const code = error?.code;
            if (!['EXDEV', 'EPERM', 'EACCES', 'ENOTSUP'].includes(code)) throw error;
        }
        let verified = false;
        try {
            await copyTreeVerified(source, destination);
            verified = true;
        } catch (error) {
            try {
                await removePathResilient(destination, 2);
            } catch (cleanupError) {
            }
            throw error;
        }
        try {
            await removePathResilient(source, 3);
        } catch (error) {
            if (verified) error.recoveryDestination = destination;
            throw error;
        }
        return 'copy-verified';
    }

    function toPublicEntry(entry, currentTime = Number(now())) {
        const expiresAt = Number(entry.expiresAt);
        const remainingDays = Math.max(0, Math.ceil((expiresAt - currentTime) / DAY_MS));
        return {
            id: entry.id,
            name: String(entry.name || ''),
            tags: Array.isArray(entry.tags) ? entry.tags.filter((tag) => typeof tag === 'string') : [],
            proxySummary: String(entry.proxySummary || 'UNSET'),
            proxyProtocol: String(entry.proxyProtocol || 'UNSET'),
            proxyEndpoint: String(entry.proxyEndpoint || ''),
            deletedAt: Number(entry.deletedAt),
            deletedAtIso: String(entry.deletedAtIso || new Date(Number(entry.deletedAt)).toISOString()),
            expiresAt,
            retentionDays: Number(entry.retentionDays) || defaultRetentionDays,
            remainingDays,
            hasData: Boolean(entry.hasData)
        };
    }

    async function allocateEntryId(profileId, timestamp) {
        for (let attempt = 0; attempt < 8; attempt += 1) {
            const candidate = `${profileId}-${timestamp}-${crypto.randomBytes(4).toString('hex')}`;
            if (!ENTRY_ID_PATTERN.test(candidate)) continue;
            const candidateDir = resolveEntryDir(candidate);
            if (!(await pathExists(candidateDir))) return candidate;
        }
        throw new Error('failed to allocate recycle entry');
    }

    async function cleanupExpired() {
        const index = await loadIndex();
        const currentTime = Number(now());
        const hasExpired = index.entries.some((entry) =>
            !Number.isFinite(Number(entry.expiresAt)) || Number(entry.expiresAt) <= currentTime);
        if (!hasExpired) return { success: true, removedCount: 0, removedIds: [], failedIds: [], expiredCleanupErrors: [] };
        const remaining = [];
        const removedIds = [];
        const failedIds = [];
        const expiredCleanupErrors = [];
        for (const entry of index.entries) {
            const expired = !Number.isFinite(Number(entry.expiresAt)) || Number(entry.expiresAt) <= currentTime;
            if (!expired) {
                remaining.push(entry);
                continue;
            }
            let entryDir;
            try {
                entryDir = resolveEntryDir(entry.entryId);
                if (await pathExists(entryDir)) await validateTreeNoLinks(entryDir);
            } catch (error) {
                remaining.push(entry);
                failedIds.push(entry.id);
                expiredCleanupErrors.push({ id: entry.id, error: error?.message || 'failed to delete expired recycle entry' });
                continue;
            }
            const vaultCleanup = await purgeVaultRecords([entry.id]);
            if (!vaultCleanup.ok) {
                remaining.push(entry);
                failedIds.push(entry.id);
                expiredCleanupErrors.push({ id: entry.id, error: vaultCleanup.error });
                continue;
            }
            try {
                await removePathResilient(entryDir, 3);
                removedIds.push(entry.id);
            } catch (error) {
                remaining.push(entry);
                failedIds.push(entry.id);
                expiredCleanupErrors.push({ id: entry.id, error: error?.message || 'failed to delete expired recycle entry' });
            }
        }
        if (removedIds.length) {
            index.entries = remaining;
            index.updatedAt = currentTime;
            await writeJsonAtomic(indexFile, index);
        }
        if (expiredCleanupErrors.length) {
            const firstError = expiredCleanupErrors[0].error;
            return failResult('ACCOUNT_VAULT_CLEANUP_FAILED', firstError, {
                removedCount: removedIds.length,
                removedIds,
                failedIds,
                expiredCleanupErrors,
                accountCleanupError: firstError
            });
        }
        return { success: true, removedCount: removedIds.length, removedIds, failedIds: [], expiredCleanupErrors: [] };
    }

    async function list() {
        const cleanup = await cleanupExpired();
        const index = await loadIndex();
        const currentTime = Number(now());
        const entries = index.entries
            .map((entry) => toPublicEntry(entry, currentTime))
            .sort((left, right) => right.deletedAt - left.deletedAt);
        if (cleanup.accountCleanupError) {
            return failResult('ACCOUNT_VAULT_CLEANUP_FAILED', cleanup.accountCleanupError, {
                entries,
                count: entries.length,
                defaultRetentionDays,
                cleanedExpiredCount: cleanup.removedCount,
                accountCleanupError: cleanup.accountCleanupError,
                expiredCleanupError: cleanup.accountCleanupError,
                failedIds: cleanup.failedIds || [],
                expiredCleanupErrors: cleanup.expiredCleanupErrors || []
            });
        }
        return {
            success: true,
            entries,
            count: entries.length,
            defaultRetentionDays,
            cleanedExpiredCount: cleanup.removedCount
        };
    }

    async function deleteProfile(id, deleteOptions = {}) {
        if (!validId(id)) return failResult('INVALID_PROFILE_ID', 'profile id is invalid');
        let active = false;
        try {
            active = Boolean(isProfileActive(id));
        } catch (error) {
            active = true;
        }
        if (active) {
            return failResult('PROFILE_RUNNING', 'stop the environment before deleting it', { running: true });
        }
        const profiles = await readProfiles();
        const profile = profiles.find((item) => item && item.id === id);
        if (!profile) return failResult('PROFILE_NOT_FOUND', 'profile not found');
        const timestamp = Number(now());
        if (!Number.isFinite(timestamp)) return failResult('RECYCLE_CLOCK_INVALID', 'clock is invalid');
        const retentionDays = normalizeRetentionDays(deleteOptions.retentionDays, defaultRetentionDays);
        const sourceDir = path.join(dataPath, id);
        const hadData = await pathExists(sourceDir);
        await fs.promises.mkdir(entriesRoot, { recursive: true });
        const entryId = await allocateEntryId(id, timestamp);
        const entryDir = resolveEntryDir(entryId);
        const storedDataDir = path.join(entryDir, ENTRY_DATA_DIR_NAME);
        let dataMoved = false;
        let profilesUpdated = false;
        try {
            await fs.promises.mkdir(entryDir, { recursive: true });
            if (hadData) {
                await moveDirectory(sourceDir, storedDataDir);
                dataMoved = true;
            }
            const remainingProfiles = profiles.filter((item) => !item || item.id !== id);
            await writeJsonAtomic(profilesFile, remainingProfiles);
            profilesUpdated = true;
            const index = await loadIndex();
            const proxyInfo = maskProxySummary(profile.proxyStr);
            const entry = {
                id,
                entryId,
                name: String(profile.name || ''),
                tags: Array.isArray(profile.tags) ? profile.tags.filter((tag) => typeof tag === 'string') : [],
                proxySummary: proxyInfo.summary,
                proxyProtocol: proxyInfo.protocol,
                proxyEndpoint: proxyInfo.endpoint,
                deletedAt: timestamp,
                deletedAtIso: new Date(timestamp).toISOString(),
                expiresAt: timestamp + retentionDays * DAY_MS,
                retentionDays,
                hasData: hadData,
                dataDirName: ENTRY_DATA_DIR_NAME,
                profileSnapshot: JSON.parse(JSON.stringify(profile))
            };
            index.entries.push(entry);
            index.updatedAt = timestamp;
            await writeJsonAtomic(indexFile, index);
            return { success: true, entry: toPublicEntry(entry, timestamp) };
        } catch (error) {
            if (profilesUpdated) {
                try {
                    await writeJsonAtomic(profilesFile, profiles);
                } catch (rollbackError) {
                }
            }
            if (dataMoved) {
                try {
                    const sourceMissing = !(await pathExists(sourceDir));
                    const storedPresent = await pathExists(storedDataDir);
                    if (sourceMissing && storedPresent) await moveDirectory(storedDataDir, sourceDir);
                } catch (rollbackError) {
                }
            }
            try {
                const storedPresent = await pathExists(storedDataDir);
                const preserveForRecovery = Boolean(error?.recoveryDestination) || (dataMoved && storedPresent);
                if (!preserveForRecovery && await pathExists(entryDir)) {
                    await removePathResilient(entryDir, 2);
                }
            } catch (cleanupError) {
            }
            return failResult('RECYCLE_DELETE_FAILED', error?.message || 'failed to move profile into recycle bin');
        }
    }

    function evaluateRestoreGuard(currentProfileCount) {
        const activeCloudAuth = getCloudAuth();
        if (!activeCloudAuth || typeof activeCloudAuth.assertCanCreateProfile !== 'function') return null;
        const guard = activeCloudAuth.assertCanCreateProfile(currentProfileCount);
        if (!guard || guard.allowed) return null;
        let entitlement = null;
        try {
            const state = typeof activeCloudAuth.getState === 'function' ? activeCloudAuth.getState() : null;
            entitlement = state?.entitlement || null;
        } catch (error) {
            entitlement = null;
        }
        const rawMax = guard.maxProfiles ?? entitlement?.maxProfiles ?? 0;
        const numericMax = Number(rawMax);
        const maxProfiles = Number.isFinite(numericMax) && numericMax > 0 ? numericMax : 0;
        const code = String(guard.code || 'PROFILE_LIMIT_EXCEEDED');
        return failResult(code, guard.message || code, {
            quotaExceeded: code === 'PROFILE_LIMIT_EXCEEDED',
            currentProfiles: currentProfileCount,
            maxProfiles,
            current: currentProfileCount,
            limit: maxProfiles,
            requiredProfiles: currentProfileCount + 1
        });
    }

    async function restoreProfile(id) {
        if (!validId(id)) return failResult('INVALID_PROFILE_ID', 'profile id is invalid');
        const expiredCleanup = await cleanupExpired();
        const expiredFailureExtra = expiredCleanup.accountCleanupError
            ? {
                expiredCleanupError: expiredCleanup.accountCleanupError,
                expiredFailedIds: expiredCleanup.failedIds || [],
                expiredCleanupErrors: expiredCleanup.expiredCleanupErrors || []
            }
            : {};
        const index = await loadIndex();
        const entry = index.entries.find((item) => item.id === id);
        if (!entry) return failResult('RECYCLE_ENTRY_NOT_FOUND', 'recycle entry not found', expiredFailureExtra);
        if (!entry.profileSnapshot || entry.profileSnapshot.id !== id) {
            return failResult('RECYCLE_ENTRY_CORRUPT', 'recycle entry metadata is invalid', expiredFailureExtra);
        }
        const profiles = await readProfiles();
        const guardFailure = evaluateRestoreGuard(profiles.length);
        if (guardFailure) return { ...guardFailure, ...expiredFailureExtra };
        let active = false;
        try {
            active = Boolean(isProfileActive(id));
        } catch (error) {
            active = true;
        }
        if (active) return failResult('PROFILE_RUNNING', 'profile is currently active', { running: true, ...expiredFailureExtra });
        if (profiles.some((item) => item && item.id === id)) {
            return failResult('PROFILE_ALREADY_EXISTS', 'profile id already exists in profile list', expiredFailureExtra);
        }
        let entryDir;
        try {
            entryDir = resolveEntryDir(entry.entryId);
        } catch (error) {
            return failResult('RECYCLE_ENTRY_CORRUPT', 'recycle entry path is invalid', expiredFailureExtra);
        }
        try {
            if (await pathExists(entryDir)) await validateTreeNoLinks(entryDir);
        } catch (error) {
            return failResult('RECYCLE_RESTORE_FAILED', error?.message || 'failed to restore profile', expiredFailureExtra);
        }
        const storedDataDir = path.join(entryDir, ENTRY_DATA_DIR_NAME);
        const targetDir = path.join(dataPath, id);
        const storedDataExists = await pathExists(storedDataDir);
        if (entry.hasData && !storedDataExists) {
            return failResult('RECYCLE_DATA_MISSING', 'recycled profile data is missing', expiredFailureExtra);
        }
        if (await pathExists(targetDir)) {
            return failResult('PROFILE_DIRECTORY_CONFLICT', 'profile data directory already exists', expiredFailureExtra);
        }
        let dataRestored = false;
        let profilesWritten = false;
        try {
            if (storedDataExists) {
                await moveDirectory(storedDataDir, targetDir);
                dataRestored = true;
            }
            const restoredProfile = JSON.parse(JSON.stringify(entry.profileSnapshot));
            await writeJsonAtomic(profilesFile, [...profiles, restoredProfile]);
            profilesWritten = true;
            const nextIndex = await loadIndex();
            nextIndex.entries = nextIndex.entries.filter((item) => item.entryId !== entry.entryId);
            nextIndex.updatedAt = Number(now());
            await writeJsonAtomic(indexFile, nextIndex);
            try {
                await removePathResilient(entryDir, 2);
            } catch (cleanupError) {
            }
            return { success: true, profile: restoredProfile, entry: toPublicEntry(entry, Number(now())), ...expiredFailureExtra };
        } catch (error) {
            if (profilesWritten) {
                try {
                    await writeJsonAtomic(profilesFile, profiles);
                } catch (rollbackError) {
                }
            }
            if (dataRestored) {
                try {
                    const targetPresent = await pathExists(targetDir);
                    const storedMissing = !(await pathExists(storedDataDir));
                    if (targetPresent && storedMissing) await moveDirectory(targetDir, storedDataDir);
                } catch (rollbackError) {
                }
            }
            return failResult('RECYCLE_RESTORE_FAILED', error?.message || 'failed to restore profile', expiredFailureExtra);
        }
    }

    async function purgeProfile(id) {
        if (!validId(id)) return failResult('INVALID_PROFILE_ID', 'profile id is invalid');
        const expiredCleanup = await cleanupExpired();
        const expiredFailureExtra = expiredCleanup.accountCleanupError
            ? {
                expiredCleanupError: expiredCleanup.accountCleanupError,
                expiredFailedIds: expiredCleanup.failedIds || [],
                expiredCleanupErrors: expiredCleanup.expiredCleanupErrors || []
            }
            : {};
        const index = await loadIndex();
        const entryIndex = index.entries.findIndex((item) => item.id === id);
        if (entryIndex < 0) return failResult('RECYCLE_ENTRY_NOT_FOUND', 'recycle entry not found', expiredFailureExtra);
        const entry = index.entries[entryIndex];
        let entryDir;
        try {
            entryDir = resolveEntryDir(entry.entryId);
        } catch (error) {
            return failResult('RECYCLE_ENTRY_CORRUPT', 'recycle entry path is invalid', expiredFailureExtra);
        }
        try {
            if (await pathExists(entryDir)) await validateTreeNoLinks(entryDir);
        } catch (error) {
            return failResult('RECYCLE_PURGE_FAILED', error?.message || 'failed to delete recycled profile', expiredFailureExtra);
        }
        const vaultCleanup = await purgeVaultRecords([entry.id]);
        if (!vaultCleanup.ok) {
            return failResult('ACCOUNT_VAULT_CLEANUP_FAILED', vaultCleanup.error, {
                id,
                accountCleanupError: vaultCleanup.error,
                ...expiredFailureExtra
            });
        }
        try {
            await removePathResilient(entryDir, 3);
        } catch (error) {
            return failResult('RECYCLE_PURGE_FAILED', error?.message || 'failed to delete recycled profile', expiredFailureExtra);
        }
        index.entries.splice(entryIndex, 1);
        index.updatedAt = Number(now());
        try {
            await writeJsonAtomic(indexFile, index);
        } catch (error) {
            return failResult('RECYCLE_PURGE_FAILED', error?.message || 'failed to update recycle bin index', expiredFailureExtra);
        }
        return { success: true, id, removed: toPublicEntry(entry, Number(now())), ...expiredFailureExtra };
    }

    async function emptyRecycleBin() {
        const cleanup = await cleanupExpired();
        const index = await loadIndex();
        const removedIds = [];
        const remainingEntries = [];
        const vaultFailureMessages = [];
        const failedIds = [...(cleanup.failedIds || [])];
        for (const entry of index.entries) {
            let entryDir;
            try {
                entryDir = resolveEntryDir(entry.entryId);
            } catch (error) {
                removedIds.push(entry.id);
                continue;
            }
            try {
                if (await pathExists(entryDir)) await validateTreeNoLinks(entryDir);
            } catch (error) {
                remainingEntries.push(entry);
                if (!failedIds.includes(entry.id)) failedIds.push(entry.id);
                continue;
            }
            const vaultCleanup = await purgeVaultRecords([entry.id]);
            if (!vaultCleanup.ok) {
                remainingEntries.push(entry);
                if (!failedIds.includes(entry.id)) failedIds.push(entry.id);
                vaultFailureMessages.push(vaultCleanup.error);
                continue;
            }
            try {
                await removePathResilient(entryDir, 3);
                removedIds.push(entry.id);
            } catch (error) {
                remainingEntries.push(entry);
                if (!failedIds.includes(entry.id)) failedIds.push(entry.id);
            }
        }
        index.entries = remainingEntries;
        index.updatedAt = Number(now());
        try {
            await writeJsonAtomic(indexFile, index);
        } catch (error) {
            return failResult('RECYCLE_EMPTY_FAILED', error?.message || 'failed to update recycle bin index', {
                removedCount: removedIds.length,
                removedIds
            });
        }
        const accountCleanupError = vaultFailureMessages[0] || cleanup.accountCleanupError || '';
        const expiredFailureExtra = cleanup.accountCleanupError
            ? {
                expiredCleanupError: cleanup.accountCleanupError,
                expiredCleanupErrors: cleanup.expiredCleanupErrors || []
            }
            : {};
        if (accountCleanupError) {
            return failResult('ACCOUNT_VAULT_CLEANUP_FAILED', accountCleanupError, {
                removedCount: removedIds.length,
                removedIds,
                failedCount: remainingEntries.length,
                failedIds,
                expiredRemovedCount: cleanup.removedCount,
                accountCleanupError,
                ...expiredFailureExtra
            });
        }
        if (remainingEntries.length) {
            return failResult('RECYCLE_EMPTY_FAILED', 'some recycle entries could not be deleted', {
                removedCount: removedIds.length,
                removedIds,
                failedCount: remainingEntries.length,
                failedIds
            });
        }
        return {
            success: true,
            removedCount: removedIds.length,
            removedIds,
            expiredRemovedCount: cleanup.removedCount
        };
    }

    async function deleteProfilePermanent(id) {
        if (!validId(id)) return failResult('INVALID_PROFILE_ID', 'profile id is invalid');
        let active = false;
        try {
            active = Boolean(isProfileActive(id));
        } catch (error) {
            active = true;
        }
        if (active) {
            return failResult('PROFILE_RUNNING', 'stop the environment before deleting it', { running: true });
        }
        const profiles = await readProfiles();
        const profile = profiles.find((item) => item && item.id === id);
        if (!profile) return failResult('PROFILE_NOT_FOUND', 'profile not found');
        const sourceDir = path.join(dataPath, id);
        const remainingProfiles = profiles.filter((item) => !item || item.id !== id);
        try {
            const sourceExists = await pathExists(sourceDir);
            if (sourceExists) {
                await validateTreeNoLinks(sourceDir);
            }
            const vaultCleanup = await purgeVaultRecords([id]);
            if (!vaultCleanup.ok) {
                return failResult('ACCOUNT_VAULT_CLEANUP_FAILED', vaultCleanup.error, {
                    id,
                    permanent: true,
                    accountCleanupError: vaultCleanup.error
                });
            }
            if (sourceExists) {
                await removePathResilient(sourceDir, 3);
            }
            await writeJsonAtomic(profilesFile, remainingProfiles);
            return { success: true, id, permanent: true };
        } catch (error) {
            return failResult('PROFILE_PERMANENT_DELETE_FAILED', error?.message || 'failed to permanently delete profile');
        }
    }

    return {
        dataPath,
        profilesFile,
        recycleRoot,
        entriesRoot,
        indexFile,
        defaultRetentionDays,
        cleanupExpired,
        list,
        deleteProfile,
        deleteProfilePermanent,
        restoreProfile,
        purgeProfile,
        emptyRecycleBin
    };
}

module.exports = {
    createProfileRecycleBin,
    maskProxySummary,
    DEFAULT_RETENTION_DAYS,
    MAX_RETENTION_DAYS,
    RECYCLE_ROOT_NAME
};
