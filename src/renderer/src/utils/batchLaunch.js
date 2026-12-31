import { resolveCloudGuardError } from './cloudGuard';
import { resolveIpGuardError } from './ipGuard';

const LAUNCH_DIAGNOSTIC_TOKEN = '[[GEEK_LAUNCH_DIAGNOSTIC]]';

const CATEGORY_META = {
    auth: { label: 'diagCategoryAuth', nextStep: 'batchLaunchNextStepAuth', actionType: 'open-account', actionLabel: 'batchLaunchActionOpenAccount', stage: 'auth' },
    'ip-drift': { label: 'diagCategoryIpDrift', nextStep: 'batchLaunchNextStepIpDrift', actionType: 'edit-profile', actionLabel: 'batchLaunchActionEditProfile', stage: 'ip-guard' },
    'ip-geo': { label: 'diagCategoryIpGeo', nextStep: 'batchLaunchNextStepIpGeo', actionType: 'edit-profile', actionLabel: 'batchLaunchActionEditProfile', stage: 'ip-guard' },
    kernel: { label: 'diagCategoryKernel', nextStep: 'batchLaunchNextStepKernel', actionType: 'open-kernel-settings', actionLabel: 'batchLaunchActionKernelSettings', stage: 'kernel' },
    missing: { label: 'diagCategoryMissing', nextStep: 'batchLaunchNextStepMissing', actionType: '', actionLabel: '', stage: 'profile' },
    profile: { label: 'diagCategoryProfile', nextStep: 'diagNextStepProfile', actionType: 'edit-profile', actionLabel: 'batchLaunchActionEditProfile', stage: 'profile' },
    browser: { label: 'diagCategoryBrowser', nextStep: 'diagNextStepBrowser', actionType: 'edit-profile', actionLabel: 'batchLaunchActionEditProfile', stage: 'browser' },
    proxy: { label: 'diagCategoryProxy', nextStep: 'batchLaunchNextStepProxy', actionType: 'edit-profile', actionLabel: 'batchLaunchActionEditProfile', stage: 'proxy' },
    general: { label: 'diagCategoryGeneral', nextStep: 'batchLaunchNextStepDefault', actionType: 'edit-profile', actionLabel: 'batchLaunchActionEditProfile', stage: 'general' }
};

const STAGE_KEYS = {
    auth: 'diagStageAuth',
    profile: 'diagStageProfile',
    proxy: 'diagStageProxy',
    'pre-proxy': 'diagStagePreProxy',
    'ip-guard': 'diagStageIpGuard',
    kernel: 'diagStageKernel',
    browser: 'diagStageBrowser',
    general: 'diagStageGeneral'
};

const DEFAULT_CODES = {
    auth: 'AUTH_REQUIRED',
    'ip-drift': 'IP_DRIFT_BLOCKED',
    'ip-geo': 'IP_GEO_UNAVAILABLE',
    kernel: 'KERNEL_UNAVAILABLE',
    missing: 'PROFILE_NOT_FOUND',
    proxy: 'PROXY_STARTUP_FAILED',
    profile: 'PROFILE_BUSY',
    browser: 'BROWSER_LAUNCH_FAILED',
    general: 'LAUNCH_FAILED'
};

export function stripIpcErrorPrefix(rawMessage) {
    return String(rawMessage || '')
        .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '')
        .trim();
}

function redactDiagnosticSecrets(rawText) {
    let text = String(rawText || '');
    if (!text) return '';
    text = text.replace(/failed to load config files:\s*\[[^\]]*\]/gi, 'failed to load config');
    text = text.replace(/(?:[A-Za-z]:\\|\/)[^\s"'<>\]\)]*(?:test_config_[^\s"'<>\]\)]*|config\.json)/gi, '[config.json]');
    text = text.replace(/\b(?:vless|vmess|trojan|shadowsocks|ss|socks5?|https?|hy2|hysteria2):\/\/[^\s"'<>\]\)]+/gi, '[REDACTED_URL]');
    text = text.replace(/\b[^\s:@/"']+:[^\s@/"']+@(?=[A-Za-z0-9.\-\[:])/g, '[REDACTED_AUTH]@');
    text = text.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[REDACTED_UUID]');
    text = text.replace(/(["']?\b(?:password|passwd|pass|secret|token|auth|username|user|publickey|privatekey|key|pbk|shortid|sid|uuid)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, '$1[REDACTED]');
    text = text.replace(/(["']?\b(?:password|passwd|pass|secret|token|auth|username|user|publickey|privatekey|key|pbk|shortid|sid|uuid)\b["']?\s+)(?:"[^"]*"|'[^']*')/gi, '$1[REDACTED]');
    return text;
}

export function sanitizeDiagnosticText(rawText) {
    return redactDiagnosticSecrets(rawText).replace(/\s+/g, ' ').trim();
}

export function normalizeLaunchDiagnostic(diagnostic) {
    if (!diagnostic || typeof diagnostic !== 'object') return null;
    return {
        code: String(diagnostic.code || '').trim(),
        category: String(diagnostic.category || '').trim(),
        stage: String(diagnostic.stage || '').trim(),
        profileId: String(diagnostic.profileId || '').trim(),
        profileName: String(diagnostic.profileName || '').trim(),
        detail: sanitizeDiagnosticText(diagnostic.detail || ''),
        logTail: sanitizeDiagnosticText(diagnostic.logTail || ''),
        retryable: diagnostic.retryable !== false
    };
}

export function parseLaunchFailureMessage(rawMessage) {
    const raw = String(rawMessage || '');
    const markerIndex = raw.indexOf(LAUNCH_DIAGNOSTIC_TOKEN);
    if (markerIndex < 0) {
        return { message: stripIpcErrorPrefix(raw), diagnostic: null };
    }
    const cleanRaw = raw.slice(0, markerIndex);
    const jsonText = raw.slice(markerIndex + LAUNCH_DIAGNOSTIC_TOKEN.length).trim();
    let diagnostic = null;
    try {
        diagnostic = normalizeLaunchDiagnostic(JSON.parse(jsonText));
    } catch {
        diagnostic = null;
    }
    return { message: stripIpcErrorPrefix(cleanRaw), diagnostic };
}

export function buildProxySummary(profile, translate = (key) => key) {
    if (!profile) return translate('diagProxyUnknown');
    const raw = String(profile.proxyStr || '').trim();
    const remark = sanitizeDiagnosticText(profile.preProxyRemark || '');
    if (!raw) return translate('diagProxyUnset');
    const lower = raw.toLowerCase();
    if (lower === 'direct' || lower === 'direct://') return translate('diagProxyDirect');
    const separatorIndex = raw.indexOf('://');
    const protocol = (separatorIndex >= 0 ? raw.slice(0, separatorIndex) : 'proxy').toUpperCase();
    let rest = separatorIndex >= 0 ? raw.slice(separatorIndex + 3) : raw;
    const atIndex = rest.lastIndexOf('@');
    if (atIndex >= 0) rest = rest.slice(atIndex + 1);
    const hostPart = rest.split('/')[0].split('?')[0].split('#')[0].trim();
    const looksLikeHost = /^\[?[0-9A-Za-z.-]+\]?(?::\d+)?$/.test(hostPart) &&
        (hostPart.includes('.') || hostPart.includes(':') || hostPart === 'localhost');
    const endpoint = looksLikeHost ? `${protocol} ${hostPart}` : (remark || protocol);
    const summary = remark && !endpoint.includes(remark) && looksLikeHost ? `${endpoint} · ${remark}` : endpoint;
    const sanitized = sanitizeDiagnosticText(summary) || translate('diagProxyUnknown');
    return sanitized.length > 96 ? `${sanitized.slice(0, 93)}...` : sanitized;
}

function formatExitLocation(detail) {
    return [detail?.country, detail?.city, detail?.ip]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' · ');
}

function resolveIpDriftReason(ipGuard, translate) {
    const previous = formatExitLocation(ipGuard?.previous);
    const current = formatExitLocation(ipGuard?.current);
    const transition = previous && current ? `${previous} -> ${current}` : (current || previous);
    return transition ? `${translate('ipDriftTitle')} (${transition})` : translate('ipDriftTitle');
}

export function classifyLaunchFailure(rawMessage, translate, options = {}) {
    const cleaned = stripIpcErrorPrefix(rawMessage);
    const profileExists = options.profileExists !== false;
    const parsed = parseLaunchFailureMessage(rawMessage);
    const diagnostic = normalizeLaunchDiagnostic(options.diagnostic || parsed.diagnostic);
    const cleanMessage = parsed.message;
    const sanitizedMessage = sanitizeDiagnosticText(cleanMessage);

    const cloudGuard = resolveCloudGuardError(diagnostic?.code ? `${diagnostic.code} ${cleanMessage}` : cleanMessage);
    const ipGuard = resolveIpGuardError(cleanMessage) || resolveIpGuardError(diagnostic?.detail || '');

    let category = diagnostic?.category && diagnostic.category !== 'general' && CATEGORY_META[diagnostic.category]
        ? diagnostic.category
        : '';
    if (diagnostic?.code && /^(AUTH_REQUIRED|USER_BANNED|AUTH_OFFLINE_EXPIRED|PROFILE_LIMIT_EXCEEDED)$/.test(diagnostic.code)) {
        category = 'auth';
    }
    if (ipGuard?.code === 'IP_DRIFT_BLOCKED') {
        category = 'ip-drift';
    } else if (ipGuard?.code === 'IP_GEO_UNAVAILABLE') {
        category = 'ip-geo';
    }
    if (!category) {
        if (cloudGuard) category = 'auth';
        else if (ipGuard) category = ipGuard.code === 'IP_DRIFT_BLOCKED' ? 'ip-drift' : 'ip-geo';
        else if (/KERNEL_|Chrome binary not found|Chromium|kernel/i.test(cleanMessage)) category = 'kernel';
        else if (/Profile not found|环境不存在/i.test(cleanMessage)) category = 'missing';
        else if (/proxy|xray|socks5|vless|vmess|trojan|代理|前置代理|ECONNREFUSED|ETIMEDOUT|timeout/i.test(cleanMessage)) category = 'proxy';
        else category = 'general';
    }

    const meta = CATEGORY_META[category];
    const stage = diagnostic?.stage && STAGE_KEYS[diagnostic.stage] ? diagnostic.stage : meta.stage;
    const code = diagnostic?.code || (category === 'auth' ? cloudGuard?.code : '') || DEFAULT_CODES[category];

    let reason = '';
    if (category === 'ip-drift') {
        reason = resolveIpDriftReason(ipGuard, translate);
    } else if (category === 'auth') {
        reason = cloudGuard?.message || diagnostic?.detail || sanitizedMessage || translate('batchLaunchUnknownError');
    } else if (category === 'ip-geo') {
        reason = ipGuard?.detail ? `${translate('ipGeoUnavailable')} (${ipGuard.detail})` : (diagnostic?.detail || translate('ipGeoUnavailable'));
    } else {
        reason = diagnostic?.detail || sanitizedMessage || translate('batchLaunchUnknownError');
    }

    let actionType = meta.actionType;
    if (actionType === 'edit-profile' && !profileExists) actionType = '';
    const actionLabel = actionType ? translate(meta.actionLabel) : '';
    const retryable = diagnostic ? diagnostic.retryable : !(category === 'missing' || category === 'ip-drift');

    return {
        category,
        categoryLabel: translate(meta.label),
        code,
        stage,
        stageLabel: translate(STAGE_KEYS[stage] || 'diagStageGeneral'),
        reason,
        nextStep: translate(meta.nextStep),
        actionType,
        actionLabel,
        detail: sanitizeDiagnosticText(diagnostic?.detail || cleanMessage),
        logTail: diagnostic?.logTail || '',
        retryable,
        allowIpDrift: category === 'ip-drift',
        profileId: diagnostic?.profileId || '',
        profileName: diagnostic?.profileName || ''
    };
}

export function classifyBatchLaunchFailure(rawMessage, translate, options = {}) {
    return classifyLaunchFailure(rawMessage, translate, options);
}

export function mergeBatchLaunchReport(previousReport, targetIds, results, nameById = new Map()) {
    const uniqueTargetIds = Array.from(new Set((Array.isArray(targetIds) ? targetIds : []).filter(Boolean)));
    const resultById = new Map();
    for (const item of Array.isArray(results) ? results : []) {
        if (item && item.id) resultById.set(item.id, item);
    }

    const previousNameById = new Map();
    for (const item of Array.isArray(previousReport?.failedItems) ? previousReport.failedItems : []) {
        if (item && item.id) previousNameById.set(item.id, item.fallbackName);
    }

    const succeededSet = new Set(Array.isArray(previousReport?.succeededIds) ? previousReport.succeededIds : []);
    const failedItems = [];
    let lastAttemptSucceeded = 0;

    for (const id of uniqueTargetIds) {
        const result = resultById.get(id);
        if (result?.success === true) {
            succeededSet.add(id);
            lastAttemptSucceeded += 1;
            continue;
        }
        succeededSet.delete(id);
        const fallbackName = String(nameById.get(id) || previousNameById.get(id) || '').trim() || `#${String(id).slice(0, 8)}`;
        failedItems.push({
            id,
            fallbackName,
            rawMessage: String(result?.message || ''),
            diagnostic: result?.diagnostic || null
        });
    }

    return {
        totalCount: previousReport ? previousReport.totalCount : uniqueTargetIds.length,
        succeededIds: Array.from(succeededSet),
        failedItems,
        attemptCount: (previousReport?.attemptCount || 0) + 1,
        lastAttemptTotal: uniqueTargetIds.length,
        lastAttemptSucceeded,
        lastAttemptFailed: failedItems.length
    };
}

export function buildLaunchFailureDisplayItem(item, profile, translate = (key) => key) {
    const id = String(item?.id || item?.profileId || '').trim();
    const name = String(profile?.name || item?.name || item?.fallbackName || item?.profileName || '').trim() || `#${id.slice(0, 8)}`;
    const rawMessage = String(item?.rawMessage || item?.message || '');
    const details = classifyLaunchFailure(rawMessage, translate, {
        diagnostic: item?.diagnostic || null,
        profileExists: Boolean(profile)
    });
    return {
        id,
        name,
        shortId: id.slice(0, 8),
        proxySummary: buildProxySummary(profile, translate),
        ...details
    };
}

export function buildBatchLaunchDisplayItems(report, profiles = [], translate = (key) => key) {
    if (!report || !Array.isArray(report.failedItems)) return [];
    const profileById = new Map((Array.isArray(profiles) ? profiles : []).map((item) => [item.id, item]));
    return report.failedItems.map((item) => buildLaunchFailureDisplayItem(item, profileById.get(item.id), translate));
}

export function buildLaunchDiagnosticText(items, translate = (key) => key) {
    const list = Array.isArray(items) ? items : (items ? [items] : []);
    const blocks = list.map((item) => {
        const lines = [
            `${translate('diagFieldProfile')}: ${item.name || translate('diagProxyUnknown')}`,
            `${translate('diagFieldProfileId')}: ${item.id || ''}`,
            `${translate('diagFieldProxy')}: ${item.proxySummary || translate('diagProxyUnknown')}`,
            `${translate('diagFieldCategory')}: ${item.categoryLabel || item.category || ''}`,
            `${translate('diagFieldStage')}: ${item.stageLabel || item.stage || ''}`,
            `${translate('diagFieldCode')}: ${item.code || ''}`,
            `${translate('diagFieldReason')}: ${item.reason || ''}`,
            `${translate('diagFieldNextStep')}: ${item.nextStep || ''}`,
            `${translate('diagFieldRetryable')}: ${item.retryable ? translate('diagRetryableYes') : translate('diagRetryableNo')}`,
            `${translate('diagDetailLabel')}: ${item.detail || translate('diagNoDetail')}`
        ];
        if (item.logTail) {
            lines.push(`${translate('diagLogTailLabel')}: ${item.logTail}`);
        }
        return lines.join('\n');
    });
    const redacted = redactDiagnosticSecrets(blocks.join('\n\n'));
    return redacted
        .split(/\r?\n/)
        .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
        .join('\n')
        .trim();
}
