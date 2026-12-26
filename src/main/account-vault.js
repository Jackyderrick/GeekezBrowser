const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_ALGORITHMS = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' };
const ALLOWED_DIGITS = [6, 8];
const DEFAULT_PERIOD_SECONDS = 30;
const MIN_SECRET_BYTES = 10;
const MAX_SECRET_BYTES = 64;
const VAULT_FILE_NAME = 'account-vault.json';
const VAULT_KEY_FILE_NAME = 'account-vault.key';
const VAULT_VERSION = 1;
const PROFILE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/;
const FORBIDDEN_PROFILE_IDS = new Set(['__proto__', 'constructor', 'prototype']);

function createVaultError(code, message) {
    const error = new Error(message || code);
    error.code = code;
    return error;
}

function normalizeTotpAlgorithm(value) {
    const normalized = String(value || 'SHA1').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (normalized === 'SHA1' || normalized === 'SHA' || normalized === '') return 'SHA1';
    if (normalized === 'SHA256') return 'SHA256';
    if (normalized === 'SHA512') return 'SHA512';
    throw createVaultError('INVALID_TOTP_ALGORITHM', 'Unsupported TOTP algorithm');
}

function normalizeTotpDigits(value) {
    if (value === undefined || value === null || value === '') return 6;
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || !ALLOWED_DIGITS.includes(numeric)) {
        throw createVaultError('INVALID_TOTP_DIGITS', 'TOTP digits must be 6 or 8');
    }
    return numeric;
}

function normalizeTotpPeriod(value) {
    if (value === undefined || value === null || value === '') return DEFAULT_PERIOD_SECONDS;
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > 300) {
        throw createVaultError('INVALID_TOTP_PERIOD', 'TOTP period must be a whole number from 1 to 300');
    }
    return numeric;
}

function normalizeTotpSecret(rawSecret) {
    if (typeof rawSecret !== 'string') {
        throw createVaultError('INVALID_TOTP_SECRET', 'TOTP secret must be a Base32 string');
    }
    const secret = rawSecret.replace(/[\s-]+/g, '').toUpperCase().replace(/=+$/, '');
    if (!secret || !/^[A-Z2-7]+$/.test(secret)) {
        throw createVaultError('INVALID_TOTP_SECRET', 'TOTP secret is not valid Base32');
    }
    const decoded = decodeBase32(secret);
    if (decoded.length < MIN_SECRET_BYTES || decoded.length > MAX_SECRET_BYTES) {
        throw createVaultError('INVALID_TOTP_SECRET', 'TOTP secret byte length is out of range');
    }
    return secret;
}

function decodeBase32(secret) {
    let buffer = 0;
    let bitsLeft = 0;
    const output = [];
    for (const character of secret) {
        const value = BASE32_ALPHABET.indexOf(character);
        if (value < 0) throw createVaultError('INVALID_TOTP_SECRET', 'TOTP secret is not valid Base32');
        buffer = (buffer << 5) | value;
        bitsLeft += 5;
        while (bitsLeft >= 8) {
            bitsLeft -= 8;
            output.push((buffer >> bitsLeft) & 0xff);
        }
    }
    return Buffer.from(output);
}

function validateTotpSecret(rawSecret) {
    try {
        normalizeTotpSecret(rawSecret);
        return true;
    } catch (error) {
        return false;
    }
}

function safeDecodeUriComponent(value) {
    try {
        return decodeURIComponent(String(value || ''));
    } catch (error) {
        return String(value || '');
    }
}

function parseOtpAuthUri(uri) {
    let parsedUrl;
    try {
        parsedUrl = new URL(uri);
    } catch (error) {
        throw createVaultError('INVALID_OTPAUTH_URI', 'otpauth URI is malformed');
    }
    if (String(parsedUrl.protocol).toLowerCase() !== 'otpauth:') {
        throw createVaultError('INVALID_OTPAUTH_URI', 'otpauth URI has an invalid protocol');
    }
    const otpType = String(parsedUrl.hostname || '').toLowerCase();
    if (otpType !== 'totp') {
        throw createVaultError('UNSUPPORTED_OTP_TYPE', 'Only totp URIs are supported');
    }
    const secret = normalizeTotpSecret(parsedUrl.searchParams.get('secret') || '');
    const digits = normalizeTotpDigits(parsedUrl.searchParams.get('digits'));
    const period = normalizeTotpPeriod(parsedUrl.searchParams.get('period'));
    const algorithm = normalizeTotpAlgorithm(parsedUrl.searchParams.get('algorithm') || 'SHA1');
    const label = safeDecodeUriComponent(String(parsedUrl.pathname || '').replace(/^\/+/, ''));
    const separatorIndex = label.indexOf(':');
    const labelIssuer = separatorIndex >= 0 ? label.slice(0, separatorIndex).trim() : '';
    const labelAccount = separatorIndex >= 0 ? label.slice(separatorIndex + 1).trim() : label.trim();
    const issuer = String(parsedUrl.searchParams.get('issuer') || labelIssuer || '').trim();
    return {
        type: 'totp',
        secret,
        issuer,
        account: labelAccount,
        label,
        digits,
        period,
        algorithm
    };
}

function parseTotpInput(rawValue) {
    if (typeof rawValue !== 'string') {
        throw createVaultError('INVALID_TOTP_INPUT', 'TOTP input must be a string');
    }
    const trimmed = rawValue.trim();
    if (!trimmed) {
        throw createVaultError('INVALID_TOTP_INPUT', 'TOTP input is empty');
    }
    if (trimmed.toLowerCase().startsWith('otpauth://')) return parseOtpAuthUri(trimmed);
    return {
        type: 'totp',
        secret: normalizeTotpSecret(trimmed),
        issuer: '',
        account: '',
        label: '',
        digits: 6,
        period: DEFAULT_PERIOD_SECONDS,
        algorithm: 'SHA1'
    };
}

function generateTotp(secretInput, nowMs = Date.now(), options = {}) {
    let parsedInput;
    if (typeof secretInput === 'string' && secretInput.trim().toLowerCase().startsWith('otpauth://')) {
        parsedInput = parseTotpInput(secretInput);
    } else {
        parsedInput = {
            secret: normalizeTotpSecret(secretInput),
            digits: 6,
            period: DEFAULT_PERIOD_SECONDS,
            algorithm: 'SHA1'
        };
    }
    const digits = normalizeTotpDigits(options.digits !== undefined ? options.digits : parsedInput.digits);
    const period = normalizeTotpPeriod(options.period !== undefined ? options.period : parsedInput.period);
    const algorithm = normalizeTotpAlgorithm(options.algorithm !== undefined ? options.algorithm : parsedInput.algorithm);
    const nowValue = Number(nowMs);
    const effectiveNow = Number.isFinite(nowValue) ? nowValue : Date.now();
    const periodMs = period * 1000;
    const counter = Math.floor(effectiveNow / periodMs);
    const remainingSeconds = period - (Math.floor(effectiveNow / 1000) % period);
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigUInt64BE(BigInt(counter));
    const digest = crypto
        .createHmac(TOTP_ALGORITHMS[algorithm], decodeBase32(parsedInput.secret))
        .update(counterBuffer)
        .digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = ((digest[offset] & 0x7f) << 24) |
        ((digest[offset + 1] & 0xff) << 16) |
        ((digest[offset + 2] & 0xff) << 8) |
        (digest[offset + 3] & 0xff);
    const code = String(binary % (10 ** digits)).padStart(digits, '0');
    return { code, remainingSeconds, period, digits };
}

function normalizeProfileId(profileId) {
    const value = String(profileId || '').trim();
    if (!PROFILE_ID_PATTERN.test(value) || FORBIDDEN_PROFILE_IDS.has(value)) {
        throw createVaultError('INVALID_PROFILE_ID', 'Profile id is invalid');
    }
    return value;
}

function createNullRecordMap() {
    return Object.create(null);
}

function hasOwnRecord(records, profileId) {
    return Boolean(records) && Object.prototype.hasOwnProperty.call(records, profileId);
}

function normalizeText(value, maxLength) {
    return String(value === undefined || value === null ? '' : value).slice(0, maxLength);
}

function normalizeRecordInput(input, nowValue, existingRecord = null) {
    const source = input && typeof input === 'object' ? input : {};
    const existing = existingRecord && typeof existingRecord === 'object' ? existingRecord : null;
    const platform = normalizeText(source.platform, 64).trim() || 'Custom';
    let username = normalizeText(source.username, 256).trim();
    const password = normalizeText(source.password, 2048);
    const note = normalizeText(source.note, 2000);
    let totpSecret = '';
    let totpDigits = 6;
    let totpPeriod = DEFAULT_PERIOD_SECONDS;
    let totpAlgorithm = 'SHA1';
    let totpIssuer = normalizeText(source.totpIssuer, 128).trim();
    if (typeof source.totpSecret === 'string' && source.totpSecret.trim()) {
        const isOtpAuthUri = source.totpSecret.trim().toLowerCase().startsWith('otpauth://');
        const parsed = parseTotpInput(source.totpSecret);
        totpSecret = parsed.secret;
        const preserveExisting = !isOtpAuthUri && Boolean(existing && existing.totpSecret === parsed.secret);
        const hasExplicitDigits = source.totpDigits !== undefined && source.totpDigits !== null && source.totpDigits !== '';
        const hasExplicitPeriod = source.totpPeriod !== undefined && source.totpPeriod !== null && source.totpPeriod !== '';
        const hasExplicitAlgorithm = source.totpAlgorithm !== undefined && source.totpAlgorithm !== null && String(source.totpAlgorithm).trim() !== '';
        totpDigits = isOtpAuthUri
            ? parsed.digits
            : normalizeTotpDigits(hasExplicitDigits ? source.totpDigits : (preserveExisting ? existing.totpDigits : parsed.digits));
        totpPeriod = isOtpAuthUri
            ? parsed.period
            : normalizeTotpPeriod(hasExplicitPeriod ? source.totpPeriod : (preserveExisting ? existing.totpPeriod : parsed.period));
        totpAlgorithm = isOtpAuthUri
            ? parsed.algorithm
            : normalizeTotpAlgorithm(hasExplicitAlgorithm ? source.totpAlgorithm : (preserveExisting ? existing.totpAlgorithm : parsed.algorithm));
        if (isOtpAuthUri) {
            if (parsed.issuer) totpIssuer = parsed.issuer;
        } else if (!totpIssuer && preserveExisting && existing.totpIssuer) {
            totpIssuer = normalizeText(existing.totpIssuer, 128).trim();
        }
        if (!username && parsed.account) username = normalizeText(parsed.account, 256).trim();
    }
    return {
        platform,
        username,
        password,
        totpSecret,
        totpDigits,
        totpPeriod,
        totpAlgorithm,
        totpIssuer,
        note,
        updatedAt: nowValue
    };
}

function createEmptySummary(profileId) {
    return {
        profileId,
        hasAccount: false,
        platform: '',
        username: '',
        hasPassword: false,
        hasTotp: false,
        updatedAt: 0
    };
}

function summarizeRecord(profileId, record) {
    return {
        profileId,
        hasAccount: Boolean(record.username || record.password || record.totpSecret),
        platform: record.platform || 'Custom',
        username: record.username || '',
        hasPassword: Boolean(record.password),
        hasTotp: Boolean(record.totpSecret),
        updatedAt: Number(record.updatedAt) || 0
    };
}

function createAccountVault(options = {}) {
    const storageDirRaw = String(options.storageDir || options.dataPath || '').trim();
    if (!storageDirRaw) throw new Error('storageDir is required');
    const storageDir = path.resolve(storageDirRaw);
    const vaultFile = path.resolve(String(options.vaultFile || path.join(storageDir, VAULT_FILE_NAME)));
    const keyFile = path.resolve(String(options.keyFile || path.join(storageDir, VAULT_KEY_FILE_NAME)));
    const safeStorage = options.safeStorage || null;
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    let operationQueue = Promise.resolve();

    function enqueue(task) {
        const result = operationQueue.then(task);
        operationQueue = result.catch(() => { });
        return result;
    }

    function safeStorageAvailable() {
        try {
            return Boolean(
                safeStorage &&
                typeof safeStorage.isEncryptionAvailable === 'function' &&
                safeStorage.isEncryptionAvailable() === true &&
                typeof safeStorage.encryptString === 'function' &&
                typeof safeStorage.decryptString === 'function'
            );
        } catch (error) {
            return false;
        }
    }

    async function readOrCreateLocalKey() {
        try {
            const stored = await fs.promises.readFile(keyFile, 'utf8');
            const key = Buffer.from(stored.trim(), 'base64');
            if (key.length !== 32) throw createVaultError('VAULT_KEY_INVALID', 'Account vault key file is invalid');
            return key;
        } catch (error) {
            if (error?.code !== 'ENOENT') throw error;
        }
        await fs.promises.mkdir(path.dirname(keyFile), { recursive: true });
        const key = crypto.randomBytes(32);
        try {
            await fs.promises.writeFile(keyFile, key.toString('base64'), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
            return key;
        } catch (error) {
            if (error?.code === 'EEXIST') {
                const stored = await fs.promises.readFile(keyFile, 'utf8');
                const existing = Buffer.from(stored.trim(), 'base64');
                if (existing.length !== 32) throw createVaultError('VAULT_KEY_INVALID', 'Account vault key file is invalid');
                return existing;
            }
            throw error;
        }
    }

    async function encryptRecord(profileId, record) {
        const serialized = JSON.stringify(record);
        if (safeStorageAvailable()) {
            try {
                const encrypted = safeStorage.encryptString(serialized);
                const buffer = Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
                return { protection: 'safeStorage', ciphertext: buffer.toString('base64') };
            } catch (error) {
                throw createVaultError('VAULT_ENCRYPT_FAILED', 'Account vault encryption failed');
            }
        }
        const key = await readOrCreateLocalKey();
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(Buffer.from(profileId, 'utf8'));
        const ciphertext = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
        const authTag = cipher.getAuthTag();
        return {
            protection: 'local-aes-256-gcm',
            ciphertext: `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`
        };
    }

    async function decryptRecord(profileId, storedEntry) {
        if (!storedEntry || typeof storedEntry.ciphertext !== 'string') {
            throw createVaultError('VAULT_RECORD_INVALID', 'Account vault record is invalid');
        }
        let serialized = '';
        if (storedEntry.protection === 'safeStorage') {
            if (!safeStorageAvailable()) {
                throw createVaultError('VAULT_SAFE_STORAGE_UNAVAILABLE', 'Account vault requires safeStorage to decrypt this record');
            }
            try {
                const buffer = Buffer.from(storedEntry.ciphertext, 'base64');
                serialized = safeStorage.decryptString(buffer);
            } catch (error) {
                throw createVaultError('VAULT_DECRYPT_FAILED', 'Account vault record could not be decrypted');
            }
        } else if (storedEntry.protection === 'local-aes-256-gcm') {
            const parts = String(storedEntry.ciphertext).split(':');
            if (parts.length !== 4 || parts[0] !== 'v1') {
                throw createVaultError('VAULT_TAMPERED', 'Account vault record authentication failed');
            }
            try {
                const iv = Buffer.from(parts[1], 'base64');
                const authTag = Buffer.from(parts[2], 'base64');
                const ciphertext = Buffer.from(parts[3], 'base64');
                if (iv.length !== 12 || authTag.length !== 16) {
                    throw createVaultError('VAULT_TAMPERED', 'Account vault record authentication failed');
                }
                const key = await readOrCreateLocalKey();
                const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
                decipher.setAAD(Buffer.from(profileId, 'utf8'));
                decipher.setAuthTag(authTag);
                serialized = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
            } catch (error) {
                if (error?.code === 'VAULT_TAMPERED') throw error;
                throw createVaultError('VAULT_TAMPERED', 'Account vault record authentication failed');
            }
        } else {
            throw createVaultError('VAULT_RECORD_INVALID', 'Account vault protection mode is invalid');
        }
        try {
            const parsed = JSON.parse(serialized);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                throw new Error('invalid record payload');
            }
            return parsed;
        } catch (error) {
            if (error?.code === 'VAULT_TAMPERED') throw error;
            throw createVaultError('VAULT_TAMPERED', 'Account vault record payload is invalid');
        }
    }

    async function readVaultDocument() {
        let raw;
        try {
            raw = await fs.promises.readFile(vaultFile, 'utf8');
        } catch (error) {
            if (error?.code === 'ENOENT') return { version: VAULT_VERSION, records: createNullRecordMap() };
            throw error;
        }
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (error) {
            throw createVaultError('VAULT_CORRUPT', 'Account vault file is corrupt');
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw createVaultError('VAULT_CORRUPT', 'Account vault file is corrupt');
        }
        if (!parsed.records || typeof parsed.records !== 'object' || Array.isArray(parsed.records)) {
            throw createVaultError('VAULT_CORRUPT', 'Account vault records structure is invalid');
        }
        const records = createNullRecordMap();
        for (const key of Object.keys(parsed.records)) {
            if (!PROFILE_ID_PATTERN.test(key) || FORBIDDEN_PROFILE_IDS.has(key)) continue;
            records[key] = parsed.records[key];
        }
        return { version: VAULT_VERSION, records };
    }

    async function writeVaultDocument(document) {
        const directory = path.dirname(vaultFile);
        await fs.promises.mkdir(directory, { recursive: true });
        const serializedRecords = createNullRecordMap();
        for (const key of Object.keys(document.records)) {
            if (!PROFILE_ID_PATTERN.test(key) || FORBIDDEN_PROFILE_IDS.has(key)) continue;
            serializedRecords[key] = document.records[key];
        }
        const payload = {
            version: VAULT_VERSION,
            updatedAt: Number(now()),
            records: serializedRecords
        };
        const tempPath = path.join(
            directory,
            `.${path.basename(vaultFile)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
        );
        try {
            await fs.promises.writeFile(tempPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
            await fs.promises.rename(tempPath, vaultFile);
        } catch (error) {
            try {
                await fs.promises.unlink(tempPath);
            } catch (cleanupError) {
            }
            throw error;
        }
    }

    async function loadRecord(profileId) {
        const document = await readVaultDocument();
        if (!hasOwnRecord(document.records, profileId)) return null;
        return await decryptRecord(profileId, document.records[profileId]);
    }

    async function saveAccount(profileIdRaw, accountInput) {
        return enqueue(async () => {
            const profileId = normalizeProfileId(profileIdRaw);
            const timestamp = Number(now());
            const document = await readVaultDocument();
            const hadExistingRecord = hasOwnRecord(document.records, profileId);
            let existingRecord = null;
            if (hadExistingRecord) {
                try {
                    existingRecord = await decryptRecord(profileId, document.records[profileId]);
                } catch (error) {
                    existingRecord = null;
                }
            }
            const record = normalizeRecordInput(accountInput, timestamp, existingRecord);
            const hasSensitivePayload = Boolean(record.username || record.password || record.totpSecret);
            if (!hasSensitivePayload) {
                if (hadExistingRecord) {
                    delete document.records[profileId];
                    await writeVaultDocument(document);
                }
                return { success: true, deleted: hadExistingRecord, summary: createEmptySummary(profileId) };
            }
            const encrypted = await encryptRecord(profileId, record);
            document.records[profileId] = {
                protection: encrypted.protection,
                ciphertext: encrypted.ciphertext,
                updatedAt: timestamp
            };
            await writeVaultDocument(document);
            return { success: true, deleted: false, summary: summarizeRecord(profileId, record) };
        });
    }

    async function deleteAccount(profileIdRaw) {
        return enqueue(async () => {
            const profileId = normalizeProfileId(profileIdRaw);
            const document = await readVaultDocument();
            if (!hasOwnRecord(document.records, profileId)) {
                return { success: true, deleted: false, summary: createEmptySummary(profileId) };
            }
            delete document.records[profileId];
            await writeVaultDocument(document);
            return { success: true, deleted: true, summary: createEmptySummary(profileId) };
        });
    }

    async function purgeProfiles(profileIds) {
        return enqueue(async () => {
            const requestedIds = (Array.isArray(profileIds) ? profileIds : [profileIds])
                .map(value => String(value || '').trim())
                .filter(value => PROFILE_ID_PATTERN.test(value) && !FORBIDDEN_PROFILE_IDS.has(value));
            if (!requestedIds.length) return { success: true, removedIds: [] };
            const document = await readVaultDocument();
            const removedIds = [];
            for (const profileId of requestedIds) {
                if (!hasOwnRecord(document.records, profileId)) continue;
                delete document.records[profileId];
                removedIds.push(profileId);
            }
            if (removedIds.length) await writeVaultDocument(document);
            return { success: true, removedIds };
        });
    }

    async function getAccountDetails(profileIdRaw) {
        return enqueue(async () => {
            const profileId = normalizeProfileId(profileIdRaw);
            const record = await loadRecord(profileId);
            if (!record) return null;
            return {
                profileId,
                platform: record.platform || 'Custom',
                username: record.username || '',
                password: record.password || '',
                totpSecret: record.totpSecret || '',
                totpDigits: normalizeTotpDigits(record.totpDigits),
                totpPeriod: normalizeTotpPeriod(record.totpPeriod),
                totpAlgorithm: normalizeTotpAlgorithm(record.totpAlgorithm || 'SHA1'),
                totpIssuer: record.totpIssuer || '',
                note: record.note || '',
                updatedAt: Number(record.updatedAt) || 0
            };
        });
    }

    async function getAccountSummary(profileIdRaw) {
        return enqueue(async () => {
            const profileId = normalizeProfileId(profileIdRaw);
            const record = await loadRecord(profileId);
            return record ? summarizeRecord(profileId, record) : createEmptySummary(profileId);
        });
    }

    async function getAllAccountSummaries() {
        return enqueue(async () => {
            const document = await readVaultDocument();
            const summaries = [];
            for (const profileId of Object.keys(document.records).sort()) {
                try {
                    const record = await decryptRecord(profileId, document.records[profileId]);
                    summaries.push(summarizeRecord(profileId, record));
                } catch (error) {
                    summaries.push({
                        ...createEmptySummary(profileId),
                        corrupted: true,
                        errorCode: String(error?.code || 'VAULT_RECORD_CORRUPT')
                    });
                }
            }
            return summaries;
        });
    }

    async function getTotpCode(profileIdRaw, nowMs) {
        return enqueue(async () => {
            const profileId = normalizeProfileId(profileIdRaw);
            const record = await loadRecord(profileId);
            if (!record || !record.totpSecret) {
                return {
                    success: false,
                    code: 'NO_TOTP',
                    message: 'This environment has no 2FA secret'
                };
            }
            const generated = generateTotp(record.totpSecret, nowMs, {
                digits: record.totpDigits,
                period: record.totpPeriod,
                algorithm: record.totpAlgorithm || 'SHA1'
            });
            return {
                success: true,
                profileId,
                code: generated.code,
                remainingSeconds: generated.remainingSeconds,
                period: generated.period,
                digits: generated.digits
            };
        });
    }

    function describeProtection() {
        return safeStorageAvailable() ? 'safeStorage' : 'local-aes-256-gcm';
    }

    return {
        storageDir,
        vaultFile,
        keyFile,
        saveAccount,
        deleteAccount,
        purgeProfiles,
        getAccountDetails,
        getAccountSummary,
        getAllAccountSummaries,
        getTotpCode,
        describeProtection
    };
}

module.exports = {
    createAccountVault,
    parseTotpInput,
    validateTotpSecret,
    generateTotp,
    normalizeTotpSecret,
    normalizeTotpAlgorithm,
    TOTP_ALGORITHMS
};
