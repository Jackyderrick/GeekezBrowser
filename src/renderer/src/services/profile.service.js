import { ipcService } from './ipc.service';
import { parseLaunchFailureMessage } from '../utils/batchLaunch';

function resolveActiveLanguage() {
    const stored = window.curLang || localStorage.getItem('geekez_lang');
    if (stored === 'cn' || stored === 'en') return stored;
    return String(navigator.language || '').toLowerCase().startsWith('zh') ? 'cn' : 'en';
}

async function invokeEnvelopeChannel(channel, payload) {
    const result = await ipcService.invoke(channel, payload);
    if (result && result.success) return result.data;
    throw new Error(result?.detail || result?.error || channel);
}

export const profileService = {
    async loadProfiles() {
        return await ipcService.invoke('get-profiles');
    },

    async launch(id, launchOptions = {}) {
        try {
            const settings = await ipcService.getSettings().catch(() => null);
            const rawWatermarkStyle = settings?.watermarkStyle || localStorage.getItem('geekez_watermark_style') || 'off';
            const watermarkStyle = rawWatermarkStyle === 'banner' || rawWatermarkStyle === 'enhanced' ? rawWatermarkStyle : 'off';
            const message = await ipcService.invoke(
                'launch-profile',
                id,
                watermarkStyle,
                resolveActiveLanguage(),
                launchOptions || {}
            );
            return { success: true, message: message || '' };
        } catch (error) {
            const parsed = parseLaunchFailureMessage(error?.message || 'Launch failed');
            return {
                success: false,
                message: parsed.message || 'Launch failed',
                diagnostic: parsed.diagnostic
            };
        }
    },

    async openUrls(profileId, urls = [], options = {}) {
        const settings = await ipcService.getSettings().catch(() => null);
        const rawWatermarkStyle = settings?.watermarkStyle || localStorage.getItem('geekez_watermark_style') || 'off';
        const watermarkStyle = rawWatermarkStyle === 'banner' || rawWatermarkStyle === 'enhanced' ? rawWatermarkStyle : 'off';
        return await invokeEnvelopeChannel('open-profile-urls', {
            profileId,
            urls,
            watermarkStyle,
            preferredLang: resolveActiveLanguage(),
            allowIpDrift: options.allowIpDrift === true
        });
    },

    async getFingerprintBaselines() {
        return await invokeEnvelopeChannel('get-fingerprint-baselines');
    },

    async saveFingerprintBaseline(payload) {
        return await invokeEnvelopeChannel('save-fingerprint-baseline', payload);
    },

    async deleteFingerprintBaseline(recordId) {
        return await invokeEnvelopeChannel('delete-fingerprint-baseline', recordId);
    },

    async launchBatch(ids = []) {
        const results = [];
        for (const id of ids) {
            const result = await this.launch(id);
            results.push({ id, ...result });
        }
        return results;
    },

    async stop(id) {
        return await ipcService.invoke('stop-profile', id);
    },

    async stopBatch(ids = []) {
        return await ipcService.invoke('stop-profiles-batch', ids);
    },

    async saveProfile(data) {
        return await ipcService.invoke('save-profile', data);
    },

    async getRunningIds() {
        try {
            return await ipcService.invoke('get-running-ids') || [];
        } catch (error) {
            console.error('Failed to get running IDs:', error);
            return [];
        }
    },

    async getRuntimeState() {
        try {
            return await ipcService.invoke('get-profile-runtime-state') || { runningIds: [], launchingIds: [] };
        } catch (error) {
            console.error('Failed to get profile runtime state:', error);
            return { runningIds: [], launchingIds: [] };
        }
    },

    async getWindowDisplays() {
        try {
            const result = await ipcService.invoke('get-window-displays');
            return result && Array.isArray(result.displays)
                ? result
                : { displays: [], primaryDisplayId: null };
        } catch (error) {
            console.error('Failed to get window displays:', error);
            return { displays: [], primaryDisplayId: null };
        }
    },

    async arrangeProfileWindows(payload = {}) {
        try {
            return await ipcService.invoke('arrange-profile-windows', payload);
        } catch (error) {
            return { success: false, error: error?.message || String(error) };
        }
    },

    async focusProfileWindow(payload = {}) {
        try {
            return await ipcService.invoke('focus-profile-window', payload);
        } catch (error) {
            return { success: false, focused: false, error: error?.message || String(error) };
        }
    },

    async deleteProfile(id, options = undefined) {
        try {
            const result = options && typeof options === 'object'
                ? await ipcService.invoke('delete-profile', id, options)
                : await ipcService.invoke('delete-profile', id);
            if (result && typeof result === 'object') return result;
            if (result === false) return { success: false, message: 'Delete failed' };
            return { success: true };
        } catch (error) {
            return { success: false, message: error.message || 'Delete failed' };
        }
    },

    async refreshProxyIp(changeIpUrl) {
        if (window.electronAPI && typeof window.electronAPI.refreshProxyIp === 'function') {
            return await window.electronAPI.refreshProxyIp(changeIpUrl);
        }
        return await ipcService.invoke('refresh-proxy-ip', changeIpUrl);
    },

    async listRecycleBin() {
        if (window.electronAPI && typeof window.electronAPI.listRecycleBin === 'function') {
            return await window.electronAPI.listRecycleBin();
        }
        return await ipcService.invoke('list-recycle-bin');
    },

    async deleteBatch(ids = []) {
        const results = [];
        for (const id of ids) {
            const result = await this.deleteProfile(id);
            results.push({ id, ...result });
        }
        return results;
    },

    async updateProfile(profile) {
        return await ipcService.invoke('update-profile', profile);
    },

    async reorderProfiles(ids = []) {
        return await ipcService.invoke('reorder-profiles', ids);
    },

    async importCookies(profileId, rawText, defaultUrl = '', merge = true) {
        return await invokeEnvelopeChannel('import-profile-cookies', { profileId, rawText, defaultUrl, merge });
    },

    async exportCookies(profileId, format = 'json') {
        return await invokeEnvelopeChannel('export-profile-cookies', { profileId, format });
    },

    async clearCookies(profileId) {
        return await invokeEnvelopeChannel('clear-profile-cookies', { profileId });
    },

    onStatusChange(callback) {
        if (window.electronAPI && typeof window.electronAPI.onProfileStatus === 'function') {
            window.electronAPI.onProfileStatus(callback);
            return;
        }
        ipcService.on('profile-status', (_event, payload) => callback(payload));
    },

    onRefreshProfiles(callback) {
        if (window.electronAPI && typeof window.electronAPI.onRefreshProfiles === 'function') {
            window.electronAPI.onRefreshProfiles(callback);
            return;
        }
        ipcService.on('refresh-profiles', () => callback());
    },

    onApiLaunchProfile(callback) {
        if (window.electronAPI && typeof window.electronAPI.onApiLaunchProfile === 'function') {
            window.electronAPI.onApiLaunchProfile(callback);
            return;
        }
        ipcService.on('api-launch-profile', (_event, profileId) => callback(profileId));
    },

    onLaunchProgress(callback) {
        if (window.electronAPI && typeof window.electronAPI.onProfileLaunchProgress === 'function') {
            window.electronAPI.onProfileLaunchProgress(callback);
            return;
        }
        ipcService.on('profile-launch-progress', (_event, payload) => callback(payload));
    }
};
