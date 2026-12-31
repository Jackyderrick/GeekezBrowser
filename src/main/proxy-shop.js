const { randomUUID, createHash } = require('node:crypto');
const { DEFAULT_API_BASE_URL } = require('./cloud-auth');

const SKU = 'us_res_static';
const PERIODS = [30, 90, 365];
const ORDER_STATES = ['pending_payment', 'paid_pending_fulfillment', 'fulfilled', 'expired', 'failed'];
const DAY_MS = 86400000;

class ShopError extends Error {}

function ensure(condition, code = 'INVALID_RESPONSE') {
    if (!condition) throw new ShopError(code);
}

function isId(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function isAmount(value) {
    return Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value) {
    return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(value)
        && Number.isFinite(Date.parse(value));
}

function isVlessProxyUrl(value) {
    if (typeof value !== 'string' || !value || value.length > 4096 || /[\u0000-\u0020\u007f]/.test(value)) return false;
    let url;
    let username;
    try {
        url = new URL(value);
        username = decodeURIComponent(url.username);
    } catch {
        return false;
    }
    const port = Number(url.port);
    return url.protocol === 'vless:' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(username)
        && !url.password && Boolean(url.hostname) && Number.isInteger(port) && port >= 1 && port <= 65535
        && ['', '/'].includes(url.pathname);
}

function validateRequest(payload) {
    const { requestId, sku, days, quantity, allocationId } = payload?.request || {};
    ensure(typeof requestId === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)
        && sku === SKU && PERIODS.includes(days) && Number.isInteger(quantity) && quantity >= 1 && quantity <= 20
        && (allocationId === undefined || (isId(allocationId) && quantity === 1))
        && isAmount(payload.expectedAmountCents), 'INVALID_INPUT');
    return { requestId, sku, days, quantity, ...(allocationId ? { allocationId } : {}) };
}

function isLocalOrigin(origin) {
    if (typeof origin !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) return false;
    try {
        return new URL(origin).origin === origin;
    } catch {
        return false;
    }
}

function isTrustedCheckout(origin, order) {
    if ((!isLocalOrigin(origin) && origin !== DEFAULT_API_BASE_URL) || !isId(order.id)) return false;
    return order.payUrl === origin + `/pay/proxy/${order.id}`;
}

function presentOrder(order, origin, demo) {
    const { id, status, quantity, days, amountCents, createdAt } = order || {};
    ensure(isId(id) && ORDER_STATES.includes(status) && Number.isInteger(quantity) && quantity >= 1 && quantity <= 20
        && PERIODS.includes(days) && isAmount(amountCents) && isTimestamp(createdAt));
    const canPay = status === 'pending_payment' && (demo || isTrustedCheckout(origin, order));
    return { id, status, quantity, days, amountCents, createdAt, canPay };
}

function presentState(state, origin, demo, now) {
    const { available, catalog, orders, allocations } = state || {};
    ensure(Number.isSafeInteger(available) && available >= 0 && Array.isArray(catalog)
        && Array.isArray(orders) && Array.isArray(allocations));
    const plans = catalog.map(plan => {
        const { sku, days, priceCents } = plan || {};
        ensure(sku === SKU && PERIODS.includes(days) && isAmount(priceCents) && isAmount(priceCents * 20));
        return { sku, days, priceCents };
    });
    const purchases = orders.map(order => presentOrder(order, origin, demo));
    const assets = allocations.map(item => {
        const { id, sku, status, expiresAt, uses, proxyUrl } = item || {};
        const useCount = Array.isArray(uses) ? uses.length : uses;
        ensure(isId(id) && sku === SKU && isTimestamp(expiresAt) && typeof status === 'string'
            && Number.isSafeInteger(useCount) && useCount >= 0);
        const expired = status === 'expired' || Date.parse(expiresAt) <= now;
        const active = status === 'active' || status === 'fulfilled';
        const renewable = (active || status === 'expired') && item.renewable !== false && Date.parse(expiresAt) + 3 * DAY_MS > now;
        return { id, sku, expiresAt, uses: useCount, renewable,
            status: !active && status !== 'expired' ? 'unavailable' : expired ? 'expired' : 'active',
            ...(active && !expired && isVlessProxyUrl(proxyUrl) ? { proxyUrl } : {}) };
    });
    ensure(new Set(plans.map(plan => plan.days)).size === plans.length
        && new Set(purchases.map(order => order.id)).size === purchases.length
        && new Set(assets.map(asset => asset.id)).size === assets.length);
    return {
        demo, local: isLocalOrigin(origin), synthetic: state.synthetic === true, available, catalog: plans.sort((a, b) => a.days - b.days),
        orders: purchases.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        allocations: assets,
        environments: demo ? state.environments : []
    };
}

function checkQuote(state, request, expectedAmountCents) {
    const plan = state.catalog.find(item => item.days === request.days && item.sku === request.sku);
    ensure(plan && plan.priceCents * request.quantity === expectedAmountCents, 'QUOTE_CHANGED');
    if (request.allocationId) {
        ensure(state.allocations.some(item => item.id === request.allocationId && item.renewable), 'ASSET_UNAVAILABLE');
    } else {
        ensure(request.quantity <= state.available, 'OUT_OF_STOCK');
    }
}

function createDemoShop(now) {
    const catalog = PERIODS.map((days, index) => ({ sku: SKU, days, priceCents: [6000, 15000, 50000][index] }));
    const orders = [];
    const allocations = [];
    const environments = ['01', '02', '03'].map(id => ({ id, running: id === '03', allocationId: null }));
    let available = 24;

    function getState() {
        const time = now();
        for (const order of orders) {
            if (order.status === 'pending_payment' && Date.parse(order.createdAt) + 900000 <= time) {
                order.status = 'expired';
                if (!order.allocationId) available += order.quantity;
            }
            if (order.status !== 'paid_pending_fulfillment' || order.fulfillAt > time) continue;
            const duration = order.days * DAY_MS;
            if (order.allocationId) {
                const asset = allocations.find(item => item.id === order.allocationId);
                asset.expiresAt = new Date(Math.max(order.fulfillAt, Date.parse(asset.expiresAt)) + duration).toISOString();
            } else {
                for (let index = 0; index < order.quantity; index++) {
                    allocations.unshift({
                        id: randomUUID(), sku: SKU, status: 'active',
                        expiresAt: new Date(order.fulfillAt + duration).toISOString()
                    });
                }
            }
            order.status = 'fulfilled';
        }
        const assets = allocations.map(item => ({
            ...item, uses: environments.filter(env => env.allocationId === item.id).length
        }));
        return presentState({ available, catalog, orders, allocations: assets, environments: structuredClone(environments) }, null, true, time);
    }

    function createOrder(request, expectedAmountCents) {
        const state = getState();
        const previous = orders.find(order => order.requestId === request.requestId);
        if (previous) {
            ensure(previous.days === request.days && previous.quantity === request.quantity
                && previous.allocationId === request.allocationId && previous.amountCents === expectedAmountCents, 'INVALID_INPUT');
            return presentOrder(previous, null, true);
        }
        checkQuote(state, request, expectedAmountCents);
        const order = {
            ...request, id: randomUUID(), amountCents: expectedAmountCents,
            status: 'pending_payment', createdAt: new Date(now()).toISOString()
        };
        if (!order.allocationId) available -= order.quantity;
        orders.unshift(order);
        return presentOrder(order, null, true);
    }

    function pay(orderId, expectedAmountCents) {
        const state = getState();
        const order = orders.find(item => item.id === orderId);
        ensure(order?.status === 'pending_payment', 'ORDER_UNAVAILABLE');
        ensure(order.amountCents === expectedAmountCents, 'QUOTE_CHANGED');
        if (order.allocationId) checkQuote(state, order, order.amountCents);
        order.status = 'paid_pending_fulfillment';
        order.fulfillAt = now() + 3000;
    }

    function link({ environmentId, allocationId, previousId, confirmed } = {}) {
        const state = getState();
        const environment = environments.find(item => item.id === environmentId);
        ensure(environment && !environment.running, 'ENVIRONMENT_BUSY');
        ensure(environment.allocationId === previousId && (!previousId || confirmed === true), 'LINK_CHANGED');
        ensure(allocationId === null || state.allocations.some(item => item.id === allocationId && item.status === 'active'), 'ASSET_UNAVAILABLE');
        environment.allocationId = allocationId;
    }

    return { getState, createOrder, pay, link };
}

const SERVER_ERROR_CODES = {
    PAYMENT_NOT_CONFIGURED: 'PAYMENT_NOT_CONFIGURED',
    PRODUCT_NOT_FOUND: 'PRICING_UNAVAILABLE',
    INVENTORY_UNAVAILABLE: 'INVENTORY_UNAVAILABLE',
    ALLOCATION_NOT_FOUND: 'ASSET_UNAVAILABLE',
    GRACE_EXPIRED: 'ASSET_UNAVAILABLE',
    PROXY_UNAVAILABLE: 'ASSET_UNAVAILABLE'
};

function mapFailure(status, error) {
    if (status === 401) return 'AUTH_REQUIRED';
    if (status === 403) return 'FORBIDDEN';
    if (['OUT_OF_STOCK', 'INSUFFICIENT_STOCK', 'STOCK_INSUFFICIENT'].includes(error)) return 'OUT_OF_STOCK';
    if (Object.hasOwn(SERVER_ERROR_CODES, error)) return SERVER_ERROR_CODES[error];
    if (status === 409) return 'QUOTE_CHANGED';
    if ([404, 503].includes(status)) return 'SHOP_UNAVAILABLE';
    return 'REQUEST_FAILED';
}

function registerProxyShop({
    ipcMain, cloudAuth, shell, isTrustedSender, isPackaged, origin, demoEnabled,
    fetchImpl = globalThis.fetch, now = Date.now, bindAllocation, listEnvironments
}) {
    const production = isPackaged === true && demoEnabled !== true && origin === DEFAULT_API_BASE_URL;
    const development = isPackaged === false;
    const demo = development && demoEnabled === true && !origin ? createDemoShop(now) : null;
    const configured = production || (development && !demoEnabled && (isLocalOrigin(origin) || origin === DEFAULT_API_BASE_URL));

    function account() {
        ensure(configured, 'SHOP_UNAVAILABLE');
        const state = cloudAuth.getState();
        ensure(state.apiBaseUrl === origin, 'ORIGIN_MISMATCH');
        ensure(state.authenticated && state.user?.id && state.offlineGraceValid, 'AUTH_REQUIRED');
        ensure(state.user.status === 'active', 'FORBIDDEN');
        return state.user.id;
    }

    async function requestApi(userId, request, path = request ? 'orders' : 'state') {
        ensure(account() === userId, 'AUTH_REQUIRED');
        const access = await cloudAuth.getValidAccessToken();
        ensure(access && account() === userId, 'AUTH_REQUIRED');
        try {
            const response = await fetchImpl(origin + '/api/proxy-shop/' + path, {
                method: request ? 'POST' : 'GET',
                headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
                body: request ? JSON.stringify(request) : undefined,
                redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000)
            });
            const data = await response.json().catch(() => null);
            ensure(account() === userId, 'AUTH_REQUIRED');
            ensure(response.ok, mapFailure(response.status, data?.error));
            ensure(data);
            return data;
        } catch (error) {
            if (error instanceof ShopError) throw error;
            throw new ShopError('NETWORK_ERROR');
        }
    }

    async function readState(userId) {
        const raw = await requestApi(userId);
        ensure(!(production && raw.synthetic === true), 'SHOP_UNAVAILABLE');
        return raw;
    }

    async function loadState(userId) {
        const state = presentState(await readState(userId), origin, false, now());
        state.canBind = !state.local && !state.synthetic && Boolean(bindAllocation);
        if (state.canBind) state.environments = await listEnvironments();
        return state;
    }

    async function resolveAllocation(id, owner = account()) {
        ensure(isId(id) && origin === DEFAULT_API_BASE_URL, 'ASSET_UNAVAILABLE');
        const item = await requestApi(owner, null, 'items/' + id);
        ensure(item.id === id && Number.isSafeInteger(item.expiresAt) && item.expiresAt > now()
            && (item.status === undefined || item.status === 'active')
            && (item.sku === undefined || item.sku === SKU)
            && (item.userId === undefined || item.userId === owner)
            && (item.ownerId === undefined || item.ownerId === owner)
            && typeof item.proxyUrl === 'string' && /^(?:socks5?|https?|vless|vmess|trojan|ss|hysteria2|hy2):\/\/[^\s]+$/i.test(item.proxyUrl),
        'ASSET_UNAVAILABLE');
        return { id, expiresAt: item.expiresAt, proxyUrl: item.proxyUrl };
    }

    function handleChannel(channel, action) {
        ipcMain.handle(channel, async (event, payload) => {
            try {
                ensure(isTrustedSender(event), 'FORBIDDEN');
                const userId = demo ? null : account();
                const data = await action(payload, userId);
                if (!demo) ensure(account() === userId, 'AUTH_REQUIRED');
                return { ok: true, data };
            } catch (error) {
                return { ok: false, error: { code: error instanceof ShopError ? error.message : 'REQUEST_FAILED' } };
            }
        });
    }

    handleChannel('proxy-shop-state', (_, userId) => demo ? demo.getState() : loadState(userId));
    handleChannel('proxy-shop-create-order', async (payload, userId) => {
        const request = validateRequest(payload);
        if (demo) return { order: demo.createOrder(request, payload.expectedAmountCents) };
        checkQuote(await loadState(userId), request, payload.expectedAmountCents);
        const response = await requestApi(userId, request);
        const order = presentOrder(response.order, origin, false);
        ensure(order.quantity === request.quantity && order.days === request.days
            && order.amountCents === payload.expectedAmountCents, 'QUOTE_CHANGED');
        return { order };
    });
    handleChannel('proxy-shop-checkout', async (payload, userId) => {
        ensure(isId(payload?.orderId) && isAmount(payload.expectedAmountCents), 'INVALID_INPUT');
        if (demo) {
            ensure(payload.simulate === true, 'INVALID_INPUT');
            demo.pay(payload.orderId, payload.expectedAmountCents);
        } else {
            ensure(!payload.simulate, 'INVALID_INPUT');
            const raw = await readState(userId);
            const order = presentState(raw, origin, false, now()).orders.find(item => item.id === payload.orderId);
            ensure(order?.status === 'pending_payment', 'ORDER_UNAVAILABLE');
            ensure(order.amountCents === payload.expectedAmountCents, 'QUOTE_CHANGED');
            ensure(order.canPay, 'CHECKOUT_UNAVAILABLE');
            const target = raw.orders.find(item => item.id === order.id);
            ensure(account() === userId, 'AUTH_REQUIRED');
            try {
                await shell.openExternal(target.payUrl);
            } catch {
                throw new ShopError('CHECKOUT_OPEN_FAILED');
            }
        }
        return { demo: Boolean(demo) };
    });
    handleChannel('proxy-shop-bind', async (payload, userId) => {
        ensure(!demo && bindAllocation && origin === DEFAULT_API_BASE_URL, 'FORBIDDEN');
        ensure(payload?.confirmed === true && isId(payload.id) &&
            (payload.profileId === undefined || (isId(payload.profileId) && typeof payload.revision === 'string')), 'INVALID_INPUT');
        const item = await resolveAllocation(payload.id, userId);
        const saved = await bindAllocation(payload, item, () => ensure(account() === userId, 'AUTH_REQUIRED'));
        ensure(isId(saved?.id), 'REQUEST_FAILED');
        return { id: saved.id };
    });
    if (demo) {
        handleChannel('proxy-shop-demo-link', payload => {
            demo.link(payload);
            return demo.getState();
        });
    }
    return { resolveAllocation };
}

function monitorAllocation(item, resolveAllocation, stop) {
    const digest = url => createHash('sha256').update(url).digest('hex');
    const original = digest(item.proxyUrl);
    item.proxyUrl = null;
    let timer;
    let deadline;
    let ended = false;
    function cancel() {
        ended = true;
        clearTimeout(timer);
        clearTimeout(deadline);
    }
    function disconnect() {
        if (ended) return;
        cancel();
        stop();
    }
    function schedule() {
        const remaining = item.expiresAt - Date.now();
        if (remaining <= 0) return disconnect();
        timer = setTimeout(async () => {
            if (Date.now() >= item.expiresAt) return disconnect();
            deadline = setTimeout(disconnect, Math.min(15000, item.expiresAt - Date.now())).unref();
            try {
                const latest = await resolveAllocation(item.id);
                if (ended) return;
                if (digest(latest.proxyUrl) !== original || Date.now() >= item.expiresAt) return disconnect();
                item.expiresAt = latest.expiresAt;
                schedule();
            } catch {
                disconnect();
            } finally {
                clearTimeout(deadline);
            }
        }, Math.min(remaining, 60000)).unref();
    }
    schedule();
    return cancel;
}

module.exports = { registerProxyShop, monitorAllocation, isVlessProxyUrl };
