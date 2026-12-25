const GUARD_CODE_PATTERN = /(AUTH_REQUIRED|USER_BANNED|AUTH_OFFLINE_EXPIRED|PROFILE_LIMIT_EXCEEDED)/;

const GUARD_MESSAGE_KEYS = {
    AUTH_REQUIRED: 'cloudAuthRequired',
    USER_BANNED: 'cloudUserBanned',
    AUTH_OFFLINE_EXPIRED: 'cloudOfflineExpired',
    PROFILE_LIMIT_EXCEEDED: 'cloudProfileLimit'
};

const GUARD_ACTION_BY_CODE = {
    AUTH_REQUIRED: 'login',
    USER_BANNED: 'none',
    AUTH_OFFLINE_EXPIRED: 'refresh',
    PROFILE_LIMIT_EXCEEDED: 'upgrade'
};

const readTranslator = () => (typeof window !== 'undefined' && window.t ? window.t : null);

const translateKey = (key, fallback) => {
    const translator = readTranslator();
    if (!translator) return fallback || '';
    const translated = translator(key);
    return translated && translated !== key ? translated : (fallback || '');
};

const replaceTemplateParams = (template, params) => {
    let text = String(template || '');
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
};

export function resolveCloudGuardError(rawMessage) {
    const messageText = String(rawMessage || '');
    const matchedCode = messageText.match(GUARD_CODE_PATTERN);
    if (!matchedCode) return null;
    const guardCode = matchedCode[1];
    const localizedMessage = translateKey(GUARD_MESSAGE_KEYS[guardCode], '');
    return { code: guardCode, message: localizedMessage || messageText };
}

export function pickRecommendedOffer(planOffers, requiredProfiles) {
    const requiredCapacity = Number(requiredProfiles);
    if (!Array.isArray(planOffers) || !Number.isFinite(requiredCapacity) || requiredCapacity <= 0) return null;
    const candidates = planOffers.filter((offer) => {
        if (!offer || offer.enabled === false) return false;
        const capacity = Number(offer.maxProfiles);
        return Number.isFinite(capacity) && capacity >= requiredCapacity;
    });
    candidates.sort((left, right) => {
        const capacityDiff = Number(left.maxProfiles) - Number(right.maxProfiles);
        if (capacityDiff !== 0) return capacityDiff;
        const priceDiff = Number(left.amountCents || 0) - Number(right.amountCents || 0);
        if (priceDiff !== 0) return priceDiff;
        return Number(left.days || 0) - Number(right.days || 0);
    });
    return candidates[0] || null;
}

export function buildQuotaSummaryText(currentCount, limitCount, targetCount) {
    const current = Math.max(0, Number(currentCount) || 0);
    const limit = Math.max(0, Number(limitCount) || 0);
    const target = Math.max(0, Number(targetCount) || 0);
    if (target > 0) {
        return replaceTemplateParams(
            translateKey('quotaUxQuotaSummary', 'Current {current}/{limit}; upgrade to reach {target} environments'),
            { current, limit, target }
        );
    }
    return replaceTemplateParams(
        translateKey('quotaUxQuotaSummaryNoTarget', 'Current {current}/{limit}; choose a higher plan'),
        { current, limit }
    );
}

export function resolveQuotaPrompt(context = {}) {
    const guardResult = context.guardResult || resolveCloudGuardError(context.rawMessage) || null;
    const guardCode = context.code || guardResult?.code || '';
    const action = GUARD_ACTION_BY_CODE[guardCode] || 'none';
    const currentPlanId = String(context.currentPlanId || '');
    const planOffers = Array.isArray(context.planOffers) ? context.planOffers : [];
    const currentProfiles = Math.max(0, Number(context.currentProfiles) || 0);
    const maxProfiles = Math.max(0, Number(context.maxProfiles) || 0);

    if (guardCode === 'AUTH_OFFLINE_EXPIRED') {
        const offlineExpiredText = translateKey('cloudOfflineExpired', 'Sign-in expired. Connect to the network to refresh.');
        const offlineRefreshText = translateKey('quotaUxOfflineRefreshHint', 'Connect to the internet and refresh your account. No plan change is needed.');
        return {
            code: guardCode,
            action,
            shouldUpsell: false,
            guardResult,
            currentProfiles,
            maxProfiles,
            requiredProfiles: 0,
            recommendedOffer: null,
            targetProfiles: 0,
            summaryText: '',
            offlineRefreshText,
            message: offlineExpiredText,
            currentPlanId
        };
    }

    if (guardCode !== 'PROFILE_LIMIT_EXCEEDED') {
        return {
            code: guardCode,
            action,
            shouldUpsell: false,
            guardResult,
            currentProfiles,
            maxProfiles,
            requiredProfiles: 0,
            recommendedOffer: null,
            targetProfiles: 0,
            summaryText: '',
            offlineRefreshText: '',
            message: guardResult?.message || context.message || '',
            currentPlanId
        };
    }

    const additionalCount = Math.max(1, Number(context.additionalCount) || 1);
    const requiredProfiles = currentProfiles + additionalCount;
    const recommendedOffer = pickRecommendedOffer(planOffers, requiredProfiles);
    const targetProfiles = recommendedOffer ? Number(recommendedOffer.maxProfiles) : 0;
    const summaryText = buildQuotaSummaryText(currentProfiles, maxProfiles, targetProfiles);
    return {
        code: guardCode,
        action,
        shouldUpsell: true,
        guardResult,
        currentProfiles,
        maxProfiles,
        requiredProfiles,
        recommendedOffer,
        targetProfiles,
        summaryText,
        offlineRefreshText: '',
        message: guardResult?.message || translateKey('cloudProfileLimit', 'Environment count reached the plan limit.'),
        currentPlanId
    };
}

export function promptCloudGuard(uiStore, guardResult, options = {}) {
    if (!guardResult) return false;
    const action = GUARD_ACTION_BY_CODE[guardResult.code] || 'none';
    const offlinePrompt = guardResult.code === 'AUTH_OFFLINE_EXPIRED' ? resolveQuotaPrompt({ guardResult }) : null;
    const displayMessage = options.message || (offlinePrompt
        ? `${offlinePrompt.message}\n${offlinePrompt.offlineRefreshText}`
        : guardResult.message);
    const okText = action === 'upgrade'
        ? translateKey('upgradePlan', 'Upgrade plan')
        : action === 'refresh' || action === 'none'
            ? translateKey('ok', 'OK')
            : translateKey('cloudOpenAccount', 'Open Account');
    const cancelText = translateKey('cancel', 'Cancel');
    const openAccount = () => {
        if (typeof options.openAccount === 'function') {
            options.openAccount();
            return;
        }
        uiStore.openCloudAccount();
    };
    const confirmCallback = action === 'upgrade' || action === 'login'
        ? openAccount
        : action === 'refresh' && typeof options.onRefresh === 'function'
            ? () => options.onRefresh()
            : () => { };
    uiStore.showConfirm(
        displayMessage,
        confirmCallback,
        '',
        {
            okText,
            cancelText,
            onCancel: typeof options.onCancel === 'function' ? options.onCancel : undefined
        }
    );
    return true;
}
