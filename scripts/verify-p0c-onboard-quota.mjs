import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveCloudGuardError, pickRecommendedOffer, buildQuotaSummaryText, resolveQuotaPrompt, promptCloudGuard } from '../src/renderer/src/utils/cloudGuard.js';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');

let checkCount = 0;
let failureCount = 0;

const reportCheck = (passed, label, detail = '') => {
    checkCount += 1;
    if (!passed) failureCount += 1;
    console.log(`${passed ? 'PASS' : 'FAIL'} | ${label}${detail ? ` | ${detail}` : ''}`);
};

const expectEqual = (label, actualValue, expectedValue) => {
    reportCheck(
        actualValue === expectedValue,
        label,
        `expected=${JSON.stringify(expectedValue)} actual=${JSON.stringify(actualValue)}`
    );
};

const expectTrue = (label, actualValue) => {
    reportCheck(Boolean(actualValue), label, `actual=${JSON.stringify(actualValue)}`);
};

const expectFalse = (label, actualValue) => {
    reportCheck(!actualValue, label, `actual=${JSON.stringify(actualValue)}`);
};

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitFor = async (predicate, label, timeoutMs = 2000) => {
    const startedAt = Date.now();
    while (!predicate()) {
        if (Date.now() - startedAt > timeoutMs) throw new Error(`waitFor timeout: ${label}`);
        await delay(10);
    }
};

const messages = {
    cloudAuthRequired: '请先登录账号。',
    cloudUserBanned: '账号已被封禁。',
    cloudOfflineExpired: '登录已过期，请联网后刷新。',
    cloudProfileLimit: '环境数量已达套餐上限。',
    quotaUxQuotaSummary: '当前 {current}/{limit}，升级后可达 {target} 个环境',
    quotaUxQuotaSummaryNoTarget: '当前 {current}/{limit}，请选择更高档位套餐',
    quotaUxOfflineRefreshHint: '请先联网并刷新账号状态，无需更换套餐。',
    upgradePlan: '升级套餐',
    cloudRefreshEntitlement: '刷新套餐',
    cloudOpenAccount: '打开账号',
    cancel: '取消',
    ok: '确定',
    proxyPinned: '固定译文'
};

globalThis.window = {
    t: (key) => messages[key] || key
};

globalThis.localStorage = {
    values: new Map(),
    getItem(key) { return this.values.has(key) ? this.values.get(key) : null; },
    setItem(key, value) { this.values.set(key, String(value)); },
    removeItem(key) { this.values.delete(key); }
};

const offers = [
    { id: 'basic-m', planId: 'basic', name: '基础月付', maxProfiles: 10, maxDevices: 2, amountCents: 990, days: 30, enabled: true },
    { id: 'basic-y', planId: 'basic', name: '基础年付', maxProfiles: 10, maxDevices: 2, amountCents: 9900, days: 365, enabled: true },
    { id: 'pro-m', planId: 'pro', name: '专业月付', maxProfiles: 30, maxDevices: 5, amountCents: 2990, days: 30, enabled: true },
    { id: 'team-m', planId: 'team', name: '团队月付', maxProfiles: 60, maxDevices: 10, amountCents: 5990, days: 30, enabled: true },
    { id: 'disabled-vip', planId: 'vip', name: '停售档位', maxProfiles: 12, maxDevices: 9, amountCents: 1, days: 30, enabled: false }
];

expectEqual('cloudGuard picks smallest satisfying plan', pickRecommendedOffer(offers, 11)?.id, 'pro-m');
expectEqual('cloudGuard ignores disabled offers', pickRecommendedOffer(offers, 12)?.id, 'pro-m');
expectEqual('cloudGuard picks cheapest duration on same capacity', pickRecommendedOffer(offers, 6)?.id, 'basic-m');
expectEqual('cloudGuard picks exact capacity tier', pickRecommendedOffer(offers, 60)?.id, 'team-m');
expectEqual('cloudGuard returns null when no offer satisfies need', pickRecommendedOffer(offers, 61), null);
expectEqual('cloudGuard returns null for empty offers', pickRecommendedOffer([], 3), null);
expectEqual('cloudGuard returns null for non-positive need', pickRecommendedOffer(offers, 0), null);
expectEqual('cloudGuard tolerates malformed offer list', pickRecommendedOffer([null, { id: 'bad', maxProfiles: 'x' }, offers[0]], 2)?.id, 'basic-m');

expectEqual(
    'cloudGuard formats quota summary with target',
    buildQuotaSummaryText(5, 5, 10),
    '当前 5/5，升级后可达 10 个环境'
);
expectEqual(
    'cloudGuard formats quota summary without target',
    buildQuotaSummaryText(5, 5, 0),
    '当前 5/5，请选择更高档位套餐'
);

const quotaPromptSmall = resolveQuotaPrompt({
    code: 'PROFILE_LIMIT_EXCEEDED',
    currentProfiles: 5,
    maxProfiles: 5,
    additionalCount: 3,
    planOffers: offers,
    currentPlanId: 'basic'
});
expectEqual('quota prompt requires current plus requested count', quotaPromptSmall.requiredProfiles, 8);
expectEqual('quota prompt picks smallest satisfying tier', quotaPromptSmall.recommendedOffer?.id, 'basic-m');
expectEqual('quota prompt target matches recommended tier', quotaPromptSmall.targetProfiles, 10);
expectEqual('quota prompt summary text', quotaPromptSmall.summaryText, '当前 5/5，升级后可达 10 个环境');
expectTrue('quota prompt enables upsell for quota errors', quotaPromptSmall.shouldUpsell);
expectEqual('quota prompt action is upgrade', quotaPromptSmall.action, 'upgrade');
expectEqual('quota prompt keeps current plan id', quotaPromptSmall.currentPlanId, 'basic');

const quotaPromptLarge = resolveQuotaPrompt({
    rawMessage: 'PROFILE_LIMIT_EXCEEDED: limit reached',
    currentProfiles: 5,
    maxProfiles: 5,
    additionalCount: 6,
    planOffers: offers
});
expectEqual('quota prompt resolves guard code from raw message', quotaPromptLarge.code, 'PROFILE_LIMIT_EXCEEDED');
expectEqual('quota prompt escalates tier for larger need', quotaPromptLarge.recommendedOffer?.id, 'pro-m');
expectEqual('quota prompt escalates target capacity', quotaPromptLarge.summaryText, '当前 5/5，升级后可达 30 个环境');
expectEqual('quota prompt keeps guard message', quotaPromptLarge.message, '环境数量已达套餐上限。');

const quotaPromptNoOffer = resolveQuotaPrompt({
    code: 'PROFILE_LIMIT_EXCEEDED',
    currentProfiles: 5,
    maxProfiles: 5,
    additionalCount: 6,
    planOffers: [offers[0]]
});
expectEqual('quota prompt returns null without satisfying offer', quotaPromptNoOffer.recommendedOffer, null);
expectEqual('quota prompt fallback summary without offer', quotaPromptNoOffer.summaryText, '当前 5/5，请选择更高档位套餐');
expectTrue('quota prompt still marks upsell without offer', quotaPromptNoOffer.shouldUpsell);

const offlinePrompt = resolveQuotaPrompt({
    rawMessage: 'AUTH_OFFLINE_EXPIRED: token expired',
    currentProfiles: 5,
    maxProfiles: 5,
    additionalCount: 20,
    planOffers: offers
});
expectEqual('offline expired resolves guard code', offlinePrompt.code, 'AUTH_OFFLINE_EXPIRED');
expectFalse('offline expired never upsells', offlinePrompt.shouldUpsell);
expectEqual('offline expired action is refresh', offlinePrompt.action, 'refresh');
expectEqual('offline expired recommends no offer', offlinePrompt.recommendedOffer, null);
expectEqual('offline expired has no quota summary', offlinePrompt.summaryText, '');
expectEqual('offline expired keeps offline message', offlinePrompt.message, '登录已过期，请联网后刷新。');
expectEqual('offline expired gives refresh hint', offlinePrompt.offlineRefreshText, '请先联网并刷新账号状态，无需更换套餐。');
expectFalse('offline expired prompt never mentions recommendation', JSON.stringify(offlinePrompt).includes('推荐档位'));

const authRequiredPrompt = resolveQuotaPrompt({ code: 'AUTH_REQUIRED', planOffers: offers });
expectFalse('auth required never upsells', authRequiredPrompt.shouldUpsell);
expectEqual('auth required action is login', authRequiredPrompt.action, 'login');
const bannedPrompt = resolveQuotaPrompt({ code: 'USER_BANNED', planOffers: offers });
expectFalse('banned account never upsells', bannedPrompt.shouldUpsell);
expectEqual('banned account action is none', bannedPrompt.action, 'none');

expectEqual('unknown guard code is not resolved', resolveCloudGuardError('CONCURRENCY_LIMIT_EXCEEDED'), null);
const unknownPrompt = resolveQuotaPrompt({ rawMessage: 'CONCURRENCY_LIMIT_EXCEEDED', planOffers: offers, currentProfiles: 5, maxProfiles: 5 });
expectEqual('unbacked concurrency code stays unhandled', unknownPrompt.code, '');
expectFalse('unbacked concurrency code never upsells', unknownPrompt.shouldUpsell);
expectEqual('unbacked concurrency code recommends no offer', unknownPrompt.recommendedOffer, null);

const capturedConfirms = [];
const fakeUiStore = {
    showConfirm(message, callback, notes, options) {
        capturedConfirms.push({ message, callback, notes, options });
    },
    openCloudAccount() {
        capturedConfirms.push({ openedAccount: true });
    }
};
expectTrue('promptCloudGuard handles offline expired', promptCloudGuard(fakeUiStore, resolveCloudGuardError('AUTH_OFFLINE_EXPIRED')));
expectEqual('offline confirm uses neutral ok action text', capturedConfirms[0].options.okText, '确定');
expectTrue('offline confirm shows offline message and refresh hint', capturedConfirms[0].message.includes('登录已过期，请联网后刷新。') && capturedConfirms[0].message.includes('请先联网并刷新账号状态，无需更换套餐。'));
capturedConfirms[0].callback();
expectEqual('offline confirm never opens upgrade modal', capturedConfirms.length, 1);
expectTrue('promptCloudGuard handles quota limit', promptCloudGuard(fakeUiStore, resolveCloudGuardError('PROFILE_LIMIT_EXCEEDED')));
expectEqual('quota confirm uses upgrade action text', capturedConfirms[1].options.okText, '升级套餐');
capturedConfirms[1].callback();
expectTrue('quota confirm opens cloud account', capturedConfirms[2]?.openedAccount === true);

const resolveSpecifierUrl = (specifier, importerPath) => {
    const resolvedPath = path.resolve(path.dirname(importerPath), specifier);
    const withExtension = fs.existsSync(resolvedPath) ? resolvedPath : `${resolvedPath}.js`;
    return pathToFileURL(withExtension).href;
};

const buildDataModule = (filePath, specifierMap = {}) => {
    let sourceText = fs.readFileSync(filePath, 'utf8');
    sourceText = sourceText.replace(/(from\s+['"])([^'"]+)(['"])/g, (match, prefix, specifier, suffix) => {
        if (specifierMap[specifier]) return `${prefix}${specifierMap[specifier]}${suffix}`;
        if (specifier.startsWith('.')) return `${prefix}${resolveSpecifierUrl(specifier, filePath)}${suffix}`;
        return match;
    });
    return `data:text/javascript;base64,${Buffer.from(sourceText, 'utf8').toString('base64')}`;
};

const mockModuleUrl = (sourceText) => `data:text/javascript;base64,${Buffer.from(sourceText, 'utf8').toString('base64')}`;

const proxyServiceModule = await import(buildDataModule(path.join(projectRoot, 'src/renderer/src/services/proxy.service.js')));
const analyzeProxyLines = proxyServiceModule.analyzeProxyLines;
const getProxyInvalidReasonText = proxyServiceModule.getProxyInvalidReasonText;

const vmessPayload = Buffer.from(JSON.stringify({ v: '2', ps: '东京节点', add: 'jp.example.com', port: '443', id: '11111111-1111-1111-1111-111111111111' })).toString('base64');
const mixedProxyText = [
    'socks5://user:pass@1.2.3.4:1080#节点一',
    '',
    'not-a-proxy-line',
    'ftp://example.com:21',
    `vmess://${vmessPayload}`,
    'vmess://notbase64',
    'vless://',
    '127.0.0.1:7890',
    '127.0.0.1:99999',
    'https://proxy.example.com:443',
    'hello:world'
].join('\r\n');

const mixedAnalysis = analyzeProxyLines(mixedProxyText);
expectEqual('proxy parser counts non-empty lines', mixedAnalysis.total, 10);
expectEqual('proxy parser accepts valid lines', mixedAnalysis.validLines.length, 4);
expectEqual('proxy parser preserves original line numbers', mixedAnalysis.validLines.map((item) => item.lineNumber).join(','), '1,5,8,10');
expectEqual('proxy parser reports invalid line count', mixedAnalysis.invalidLines.length, 6);
expectEqual('proxy parser reports missing scheme line', mixedAnalysis.invalidLines.find((item) => item.lineNumber === 3)?.reason, 'missingScheme');
expectEqual('proxy parser reports unsupported protocol line', mixedAnalysis.invalidLines.find((item) => item.lineNumber === 4)?.reason, 'unsupportedProtocol');
expectEqual('proxy parser reports malformed vmess line', mixedAnalysis.invalidLines.find((item) => item.lineNumber === 6)?.reason, 'invalidFormat');
expectEqual('proxy parser reports missing address line', mixedAnalysis.invalidLines.find((item) => item.lineNumber === 7)?.reason, 'missingAddress');
expectEqual('proxy parser reports invalid port line', mixedAnalysis.invalidLines.find((item) => item.lineNumber === 9)?.reason, 'invalidPort');
expectEqual('proxy parser reports non-numeric colon line', mixedAnalysis.invalidLines.find((item) => item.lineNumber === 11)?.reason, 'missingScheme');
expectEqual('proxy parser returns empty report for blank input', analyzeProxyLines(' \r\n ').total, 0);
expectEqual('proxy parser invalid reason fallback text', getProxyInvalidReasonText('missingScheme'), 'Missing protocol prefix');
messages.proxyUxReasonInvalidFormat = '固定译文';
expectEqual('proxy parser reason text uses translation when available', getProxyInvalidReasonText('invalidFormat'), '固定译文');
delete messages.proxyUxReasonInvalidFormat;
messages.proxyUxReasonUnsupportedProtocol = '不支持的代理协议';
expectEqual('proxy parser localizes unsupported protocol reason', getProxyInvalidReasonText('unsupportedProtocol'), '不支持的代理协议');
delete messages.proxyUxReasonUnsupportedProtocol;

const subscriptionLines = [
    'socks5://1.2.3.4:1080#订阅节点',
    'bad subscription line',
    'trojan://pass@example.com:443?allowInsecure=1#节点二',
    'ftp://bad.example.com'
].join('\n');
const encodedSubscription = Buffer.from(subscriptionLines, 'utf8').toString('base64');
globalThis.window = {
    t: (key) => messages[key] || key,
    electronAPI: {
        async invoke(channel, payload) {
            if (channel === 'fetch-url') return encodedSubscription;
            throw new Error(`unexpected channel ${channel}`);
        }
    }
};
const subscriptionResult = await proxyServiceModule.proxyService.syncSubscription({ url: 'https://sub.example.test', id: 'sub-1' });
expectTrue('subscription sync succeeds for mixed content', subscriptionResult.success);
expectEqual('subscription sync imports valid nodes', subscriptionResult.count, 2);
expectEqual('subscription sync keeps invalid line list length', subscriptionResult.invalidLines.length, 2);
expectEqual('subscription sync reports each invalid line number', subscriptionResult.invalidLines.map((item) => item.lineNumber).join(','), '2,4');
expectEqual('subscription sync reports invalid reasons individually', subscriptionResult.invalidLines.map((item) => item.reason).join(','), 'missingScheme,unsupportedProtocol');
expectEqual('subscription sync keeps insecure warning count', subscriptionResult.unsupportedInsecureCount, 1);
expectEqual('subscription sync returns invalid count', subscriptionResult.invalidCount, 2);

const mockProxyModuleUrl = mockModuleUrl(`
export const ipcService = {
    getSettings: () => globalThis.__p0cMockIpc.getSettings(),
    saveSettings: (payload) => globalThis.__p0cMockIpc.saveSettings(payload)
};
`);
const mockProxyServiceUrl = mockModuleUrl(`
export const analyzeProxyLines = (text) => globalThis.__p0cMockProxyService.analyzeProxyLines(text);
export const proxyService = {
    testLatency: (url) => globalThis.__p0cMockProxyService.testLatency(url)
};
`);
const mockUiStoreUrl = mockModuleUrl(`
export const useUIStore = () => globalThis.__p0cMockUiStore;
`);
const mockVueUrl = mockModuleUrl(`
export const ref = (value) => ({ value });
export const computed = (getter) => ({ get value() { return getter(); } });
`);
const mockPiniaUrl = mockModuleUrl(`
export const defineStore = (id, setup) => () => setup();
`);

const proxyStoreModulePath = path.join(projectRoot, 'src/renderer/src/store/useProxyStore.js');
const proxyStoreModule = await import(buildDataModule(proxyStoreModulePath, {
    pinia: mockPiniaUrl,
    vue: mockVueUrl,
    '../services/ipc.service': mockProxyModuleUrl,
    '../services/proxy.service': mockProxyServiceUrl,
    './useUIStore': mockUiStoreUrl
}));

const mockIpc = {
    settingsData: {
        preProxies: [
            { id: 'node-a', remark: 'Node A', url: 'socks5://a.example.test:1080', enable: true, groupId: 'manual' },
            { id: 'node-b', remark: 'Node B', url: 'socks5://b.example.test:1080', enable: true, groupId: 'manual' },
            { id: 'node-c', remark: 'Node C', url: 'socks5://c.example.test:1080', enable: true, groupId: 'manual' }
        ],
        subscriptions: [],
        mode: 'single',
        notify: false,
        selectedId: 'node-a',
        enablePreProxy: false
    },
    saveCalls: [],
    activeSaves: 0,
    maxActiveSaves: 0,
    saveDelayMs: 12,
    async getSettings() {
        return JSON.parse(JSON.stringify(this.settingsData));
    },
    async saveSettings(payload) {
        this.activeSaves += 1;
        this.maxActiveSaves = Math.max(this.maxActiveSaves, this.activeSaves);
        try {
            await delay(this.saveDelayMs);
            const snapshot = JSON.parse(JSON.stringify(payload));
            this.saveCalls.push(snapshot);
            this.settingsData = snapshot;
        } finally {
            this.activeSaves -= 1;
        }
    }
};
const mockProxyService = {
    latencies: {
        'socks5://a.example.test:1080': { success: true, latency: 321, error: '' },
        'socks5://b.example.test:1080': { success: true, latency: 45, error: '' },
        'socks5://c.example.test:1080': { success: false, latency: -1, error: 'Node timeout' }
    },
    async testLatency(url) {
        const result = this.latencies[url];
        if (!result) throw new Error(`unknown proxy url ${url}`);
        return { ...result };
    },
    analyzeProxyLines: (text) => ({ total: 0, validLines: [], invalidLines: [] })
};
const mockUiStore = {
    alerts: [],
    showAlert(text) {
        this.alerts.push(text);
    }
};

globalThis.__p0cMockIpc = mockIpc;
globalThis.__p0cMockProxyService = mockProxyService;
globalThis.__p0cMockUiStore = mockUiStore;

const proxyStore = proxyStoreModule.useProxyStore();
await proxyStore.loadSettings();
expectEqual('proxy store loads persisted nodes', proxyStore.settings.value.preProxies.length, 3);

const singleTestPromise = proxyStore.testLatency('node-a');
expectEqual('single latency test does not save synchronously', mockIpc.saveCalls.length, 0);
await singleTestPromise;
expectEqual('single latency test defers save until debounce completes', mockIpc.saveCalls.length, 0);
await waitFor(() => mockIpc.saveCalls.length === 1, 'single latency debounced save');
const firstSaved = mockIpc.saveCalls[0];
expectEqual('single latency persisted to settings payload', firstSaved.preProxies.find((item) => item.id === 'node-a')?.latency, 321);
expectEqual('single latency persists empty error', firstSaved.preProxies.find((item) => item.id === 'node-a')?.latencyErr, '');

const baseSaveCount = mockIpc.saveCalls.length;
const [secondTest, thirdTest] = await Promise.all([
    proxyStore.testLatency('node-a'),
    proxyStore.testLatency('node-b')
]);
expectEqual('concurrent latency tests both return results', `${secondTest.latency}|${thirdTest.latency}`, '321|45');
await delay(80);
expectEqual('rapid latency tests remain coalesced during debounce window', mockIpc.saveCalls.length, baseSaveCount);
await waitFor(() => mockIpc.saveCalls.length === baseSaveCount + 1, 'coalesced latency save');
await delay(240);
expectEqual('rapid latency tests produce one debounced save', mockIpc.saveCalls.length, baseSaveCount + 1);
const coalescedSaved = mockIpc.saveCalls[mockIpc.saveCalls.length - 1];
expectEqual('coalesced save keeps first node latency', coalescedSaved.preProxies.find((item) => item.id === 'node-a')?.latency, 321);
expectEqual('coalesced save keeps second node latency', coalescedSaved.preProxies.find((item) => item.id === 'node-b')?.latency, 45);

const groupSaveBase = mockIpc.saveCalls.length;
mockUiStore.alerts = [];
const groupResult = await proxyStore.testCurrentGroup();
expectEqual('group test reports tested node count', groupResult.tested, 3);
expectEqual('group test auto-switches to fastest node', groupResult.switchedTo, 'node-b');
expectEqual('group test updates selected node', proxyStore.settings.value.selectedId, 'node-b');
expectTrue('group test exposes auto-switch notice text', String(proxyStore.lastAutoSwitchNotice.value).includes('Auto-switched'));
expectTrue('group test auto-switch notice names fastest node', String(proxyStore.lastAutoSwitchNotice.value).includes('Node B'));
expectTrue('group test auto-switch notice includes latency', String(proxyStore.lastAutoSwitchNotice.value).includes('45'));
expectEqual('group test shows visible auto-switch notice', mockUiStore.alerts.length, 1);
expectTrue('group test visible notice matches stored notice', mockUiStore.alerts[0] === proxyStore.lastAutoSwitchNotice.value);
expectEqual('group test writes failure latency', proxyStore.settings.value.preProxies.find((item) => item.id === 'node-c')?.latency, -1);
expectEqual('group test writes failure reason', proxyStore.settings.value.preProxies.find((item) => item.id === 'node-c')?.latencyErr, 'Node timeout');

const serialSavePromises = [proxyStore.saveSettings(), proxyStore.saveSettings(), proxyStore.saveSettings()];
await waitFor(() => mockIpc.saveCalls.length >= groupSaveBase + 1, 'group latency debounced save');
await Promise.all(serialSavePromises);
await delay(240);
expectEqual('all saves remain serialized', mockIpc.maxActiveSaves, 1);
const groupSaved = mockIpc.saveCalls[mockIpc.saveCalls.length - 1];
expectEqual('group latency persistence keeps selected node', groupSaved.selectedId, 'node-b');
expectEqual('group latency persistence keeps fastest latency', groupSaved.preProxies.find((item) => item.id === 'node-b')?.latency, 45);
expectEqual('group latency persistence keeps failure error', groupSaved.preProxies.find((item) => item.id === 'node-c')?.latencyErr, 'Node timeout');
expectTrue('group latency persistence triggered debounced save', mockIpc.saveCalls.length >= groupSaveBase + 1);

const reloadedStore = proxyStoreModule.useProxyStore();
await reloadedStore.loadSettings();
expectEqual('reloaded store restores latency after persisted save', reloadedStore.settings.value.preProxies.find((item) => item.id === 'node-b')?.latency, 45);
expectEqual('reloaded store restores saved selection', reloadedStore.settings.value.selectedId, 'node-b');

const i18nPath = path.join(projectRoot, 'src/renderer/i18n.js');
const zhCnPath = path.join(projectRoot, 'src/renderer/locales/zh-CN.js');
const i18nSource = fs.readFileSync(i18nPath, 'utf8');
const zhCnSource = fs.readFileSync(zhCnPath, 'utf8');
const extractKeys = (sourceText) => {
    const keys = new Set();
    sourceText.split(/\r?\n/).forEach((line) => {
        const match = line.match(/^\s{4}([A-Za-z0-9_]+):/);
        if (match) keys.add(match[1]);
    });
    return keys;
};
const englishKeys = extractKeys(i18nSource);
const chineseKeys = extractKeys(zhCnSource);
const missingInChinese = [...englishKeys].filter((key) => !chineseKeys.has(key));
const missingInEnglish = [...chineseKeys].filter((key) => !englishKeys.has(key));
expectEqual('i18n has no keys missing in Chinese locale', missingInChinese.join(','), '');
expectEqual('i18n has no keys missing in English locale', missingInEnglish.join(','), '');
expectEqual('i18n key counts stay symmetric', englishKeys.size, chineseKeys.size);
const expectedNewPrefixKeys = [
    'onboardTitle', 'onboardSubtitle', 'onboardStepCreate', 'onboardStepCreateDesc',
    'onboardStepTest', 'onboardStepTestDesc', 'onboardStepLaunch', 'onboardStepLaunchDesc',
    'onboardCta', 'onboardSkip', 'onboardCreateAndLaunch', 'onboardSaveOnly', 'onboardBatchCreate',
    'quotaUxTabUpgrade', 'quotaUxTabOrders', 'quotaUxTabRedeem', 'quotaUxTabDevices',
    'quotaUxCurrentPlanTag', 'quotaUxRecommendedTag', 'quotaUxQuotaSummary', 'quotaUxQuotaSummaryNoTarget',
    'quotaUxRecommendedOffer', 'quotaUxOfflineRefreshHint',
    'proxyUxAutoSwitched', 'proxyUxTestConnection', 'proxyUxTesting', 'proxyUxTestDirectSkipped',
    'proxyUxTestNoProxy', 'proxyUxTestSelectNode', 'proxyUxTestLineOk', 'proxyUxTestLineFailed',
    'proxyUxTestSummary', 'proxyUxTestSingleOk', 'proxyUxTestSingleFailed', 'proxyUxReasonMissingScheme',
    'proxyUxReasonUnsupportedProtocol', 'proxyUxReasonMissingAddress', 'proxyUxReasonInvalidFormat',
    'proxyUxReasonInvalidPort', 'proxyUxBatchInvalidLine'
];
const missingNewEnglish = expectedNewPrefixKeys.filter((key) => !englishKeys.has(key));
const missingNewChinese = expectedNewPrefixKeys.filter((key) => !chineseKeys.has(key));
expectEqual('all new P0-C keys exist in English', missingNewEnglish.join(','), '');
expectEqual('all new P0-C keys exist in Chinese', missingNewChinese.join(','), '');
expectEqual('new P0-C key count is complete', expectedNewPrefixKeys.length, 40);

const changedSourceFiles = [
    'src/renderer/src/utils/cloudGuard.js',
    'src/renderer/src/components/CloudAccountModal.vue',
    'src/renderer/src/components/CreateProfileModal.vue',
    'src/renderer/src/components/OnboardingBanner.vue',
    'src/renderer/src/store/useCloudAuthStore.js',
    'src/renderer/src/store/useProxyStore.js',
    'src/renderer/src/services/proxy.service.js',
    'src/renderer/i18n.js',
    'src/renderer/locales/zh-CN.js'
];
const bomViolations = [];
const commentViolations = [];
changedSourceFiles.forEach((relativePath) => {
    const absolutePath = path.join(projectRoot, relativePath);
    const buffer = fs.readFileSync(absolutePath);
    if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
        bomViolations.push(relativePath);
    }
    const fullText = buffer.toString('utf8');
    const text = relativePath === 'src/renderer/locales/zh-CN.js'
        ? fullText.slice(fullText.indexOf('onboardTitle:'))
        : fullText;
    if (text.includes('/*') || text.includes('*/') || text.includes('<!--')) {
        const lines = text.split(/\r?\n/);
        lines.forEach((line, index) => {
            if (line.includes('/*') || line.includes('*/') || line.includes('<!--')) {
                commentViolations.push(`${relativePath}:${index + 1}:block`);
            }
        });
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || /\s\/\/\s/.test(line) || /;\s*\/\//.test(line)) {
            commentViolations.push(`${relativePath}:${index + 1}:line`);
        }
    });
});
expectEqual('changed files have no BOM', bomViolations.join(','), '');
expectEqual('changed files have no new comments', commentViolations.join(','), '');

const cloudModalSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/src/components/CloudAccountModal.vue'), 'utf8');
const createModalSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/src/components/CreateProfileModal.vue'), 'utf8');
const onboardingSource = fs.readFileSync(path.join(projectRoot, 'src/renderer/src/components/OnboardingBanner.vue'), 'utf8');
expectTrue('CloudAccountModal exposes four account tabs', [
    'quotaUxTabUpgrade', 'quotaUxTabOrders', 'quotaUxTabRedeem', 'quotaUxTabDevices'
].every((key) => cloudModalSource.includes(key)));
expectTrue('CloudAccountModal hides orders tab when orders unsupported', cloudModalSource.includes("tab.key !== 'orders' || ordersSupported.value"));
expectTrue('CloudAccountModal marks recommended and current offers', cloudModalSource.includes('data-recommended') && cloudModalSource.includes('data-current-plan'));
expectTrue('CloudAccountModal moves logout into identity card', cloudModalSource.indexOf('cloud-logout-button') > 0 && cloudModalSource.indexOf('data-action="logout"') > 0);
expectTrue('CreateProfileModal primary action is create and launch', createModalSource.includes('onboardCreateAndLaunch') && createModalSource.includes('data-action="create-primary"'));
expectTrue('CreateProfileModal keeps save-only secondary action', createModalSource.includes('onboardSaveOnly') && createModalSource.includes('data-action="save-only"'));
expectTrue('CreateProfileModal keeps batch create label', createModalSource.includes('onboardBatchCreate'));
expectTrue('CreateProfileModal exposes proxy connectivity test', createModalSource.includes('data-action="test-proxy-connectivity"'));
expectTrue('CreateProfileModal launches created profile via profileStore.launchProfile', createModalSource.includes('profileStore.launchProfile(targetProfile || profileId, launchOptions)'));
expectTrue('CreateProfileModal opens LaunchFailureModal on launch failure', createModalSource.includes('uiStore.openSingleLaunchFailure(targetProfile || profileId'));
expectTrue('CreateProfileModal IP drift retry passes allowIpDrift true', createModalSource.includes('launchCreatedProfile(targetProfile || profileId, { allowIpDrift: true })'));
expectTrue('CreateProfileModal no longer degrades launch failure to plain showAlert', !createModalSource.includes('uiStore.showAlert(result.message)'));
expectTrue('OnboardingBanner persists skip state', onboardingSource.includes("localStorage.setItem(STORAGE_KEY, value)") && onboardingSource.includes("writeStoredState('skipped')"));
expectTrue('OnboardingBanner hides while profiles exist', onboardingSource.includes('profileCount.value === 0'));
expectTrue('OnboardingBanner provides first profile CTA', onboardingSource.includes('onboardCta') && onboardingSource.includes('openAddModal'));

console.log(`SUMMARY | checks=${checkCount} passed=${checkCount - failureCount} failed=${failureCount}`);
if (failureCount > 0) process.exitCode = 1;
