import { resolveCloudGuardError } from './cloudGuard';
import { resolveIpGuardError } from './ipGuard';

export function stripIpcErrorPrefix(rawMessage) {
    return String(rawMessage || '')
        .replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '')
        .trim();
}

function formatExitLocation(detail) {
    return [detail?.country, detail?.city, detail?.ip]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' · ');
}

export function classifyBatchLaunchFailure(rawMessage, translate, options = {}) {
    const cleaned = stripIpcErrorPrefix(rawMessage);
    const profileExists = options.profileExists !== false;

    const cloudGuard = resolveCloudGuardError(cleaned);
    if (cloudGuard) {
        return {
            category: 'auth',
            reason: cloudGuard.message,
            nextStep: translate('batchLaunchNextStepAuth'),
            actionType: 'open-account',
            actionLabel: translate('batchLaunchActionOpenAccount')
        };
    }

    const ipGuard = resolveIpGuardError(cleaned);
    if (ipGuard) {
        if (ipGuard.code === 'IP_DRIFT_BLOCKED') {
            const previous = formatExitLocation(ipGuard.previous);
            const current = formatExitLocation(ipGuard.current);
            const transition = previous && current ? `${previous} -> ${current}` : (current || previous);
            return {
                category: 'ip-drift',
                reason: transition ? `${translate('ipDriftTitle')} (${transition})` : translate('ipDriftTitle'),
                nextStep: translate('batchLaunchNextStepIpDrift'),
                actionType: profileExists ? 'edit-profile' : '',
                actionLabel: profileExists ? translate('batchLaunchActionEditProfile') : ''
            };
        }
        return {
            category: 'ip-geo',
            reason: ipGuard.detail ? `${translate('ipGeoUnavailable')} (${ipGuard.detail})` : translate('ipGeoUnavailable'),
            nextStep: translate('batchLaunchNextStepIpGeo'),
            actionType: profileExists ? 'edit-profile' : '',
            actionLabel: profileExists ? translate('batchLaunchActionEditProfile') : ''
        };
    }

    if (/KERNEL_|Chrome binary not found|Chromium|kernel/i.test(cleaned)) {
        return {
            category: 'kernel',
            reason: cleaned,
            nextStep: translate('batchLaunchNextStepKernel'),
            actionType: 'open-kernel-settings',
            actionLabel: translate('batchLaunchActionKernelSettings')
        };
    }

    if (/Profile not found|环境不存在/i.test(cleaned)) {
        return {
            category: 'missing',
            reason: cleaned,
            nextStep: translate('batchLaunchNextStepMissing'),
            actionType: '',
            actionLabel: ''
        };
    }

    if (/proxy|xray|socks5|vless|vmess|trojan|代理|前置代理|ECONNREFUSED|ETIMEDOUT|timeout/i.test(cleaned)) {
        return {
            category: 'proxy',
            reason: cleaned,
            nextStep: translate('batchLaunchNextStepProxy'),
            actionType: profileExists ? 'edit-profile' : '',
            actionLabel: profileExists ? translate('batchLaunchActionEditProfile') : ''
        };
    }

    return {
        category: 'general',
        reason: cleaned || translate('batchLaunchUnknownError'),
        nextStep: translate('batchLaunchNextStepDefault'),
        actionType: profileExists ? 'edit-profile' : '',
        actionLabel: profileExists ? translate('batchLaunchActionEditProfile') : ''
    };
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
            rawMessage: String(result?.message || '')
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

export function buildBatchLaunchDisplayItems(report, profiles = [], translate = (key) => key) {
    if (!report || !Array.isArray(report.failedItems)) return [];
    const profileById = new Map((Array.isArray(profiles) ? profiles : []).map((item) => [item.id, item]));
    return report.failedItems.map((item) => {
        const profile = profileById.get(item.id);
        const name = String(profile?.name || item.fallbackName || '').trim() || `#${String(item.id).slice(0, 8)}`;
        const details = classifyBatchLaunchFailure(item.rawMessage, translate, {
            profileExists: Boolean(profile)
        });
        return {
            id: item.id,
            name,
            shortId: String(item.id || '').slice(0, 8),
            ...details
        };
    });
}
