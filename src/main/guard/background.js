let passwordQueue = Promise.resolve();
let configPromise;
const totpCache = new Map();
const totpRequests = new Map();
const LOGIN_TTL = 10 * 60 * 1000;

function runPasswordTask(task) {
    const result = passwordQueue.then(task);
    passwordQueue = result.catch(() => {});
    return result;
}

const PASSWORDS_KEY = 'geekez_passwords';
const LEGACY_PASSWORDS_KEY = 'GEEKEZ_PASSWORDS';
const SYNC_KEY = 'geekez_passwords_sync_pending';
const API_REVISIONS_KEY = 'geekez_passwords_api_revisions';
const SNAPSHOT_REVISION_KEY = 'geekez_passwords_snapshot_revision';
const HUMAN_TYPING_MENU_ID = 'geekez_human_typing';
const FILL_TOTP_MENU_ID = 'geekez_fill_totp';
const TYPE_USERNAME_MENU_ID = 'geekez_type_username';
const TYPE_PASSWORD_MENU_ID = 'geekez_type_password';
const ACCOUNT_VAULT_MENU_IDS = [FILL_TOTP_MENU_ID, TYPE_USERNAME_MENU_ID, TYPE_PASSWORD_MENU_ID];
const ACCOUNT_VAULT_MENUS = [
    { id: FILL_TOTP_MENU_ID, title: '填入 2FA 验证码 / Fill 2FA Code' },
    { id: TYPE_USERNAME_MENU_ID, title: '模拟输入账号 / Type Account Username' },
    { id: TYPE_PASSWORD_MENU_ID, title: '模拟输入密码 / Type Account Password' }
];
const HUMAN_TYPING_SPEED_OPTIONS = ['fast', 'normal', 'slow'];
const WINDOW_BADGE_COLORS = ['#2563EB', '#059669', '#D97706', '#DC2626', '#7C3AED', '#0891B2', '#DB2777', '#4F46E5'];

async function loadWindowBadgeIdentity() {
    try {
        const response = await fetch(chrome.runtime.getURL('guard-config.json'), { cache: 'no-store' });
        if (!response.ok) return null;
        const config = await response.json();
        const windowIndex = Number.isInteger(config.windowIndex) && config.windowIndex > 0 ? config.windowIndex : 0;
        if (!windowIndex) return null;
        return {
            windowIndex,
            profileName: typeof config.profileName === 'string' ? config.profileName.trim() : ''
        };
    } catch (error) {
        return null;
    }
}

async function applyWindowBadge() {
    if (!chrome.action || typeof chrome.action.setBadgeText !== 'function') return;
    const identity = await loadWindowBadgeIdentity();
    if (!identity) return;
    const color = WINDOW_BADGE_COLORS[(identity.windowIndex - 1) % WINDOW_BADGE_COLORS.length];
    const titleSuffix = identity.profileName || '外贸指纹浏览器';
    try {
        await chrome.action.setBadgeText({ text: '#' + identity.windowIndex });
        await chrome.action.setBadgeBackgroundColor({ color });
        await chrome.action.setTitle({ title: '#' + identity.windowIndex + ' · ' + titleSuffix });
    } catch (error) { }
}

function getGuardConfig() {
    if (!configPromise) {
        configPromise = (async () => {
            const response = await fetch(chrome.runtime.getURL('guard-config.json'), { cache: 'no-store' });
            if (!response.ok) throw new Error('无法读取密码管理器配置');
            const config = await response.json();
            if (typeof config.profileId !== 'string' || !config.profileId ||
                !Number.isInteger(config.apiPort) || config.apiPort < 1 || config.apiPort > 65535 ||
                typeof config.apiToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(config.apiToken) ||
                typeof config.snapshotRevision !== 'string') {
                throw new Error('密码管理器配置无效');
            }
            return config;
        })().catch(error => {
            configPromise = undefined;
            throw error;
        });
    }
    return configPromise;
}

function normalizeHumanTypingSpeed(value) {
    return HUMAN_TYPING_SPEED_OPTIONS.includes(value) ? value : 'normal';
}

function registerHumanTypingContextMenu() {
    chrome.contextMenus.removeAll(() => {
        chrome.contextMenus.create({
            id: HUMAN_TYPING_MENU_ID,
            title: '模拟人工输入 / Paste as Human Typing',
            contexts: ['editable']
        }, () => { void chrome.runtime.lastError; });
        registerAccountVaultContextMenus().catch(() => {});
    });
}

async function registerAccountVaultContextMenus() {
    let config;
    try {
        config = await getGuardConfig();
    } catch (error) {
        return;
    }
    if (config.accountVaultAvailable !== true) return;
    for (const menu of ACCOUNT_VAULT_MENUS) {
        chrome.contextMenus.create({
            id: menu.id,
            title: menu.title,
            contexts: ['editable']
        }, () => { void chrome.runtime.lastError; });
    }
}

async function handleHumanTypingMenuClick(info, tab) {
    if (!tab || typeof tab.id !== 'number') return;
    let speed = 'normal';
    try {
        speed = normalizeHumanTypingSpeed((await getGuardConfig()).humanTypingSpeed);
    } catch {}
    const options = { frameId: Number.isInteger(info.frameId) ? info.frameId : 0 };
    await chrome.tabs.sendMessage(tab.id, {
        type: 'GEEKEZ_HUMAN_TYPING_START',
        speed,
        fallbackText: typeof info.selectionText === 'string' ? info.selectionText : ''
    }, options).catch(() => {});
}

function describeAccountVaultMenuError(error) {
    const code = String(error?.code || error?.message || '');
    if (code === 'NO_TOTP') return '该环境未配置 2FA 密钥 / No 2FA secret configured';
    if (code === 'NO_USERNAME') return '该环境未配置平台账号 / No account username configured';
    if (code === 'NO_PASSWORD') return '该环境未配置账号密码 / No account password configured';
    if (code === 'NO_ACCOUNT') return '该环境未配置平台账号 / No account configured';
    return '无法读取账号库 / Account vault unavailable';
}

async function handleAccountVaultMenuClick(menuItemId, info, tab) {
    if (!tab || typeof tab.id !== 'number') return;
    const options = { frameId: Number.isInteger(info.frameId) ? info.frameId : 0 };
    try {
        const config = await getGuardConfig();
        let directText = '';
        if (menuItemId === FILL_TOTP_MENU_ID) {
            const result = await postApi('/api/account-vault/guard-totp', {});
            if (!/^\d{6,8}$/.test(String(result.code || ''))) throw Object.assign(new Error('NO_TOTP'), { code: 'NO_TOTP' });
            directText = result.code;
        } else {
            const field = menuItemId === TYPE_USERNAME_MENU_ID ? 'username' : 'password';
            const result = await postApi('/api/account-vault/guard-credential', { field });
            if (typeof result.value !== 'string' || !result.value) {
                const code = field === 'username' ? 'NO_USERNAME' : 'NO_PASSWORD';
                throw Object.assign(new Error(code), { code });
            }
            directText = result.value;
        }
        await chrome.tabs.sendMessage(tab.id, {
            type: 'GEEKEZ_HUMAN_TYPING_START',
            speed: normalizeHumanTypingSpeed(config.humanTypingSpeed),
            fallbackText: '',
            directText
        }, options).catch(() => {});
    } catch (error) {
        await chrome.tabs.sendMessage(tab.id, {
            type: 'GEEKEZ_HUMAN_TYPING_NOTICE',
            message: describeAccountVaultMenuError(error)
        }, options).catch(() => {});
    }
}

async function fetchServerPasswords(config) {
    if (Array.isArray(config.passwords)) {
        return {
            passwords: config.passwords,
            snapshotRevision: typeof config.snapshotRevision === 'string' ? config.snapshotRevision : ''
        };
    }
    const result = await postApi('/api/passwords/list', {});
    return {
        passwords: Array.isArray(result.passwords) ? result.passwords : [],
        snapshotRevision: typeof result.snapshotRevision === 'string'
            ? result.snapshotRevision
            : (typeof config.snapshotRevision === 'string' ? config.snapshotRevision : '')
    };
}

async function getPasswords() {
    const config = await getGuardConfig();
    const serverState = await fetchServerPasswords(config);
    const seededPasswords = serverState.passwords;
    const stored = await chrome.storage.local.get([PASSWORDS_KEY, LEGACY_PASSWORDS_KEY, API_REVISIONS_KEY, SNAPSHOT_REVISION_KEY]);
    const snapshotRevision = serverState.snapshotRevision;
    const replaceSnapshot = snapshotRevision && stored[SNAPSHOT_REVISION_KEY] !== snapshotRevision;
    const storedPasswords = Array.isArray(stored[PASSWORDS_KEY])
        ? stored[PASSWORDS_KEY]
        : stored[LEGACY_PASSWORDS_KEY];
    let changed = replaceSnapshot || !Array.isArray(stored[PASSWORDS_KEY]);
    const passwords = replaceSnapshot || !Array.isArray(storedPasswords) ? structuredClone(seededPasswords) : storedPasswords;
    const ids = new Set();
    for (const entry of passwords) {
        if (typeof entry.id !== 'string' || !entry.id || ids.has(entry.id)) {
            entry.id = crypto.randomUUID();
            changed = true;
        }
        ids.add(entry.id);
        if (!entry.origin && entry.url) {
            try {
                entry.origin = new URL(entry.url).origin;
                changed = true;
            } catch {}
        }
    }
    const revisions = replaceSnapshot ? {} : { ...stored[API_REVISIONS_KEY] };
    const apiFields = new Set(['url', 'origin', 'username', 'password', 'name', 'notes', 'twoFactorEnabled', 'twoFactorSecret']);
    for (const seeded of seededPasswords) {
        const update = seeded.apiUpdate;
        if (!update?.revision || revisions[seeded.id] === update.revision) continue;
        const incoming = { ...seeded };
        delete incoming.apiUpdate;
        const at = passwords.findIndex(entry => entry.id === incoming.id ||
            (entry.origin === incoming.origin && entry.username === incoming.username));
        if (at < 0) passwords.push(incoming);
        else {
            const fields = {};
            for (const key of update.fields || []) {
                if (apiFields.has(key)) fields[key] = incoming[key];
            }
            passwords[at] = { ...passwords[at], ...fields, id: incoming.id, updatedAt: incoming.updatedAt };
            delete passwords[at].apiUpdate;
        }
        revisions[incoming.id] = update.revision;
        changed = true;
    }
    if (changed) {
        await chrome.storage.local.set({ [PASSWORDS_KEY]: passwords, [SYNC_KEY]: true, [API_REVISIONS_KEY]: revisions, [SNAPSHOT_REVISION_KEY]: snapshotRevision });
        totpCache.clear();
    }
    return passwords;
}

async function postApi(endpoint, payload) {
    const config = await getGuardConfig();
    const response = await fetch('http://127.0.0.1:' + config.apiPort + endpoint, {
        method: 'POST',
        headers: {
            'Authorization': 'Bearer ' + config.apiToken,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ...payload, profileId: config.profileId }),
        signal: AbortSignal.timeout(5000)
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
        const error = new Error(result.error || 'HTTP ' + response.status);
        error.code = result.code || result.error || '';
        error.status = response.status;
        throw error;
    }
    return result;
}

async function syncToElectron(passwords) {
    try {
        const config = await getGuardConfig();
        const state = await chrome.storage.local.get([API_REVISIONS_KEY, SNAPSHOT_REVISION_KEY]);
        await postApi('/api/passwords/sync', { profileId: config.profileId, passwords, apiRevisions: state[API_REVISIONS_KEY] || {}, snapshotRevision: state[SNAPSHOT_REVISION_KEY] || '' });
        await chrome.storage.local.set({ [SYNC_KEY]: false });
    } catch (error) {
        throw new Error('扩展内的修改已保存，但加密文件同步失败：' + error.message);
    }
}

async function persistPasswords(passwords) {
    await chrome.storage.local.set({ [PASSWORDS_KEY]: passwords, [SYNC_KEY]: true });
    totpCache.clear();
    await syncToElectron(passwords);
    return passwords;
}

async function readAndSyncPasswords() {
    const passwords = await getPasswords();
    const state = await chrome.storage.local.get(SYNC_KEY);
    let syncError = '';
    if (state.geekez_passwords_sync_pending) {
        try { await syncToElectron(passwords); } catch (error) { syncError = error.message; }
    }
    return { success: true, passwords, syncError };
}

function hasTwoFactor(entry) {
    return entry.twoFactorEnabled !== false && typeof entry.twoFactorSecret === 'string' && !!entry.twoFactorSecret.trim();
}

function pageOrigin(sender) {
    if (!sender.tab || (sender.frameId !== undefined && sender.frameId !== 0)) throw new Error('无效的页面请求');
    const url = new URL(sender.url);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('此页面不支持自动填充');
    return url.origin;
}

function isPopup(sender) {
    return sender.url === chrome.runtime.getURL('popup.html');
}

function loginKey(tabId) {
    return 'geekez_login_' + tabId;
}

async function selectPassword(sender, entry) {
    const origin = pageOrigin(sender);
    if (!entry || entry.origin !== origin) throw new Error('此账号不属于当前网站');
    await chrome.storage.session.set({
        [loginKey(sender.tab.id)]: { origin, id: entry.id, selectedAt: Date.now() }
    });
}

async function getLoginPassword(sender, passwords) {
    const origin = pageOrigin(sender);
    const key = loginKey(sender.tab.id);
    const state = (await chrome.storage.session.get(key))[key];
    const matches = passwords.filter(entry => entry.origin === origin);
    if (state && state.origin === origin && Date.now() - state.selectedAt < LOGIN_TTL) {
        const selected = matches.find(entry => entry.id === state.id);
        if (!selected) throw new Error('所选账号已变更，请重新选择');
        return selected;
    }
    if (matches.length !== 1) throw new Error('请先选择要登录的账号');
    return matches[0];
}

async function savePassword(entry, { update = false, sender = null } = {}) {
    if (!entry || typeof entry.url !== 'string' || typeof entry.username !== 'string' || typeof entry.password !== 'string') {
        throw new Error('请填写网址、用户名和密码');
    }
    const url = new URL(entry.url);
    if (!['http:', 'https:'].includes(url.protocol) || !entry.username.trim() || !entry.password) {
        throw new Error('请填写有效的网址、用户名和密码');
    }
    const origin = sender ? pageOrigin(sender) : url.origin;
    if (origin !== url.origin) throw new Error('此账号不属于当前网站');
    const passwords = await getPasswords();
    const fields = sender
        ? { url: url.href, origin, username: entry.username.trim(), password: entry.password }
        : { ...entry, url: url.href, origin, name: entry.name?.trim() || url.hostname, username: entry.username.trim() };
    if (!sender && fields.twoFactorEnabled) {
        const result = await postApi('/validate-totp', { secret: fields.twoFactorSecret });
        fields.twoFactorSecret = result.secret;
    } else if (!sender && fields.twoFactorEnabled === false) {
        fields.twoFactorSecret = '';
    }
    const index = fields.id
        ? passwords.findIndex(item => item.id === fields.id)
        : passwords.findIndex(item => item.origin === origin && item.username === fields.username);
    if (update && index === -1) throw new Error('此密码已被删除，请刷新后重试');
    if (fields.id && passwords.some((item, i) => i !== index && item.origin === origin && item.username === fields.username)) {
        throw new Error('该网站和用户名已存在，请编辑已有密码');
    }
    const now = Date.now();
    const saved = index === -1
        ? { name: url.hostname, ...fields, id: fields.id || crypto.randomUUID(), createdAt: now, updatedAt: now }
        : { ...passwords[index], ...fields, id: passwords[index].id, updatedAt: now };
    if (index === -1) passwords.push(saved);
    else passwords[index] = saved;
    if (sender) await selectPassword(sender, saved);
    return persistPasswords(passwords);
}

async function getTotp(secret) {
    const key = secret.replace(/\s+/g, '').toUpperCase().replace(/=+$/, '');
    const now = Date.now();
    for (const [cachedKey, cached] of totpCache) {
        if (cached.expiresAt <= now + 1500) totpCache.delete(cachedKey);
    }
    if (totpCache.has(key)) return totpCache.get(key);
    if (totpRequests.has(key)) return totpRequests.get(key);
    const request = postApi('/generate-totp', { secret: key }).then(result => {
        if (!/^\d{6}$/.test(result.code) || !Number.isFinite(result.expiresAt) || result.expiresAt <= Date.now()) {
            throw new Error('验证码已过期，请重试');
        }
        const token = { success: true, code: result.code, expiresAt: result.expiresAt };
        totpCache.set(key, token);
        return token;
    }).finally(() => totpRequests.delete(key));
    totpRequests.set(key, request);
    return request;
}

async function handleMessage(message, sender) {
    if (sender.id !== chrome.runtime.id) throw new Error('无效的扩展请求');
    const popup = isPopup(sender);
    if (message.type === 'GET_ALL_PASSWORDS') {
        if (!popup) throw new Error('仅密码管理窗口可访问全部账号');
        return runPasswordTask(readAndSyncPasswords);
    }
    if (message.type === 'QUERY_PASSWORDS') {
        const origin = pageOrigin(sender);
        const passwords = await runPasswordTask(getPasswords);
        return {
            success: true,
            passwords: passwords.filter(entry => entry.origin === origin).map(entry => ({
                id: entry.id, url: entry.url, origin: entry.origin, name: entry.name,
                username: entry.username, password: entry.password, twoFactorEnabled: hasTwoFactor(entry)
            }))
        };
    }
    if (message.type === 'SELECT_PASSWORD') {
        return runPasswordTask(async () => {
            const passwords = await getPasswords();
            await selectPassword(sender, passwords.find(entry => entry.id === message.id));
            return { success: true };
        });
    }
    if (message.type === 'GET_TOTP') {
        const entry = await runPasswordTask(async () => {
            const passwords = await getPasswords();
            return popup ? passwords.find(item => item.id === message.id) : getLoginPassword(sender, passwords);
        });
        if (!entry || !hasTwoFactor(entry)) throw new Error('此账号未启用 2FA');
        if (!popup && message.id && message.id !== entry.id) throw new Error('请先选择要登录的账号');
        return getTotp(entry.twoFactorSecret);
    }
    if (message.type === 'PREVIEW_TOTP' || message.type === 'VALIDATE_TOTP') {
        if (!popup) throw new Error('仅密码管理窗口可预览密钥');
        if (message.type === 'VALIDATE_TOTP') return postApi('/validate-totp', { secret: message.secret });
        if (typeof message.secret !== 'string') throw new Error('请输入有效的 Base32 密钥');
        return getTotp(message.secret);
    }
    if (message.type === 'SAVE_PASSWORD' || message.type === 'UPDATE_PASSWORD') {
        if (!popup && message.type === 'UPDATE_PASSWORD') throw new Error('仅密码管理窗口可编辑账号');
        const passwords = await runPasswordTask(() => savePassword(message.entry, {
            update: message.type === 'UPDATE_PASSWORD', sender: popup ? null : sender
        }));
        return popup ? { success: true, count: passwords.length, passwords } : { success: true };
    }
    if (message.type === 'DELETE_PASSWORD') {
        if (!popup || !message.id) throw new Error('请选择要删除的密码');
        const passwords = await runPasswordTask(async () => {
            const entries = await getPasswords();
            return persistPasswords(entries.filter(entry => entry.id !== message.id));
        });
        return { success: true, count: passwords.length, passwords };
    }
    throw new Error('未知请求');
}

const messageTypes = new Set([
    'GET_ALL_PASSWORDS', 'QUERY_PASSWORDS', 'SELECT_PASSWORD', 'GET_TOTP',
    'PREVIEW_TOTP', 'VALIDATE_TOTP', 'SAVE_PASSWORD', 'UPDATE_PASSWORD', 'DELETE_PASSWORD'
]);
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!messageTypes.has(message?.type)) return;
    handleMessage(message, sender).then(sendResponse).catch(error => sendResponse({ success: false, error: error.message }));
    return true;
});
chrome.runtime.onInstalled.addListener(() => { runPasswordTask(readAndSyncPasswords).catch(console.error); applyWindowBadge(); });
chrome.runtime.onStartup.addListener(() => { runPasswordTask(readAndSyncPasswords).catch(console.error); applyWindowBadge(); });
chrome.tabs.onRemoved.addListener(tabId => { chrome.storage.session.remove(loginKey(tabId)).catch(() => {}); });
chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === HUMAN_TYPING_MENU_ID) {
        handleHumanTypingMenuClick(info, tab).catch(() => {});
        return;
    }
    if (ACCOUNT_VAULT_MENU_IDS.includes(info.menuItemId)) {
        handleAccountVaultMenuClick(info.menuItemId, info, tab).catch(() => {});
    }
});
registerHumanTypingContextMenu();
applyWindowBadge();
