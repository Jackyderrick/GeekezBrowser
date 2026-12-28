const path = require('path');
const fs = require('fs-extra');
const os = require('os');
const crypto = require('crypto');
const net = require('net');

const DEFAULT_API_BASE_URL = 'https://api.linqiuscience.com';
const LEGACY_API_BASE_URLS = new Set([
    'http://127.0.0.1:8787',
    'http://localhost:8787',
    'https://geekez-cloud-api.power.workers.dev',
    'https://browser-api.ddda.dpdns.org'
]);
const STATE_FILE_NAME = 'cloud-auth.json';
const OFFLINE_GRACE_SECONDS = 86400;
const ACCESS_TOKEN_REFRESH_MARGIN_SECONDS = 60;
const REQUEST_TIMEOUT_MS = 15000;
const SESSION_INVALIDATION_CODES = new Set(['TOKEN_INVALID', 'USER_BANNED']);

function readTokenExpirySeconds(tokenText) {
    try {
        const payloadSegment = String(tokenText || '').split('.')[1] || '';
        const normalized = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
        const payloadText = Buffer.from(normalized, 'base64').toString('utf8');
        const parsedPayload = JSON.parse(payloadText);
        const expirySeconds = Number(parsedPayload.exp);
        return Number.isFinite(expirySeconds) ? expirySeconds : 0;
    } catch (error) {
        return 0;
    }
}

function normalizeApiBaseUrl(urlValue) {
    return String(urlValue ?? '').trim().replace(/\/+$/, '');
}

function isDisallowedIpv4Octets(parts) {
    if (!Array.isArray(parts) || parts.length !== 4) return true;
    const [first, second, third] = parts;
    return first === 0
        || first === 10
        || (first === 100 && second >= 64 && second <= 127)
        || first === 127
        || (first === 169 && second === 254)
        || (first === 172 && second >= 16 && second <= 31)
        || (first === 192 && second === 0 && (third === 0 || third === 2))
        || (first === 192 && second === 168)
        || (first === 198 && (second === 18 || second === 19))
        || (first === 198 && second === 51 && third === 100)
        || (first === 203 && second === 0 && third === 113)
        || first >= 224;
}

function parseIpv6Groups(rawAddress) {
    let working = String(rawAddress || '').trim().toLowerCase();
    if (!working || working.includes('%') || !working.includes(':')) return null;
    const ipv4Match = working.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (ipv4Match) {
        const octets = ipv4Match[1].split('.').map(Number);
        if (octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return null;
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
    const parts = halves.length === 2 ? [...head, ...Array(missing).fill('0'), ...tail] : head;
    if (parts.length !== 8) return null;
    const groups = [];
    for (const part of parts) {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(parseInt(part, 16));
    }
    return groups;
}

function isPrivateNetworkAddress(hostname) {
    const address = String(hostname || '').trim().replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
    if (!address) return true;
    if (net.isIP(address) === 4) {
        return isDisallowedIpv4Octets(address.split('.').map(Number));
    }
    if (net.isIP(address) === 6) {
        const groups = parseIpv6Groups(address);
        if (!groups) return true;
        if (groups.every((group) => group === 0)) return true;
        if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true;
        if ((groups[0] & 0xfe00) === 0xfc00) return true;
        if ((groups[0] & 0xffc0) === 0xfe80) return true;
        if ((groups[0] & 0xff00) === 0xff00) return true;
        if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
            return isDisallowedIpv4Octets([
                (groups[6] >> 8) & 0xff,
                groups[6] & 0xff,
                (groups[7] >> 8) & 0xff,
                groups[7] & 0xff
            ]);
        }
        if (groups.slice(0, 6).every((group) => group === 0)) {
            return isDisallowedIpv4Octets([
                (groups[6] >> 8) & 0xff,
                groups[6] & 0xff,
                (groups[7] >> 8) & 0xff,
                groups[7] & 0xff
            ]);
        }
        return false;
    }
    if (address === 'localhost' || address.endsWith('.localhost')) return true;
    if (address.endsWith('.local') || address.endsWith('.internal') || address.endsWith('.lan') || address.endsWith('.home.arpa')) return true;
    if (!address.includes('.')) return true;
    return false;
}

function isValidApiBaseUrl(urlValue) {
    const rawText = String(urlValue || '');
    if (/[?#]/.test(rawText)) return false;
    let parsed;
    try { parsed = new URL(rawText); } catch { return false; }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) return false;
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
    if (!host) return false;
    const localHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (parsed.protocol !== 'https:' && !localHost) return false;
    return localHost || !isPrivateNetworkAddress(host);
}

function createCloudAuth({ app, safeStorage, ipcMain, shell, broadcast, fetchImpl }) {
    const requestFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
    const stateFilePath = path.join(app.getPath('userData'), STATE_FILE_NAME);

    let persistedState = { apiBaseUrl: DEFAULT_API_BASE_URL, deviceId: '', encryptedRefreshToken: '' };
    let accessToken = '';
    let accessTokenExpiresAt = 0;
    let refreshToken = '';
    let sessionUser = null;
    let sessionSubscription = null;
    let sessionEntitlement = null;
    let activeDeviceCount = 0;
    let entitlementFetchedAt = 0;
    let lastError = '';
    let refreshPromise = null;
    let initialized = false;

    const nowSeconds = () => Math.floor(Date.now() / 1000);

    const isSecureStorageAvailable = () => {
        try {
            return Boolean(safeStorage && safeStorage.isEncryptionAvailable());
        } catch (error) {
            return false;
        }
    };

    const savePersistedState = async () => {
        await fs.ensureDir(path.dirname(stateFilePath));
        await fs.writeJson(stateFilePath, {
            apiBaseUrl: persistedState.apiBaseUrl,
            deviceId: persistedState.deviceId,
            encryptedRefreshToken: persistedState.encryptedRefreshToken
        });
    };

    const persistRefreshToken = async (tokenValue) => {
        if (tokenValue && isSecureStorageAvailable()) {
            try {
                persistedState.encryptedRefreshToken = safeStorage.encryptString(tokenValue).toString('base64');
            } catch (error) {
                persistedState.encryptedRefreshToken = '';
            }
        } else {
            persistedState.encryptedRefreshToken = '';
        }
        await savePersistedState();
    };

    const decryptStoredRefreshToken = () => {
        if (!persistedState.encryptedRefreshToken) return '';
        if (!isSecureStorageAvailable()) return '';
        try {
            return safeStorage.decryptString(Buffer.from(persistedState.encryptedRefreshToken, 'base64'));
        } catch (error) {
            return '';
        }
    };

    const emitState = () => {
        try {
            if (typeof broadcast === 'function') broadcast('cloud-auth-state', getState());
        } catch (error) {
        }
    };

    const getState = () => {
        const currentSeconds = nowSeconds();
        const graceValid = Boolean(accessToken && entitlementFetchedAt
            && currentSeconds - entitlementFetchedAt <= OFFLINE_GRACE_SECONDS);
        return {
            apiBaseUrl: persistedState.apiBaseUrl,
            authenticated: Boolean(accessToken && sessionUser),
            user: sessionUser,
            subscription: sessionSubscription,
            entitlement: sessionEntitlement,
            activeDeviceCount,
            deviceId: persistedState.deviceId,
            secureStorageAvailable: isSecureStorageAvailable(),
            entitlementFetchedAt,
            offlineGraceValid: graceValid,
            error: lastError
        };
    };

    const clearSession = async () => {
        accessToken = '';
        accessTokenExpiresAt = 0;
        refreshToken = '';
        sessionUser = null;
        sessionSubscription = null;
        sessionEntitlement = null;
        activeDeviceCount = 0;
        entitlementFetchedAt = 0;
        persistedState.encryptedRefreshToken = '';
        try {
            await savePersistedState();
        } catch (error) {
        }
        emitState();
    };

    const requestApi = async (requestPath, options = {}) => {
        if (!requestFetch) {
            return { ok: false, status: 0, error: { code: 'NETWORK_ERROR', message: '当前运行环境不支持网络请求' } };
        }
        const requestController = new AbortController();
        const timeoutHandle = setTimeout(() => requestController.abort(), REQUEST_TIMEOUT_MS);
        try {
            const requestHeaders = { 'Content-Type': 'application/json' };
            if (options.accessToken) requestHeaders.Authorization = `Bearer ${options.accessToken}`;
            const response = await requestFetch(`${persistedState.apiBaseUrl}${requestPath}`, {
                ...(requestPath.startsWith('/api/proxy-shop/') ? { redirect: 'error' } : {}),
                method: options.method || 'GET',
                headers: requestHeaders,
                body: options.body === undefined ? undefined : JSON.stringify(options.body),
                signal: requestController.signal
            });
            const responseText = await response.text();
            let responseBody = null;
            try {
                responseBody = JSON.parse(responseText);
            } catch (parseError) {
                responseBody = null;
            }
            if (!response.ok) {
                return {
                    ok: false,
                    status: response.status,
                    error: {
                        code: responseBody?.error?.code || 'REQUEST_FAILED',
                        message: responseBody?.error?.message || `请求失败（HTTP ${response.status}）`
                    }
                };
            }
            return { ok: true, status: response.status, data: responseBody?.data ?? null };
        } catch (error) {
            return { ok: false, status: 0, error: { code: 'NETWORK_ERROR', message: '无法连接服务器，请检查网络或服务地址' } };
        } finally {
            clearTimeout(timeoutHandle);
        }
    };

    const applyAuthFailure = async (errorCode) => {
        if (!SESSION_INVALIDATION_CODES.has(String(errorCode))) return;
        await clearSession();
    };

    const applySessionPayload = async (sessionData) => {
        if (sessionData?.accessToken) {
            accessToken = String(sessionData.accessToken);
            const tokenExpiry = readTokenExpirySeconds(accessToken);
            accessTokenExpiresAt = tokenExpiry || nowSeconds() + 900;
        }
        if (sessionData?.refreshToken) {
            refreshToken = String(sessionData.refreshToken);
            await persistRefreshToken(refreshToken);
        }
        if (sessionData?.user) sessionUser = sessionData.user;
        if (sessionData?.subscription) sessionSubscription = sessionData.subscription;
        if (sessionData?.entitlement) {
            sessionEntitlement = sessionData.entitlement;
            entitlementFetchedAt = nowSeconds();
        }
        lastError = '';
    };

    const refreshSession = async () => {
        if (refreshPromise) return refreshPromise;
        refreshPromise = (async () => {
            if (!refreshToken) {
                return { ok: false, error: { code: 'AUTH_REQUIRED', message: '请先登录账号' } };
            }
            const refreshResult = await requestApi('/api/auth/refresh', {
                method: 'POST',
                body: { deviceId: persistedState.deviceId, refreshToken }
            });
            if (!refreshResult.ok) {
                lastError = refreshResult.error.message;
                await applyAuthFailure(refreshResult.error.code);
                emitState();
                return refreshResult;
            }
            await applySessionPayload(refreshResult.data);
            emitState();
            return { ok: true, data: getState() };
        })();
        try {
            return await refreshPromise;
        } finally {
            refreshPromise = null;
        }
    };

    const getValidAccessToken = async () => {
        if (accessToken && accessTokenExpiresAt - nowSeconds() > ACCESS_TOKEN_REFRESH_MARGIN_SECONDS) {
            return accessToken;
        }
        const refreshResult = await refreshSession();
        if (!refreshResult.ok) return '';
        return accessToken;
    };

    const refreshProfileSnapshot = async () => {
        const validToken = await getValidAccessToken();
        if (!validToken) return { ok: false, error: { code: 'AUTH_REQUIRED', message: '请先登录账号' } };
        const profileResult = await requestApi('/api/me', { accessToken: validToken });
        if (!profileResult.ok) {
            lastError = profileResult.error.message;
            await applyAuthFailure(profileResult.error.code);
            emitState();
            return profileResult;
        }
        if (profileResult.data?.user) sessionUser = profileResult.data.user;
        if (profileResult.data?.subscription) sessionSubscription = profileResult.data.subscription;
        if (profileResult.data?.entitlement) sessionEntitlement = profileResult.data.entitlement;
        activeDeviceCount = Number(profileResult.data?.activeDeviceCount ?? 0);
        entitlementFetchedAt = nowSeconds();
        lastError = '';
        emitState();
        return profileResult;
    };

    const readSessionGuard = () => {
        if (!accessToken || !sessionUser) {
            return { allowed: false, code: 'AUTH_REQUIRED', message: '请先登录账号' };
        }
        if (sessionUser.status === 'banned') {
            return { allowed: false, code: 'USER_BANNED', message: '账号已被封禁' };
        }
        const currentSeconds = nowSeconds();
        if (!entitlementFetchedAt || currentSeconds - entitlementFetchedAt > OFFLINE_GRACE_SECONDS) {
            return { allowed: false, code: 'AUTH_OFFLINE_EXPIRED', message: '登录状态已过期，请联网刷新' };
        }
        return null;
    };

    const assertCanCreateProfile = (currentProfileCount) => {
        const sessionGuard = readSessionGuard();
        if (sessionGuard) return sessionGuard;
        const maxProfiles = Number(sessionEntitlement?.maxProfiles ?? 0);
        if (Number(currentProfileCount) >= maxProfiles) {
            return { allowed: false, code: 'PROFILE_LIMIT_EXCEEDED', message: '环境数量已达当前套餐上限' };
        }
        return { allowed: true };
    };

    const assertCanLaunchProfile = () => {
        const sessionGuard = readSessionGuard();
        if (sessionGuard) return sessionGuard;
        return { allowed: true };
    };

    const authenticate = async (requestPath, emailValue, passwordValue) => {
        const authResult = await requestApi(requestPath, {
            method: 'POST',
            body: {
                email: emailValue,
                password: passwordValue,
                deviceId: persistedState.deviceId,
                deviceName: os.hostname(),
                os: process.platform
            }
        });
        if (!authResult.ok) {
            lastError = authResult.error.message;
            await applyAuthFailure(authResult.error.code);
            emitState();
            return authResult;
        }
        await applySessionPayload(authResult.data);
        await refreshProfileSnapshot();
        emitState();
        return { ok: true, data: getState() };
    };

    const loadPersistedState = async () => {
        let rewriteRequired = false;
        try {
            if (await fs.pathExists(stateFilePath)) {
                const storedState = await fs.readJson(stateFilePath);
                const storedApiBaseUrl = normalizeApiBaseUrl(storedState?.apiBaseUrl);
                if (LEGACY_API_BASE_URLS.has(storedApiBaseUrl)) {
                    persistedState.apiBaseUrl = DEFAULT_API_BASE_URL;
                    rewriteRequired = true;
                } else if (isValidApiBaseUrl(storedApiBaseUrl)) {
                    persistedState.apiBaseUrl = storedApiBaseUrl;
                }
                if (typeof storedState?.deviceId === 'string' && storedState.deviceId.trim()) {
                    persistedState.deviceId = storedState.deviceId.trim();
                }
                if (typeof storedState?.encryptedRefreshToken === 'string') {
                    persistedState.encryptedRefreshToken = storedState.encryptedRefreshToken;
                }
            }
        } catch (error) {
            lastError = '账号状态文件读取失败';
        }
        if (!persistedState.deviceId) {
            persistedState.deviceId = crypto.randomUUID();
            rewriteRequired = true;
        }
        if (rewriteRequired) {
            try {
                await savePersistedState();
            } catch (error) {
            }
        }
    };

    const init = async () => {
        if (initialized) return getState();
        initialized = true;
        await loadPersistedState();
        refreshToken = decryptStoredRefreshToken();
        if (refreshToken) {
            refreshSession()
                .then((refreshResult) => (refreshResult.ok ? refreshProfileSnapshot() : null))
                .catch(() => { });
        }
        emitState();
        return getState();
    };

    const respondOk = (data) => ({ ok: true, data });
    const respondFailure = (code, message) => ({ ok: false, error: { code, message } });

    const probeServiceHealth = async (targetBaseUrl) => {
        if (!requestFetch) {
            return respondFailure('NETWORK_ERROR', '当前运行环境不支持网络请求');
        }
        const requestController = new AbortController();
        const timeoutHandle = setTimeout(() => requestController.abort(), REQUEST_TIMEOUT_MS);
        const startedAt = Date.now();
        try {
            const response = await requestFetch(`${targetBaseUrl}/api/health`, {
                method: 'GET',
                headers: { Accept: 'application/json' },
                signal: requestController.signal
            });
            const latencyMs = Date.now() - startedAt;
            const responseText = await response.text();
            let responseBody = null;
            try {
                responseBody = JSON.parse(responseText);
            } catch (parseError) {
                return respondFailure('INVALID_RESPONSE', '服务返回内容不是有效 JSON，请确认地址指向外贸指纹浏览器云中台');
            }
            if (!response.ok) {
                return respondFailure('REQUEST_FAILED', `服务响应异常（HTTP ${response.status}），请确认地址指向外贸指纹浏览器云中台`);
            }
            if (responseBody?.ok !== true) {
                return respondFailure('INVALID_RESPONSE', '服务返回内容不是有效 JSON，请确认地址指向外贸指纹浏览器云中台');
            }
            const healthData = responseBody.data || {};
            return respondOk({
                status: String(healthData.status || 'healthy'),
                latencyMs,
                plansCount: Number(healthData.plansCount ?? 0)
            });
        } catch (error) {
            if (error?.name === 'AbortError') {
                return respondFailure('TIMEOUT', '连接超时，请检查网络或服务地址');
            }
            return respondFailure('NETWORK_ERROR', '无法连接服务器，请检查网络或服务地址');
        } finally {
            clearTimeout(timeoutHandle);
        }
    };

    const registerAuthHandlers = () => {
        if (!ipcMain || typeof ipcMain.handle !== 'function') return;
        const handleChannel = (channelName, handler) => {
            ipcMain.handle(channelName, async (event, ...args) => {
                try {
                    return await handler(...args);
                } catch (error) {
                    return respondFailure('INTERNAL_ERROR', error?.message || '账号服务内部错误');
                }
            });
        };

        handleChannel('cloud-auth-get-state', async () => respondOk(getState()));

        handleChannel('cloud-auth-set-api-url', async (urlValue) => {
            const normalizedUrl = normalizeApiBaseUrl(urlValue);
            if (!isValidApiBaseUrl(normalizedUrl)) {
                return respondFailure('INVALID_INPUT', '服务地址必须使用有效的 HTTPS 地址（本机调试仅允许 localhost / 127.0.0.1 / ::1）');
            }
            if (normalizedUrl !== persistedState.apiBaseUrl) {
                persistedState.apiBaseUrl = normalizedUrl;
                accessToken = '';
                accessTokenExpiresAt = 0;
                refreshToken = '';
                sessionUser = null;
                sessionSubscription = null;
                sessionEntitlement = null;
                activeDeviceCount = 0;
                entitlementFetchedAt = 0;
                persistedState.encryptedRefreshToken = '';
                await savePersistedState();
            }
            emitState();
            return respondOk(getState());
        });

        handleChannel('cloud-auth-test-connection', async (payload) => {
            const requestedUrl = typeof payload?.apiBaseUrl === 'string' ? payload.apiBaseUrl.trim() : '';
            const normalizedUrl = normalizeApiBaseUrl(requestedUrl || persistedState.apiBaseUrl);
            if (!isValidApiBaseUrl(normalizedUrl)) {
                return respondFailure('INVALID_INPUT', '服务地址必须使用有效的 HTTPS 地址（本机调试仅允许 localhost / 127.0.0.1 / ::1）');
            }
            return probeServiceHealth(normalizedUrl);
        });

        handleChannel('cloud-auth-register', async (payload) =>
            authenticate('/api/auth/register', payload?.email, payload?.password));

        handleChannel('cloud-auth-login', async (payload) =>
            authenticate('/api/auth/login', payload?.email, payload?.password));

        handleChannel('cloud-auth-logout', async () => {
            await clearSession();
            return respondOk(getState());
        });

        handleChannel('cloud-auth-refresh', async () => {
            const refreshResult = await refreshSession();
            if (!refreshResult.ok) return { ok: false, error: refreshResult.error };
            const profileResult = await refreshProfileSnapshot();
            if (!profileResult.ok) return { ok: false, error: profileResult.error };
            emitState();
            return respondOk(getState());
        });

        handleChannel('cloud-auth-get-devices', async () => {
            const validToken = await getValidAccessToken();
            if (!validToken) return respondFailure('AUTH_REQUIRED', '请先登录账号');
            const deviceResult = await requestApi('/api/devices', { accessToken: validToken });
            if (!deviceResult.ok) {
                await applyAuthFailure(deviceResult.error.code);
                emitState();
                return { ok: false, error: deviceResult.error };
            }
            return respondOk({ devices: deviceResult.data?.devices || [] });
        });

        handleChannel('cloud-auth-revoke-device', async (payload) => {
            const targetDeviceId = String(payload?.deviceId ?? '').trim();
            if (!targetDeviceId) return respondFailure('INVALID_INPUT', '请选择要踢出的设备');
            const validToken = await getValidAccessToken();
            if (!validToken) return respondFailure('AUTH_REQUIRED', '请先登录账号');
            const revokeResult = await requestApi(`/api/devices/${encodeURIComponent(targetDeviceId)}`, {
                method: 'DELETE',
                accessToken: validToken
            });
            if (!revokeResult.ok) {
                await applyAuthFailure(revokeResult.error.code);
                emitState();
                return { ok: false, error: revokeResult.error };
            }
            if (targetDeviceId === persistedState.deviceId) {
                await clearSession();
                return respondOk({ ...getState(), revokedCurrentDevice: true });
            }
            await refreshProfileSnapshot();
            emitState();
            return respondOk(getState());
        });

        handleChannel('cloud-auth-redeem-code', async (payload) => {
            const redeemCode = String(payload?.code ?? '').trim();
            if (!redeemCode) return respondFailure('INVALID_INPUT', '请输入卡密');
            const validToken = await getValidAccessToken();
            if (!validToken) return respondFailure('AUTH_REQUIRED', '请先登录账号');
            const redeemResult = await requestApi('/api/subscription/redeem', {
                method: 'POST',
                accessToken: validToken,
                body: { code: redeemCode }
            });
            if (!redeemResult.ok) {
                await applyAuthFailure(redeemResult.error.code);
                emitState();
                return { ok: false, error: redeemResult.error };
            }
            if (redeemResult.data?.subscription) sessionSubscription = redeemResult.data.subscription;
            if (redeemResult.data?.entitlement) {
                sessionEntitlement = redeemResult.data.entitlement;
                entitlementFetchedAt = nowSeconds();
            }
            await refreshProfileSnapshot();
            emitState();
            return respondOk(getState());
        });

        handleChannel('cloud-auth-get-plans', async () => {
            const plansResult = await requestApi('/api/plans');
            if (!plansResult.ok) return { ok: false, error: plansResult.error };
            return respondOk({
                paymentConfigured: Boolean(plansResult.data?.paymentConfigured),
                offers: Array.isArray(plansResult.data?.offers) ? plansResult.data.offers : []
            });
        });

        handleChannel('cloud-auth-create-order', async (payload) => {
            const offerId = String(payload?.offerId ?? '').trim();
            if (!offerId) return respondFailure('INVALID_INPUT', '请选择套餐档位');
            const validToken = await getValidAccessToken();
            if (!validToken) return respondFailure('AUTH_REQUIRED', '请先登录账号');
            const orderResult = await requestApi('/api/orders', {
                method: 'POST',
                accessToken: validToken,
                body: { offerId }
            });
            if (!orderResult.ok) {
                await applyAuthFailure(orderResult.error.code);
                emitState();
                return { ok: false, error: orderResult.error };
            }
            return respondOk({ order: orderResult.data?.order || null });
        });

        handleChannel('cloud-auth-get-order', async (payload) => {
            const orderNo = String(payload?.orderNo ?? '').trim();
            if (!orderNo) return respondFailure('INVALID_INPUT', '订单号无效');
            const validToken = await getValidAccessToken();
            if (!validToken) return respondFailure('AUTH_REQUIRED', '请先登录账号');
            const orderResult = await requestApi(`/api/orders/${encodeURIComponent(orderNo)}`, {
                accessToken: validToken
            });
            if (!orderResult.ok) {
                await applyAuthFailure(orderResult.error.code);
                emitState();
                return { ok: false, error: orderResult.error };
            }
            const order = orderResult.data?.order || null;
            if (order?.status === 'paid') {
                if (orderResult.data?.subscription) sessionSubscription = orderResult.data.subscription;
                if (orderResult.data?.entitlement) {
                    sessionEntitlement = orderResult.data.entitlement;
                    entitlementFetchedAt = nowSeconds();
                }
                await refreshProfileSnapshot();
                emitState();
            }
            return respondOk({
                order,
                state: getState()
            });
        });

        handleChannel('cloud-auth-list-orders', async (payload) => {
            const rawLimit = payload?.limit;
            const hasLimitValue = rawLimit !== null && rawLimit !== undefined && String(rawLimit).trim() !== '';
            const parsedLimit = hasLimitValue ? Number(rawLimit) : Number.NaN;
            const orderLimit = Number.isFinite(parsedLimit)
                ? Math.min(50, Math.max(1, Math.trunc(parsedLimit)))
                : 20;
            const validToken = await getValidAccessToken();
            if (!validToken) return respondFailure('AUTH_REQUIRED', '请先登录账号');
            const ordersResult = await requestApi(`/api/orders?limit=${orderLimit}`, {
                accessToken: validToken
            });
            if (!ordersResult.ok) {
                if (ordersResult.status === 404 || ordersResult.status === 405 || ordersResult.error?.code === 'NOT_FOUND') {
                    return respondOk({ orders: [], unsupported: true });
                }
                await applyAuthFailure(ordersResult.error.code);
                emitState();
                return { ok: false, error: ordersResult.error };
            }
            return respondOk({
                orders: Array.isArray(ordersResult.data?.orders) ? ordersResult.data.orders : []
            });
        });

        handleChannel('cloud-auth-open-checkout', async (payload) => {
            const rawUrl = String(payload?.url ?? '').trim();
            if (!rawUrl) return respondFailure('INVALID_INPUT', '支付链接无效');
            let parsedTarget;
            let parsedBase;
            try {
                parsedTarget = new URL(rawUrl);
                parsedBase = new URL(persistedState.apiBaseUrl);
            } catch (urlError) {
                return respondFailure('INVALID_INPUT', '支付链接格式无效');
            }
            if (!['http:', 'https:'].includes(parsedTarget.protocol) || parsedTarget.origin !== parsedBase.origin) {
                return respondFailure('INVALID_INPUT', '支付链接来源不受信任');
            }
            if (!shell || typeof shell.openExternal !== 'function') {
                return respondFailure('UNSUPPORTED', '当前环境不支持打开外部浏览器');
            }
            await shell.openExternal(parsedTarget.toString());
            return respondOk({ opened: true });
        });
    };

    const shopRequest = async (path, body) => {
        const accessToken = await getValidAccessToken();
        const owner = sessionUser?.id;
        if (!accessToken) return respondFailure('AUTH_REQUIRED', '请先登录');
        if (![DEFAULT_API_BASE_URL, 'https://browser-api.ddda.dpdns.org'].includes(persistedState.apiBaseUrl)) {
            return respondFailure('INVALID_ORIGIN', '云端地址不可用');
        }
        const result = await requestApi('/api/proxy-shop/' + path, { accessToken, method: body ? 'POST' : 'GET', body });
        if (!result.ok || !owner || sessionUser?.id !== owner) return respondFailure(result.error?.code || 'UNAVAILABLE', '代理服务不可用');
        return respondOk(result.data);
    };

    const resolveAllocation = async (id) => {
        if (!/^[\w-]{1,128}$/.test(id)) throw new Error('INVALID_ALLOCATION');
        const result = await shopRequest('items/' + id);
        const item = result?.data;
        if (item?.id !== id || !item.active || !Number.isSafeInteger(item.expiresAt) || item.expiresAt <= Date.now() ||
            typeof item.proxyUrl !== 'string' || !/^(?:socks5?|https?|vless|vmess|trojan|ss|hysteria2|hy2):\/\//i.test(item.proxyUrl)) {
            throw new Error('PROXY_UNAVAILABLE');
        }
        return item;
    };

    registerAuthHandlers();

    return {
        init,
        getState,
        getValidAccessToken,
        shopRequest,
        resolveAllocation,
        assertCanCreateProfile,
        assertCanLaunchProfile
    };
}

module.exports = { createCloudAuth, DEFAULT_API_BASE_URL, isValidApiBaseUrl, isPrivateNetworkAddress };
