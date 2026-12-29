const { contextBridge, ipcRenderer } = require('electron');

const allowedIpcChannels = new Set([
    'account-vault-delete',
    'account-vault-get',
    'account-vault-list-summaries',
    'account-vault-parse-totp',
    'account-vault-save',
    'account-vault-totp',
    'add-user-extension',
    'arrange-profile-windows',
    'check-xray-update',
    'clear-profile-cookies',
    'cloud-auth-create-order',
    'cloud-auth-get-devices',
    'cloud-auth-get-order',
    'cloud-auth-get-plans',
    'cloud-auth-get-state',
    'cloud-auth-list-orders',
    'cloud-auth-login',
    'cloud-auth-logout',
    'cloud-auth-open-checkout',
    'cloud-auth-redeem-code',
    'cloud-auth-refresh',
    'cloud-auth-register',
    'cloud-auth-revoke-device',
    'cloud-auth-set-api-url',
    'cloud-auth-test-connection',
    'config-sync-apply',
    'config-sync-cancel',
    'config-sync-disconnect',
    'config-sync-export',
    'config-sync-history',
    'config-sync-import-apply',
    'config-sync-import-preview',
    'config-sync-preview',
    'config-sync-restore',
    'config-sync-save',
    'config-sync-status',
    'config-sync-test',
    'copy-api-export-token',
    'copy-api-token',
    'delete-fingerprint-baseline',
    'delete-profile',
    'download-kernel',
    'download-xray-update',
    'empty-recycle-bin',
    'export-full-backup',
    'export-profile-cookies',
    'export-selected-data',
    'fetch-url',
    'focus-profile-window',
    'get-api-status',
    'get-app-info',
    'get-data-path-info',
    'get-export-profiles',
    'get-fingerprint-baselines',
    'get-import-progress',
    'get-kernel-status',
    'get-profile-runtime-state',
    'get-profiles',
    'get-proxy-remark',
    'get-running-ids',
    'get-settings',
    'get-user-extensions',
    'get-window-displays',
    'import-data',
    'import-full-backup',
    'import-profile-cookies',
    'launch-profile',
    'list-recycle-bin',
    'open-profile-urls',
    'open-url',
    'proxy-shop-bind',
    'proxy-shop-checkout',
    'proxy-shop-create-order',
    'proxy-shop-state',
    'purge-recycled-profile',
    'refresh-proxy-ip',
    'remove-managed-kernel',
    'remove-user-extension',
    'reorder-profiles',
    'reset-data-directory',
    'restore-recycled-profile',
    'save-fingerprint-baseline',
    'save-profile',
    'save-settings',
    'search-extension-store',
    'select-backup-file',
    'select-data-directory',
    'select-extension-crx',
    'select-extension-folder',
    'select-save-full-backup',
    'set-data-directory',
    'set-kernel-engine',
    'set-title-bar-color',
    'start-api-server',
    'stop-api-server',
    'stop-profile',
    'stop-profiles-batch',
    'test-proxy-latency',
    'test-proxy-latency-batch',
    'update-profile',
    'update-user-extension-scope'
]);

if (typeof process !== 'undefined' && process.env.NODE_ENV === 'development') allowedIpcChannels.add('proxy-shop-demo-link');

const invokeAllowedChannel = (channel, ...args) => {
    if (typeof channel !== 'string' || !allowedIpcChannels.has(channel)) {
        throw new Error('Unsupported IPC channel: ' + String(channel));
    }
    return ipcRenderer.invoke(channel, ...args);
};

contextBridge.exposeInMainWorld('electronAPI', {
    getProfiles: () => ipcRenderer.invoke('get-profiles'),
    saveProfile: (data) => ipcRenderer.invoke('save-profile', data),
    refreshProxyIp: (changeIpUrl) => ipcRenderer.invoke('refresh-proxy-ip', changeIpUrl),
    updateProfile: (data) => ipcRenderer.invoke('update-profile', data),
    deleteProfile: (id, options) => ipcRenderer.invoke('delete-profile', id, options),
    listRecycleBin: () => ipcRenderer.invoke('list-recycle-bin'),
    restoreRecycledProfile: (id) => ipcRenderer.invoke('restore-recycled-profile', id),
    purgeRecycledProfile: (id) => ipcRenderer.invoke('purge-recycled-profile', id),
    emptyRecycleBin: () => ipcRenderer.invoke('empty-recycle-bin'),
    listAccountVaultSummaries: () => ipcRenderer.invoke('account-vault-list-summaries'),
    getAccountVault: (profileId) => ipcRenderer.invoke('account-vault-get', profileId),
    saveAccountVault: (profileId, account) => ipcRenderer.invoke('account-vault-save', profileId, account),
    deleteAccountVault: (profileId) => ipcRenderer.invoke('account-vault-delete', profileId),
    getAccountVaultTotp: (profileId) => ipcRenderer.invoke('account-vault-totp', profileId),
    parseAccountVaultTotp: (rawInput) => ipcRenderer.invoke('account-vault-parse-totp', rawInput),
    launchProfile: (id, watermarkStyle) => ipcRenderer.invoke('launch-profile', id, watermarkStyle),
    getSettings: () => ipcRenderer.invoke('get-settings'),
    saveSettings: (data) => ipcRenderer.invoke('save-settings', data),
    invoke: invokeAllowedChannel,
    getRunningIds: () => ipcRenderer.invoke('get-running-ids'),
    getWindowDisplays: () => ipcRenderer.invoke('get-window-displays'),
    arrangeProfileWindows: (payload) => ipcRenderer.invoke('arrange-profile-windows', payload),
    focusProfileWindow: (payload) => ipcRenderer.invoke('focus-profile-window', payload),
    onProfileStatus: (callback) => ipcRenderer.on('profile-status', (event, data) => callback(data)),
    onRefreshProfiles: (callback) => ipcRenderer.on('refresh-profiles', () => callback()),
    onConfigSyncStatus: (callback) => {
        const listener = (event, status) => callback(status);
        ipcRenderer.on('config-sync-status', listener);
        return () => ipcRenderer.removeListener('config-sync-status', listener);
    },
    onSyncSettingsApplied: (callback) => {
        const listener = (event, settings) => callback(settings);
        ipcRenderer.on('sync-settings-applied', listener);
        return () => ipcRenderer.removeListener('sync-settings-applied', listener);
    },
    onApiLaunchProfile: (callback) => ipcRenderer.on('api-launch-profile', (event, id) => callback(id)),
    onCloudAuthState: (callback) => {
        const listener = (event, state) => callback(state);
        ipcRenderer.on('cloud-auth-state', listener);
        return () => ipcRenderer.removeListener('cloud-auth-state', listener);
    },
    onExtensionInstallProgress: (callback) => ipcRenderer.on('extension-install-progress', (event, payload) => callback(payload)),
    onProfileLaunchProgress: (callback) => ipcRenderer.on('profile-launch-progress', (event, payload) => callback(payload)),
    onKernelDownloadProgress: (callback) => {
        const listener = (event, progress) => callback(progress);
        ipcRenderer.on('kernel-download-progress', listener);
        return () => ipcRenderer.removeListener('kernel-download-progress', listener);
    }
});
