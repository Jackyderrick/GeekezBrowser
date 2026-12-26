// preload.js
const { contextBridge, ipcRenderer } = require('electron');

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
    // 通用 invoke，支持多参数传递
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
    getRunningIds: () => ipcRenderer.invoke('get-running-ids'),
    getWindowDisplays: () => ipcRenderer.invoke('get-window-displays'),
    arrangeProfileWindows: (payload) => ipcRenderer.invoke('arrange-profile-windows', payload),
    focusProfileWindow: (payload) => ipcRenderer.invoke('focus-profile-window', payload),
    onProfileStatus: (callback) => ipcRenderer.on('profile-status', (event, data) => callback(data)),
    // API events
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
