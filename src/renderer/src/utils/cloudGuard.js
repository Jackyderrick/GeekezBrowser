const GUARD_CODE_PATTERN = /(AUTH_REQUIRED|USER_BANNED|AUTH_OFFLINE_EXPIRED|PROFILE_LIMIT_EXCEEDED)/;

const GUARD_MESSAGE_KEYS = {
    AUTH_REQUIRED: 'cloudAuthRequired',
    USER_BANNED: 'cloudUserBanned',
    AUTH_OFFLINE_EXPIRED: 'cloudOfflineExpired',
    PROFILE_LIMIT_EXCEEDED: 'cloudProfileLimit'
};

export function resolveCloudGuardError(rawMessage) {
    const messageText = String(rawMessage || '');
    const matchedCode = messageText.match(GUARD_CODE_PATTERN);
    if (!matchedCode) return null;
    const guardCode = matchedCode[1];
    const localizedMessage = window.t ? window.t(GUARD_MESSAGE_KEYS[guardCode]) : '';
    return { code: guardCode, message: localizedMessage || messageText };
}

export function promptCloudGuard(uiStore, guardResult) {
    if (!guardResult) return false;
    uiStore.showConfirm(
        guardResult.message,
        () => uiStore.openCloudAccount(),
        '',
        {
            okText: window.t ? window.t('cloudOpenAccount') : 'Open account',
            cancelText: window.t ? window.t('cancel') : 'Cancel'
        }
    );
    return true;
}
