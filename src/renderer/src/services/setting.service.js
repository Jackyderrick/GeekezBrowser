import { ipcService } from './ipc.service';

export const settingService = {
    async startApiServer(port) {
        return await ipcService.invoke('start-api-server', { port });
    },

    async stopApiServer() {
        return await ipcService.invoke('stop-api-server');
    },

    async getApiStatus() {
        return await ipcService.invoke('get-api-status');
    },

    async copyApiToken() {
        return await ipcService.invoke('copy-api-token');
    },

    async copyApiExportToken() {
        return await ipcService.invoke('copy-api-export-token');
    },

    async getUserExtensions() {
        return await ipcService.invoke('get-user-extensions');
    },

    async addUserExtension(payload) {
        return await ipcService.invoke('add-user-extension', payload);
    },

    async removeUserExtension(payload) {
        return await ipcService.invoke('remove-user-extension', payload);
    },

    async selectExtensionFolder() {
        return await ipcService.invoke('select-extension-folder');
    },

    async selectExtensionCrx() {
        return await ipcService.invoke('select-extension-crx');
    },

    async searchExtensionStore(query) {
        return await ipcService.invoke('search-extension-store', query || '');
    },

    async updateExtensionScope(id, applyMode, profileIds = []) {
        return await ipcService.invoke('update-user-extension-scope', { id, applyMode, profileIds });
    },

    onExtensionInstallProgress(callback) {
        if (window.electronAPI && typeof window.electronAPI.onExtensionInstallProgress === 'function') {
            window.electronAPI.onExtensionInstallProgress(callback);
        }
    },

    async selectDataDirectory() {
        return await ipcService.invoke('select-data-directory');
    },

    async resetDataDirectory() {
        return await ipcService.invoke('reset-data-directory');
    },

    async getDataPathInfo() {
        return await ipcService.invoke('get-data-path-info');
    },

    async setDataDirectory(newPath, migrate = true) {
        return await ipcService.invoke('set-data-directory', { newPath, migrate });
    },

    async getExportProfiles() {
        return await ipcService.invoke('get-export-profiles');
    },

    async exportSelectedData(options) {
        return await ipcService.invoke('export-selected-data', options);
    },

    async selectSaveFullBackup() {
        return await ipcService.invoke('select-save-full-backup');
    },

    async exportFullBackup(password, profileIds, filePath) {
        return await ipcService.invoke('export-full-backup', { password, profileIds, filePath });
    },

    async selectBackupFile() {
        return await ipcService.invoke('select-backup-file');
    },

    async getImportProgress() {
        return await ipcService.invoke('get-import-progress');
    },

    async importFullBackup(filePath, password) {
        return await ipcService.invoke('import-full-backup', { filePath, password });
    },

    async importData() {
        return await ipcService.invoke('import-data');
    },

    async fetchUrl(url) {
        return await ipcService.invoke('fetch-url', url);
    },

    async getProxyRemark(url) {
        return await ipcService.invoke('get-proxy-remark', url);
    },

    async getKernelStatus() {
        return await ipcService.invoke('get-kernel-status');
    },

    async downloadKernel(kernelId) {
        return await ipcService.invoke('download-kernel', { kernelId });
    },

    async setKernelEngine(engine) {
        return await ipcService.invoke('set-kernel-engine', engine);
    },

    async removeManagedKernel(kernelId) {
        return await ipcService.invoke('remove-managed-kernel', kernelId);
    },

    onKernelDownloadProgress(callback) {
        if (window.electronAPI && typeof window.electronAPI.onKernelDownloadProgress === 'function') {
            return window.electronAPI.onKernelDownloadProgress(callback);
        }
        return () => {};
    }
};
