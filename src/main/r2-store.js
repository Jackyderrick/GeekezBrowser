const crypto = require('crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { XMLParser, XMLValidator } = require('fast-xml-parser');
const { MAX_BYTES, syncError } = require('./sync-format');

const DEFAULT_FOLDER = 'GeekEZ-Sync';
const R2_SIGNING_REGION = 'auto';
const R2_SIGNING_SERVICE = 's3';
const R2_STORAGE_HOST_SUFFIX = 'r2.cloudflarestorage.com';
const REQUEST_TIMEOUT_MS = 30000;
const VERIFY_DELAYS = [0, 250, 750, 1500];
const LIST_PAGE_LIMIT = 10000;

const awsEncode = value => encodeURIComponent(String(value)).replace(/[!'()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
const sha256Hex = value => crypto.createHash('sha256').update(value).digest('hex');
const hmacSha256 = (key, value) => crypto.createHmac('sha256', key).update(value).digest();
const listOf = value => value === undefined ? [] : Array.isArray(value) ? value : [value];

function normalizeR2Folder(folderValue) {
    const folder = String(folderValue || DEFAULT_FOLDER).trim().replace(/^\/+|\/+$/g, '');
    if (!folder || folder.split('/').some(part => !part || part === '.' || part === '..' || /[\\?#\x00-\x1f]/.test(part))) {
        throw syncError('syncInvalidFolder');
    }
    return folder;
}

function isValidBucketName(bucketName) {
    if (typeof bucketName !== 'string' || bucketName.length < 3 || bucketName.length > 63) return false;
    if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(bucketName)) return false;
    return !bucketName.includes('--');
}

function encodeObjectKey(objectKey) {
    return objectKey.split('/').map(segment => awsEncode(segment)).join('/');
}

function canonicalUri(pathname) {
    const segments = String(pathname || '/').split('/');
    const encoded = segments.map(segment => {
        let decoded = segment;
        try { decoded = decodeURIComponent(segment); }
        catch { decoded = segment; }
        return awsEncode(decoded);
    });
    return encoded.join('/') || '/';
}

function canonicalQueryString(searchText) {
    const parameters = [];
    for (const [rawName, rawValue] of new URLSearchParams(searchText)) {
        parameters.push([awsEncode(rawName), awsEncode(rawValue)]);
    }
    parameters.sort((left, right) => {
        if (left[0] !== right[0]) return left[0] < right[0] ? -1 : 1;
        if (left[1] === right[1]) return 0;
        return left[1] < right[1] ? -1 : 1;
    });
    return parameters.map(([name, value]) => `${name}=${value}`).join('&');
}

function toAmzDate(dateValue) {
    return dateValue.toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function signAwsV4Request({
    method,
    url,
    headers = {},
    payloadHash,
    accessKeyId,
    secretAccessKey,
    region = R2_SIGNING_REGION,
    service = R2_SIGNING_SERVICE,
    now = new Date()
}) {
    const requestUrl = url instanceof URL ? url : new URL(String(url));
    const httpMethod = String(method || 'GET').toUpperCase();
    const amzDate = toAmzDate(now);
    const dateStamp = amzDate.slice(0, 8);
    const contentHash = payloadHash || sha256Hex(Buffer.alloc(0));
    const headerMap = new Map();
    for (const [name, value] of Object.entries(headers)) {
        if (value === undefined || value === null) continue;
        headerMap.set(name.toLowerCase(), String(value).trim().replace(/\s+/g, ' '));
    }
    headerMap.set('host', requestUrl.host);
    headerMap.set('x-amz-content-sha256', contentHash);
    headerMap.set('x-amz-date', amzDate);
    const sortedHeaderNames = [...headerMap.keys()].sort();
    const canonicalHeaders = sortedHeaderNames.map(name => `${name}:${headerMap.get(name)}\n`).join('');
    const signedHeaders = sortedHeaderNames.join(';');
    const canonicalRequest = [
        httpMethod,
        canonicalUri(requestUrl.pathname),
        canonicalQueryString(requestUrl.search),
        canonicalHeaders,
        signedHeaders,
        contentHash
    ].join('\n');
    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
    const dateKey = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
    const regionKey = hmacSha256(dateKey, region);
    const serviceKey = hmacSha256(regionKey, service);
    const signingKey = hmacSha256(serviceKey, 'aws4_request');
    const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
    const signedHeaderValues = {};
    for (const name of sortedHeaderNames) {
        if (name === 'host') continue;
        signedHeaderValues[name] = headerMap.get(name);
    }
    signedHeaderValues.Authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return signedHeaderValues;
}

function networkError(error) {
    if (error?.code?.startsWith('sync')) return error;
    const causeCode = String(error?.cause?.code || error?.code || '');
    return syncError(/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY/.test(causeCode) ? 'syncTlsError' : 'syncNetworkError');
}

async function discardBody(response) {
    await response.body?.cancel().catch(() => {});
}

async function readBody(response) {
    if (Number(response.headers.get('content-length')) > MAX_BYTES) {
        await discardBody(response);
        throw syncError('syncTooLarge');
    }
    const chunks = [];
    let length = 0;
    if (response.body) {
        for await (const chunk of response.body) {
            length += chunk.length;
            if (length > MAX_BYTES) throw syncError('syncTooLarge');
            chunks.push(Buffer.from(chunk));
        }
    }
    return Buffer.concat(chunks);
}

function parseListObjectsXml(xmlText) {
    if (/<!DOCTYPE|<!ENTITY/i.test(xmlText) || XMLValidator.validate(xmlText) !== true) throw syncError('syncDirectoryInvalid');
    try {
        return new XMLParser({ removeNSPrefix: true, parseTagValue: false }).parse(xmlText);
    } catch {
        throw syncError('syncDirectoryInvalid');
    }
}

class R2ObjectStore {
    async mkdir() {
    }

    async verify(name, data, listed = false) {
        for (const wait of VERIFY_DELAYS) {
            if (wait) await delay(wait);
            const result = await this.get(name);
            if (result?.data.equals(data) && (!listed || (await this.list()).has(name))) return;
        }
        throw syncError('syncWriteVerificationFailed');
    }

    async putVerified(name, data) {
        await this.put(name, data);
        await this.verify(name, data);
    }

    async test() {
        await this.mkdir();
        await this.list();
        const name = `connection-${crypto.randomUUID()}.tmp`;
        const payload = crypto.randomBytes(32);
        try {
            await this.put(name, payload);
            await this.verify(name, payload, true);
            await this.remove(name);
        } catch (error) {
            await this.remove(name).catch(() => {});
            throw error;
        }
    }
}

class ByocR2Store extends R2ObjectStore {
    constructor(config, fetchImpl = fetch) {
        super();
        const accountId = String(config?.r2AccountId || '').trim();
        const bucketName = String(config?.r2BucketName || '').trim();
        const accessKeyId = String(config?.r2AccessKeyId || '').trim();
        const secretAccessKey = String(config?.r2SecretAccessKey || '').trim();
        if (!/^[A-Za-z0-9-]{1,64}$/.test(accountId)) throw syncError('syncInvalidUrl');
        if (!isValidBucketName(bucketName)) throw syncError('syncInvalidUrl');
        if (!/^[A-Za-z0-9]{16,64}$/.test(accessKeyId)) throw syncError('syncAuthError');
        if (secretAccessKey.length < 16) throw syncError('syncAuthError');
        this.accountId = accountId;
        this.bucketName = bucketName;
        this.accessKeyId = accessKeyId;
        this.secretAccessKey = secretAccessKey;
        this.folder = normalizeR2Folder(config?.folder);
        this.baseUrl = new URL(`https://${accountId}.${R2_STORAGE_HOST_SUFFIX}/${bucketName}/`);
        this.fetch = fetchImpl;
    }

    objectUrl(name) {
        if (!name) return new URL(this.baseUrl);
        if (/[/\\?#\x00-\x1f]/.test(name)) throw syncError('syncInvalidData');
        return new URL(encodeObjectKey(`${this.folder}/${name}`), this.baseUrl);
    }

    async signedRequest(method, requestUrl, body) {
        const payload = body && body.length ? body : Buffer.alloc(0);
        const signedHeaders = signAwsV4Request({
            method,
            url: requestUrl,
            headers: {},
            payloadHash: sha256Hex(payload),
            accessKeyId: this.accessKeyId,
            secretAccessKey: this.secretAccessKey
        });
        let response;
        try {
            response = await this.fetch(requestUrl.toString(), {
                method,
                headers: signedHeaders,
                body: body || undefined,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                redirect: 'manual'
            });
        } catch (error) {
            throw networkError(error);
        }
        if (response.status >= 300 && response.status < 400) {
            await discardBody(response);
            throw syncError('syncHttpError', 'redirect blocked');
        }
        return response;
    }

    async list() {
        const prefix = `${this.folder}/`;
        const names = new Set();
        let continuationToken = null;
        for (let page = 0; page < LIST_PAGE_LIMIT; page++) {
            const requestUrl = new URL(this.baseUrl);
            requestUrl.searchParams.set('list-type', '2');
            requestUrl.searchParams.set('prefix', prefix);
            if (continuationToken) requestUrl.searchParams.set('continuation-token', continuationToken);
            const response = await this.signedRequest('GET', requestUrl);
            if (response.status !== 200) {
                await discardBody(response);
                throw this.statusError(response.status, 'GET');
            }
            const parsed = parseListObjectsXml((await readBody(response)).toString('utf8'));
            const listResult = parsed.ListBucketResult || {};
            for (const entry of listOf(listResult.Contents)) {
                if (typeof entry.Key !== 'string' || !entry.Key.startsWith(prefix)) continue;
                const name = entry.Key.slice(prefix.length);
                if (name && !name.includes('/')) names.add(name);
            }
            if (String(listResult.IsTruncated).toLowerCase() !== 'true') return names;
            continuationToken = listResult.NextContinuationToken;
            if (!continuationToken) throw syncError('syncDirectoryInvalid');
        }
        throw syncError('syncDirectoryInvalid');
    }

    async get(name) {
        const response = await this.signedRequest('GET', this.objectUrl(name));
        if (response.status === 404) {
            await discardBody(response);
            return null;
        }
        if (response.status !== 200) {
            await discardBody(response);
            throw this.statusError(response.status, 'GET');
        }
        return { status: 200, data: await readBody(response) };
    }

    async put(name, data) {
        const response = await this.signedRequest('PUT', this.objectUrl(name), data);
        if (![200, 201, 204].includes(response.status)) {
            await discardBody(response);
            throw this.statusError(response.status, 'PUT');
        }
        await discardBody(response);
    }

    async remove(name) {
        const response = await this.signedRequest('DELETE', this.objectUrl(name));
        if (![200, 204, 404].includes(response.status)) {
            await discardBody(response);
            throw this.statusError(response.status, 'DELETE');
        }
        await discardBody(response);
    }

    statusError(status, method) {
        if (status === 401) return syncError('syncAuthError');
        if (status === 403) return syncError('syncPermissionError');
        if (status === 507) return syncError('syncStorageFull');
        return syncError('syncHttpError', `${method} ${status}`);
    }
}

class PlatformR2Store extends R2ObjectStore {
    constructor(config, fetchImpl = fetch) {
        super();
        if (!config?.cloudAuth || typeof config.cloudAuth.getValidAccessToken !== 'function') throw syncError('syncAuthError');
        this.cloudAuth = config.cloudAuth;
        this.folder = normalizeR2Folder(config?.folder);
        this.fetch = fetchImpl;
    }

    apiBaseUrl() {
        const value = String(this.cloudAuth.getState?.()?.apiBaseUrl || '').replace(/\/+$/, '');
        if (!value) throw syncError('syncAuthError');
        return value;
    }

    async accessToken() {
        const token = await this.cloudAuth.getValidAccessToken();
        if (!token) throw syncError('syncAuthError');
        return token;
    }

    async apiRequest(path, options = {}) {
        const accessToken = await this.accessToken();
        let response;
        try {
            response = await this.fetch(`${this.apiBaseUrl()}${path}`, {
                method: options.method || 'GET',
                headers: {
                    authorization: `Bearer ${accessToken}`,
                    ...(options.body ? { 'content-type': 'application/json' } : {})
                },
                body: options.body ? JSON.stringify(options.body) : undefined,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                redirect: 'manual'
            });
        } catch (error) {
            throw networkError(error);
        }
        if (response.status >= 300 && response.status < 400) {
            await discardBody(response);
            throw syncError('syncHttpError', 'redirect blocked');
        }
        const rawBody = await readBody(response);
        let payload = null;
        if (rawBody.length) {
            try { payload = JSON.parse(rawBody.toString('utf8')); }
            catch { payload = null; }
        }
        if (response.ok && payload?.ok !== false) return payload?.data ?? {};
        throw this.platformError(response.status, payload?.error);
    }

    platformError(status, errorPayload) {
        const code = String(errorPayload?.code || '');
        if (status === 401) return syncError('syncAuthError');
        if (code === 'PLAN_REQUIRED') return syncError('syncPermissionError', 'PLAN_REQUIRED');
        if (code === 'QUOTA_EXCEEDED') return syncError('syncStorageFull', 'QUOTA_EXCEEDED');
        if (status === 403) return syncError('syncPermissionError');
        if (status === 507) return syncError('syncStorageFull');
        return syncError('syncHttpError', String(status));
    }

    async presignedUrl(httpMethod, name, contentLength) {
        const requestBody = { method: httpMethod, key: `${this.folder}/${name}` };
        if (httpMethod === 'PUT') requestBody.contentLength = contentLength;
        const presignResult = await this.apiRequest('/api/sync/presign', { method: 'POST', body: requestBody });
        if (typeof presignResult?.url !== 'string' || !/^https?:\/\//.test(presignResult.url)) throw syncError('syncInvalidData');
        return presignResult.url;
    }

    async objectRequest(httpMethod, name, body) {
        const signedUrl = await this.presignedUrl(httpMethod, name, body ? body.length : undefined);
        let response;
        try {
            response = await this.fetch(signedUrl, {
                method: httpMethod,
                headers: body ? { 'Content-Length': String(body.length) } : undefined,
                body: body || undefined,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
                redirect: 'manual'
            });
        } catch (error) {
            throw networkError(error);
        }
        if (response.status >= 300 && response.status < 400) {
            await discardBody(response);
            throw syncError('syncHttpError', 'redirect blocked');
        }
        return response;
    }

    async list() {
        const listResult = await this.apiRequest('/api/sync/objects');
        const prefix = `${this.folder}/`;
        const names = new Set();
        for (const objectRow of Array.isArray(listResult?.objects) ? listResult.objects : []) {
            const objectKey = String(objectRow?.key || '');
            if (!objectKey.startsWith(prefix)) continue;
            const name = objectKey.slice(prefix.length);
            if (name && !name.includes('/')) names.add(name);
        }
        return names;
    }

    async get(name) {
        const response = await this.objectRequest('GET', name);
        if (response.status === 404) {
            await discardBody(response);
            return null;
        }
        if (response.status !== 200) {
            await discardBody(response);
            throw this.statusError(response.status, 'GET');
        }
        return { status: 200, data: await readBody(response) };
    }

    async put(name, data) {
        const response = await this.objectRequest('PUT', name, data);
        if (![200, 201, 204].includes(response.status)) {
            await discardBody(response);
            throw this.statusError(response.status, 'PUT');
        }
        await discardBody(response);
    }

    async remove(name) {
        const response = await this.objectRequest('DELETE', name);
        if (![200, 204, 404].includes(response.status)) {
            await discardBody(response);
            throw this.statusError(response.status, 'DELETE');
        }
        await discardBody(response);
    }

    statusError(status, method) {
        if (status === 401) return syncError('syncAuthError');
        if (status === 403) return syncError('syncPermissionError');
        if (status === 404) return syncError('syncHttpError', `${method} 404`);
        return syncError('syncHttpError', `${method} ${status}`);
    }
}

module.exports = { PlatformR2Store, ByocR2Store, normalizeR2Folder, signAwsV4Request };
