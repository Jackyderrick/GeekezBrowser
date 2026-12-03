const IP_DRIFT_CODE = 'IP_DRIFT_BLOCKED';
const IP_GEO_UNAVAILABLE_CODE = 'IP_GEO_UNAVAILABLE';
const IP_DRIFT_PATTERN = /\[IP_DRIFT_BLOCKED\](\{[^\n]*\})/;
const IP_GEO_UNAVAILABLE_PATTERN = /\[IP_GEO_UNAVAILABLE\](.*)/;

const translate = (key, fallbackText) => {
    if (typeof window !== 'undefined' && typeof window.t === 'function') {
        const translated = window.t(key);
        if (translated && translated !== key) return translated;
    }
    return fallbackText;
};

const escapeHtml = (value) => String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatExitSegment = (exitDetail) => {
    const parts = [
        exitDetail?.country,
        exitDetail?.city,
        exitDetail?.timezone,
        exitDetail?.ip
    ].map((part) => String(part || '').trim()).filter((part) => part.length > 0);
    return parts.length > 0 ? parts.join(' · ') : '—';
};

const normalizeExitDetail = (exitDetail) => ({
    ip: String(exitDetail?.ip || '').trim(),
    country: String(exitDetail?.country || '').trim(),
    city: String(exitDetail?.city || '').trim(),
    timezone: String(exitDetail?.timezone || '').trim()
});

export function resolveIpGuardError(rawMessage) {
    const messageText = String(rawMessage || '');
    const driftMatch = messageText.match(IP_DRIFT_PATTERN);
    if (driftMatch) {
        try {
            const parsedDrift = JSON.parse(driftMatch[1]);
            return {
                code: IP_DRIFT_CODE,
                severity: String(parsedDrift?.severity || ''),
                previous: normalizeExitDetail(parsedDrift?.previous),
                current: normalizeExitDetail(parsedDrift?.current)
            };
        } catch (parseError) {
            return {
                code: IP_DRIFT_CODE,
                severity: '',
                previous: normalizeExitDetail(null),
                current: normalizeExitDetail(null)
            };
        }
    }

    const unavailableMatch = messageText.match(IP_GEO_UNAVAILABLE_PATTERN);
    if (unavailableMatch) {
        return {
            code: IP_GEO_UNAVAILABLE_CODE,
            detail: String(unavailableMatch[1] || '').trim()
        };
    }

    return null;
}

export function promptIpGuard(uiStore, guardResult, onAllowDrift) {
    if (!guardResult || !uiStore) return false;

    if (guardResult.code === IP_DRIFT_CODE) {
        const previousLabel = translate('ipDriftPreviousLabel', 'Previous exit');
        const currentLabel = translate('ipDriftCurrentLabel', 'Current exit');
        const notesHtml = [
            `<div style="margin-bottom:10px;">${escapeHtml(translate('ipDriftBody', 'The exit IP changed. Confirm to launch with the new exit.'))}</div>`,
            `<div style="margin-bottom:4px;"><strong>${escapeHtml(previousLabel)}</strong>: ${escapeHtml(formatExitSegment(guardResult.previous))}</div>`,
            `<div><strong>${escapeHtml(currentLabel)}</strong>: ${escapeHtml(formatExitSegment(guardResult.current))}</div>`
        ].join('');
        uiStore.showConfirm(
            translate('ipDriftTitle', 'Exit IP changed'),
            () => {
                if (typeof onAllowDrift === 'function') onAllowDrift();
            },
            notesHtml,
            {
                okText: translate('ipDriftAcceptLaunch', 'Launch with new exit'),
                cancelText: translate('ipDriftCancelLaunch', 'Cancel')
            }
        );
        return true;
    }

    if (guardResult.code === IP_GEO_UNAVAILABLE_CODE) {
        const unavailableMessage = translate('ipGeoUnavailable', 'Exit IP check failed. Launch blocked. Check the proxy and retry.');
        uiStore.showAlert(`${unavailableMessage}${guardResult.detail ? ` (${guardResult.detail})` : ''}`);
        return true;
    }

    return false;
}
