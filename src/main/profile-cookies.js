const fs = require('fs-extra');
const path = require('path');
const crypto = require('crypto');

const COOKIE_SEED_FILE_NAME = 'cookies-seed.json';
const COOKIE_APPLIED_STATE_FILE_NAME = 'cookies-applied-state.json';
const COOKIE_SEED_VERSION = 1;
const NETSCAPE_COLUMN_COUNT = 7;
const HTTP_ONLY_LINE_PREFIX = '#HttpOnly_';
const MILLISECOND_TIMESTAMP_THRESHOLD = 1e11;
const MAXIMUM_COOKIE_NAME_LENGTH = 256;
const MAXIMUM_SEED_COOKIE_COUNT = 5000;
const HOST_COOKIE_NAME_PREFIX = '__Host-';
const SECURE_COOKIE_NAME_PREFIX = '__Secure-';
const DEFAULT_HEADER_COOKIE_TTL_SECONDS = 365 * 24 * 60 * 60;
const TWO_LABEL_PUBLIC_SUFFIXES = new Set([
    'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
    'com.cn', 'net.cn', 'org.cn', 'gov.cn',
    'com.hk', 'com.tw', 'com.au', 'net.au', 'org.au',
    'co.jp', 'ne.jp', 'or.jp', 'com.sg', 'com.my', 'com.br',
    'com.mx', 'co.kr', 'co.in', 'com.vn', 'co.id', 'com.tr',
    'co.za', 'co.nz', 'com.ar', 'com.ph', 'co.th'
]);
const CDP_COOKIE_FIELDS = ['name', 'value', 'url', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'expires', 'priority', 'partitionKey'];

function parseStartupUrl(value) {
    try {
        const parsed = new URL(String(value ?? '').trim());
        return ['http:', 'https:'].includes(parsed.protocol) ? parsed : null;
    } catch {
        return null;
    }
}

function normalizeStartupUrls(value) {
    const items = Array.isArray(value) ? value : [];
    const seen = new Set();
    const normalized = [];
    for (const item of items) {
        const parsed = typeof item === 'string' ? parseStartupUrl(item) : null;
        if (!parsed || seen.has(parsed.href)) continue;
        seen.add(parsed.href);
        normalized.push(parsed.href);
    }
    return normalized;
}

function isValidStartupUrl(value) {
    return typeof value === 'string' && parseStartupUrl(value) !== null;
}

function normalizeSameSite(value) {
    const key = String(value ?? '').trim().toLowerCase();
    if (key === 'no_restriction' || key === 'none') return 'None';
    if (key === 'lax') return 'Lax';
    if (key === 'strict') return 'Strict';
    return undefined;
}

function normalizeCookiePriority(value) {
    const key = String(value ?? '').trim().toLowerCase();
    return ['low', 'medium', 'high'].includes(key) ? key : undefined;
}

function readCookieExpiresSeconds(rawCookie) {
    if (rawCookie?.session === true) return null;
    const rawValue = rawCookie?.expires ?? rawCookie?.expirationDate;
    const numericValue = Number(rawValue);
    if (!Number.isFinite(numericValue) || numericValue <= 0) return null;
    return numericValue > MILLISECOND_TIMESTAMP_THRESHOLD ? Math.floor(numericValue / 1000) : numericValue;
}

function readCookiePartitionKey(rawCookie) {
    const partitionKey = rawCookie?.partitionKey;
    if (!partitionKey || typeof partitionKey !== 'object' || Array.isArray(partitionKey)) return undefined;
    const topLevelSite = String(partitionKey.topLevelSite ?? '').trim();
    if (!topLevelSite) return undefined;
    return {
        topLevelSite,
        hasCrossSiteAncestor: partitionKey.hasCrossSiteAncestor === true
    };
}

function pickCdpCookieFields(cookie) {
    const result = {};
    for (const field of CDP_COOKIE_FIELDS) {
        if (cookie[field] !== undefined) result[field] = cookie[field];
    }
    return result;
}

function resolveCookieHost(rawCookie) {
    const declaredDomain = String(rawCookie?.domain ?? '').trim().toLowerCase();
    const declaredUrl = String(rawCookie?.url ?? '').trim();
    const parsedUrl = declaredUrl ? parseStartupUrl(declaredUrl) : null;
    const host = declaredDomain.replace(/^\./, '') || parsedUrl?.hostname?.toLowerCase() || '';
    return { host, declaredDomain, hasDeclaredDomain: declaredDomain.length > 0 };
}

function normalizeCookieForCdp(rawCookie) {
    if (!rawCookie || typeof rawCookie !== 'object' || Array.isArray(rawCookie)) throw new Error('Cookie 必须是对象');
    const name = String(rawCookie.name ?? '').trim();
    if (!name || name.length > MAXIMUM_COOKIE_NAME_LENGTH) throw new Error('Cookie 缺少合法 name');
    const { host, declaredDomain, hasDeclaredDomain } = resolveCookieHost(rawCookie);
    if (!host || !/^[a-z0-9.-]+$/.test(host)) throw new Error(`Cookie ${name} 缺少合法 domain`);

    const normalized = {
        name,
        value: String(rawCookie.value ?? ''),
        path: String(rawCookie.path ?? '').trim() || '/',
        secure: rawCookie.secure === true,
        httpOnly: rawCookie.httpOnly === true
    };

    const sameSite = normalizeSameSite(rawCookie.sameSite);
    if (sameSite) normalized.sameSite = sameSite;
    if (sameSite === 'None') normalized.secure = true;

    const expiresSeconds = readCookieExpiresSeconds(rawCookie);
    if (expiresSeconds !== null) normalized.expires = expiresSeconds;

    const priority = normalizeCookiePriority(rawCookie.priority);
    if (priority) normalized.priority = priority;

    const partitionKey = readCookiePartitionKey(rawCookie);
    if (partitionKey) normalized.partitionKey = partitionKey;

    const hostOnly = rawCookie.hostOnly === undefined
        ? !(hasDeclaredDomain && declaredDomain.startsWith('.'))
        : rawCookie.hostOnly === true;

    if (name.startsWith(HOST_COOKIE_NAME_PREFIX)) {
        normalized.secure = true;
        normalized.path = '/';
        normalized.url = `https://${host}/`;
        return pickCdpCookieFields(normalized);
    }

    if (name.startsWith(SECURE_COOKIE_NAME_PREFIX)) normalized.secure = true;
    normalized.domain = hostOnly ? host : `.${host}`;
    return pickCdpCookieFields(normalized);
}

function parseJsonCookies(text) {
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error('Cookie JSON 无法解析');
    }
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cookies) ? parsed.cookies : null;
    if (!items) throw new Error('Cookie JSON 需为数组或包含 cookies 数组的对象');
    return items.map((item, index) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`第 ${index + 1} 条 Cookie 不是对象`);
        return { ...item };
    });
}

function parseNetscapeCookies(text) {
    const cookies = [];
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const httpOnly = line.startsWith(HTTP_ONLY_LINE_PREFIX);
        if (!httpOnly && line.startsWith('#')) continue;
        const columns = (httpOnly ? line.slice(HTTP_ONLY_LINE_PREFIX.length) : line).split('\t');
        if (columns.length < NETSCAPE_COLUMN_COUNT) continue;
        const [domainColumn, includeSubdomainsColumn, pathColumn, secureColumn, expiresColumn, nameColumn, ...valueColumns] = columns;
        const name = nameColumn.trim();
        if (!name) continue;
        const isDomainCookie = String(includeSubdomainsColumn).trim().toUpperCase() === 'TRUE';
        const bareDomain = domainColumn.trim().replace(/^\./, '');
        if (!bareDomain) continue;
        cookies.push({
            name,
            value: valueColumns.join('\t'),
            domain: isDomainCookie ? `.${bareDomain}` : bareDomain,
            hostOnly: !isDomainCookie,
            path: pathColumn.trim() || '/',
            secure: String(secureColumn).trim().toUpperCase() === 'TRUE',
            httpOnly,
            expires: Number(expiresColumn)
        });
    }
    return cookies;
}

function isIpOrSingleLabelHost(hostname) {
    const host = String(hostname || '').trim().toLowerCase();
    if (!host) return true;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
    if (host.startsWith('[') || host.includes(':')) return true;
    return !host.includes('.');
}

function resolveHeaderCookieScope(hostname, cookieName) {
    const cleanHost = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
    if (String(cookieName || '').startsWith(HOST_COOKIE_NAME_PREFIX) || isIpOrSingleLabelHost(cleanHost)) {
        return { domain: cleanHost, hostOnly: true };
    }

    const labels = cleanHost.split('.').filter(Boolean);
    if (labels.length < 2) return { domain: cleanHost, hostOnly: true };

    const lastTwo = labels.slice(-2).join('.');
    if (TWO_LABEL_PUBLIC_SUFFIXES.has(lastTwo)) {
        if (labels.length <= 2) return { domain: cleanHost, hostOnly: true };
        return { domain: '.' + labels.slice(-3).join('.'), hostOnly: false };
    }

    return { domain: '.' + lastTwo, hostOnly: false };
}

function parseHeaderCookies(text, defaultUrl) {
    const targetUrl = parseStartupUrl(defaultUrl);
    if (!targetUrl) throw new Error('Cookie 头格式需要提供合法的 http 或 https 默认网址');
    const headerText = text.replace(/^\s*cookie\s*:/i, '').replace(/\r?\n/g, ' ');
    const defaultExpires = Math.floor(Date.now() / 1000) + DEFAULT_HEADER_COOKIE_TTL_SECONDS;
    const cookies = [];
    for (const segment of headerText.split(';')) {
        const pair = segment.trim();
        if (!pair) continue;
        const separatorIndex = pair.indexOf('=');
        if (separatorIndex <= 0) continue;
        const name = pair.slice(0, separatorIndex).trim();
        if (!name) continue;
        const scope = resolveHeaderCookieScope(targetUrl.hostname, name);
        const secure = targetUrl.protocol === 'https:' ||
            name.startsWith(HOST_COOKIE_NAME_PREFIX) ||
            name.startsWith(SECURE_COOKIE_NAME_PREFIX);
        const cookie = {
            name,
            value: pair.slice(separatorIndex + 1).trim(),
            domain: scope.domain,
            hostOnly: scope.hostOnly,
            path: '/',
            secure,
            httpOnly: false,
            expires: defaultExpires
        };
        if (secure) cookie.sameSite = 'None';
        cookies.push(cookie);
    }
    if (!cookies.length) throw new Error('Cookie 头中没有有效的键值对');
    return cookies;
}

function parseCookiesInput(rawText, defaultUrl = '') {
    const text = String(rawText ?? '').trim();
    if (!text) throw new Error('Cookie 内容为空');
    if (text.startsWith('[') || text.startsWith('{')) return parseJsonCookies(text);
    if (text.includes('\t')) {
        const netscapeCookies = parseNetscapeCookies(text);
        if (netscapeCookies.length) return netscapeCookies;
    }
    return parseHeaderCookies(text, defaultUrl);
}

async function applyCookiesToBrowser(browser, rawCookies) {
    if (!browser || typeof browser.setCookie !== 'function') throw new Error('浏览器实例不支持 Cookie 写入');
    const cdpCookies = [];
    const invalidNames = [];
    let skippedCount = 0;
    for (const rawCookie of Array.isArray(rawCookies) ? rawCookies : []) {
        try {
            cdpCookies.push(normalizeCookieForCdp(rawCookie));
        } catch {
            skippedCount += 1;
            invalidNames.push(String(rawCookie?.name ?? ''));
        }
    }
    if (!cdpCookies.length) return { appliedCount: 0, skippedCount, invalidNames };
    try {
        await browser.setCookie(...cdpCookies);
        return { appliedCount: cdpCookies.length, skippedCount, invalidNames };
    } catch {
        let appliedCount = 0;
        for (const cdpCookie of cdpCookies) {
            try {
                await browser.setCookie(cdpCookie);
                appliedCount += 1;
            } catch {
                skippedCount += 1;
                invalidNames.push(cdpCookie.name);
            }
        }
        return { appliedCount, skippedCount, invalidNames };
    }
}

function cookieIdentity(cookie) {
    const host = String(cookie?.domain || '').replace(/^\./, '').toLowerCase();
    return `${String(cookie?.name || '')}|${host}|${String(cookie?.path || '/')}`;
}

function mergeSeedItems(existingItems, incomingItems) {
    const merged = new Map();
    for (const cookie of Array.isArray(existingItems) ? existingItems : []) {
        try { merged.set(cookieIdentity(cookie), normalizeCookieForCdp(cookie)); } catch { }
    }
    for (const cookie of Array.isArray(incomingItems) ? incomingItems : []) {
        try { merged.set(cookieIdentity(cookie), normalizeCookieForCdp(cookie)); } catch { }
    }
    return [...merged.values()];
}

function normalizeSeedItems(rawCookies) {
    const items = [];
    for (const rawCookie of Array.isArray(rawCookies) ? rawCookies : []) {
        try {
            items.push(normalizeCookieForCdp(rawCookie));
        } catch {
            continue;
        }
        if (items.length >= MAXIMUM_SEED_COOKIE_COUNT) break;
    }
    return items;
}

function createCookieSeed(rawCookies) {
    return {
        version: COOKIE_SEED_VERSION,
        revision: crypto.randomUUID(),
        updatedAt: Date.now(),
        items: normalizeSeedItems(rawCookies)
    };
}

function normalizeSeedPayload(payload) {
    if (!payload || payload.version !== COOKIE_SEED_VERSION) return null;
    if (typeof payload.revision !== 'string' || !payload.revision) return null;
    return {
        version: COOKIE_SEED_VERSION,
        revision: payload.revision,
        updatedAt: Number(payload.updatedAt) || 0,
        items: normalizeSeedItems(payload.items)
    };
}

function cookieSeedPath(profileDirectory) {
    return path.join(profileDirectory, COOKIE_SEED_FILE_NAME);
}

function cookieAppliedStatePath(profileDirectory) {
    return path.join(profileDirectory, COOKIE_APPLIED_STATE_FILE_NAME);
}

function encodeCookieSeed(seed, profileId, encryptData) {
    const payload = {
        version: COOKIE_SEED_VERSION,
        revision: String(seed.revision),
        updatedAt: Number(seed.updatedAt) || Date.now(),
        items: normalizeSeedItems(seed.items)
    };
    return encryptData(Buffer.from(JSON.stringify(payload)), `GeekEZ_CK_${profileId}`);
}

async function writeCookieSeed(profileDirectory, profileId, seed, encryptData) {
    await fs.ensureDir(profileDirectory);
    await fs.writeFile(cookieSeedPath(profileDirectory), encodeCookieSeed(seed, profileId, encryptData), { mode: 0o600 });
    return {
        version: COOKIE_SEED_VERSION,
        revision: String(seed.revision),
        updatedAt: Number(seed.updatedAt) || 0,
        items: normalizeSeedItems(seed.items)
    };
}

async function readCookieSeed(profileDirectory, profileId, decryptData) {
    const file = cookieSeedPath(profileDirectory);
    if (!await fs.pathExists(file)) return null;
    try {
        const decrypted = decryptData(await fs.readFile(file), `GeekEZ_CK_${profileId}`);
        return normalizeSeedPayload(JSON.parse(decrypted.toString('utf8')));
    } catch {
        return null;
    }
}

async function readAppliedRevision(profileDirectory) {
    try {
        const state = await fs.readJson(cookieAppliedStatePath(profileDirectory));
        return typeof state?.appliedRevision === 'string' ? state.appliedRevision : null;
    } catch {
        return null;
    }
}

async function writeAppliedRevision(profileDirectory, revision) {
    await fs.ensureDir(profileDirectory);
    await fs.writeJson(cookieAppliedStatePath(profileDirectory), { appliedRevision: String(revision) });
}

async function hasPendingCookieSeed(profileDirectory, profileId, decryptData) {
    const seed = await readCookieSeed(profileDirectory, profileId, decryptData);
    if (!seed || seed.items.length === 0) return false;
    return seed.revision !== await readAppliedRevision(profileDirectory);
}

async function clearCookieFiles(profileDirectory) {
    await fs.remove(cookieSeedPath(profileDirectory));
    await fs.remove(cookieAppliedStatePath(profileDirectory));
}

function formatCookiesAsNetscape(cookies) {
    const lines = ['# Netscape HTTP Cookie File'];
    for (const cookie of Array.isArray(cookies) ? cookies : []) {
        const { host } = resolveCookieHost(cookie);
        if (!host) continue;
        const declaredDomain = String(cookie.domain ?? '').trim();
        const isDomainCookie = declaredDomain.startsWith('.') || cookie.hostOnly === false;
        const expiresSeconds = Number(cookie.expires);
        const expires = Number.isFinite(expiresSeconds) && expiresSeconds > 0 ? Math.floor(expiresSeconds) : 0;
        lines.push([
            `${cookie.httpOnly === true ? HTTP_ONLY_LINE_PREFIX : ''}${host}`,
            isDomainCookie ? 'TRUE' : 'FALSE',
            String(cookie.path || '/'),
            cookie.secure === true ? 'TRUE' : 'FALSE',
            String(expires),
            String(cookie.name ?? ''),
            String(cookie.value ?? '')
        ].join('\t'));
    }
    return lines.join('\n');
}

module.exports = {
    COOKIE_SEED_FILE_NAME,
    COOKIE_APPLIED_STATE_FILE_NAME,
    parseCookiesInput,
    normalizeCookieForCdp,
    applyCookiesToBrowser,
    mergeSeedItems,
    normalizeSeedItems,
    createCookieSeed,
    encodeCookieSeed,
    writeCookieSeed,
    readCookieSeed,
    readAppliedRevision,
    writeAppliedRevision,
    hasPendingCookieSeed,
    clearCookieFiles,
    formatCookiesAsNetscape,
    normalizeStartupUrls,
    isValidStartupUrl
};
