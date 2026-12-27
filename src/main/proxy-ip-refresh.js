const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');

const DEFAULT_TIMEOUT_MS = 10000;
const MAXIMUM_URL_LENGTH = 4096;
const MAXIMUM_RESPONSE_BYTES = 2048;

function parseIpv4Address(rawAddress) {
    const text = String(rawAddress || '').trim();
    const parts = text.split('.');
    if (parts.length !== 4) return null;
    const octets = [];
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return null;
        const value = Number(part);
        if (value < 0 || value > 255) return null;
        octets.push(value);
    }
    return octets;
}

function parseIpv6Groups(rawAddress) {
    const address = String(rawAddress || '').trim().toLowerCase();
    if (!address || address.includes('%') || !address.includes(':')) return null;
    let working = address;
    const ipv4Match = working.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (ipv4Match) {
        const octets = parseIpv4Address(ipv4Match[1]);
        if (!octets) return null;
        const high = ((octets[0] << 8) | octets[1]).toString(16);
        const low = ((octets[2] << 8) | octets[3]).toString(16);
        working = working.slice(0, -ipv4Match[1].length) + `${high}:${low}`;
    }
    const halves = working.split('::');
    if (halves.length > 2) return null;
    const head = halves[0] ? halves[0].split(':').filter(Boolean) : [];
    const tail = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
    const missing = 8 - head.length - tail.length;
    if (halves.length === 1 && missing !== 0) return null;
    if (halves.length === 2 && missing < 1) return null;
    const parts = halves.length === 2
        ? [...head, ...Array(missing).fill('0'), ...tail]
        : head;
    if (parts.length !== 8) return null;
    const groups = [];
    for (const part of parts) {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(parseInt(part, 16));
    }
    return groups;
}

function isDisallowedIpv4Octets(octets) {
    if (!Array.isArray(octets) || octets.length !== 4) return true;
    const [first, second, third] = octets;
    if (first === 0) return true;
    if (first === 10) return true;
    if (first === 100 && second >= 64 && second <= 127) return true;
    if (first === 127) return true;
    if (first === 169 && second === 254) return true;
    if (first === 172 && second >= 16 && second <= 31) return true;
    if (first === 192 && second === 0 && third === 0) return true;
    if (first === 192 && second === 0 && third === 2) return true;
    if (first === 192 && second === 168) return true;
    if (first === 198 && (second === 18 || second === 19)) return true;
    if (first === 198 && second === 51 && third === 100) return true;
    if (first === 203 && second === 0 && third === 113) return true;
    if (first >= 224) return true;
    return false;
}

function isDisallowedIpv6Groups(groups) {
    if (!Array.isArray(groups) || groups.length !== 8) return true;
    const allZero = groups.every((group) => group === 0);
    if (allZero) return true;
    const loopback = groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1;
    if (loopback) return true;
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    if ((groups[0] & 0xff00) === 0xff00) return true;
    const ipv4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
    if (ipv4Mapped) {
        const mapped = [
            (groups[6] >> 8) & 0xff,
            groups[6] & 0xff,
            (groups[7] >> 8) & 0xff,
            groups[7] & 0xff
        ];
        return isDisallowedIpv4Octets(mapped);
    }
    const ipv4Compatible = groups.slice(0, 6).every((group) => group === 0);
    if (ipv4Compatible) {
        const compatible = [
            (groups[6] >> 8) & 0xff,
            groups[6] & 0xff,
            (groups[7] >> 8) & 0xff,
            groups[7] & 0xff
        ];
        if (isDisallowedIpv4Octets(compatible)) return true;
    }
    return false;
}

function isDisallowedIpAddress(address) {
    const text = String(address || '').trim().replace(/^\[/, '').replace(/\]$/, '');
    if (!text) return true;
    if (net.isIPv4(text)) return isDisallowedIpv4Octets(parseIpv4Address(text));
    if (net.isIPv6(text)) return isDisallowedIpv6Groups(parseIpv6Groups(text));
    return true;
}

function normalizeHostname(hostname) {
    let host = String(hostname || '').trim().toLowerCase();
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    return host.replace(/\.$/, '');
}

function isDisallowedHostname(hostname) {
    const host = normalizeHostname(hostname);
    if (!host) return true;
    if (host === 'localhost' || host.endsWith('.localhost')) return true;
    if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan') || host.endsWith('.home.arpa')) return true;
    if (net.isIPv4(host) || net.isIPv6(host)) return isDisallowedIpAddress(host);
    if (!host.includes('.')) return true;
    if (!/^[a-z0-9.-]+$/.test(host)) return true;
    if (host.includes('..')) return true;
    return false;
}

function isLocalizedChinese(language) {
    const normalized = String(language || '').trim().toLowerCase();
    return normalized === 'cn' || normalized.startsWith('zh');
}

function localizeMessage(language, chineseText, englishText) {
    return isLocalizedChinese(language) ? chineseText : englishText;
}

function describeUrlValidationFailure(reasonCode, language) {
    if (reasonCode === 'invalid_protocol') {
        return localizeMessage(language, '换 IP 链接仅支持 http 或 https', 'Change IP URL only supports http or https');
    }
    if (reasonCode === 'url_too_long') {
        return localizeMessage(language, '换 IP 链接超过最大长度', 'Change IP URL exceeds the maximum length');
    }
    if (reasonCode === 'blocked_address') {
        return localizeMessage(language, '换 IP 链接指向本地或内网地址，已拦截', 'Change IP URL points to a local or private network address and was blocked');
    }
    if (reasonCode === 'missing_hostname') {
        return localizeMessage(language, '换 IP 链接缺少主机名', 'Change IP URL is missing a hostname');
    }
    return localizeMessage(language, '换 IP 链接格式无效', 'Change IP URL format is invalid');
}

function validateChangeIpUrl(rawUrl, options = {}) {
    const allowPrivateNetwork = options.allowPrivateNetwork === true;
    const text = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!text) {
        return { valid: false, reasonCode: 'invalid_url', host: '', url: null };
    }
    if (text.length > MAXIMUM_URL_LENGTH) {
        return { valid: false, reasonCode: 'url_too_long', host: '', url: null };
    }
    let parsed;
    try {
        parsed = new URL(text);
    } catch {
        return { valid: false, reasonCode: 'invalid_url', host: '', url: null };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, reasonCode: 'invalid_protocol', host: '', url: null };
    }
    if (!parsed.hostname) {
        return { valid: false, reasonCode: 'missing_hostname', host: '', url: null };
    }
    if (!allowPrivateNetwork && isDisallowedHostname(parsed.hostname)) {
        return { valid: false, reasonCode: 'blocked_address', host: normalizeHostname(parsed.hostname), url: null };
    }
    const host = normalizeHostname(parsed.hostname);
    return { valid: true, reasonCode: '', host, url: parsed };
}

function normalizeChangeIpUrl(rawValue) {
    const text = String(rawValue === undefined || rawValue === null ? '' : rawValue).trim();
    if (!text) return { valid: true, value: '', host: '' };
    const validation = validateChangeIpUrl(text);
    if (!validation.valid) return { valid: false, reasonCode: validation.reasonCode, value: '', host: validation.host };
    return { valid: true, value: validation.url.href, host: validation.host };
}

async function resolveHostAddresses(hostname, lookupImpl) {
    const host = normalizeHostname(hostname);
    if (net.isIP(host)) return [host];
    const records = await lookupImpl(host, { all: true, verbatim: true });
    const list = Array.isArray(records) ? records : [records];
    return list
        .map((record) => (typeof record === 'string' ? record : record && record.address))
        .filter((address) => typeof address === 'string' && address.length > 0);
}

async function readLimitedResponseText(response, maxBytes = MAXIMUM_RESPONSE_BYTES) {
    if (!response) return '';
    const limit = Math.max(0, Number(maxBytes) || 0);
    try {
        if (response.body && typeof response.body.getReader === 'function') {
            const reader = response.body.getReader();
            const chunks = [];
            let total = 0;
            while (total < limit) {
                const { done, value } = await reader.read();
                if (done) break;
                const chunk = value instanceof Uint8Array ? value : new Uint8Array(value || []);
                const remaining = limit - total;
                const slice = chunk.length > remaining ? chunk.slice(0, remaining) : chunk;
                if (slice.length > 0) {
                    chunks.push(Buffer.from(slice));
                    total += slice.length;
                }
                if (chunk.length > remaining) {
                    try { await reader.cancel(); } catch { }
                    break;
                }
            }
            return Buffer.concat(chunks).toString('utf8');
        }
        if (typeof response.arrayBuffer === 'function') {
            const buffer = Buffer.from(await response.arrayBuffer());
            return buffer.slice(0, limit).toString('utf8');
        }
        if (typeof response.text === 'function') {
            return String(await response.text()).slice(0, limit);
        }
    } catch {
        return '';
    }
    return '';
}

function buildRefreshResult(ok, reasonCode, status, host, durationMs, message) {
    return {
        ok,
        reasonCode: reasonCode || '',
        status: Number(status) || 0,
        host: host || '',
        durationMs: Math.max(0, Number(durationMs) || 0),
        message: message || ''
    };
}

function createPinnedLookup(addresses) {
    const entries = (Array.isArray(addresses) ? addresses : [])
        .map((address) => ({ address, family: net.isIP(address) }))
        .filter((entry) => entry.family === 4 || entry.family === 6);
    return (_hostname, lookupOptions, callback) => {
        const done = typeof lookupOptions === 'function' ? lookupOptions : callback;
        const opts = typeof lookupOptions === 'object' && lookupOptions !== null ? lookupOptions : {};
        const requestedFamily = Number(opts.family) || 0;
        const filtered = requestedFamily === 4 || requestedFamily === 6
            ? entries.filter((entry) => entry.family === requestedFamily)
            : entries;
        if (!filtered.length) {
            const lookupError = new Error('pinned DNS address unavailable');
            lookupError.code = 'ENOTFOUND';
            done(lookupError);
            return;
        }
        if (opts.all) {
            done(null, filtered.map((entry) => ({ address: entry.address, family: entry.family })));
            return;
        }
        done(null, filtered[0].address, filtered[0].family);
    };
}

function performPinnedHttpRequest(parsedUrl, resolvedAddresses, signal, maxBytes) {
    const transport = parsedUrl.protocol === 'https:' ? https : http;
    const host = normalizeHostname(parsedUrl.hostname);
    const requestOptions = {
        method: 'GET',
        agent: false,
        lookup: createPinnedLookup(resolvedAddresses),
        signal,
        headers: {
            Host: parsedUrl.host,
            Accept: 'text/plain, application/json;q=0.9'
        }
    };
    if (parsedUrl.protocol === 'https:' && host && !net.isIP(host)) {
        requestOptions.servername = host;
    }
    return new Promise((resolve, reject) => {
        let settled = false;
        const finishResolve = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const finishReject = (error) => {
            if (settled) return;
            settled = true;
            reject(error);
        };
        const request = transport.request(parsedUrl, requestOptions, (response) => {
            const limit = Math.max(0, Number(maxBytes) || 0);
            const chunks = [];
            let total = 0;
            let truncated = false;
            response.on('data', (chunk) => {
                if (truncated) return;
                const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                const remaining = limit - total;
                if (remaining > 0) {
                    const slice = buffer.length > remaining ? buffer.subarray(0, remaining) : buffer;
                    chunks.push(slice);
                    total += slice.length;
                }
                if (buffer.length > remaining) {
                    truncated = true;
                    response.destroy();
                    finishResolve({
                        status: Number(response.statusCode) || 0,
                        text: Buffer.concat(chunks).toString('utf8')
                    });
                }
            });
            response.on('end', () => {
                finishResolve({
                    status: Number(response.statusCode) || 0,
                    text: Buffer.concat(chunks).toString('utf8')
                });
            });
            response.on('error', (error) => {
                if (truncated) {
                    finishResolve({
                        status: Number(response.statusCode) || 0,
                        text: Buffer.concat(chunks).toString('utf8')
                    });
                    return;
                }
                finishReject(error);
            });
        });
        request.on('error', finishReject);
        request.end();
    });
}

async function refreshProxyIp(rawUrl, options = {}) {
    const startedAt = Date.now();
    const language = options.language || '';
    const timeoutMs = Number.isFinite(Number(options.timeoutMs)) && Number(options.timeoutMs) > 0
        ? Number(options.timeoutMs)
        : DEFAULT_TIMEOUT_MS;
    const allowPrivateNetwork = options.allowPrivateNetwork === true;
    const hasCustomFetch = Object.prototype.hasOwnProperty.call(options, 'fetchImpl');
    const customFetchImpl = typeof options.fetchImpl === 'function' ? options.fetchImpl : null;
    const lookupImpl = typeof options.lookupImpl === 'function'
        ? options.lookupImpl
        : dns.promises.lookup.bind(dns.promises);

    const validation = validateChangeIpUrl(rawUrl, { allowPrivateNetwork });
    if (!validation.valid) {
        return buildRefreshResult(
            false,
            validation.reasonCode,
            0,
            validation.host,
            Date.now() - startedAt,
            describeUrlValidationFailure(validation.reasonCode, language)
        );
    }
    const host = validation.host;
    const targetUrl = validation.url.href;

    let resolvedAddresses;
    try {
        resolvedAddresses = await resolveHostAddresses(host, lookupImpl);
    } catch {
        return buildRefreshResult(
            false,
            'dns_failed',
            0,
            host,
            Date.now() - startedAt,
            localizeMessage(language, `换 IP 失败：域名解析失败（${host}）`, `IP refresh failed: DNS lookup failed (${host})`)
        );
    }
    if (!resolvedAddresses.length) {
        return buildRefreshResult(
            false,
            'dns_failed',
            0,
            host,
            Date.now() - startedAt,
            localizeMessage(language, `换 IP 失败：域名解析失败（${host}）`, `IP refresh failed: DNS lookup failed (${host})`)
        );
    }
    if (!allowPrivateNetwork && resolvedAddresses.some((address) => isDisallowedIpAddress(address))) {
        return buildRefreshResult(
            false,
            'blocked_address',
            0,
            host,
            Date.now() - startedAt,
            localizeMessage(language, `已拦截本地或内网地址（${host}）`, `Local or private network address blocked (${host})`)
        );
    }

    if (hasCustomFetch && !customFetchImpl) {
        return buildRefreshResult(
            false,
            'fetch_unavailable',
            0,
            host,
            Date.now() - startedAt,
            localizeMessage(language, `换 IP 失败：网络请求不可用（${host}）`, `IP refresh failed: network fetch is unavailable (${host})`)
        );
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);

    try {
        let status = 0;
        if (customFetchImpl) {
            const response = await customFetchImpl(targetUrl, {
                method: 'GET',
                redirect: 'manual',
                signal: controller.signal,
                headers: {
                    Accept: 'text/plain, application/json;q=0.9'
                }
            });
            status = Number(response?.status) || 0;
            await readLimitedResponseText(response, MAXIMUM_RESPONSE_BYTES);
        } else {
            const pinnedResponse = await performPinnedHttpRequest(
                validation.url,
                resolvedAddresses,
                controller.signal,
                MAXIMUM_RESPONSE_BYTES
            );
            status = Number(pinnedResponse?.status) || 0;
        }
        const durationMs = Date.now() - startedAt;
        if (status >= 300 && status < 400) {
            return buildRefreshResult(
                false,
                'redirect_blocked',
                status,
                host,
                durationMs,
                localizeMessage(language, `换 IP 失败：不跟随重定向（HTTP ${status}，${host}）`, `IP refresh failed: redirects are not followed (HTTP ${status}, ${host})`)
            );
        }
        if (status < 200 || status >= 300) {
            return buildRefreshResult(
                false,
                'http_status',
                status,
                host,
                durationMs,
                localizeMessage(language, `换 IP 失败：HTTP ${status}（${host}）`, `IP refresh failed: HTTP ${status} (${host})`)
            );
        }
        return buildRefreshResult(
            true,
            '',
            status,
            host,
            durationMs,
            localizeMessage(language, `出口 IP 刷新成功（HTTP ${status}，${host}）`, `Exit IP refreshed (HTTP ${status}, ${host})`)
        );
    } catch (error) {
        const durationMs = Date.now() - startedAt;
        if (timedOut || controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
            return buildRefreshResult(
                false,
                'timeout',
                0,
                host,
                durationMs,
                localizeMessage(language, `换 IP 超时（${timeoutMs} ms，${host}）`, `IP refresh timed out after ${timeoutMs} ms (${host})`)
            );
        }
        return buildRefreshResult(
            false,
            'network_error',
            0,
            host,
            durationMs,
            localizeMessage(language, `换 IP 失败：网络错误（${host}）`, `IP refresh failed: network error (${host})`)
        );
    } finally {
        clearTimeout(timer);
    }
}

module.exports = {
    DEFAULT_TIMEOUT_MS,
    MAXIMUM_URL_LENGTH,
    MAXIMUM_RESPONSE_BYTES,
    validateChangeIpUrl,
    normalizeChangeIpUrl,
    isDisallowedHostname,
    isDisallowedIpAddress,
    readLimitedResponseText,
    createPinnedLookup,
    refreshProxyIp
};
