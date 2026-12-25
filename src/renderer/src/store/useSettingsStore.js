import { defineStore } from 'pinia';
import { settingService } from '../services/setting.service';
import { ipcService } from '../services/ipc.service';

export const useSettingsStore = defineStore('settings', {
    state: () => ({
        enableRemoteDebugging: false,
        enableCustomArgs: false,
        enableUaWebglModify: false,
        enableApiServer: false,
        closeBehavior: 'tray',
        apiPort: 12138,
        apiRunning: false,
        apiStarting: false,
        watermarkStyle: 'off',
        humanTypingSpeed: 'normal',
        userExtensions: [],
        defaultBookmarks: [],
        defaultBookmarkScope: { mode: 'all', tags: [] },
        defaultPasswords: [],
        defaultPasswordScope: { mode: 'all', tags: [] },
        currentDataPath: '',
        isDefaultDataPath: true,
        kernelEngine: 'auto',
        kernelStatus: null,
        kernelProgress: null,
        kernelBusy: false,
        activeTab: 'extensions'
    }),

    actions: {
        async loadSettings(savedSettings) {
            try {
                const settings = savedSettings || await ipcService.getSettings();
                if (!settings) {
                    console.warn('[SettingsStore] getSettings returned null, using defaults');
                    return;
                }
                this.enableRemoteDebugging = settings.enableRemoteDebugging || false;
                this.enableCustomArgs = settings.enableCustomArgs || false;
                this.enableUaWebglModify = settings.enableUaWebglModify || false;
                this.enableApiServer = settings.enableApiServer || false;
                this.closeBehavior = settings.closeBehavior === 'quit' ? 'quit' : 'tray';
                this.kernelEngine = ['auto', 'fingerprint-chromium', 'standard-chromium'].includes(settings.kernelEngine)
                    ? settings.kernelEngine
                    : 'auto';
                this.apiPort = settings.apiPort || 12138;
                this.watermarkStyle = settings.watermarkStyle === 'banner' || settings.watermarkStyle === 'enhanced'
                    ? settings.watermarkStyle
                    : 'off';
                this.humanTypingSpeed = ['fast', 'normal', 'slow'].includes(settings.humanTypingSpeed)
                    ? settings.humanTypingSpeed
                    : 'normal';
                this.defaultBookmarks = Array.isArray(settings.defaultBookmarks)
                    ? settings.defaultBookmarks.map(item => ({
                        id: String(item?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`),
                        name: String(item?.name || ''),
                        url: String(item?.url || '')
                    }))
                    : [];
                const bookmarkScope = settings.defaultBookmarkScope && typeof settings.defaultBookmarkScope === 'object'
                    ? settings.defaultBookmarkScope
                    : {};
                this.defaultBookmarkScope = {
                    mode: ['all', 'includeTags', 'excludeTags'].includes(bookmarkScope.mode) ? bookmarkScope.mode : 'all',
                    tags: Array.from(new Set((Array.isArray(bookmarkScope.tags) ? bookmarkScope.tags : [])
                        .map(tag => String(tag || '').trim())
                        .filter(Boolean)))
                };
                this.defaultPasswords = Array.isArray(settings.defaultPasswords)
                    ? settings.defaultPasswords.map(item => ({
                        id: String(item?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`),
                        name: String(item?.name || ''),
                        url: String(item?.url || ''),
                        username: String(item?.username || ''),
                        password: String(item?.password || ''),
                        notes: String(item?.notes || ''),
                        twoFactorEnabled: item?.twoFactorEnabled !== false && !!String(item?.twoFactorSecret || '').trim(),
                        twoFactorSecret: String(item?.twoFactorSecret || '')
                    }))
                    : [];
                const passwordScope = settings.defaultPasswordScope && typeof settings.defaultPasswordScope === 'object'
                    ? settings.defaultPasswordScope
                    : {};
                this.defaultPasswordScope = {
                    mode: ['all', 'includeTags', 'excludeTags'].includes(passwordScope.mode) ? passwordScope.mode : 'all',
                    tags: Array.from(new Set((Array.isArray(passwordScope.tags) ? passwordScope.tags : [])
                        .map(tag => String(tag || '').trim())
                        .filter(Boolean)))
                };
                localStorage.setItem('geekez_watermark_style', this.watermarkStyle);

                try {
                    const apiStatus = await settingService.getApiStatus();
                    this.apiRunning = apiStatus ? apiStatus.running : false;
                    this.apiStarting = false;
                } catch (e) {
                    console.warn('[SettingsStore] getApiStatus failed:', e);
                    this.apiRunning = false;
                    this.apiStarting = false;
                }

                await this.loadExtensions();

                await this.loadKernelStatus();

                try {
                    const pathInfo = await settingService.getDataPathInfo();
                    if (pathInfo) {
                        this.currentDataPath = pathInfo.currentPath || '';
                        this.isDefaultDataPath = pathInfo.isDefault !== false;
                    }
                } catch (e) {
                    console.warn('[SettingsStore] getDataPathInfo failed:', e);
                }
            } catch (e) {
                console.error('[SettingsStore] loadSettings failed:', e);
            }
        },

        async toggleRemoteDebugging(enabled) {
            this.enableRemoteDebugging = enabled;
            await ipcService.saveSettings({ enableRemoteDebugging: enabled });
        },

        async toggleCustomArgs(enabled) {
            this.enableCustomArgs = enabled;
            await ipcService.saveSettings({ enableCustomArgs: enabled });
        },

        async toggleUaWebglModify(enabled) {
            this.enableUaWebglModify = enabled;
            await ipcService.saveSettings({ enableUaWebglModify: enabled });
        },

        async toggleApiServer(enabled) {
            this.enableApiServer = enabled;
            await ipcService.saveSettings({ enableApiServer: enabled });

            if (enabled) {
                this.apiStarting = true;
                try {
                    const res = await settingService.startApiServer(this.apiPort);
                    this.apiRunning = !!res.success;
                } finally {
                    this.apiStarting = false;
                }
            } else {
                await settingService.stopApiServer();
                this.apiRunning = false;
                this.apiStarting = false;
            }
        },

        async setCloseBehavior(mode) {
            this.closeBehavior = mode === 'quit' ? 'quit' : 'tray';
            await ipcService.saveSettings({ closeBehavior: this.closeBehavior });
        },

        async saveApiPort(port) {
            this.apiPort = port;
            await ipcService.saveSettings({ apiPort: port });

            if (this.enableApiServer) {
                await settingService.stopApiServer();
                this.apiStarting = true;
                try {
                    const res = await settingService.startApiServer(port);
                    this.apiRunning = !!res.success;
                } finally {
                    this.apiStarting = false;
                }
            }
        },

        async saveWatermarkStyle(style) {
            const nextStyle = style === 'banner' || style === 'enhanced' ? style : 'off';
            this.watermarkStyle = nextStyle;
            localStorage.setItem('geekez_watermark_style', nextStyle);
            await ipcService.saveSettings({ watermarkStyle: nextStyle });
        },

        async saveHumanTypingSpeed(speed) {
            const nextSpeed = ['fast', 'normal', 'slow'].includes(speed) ? speed : 'normal';
            this.humanTypingSpeed = nextSpeed;
            await ipcService.saveSettings({ humanTypingSpeed: nextSpeed });
        },

        async saveDefaultBookmarks(bookmarks, scope) {
            const normalizedBookmarks = (Array.isArray(bookmarks) ? bookmarks : []).map(item => ({
                id: String(item?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`),
                name: String(item?.name || '').trim(),
                url: String(item?.url || '').trim()
            }));
            const rawScope = scope && typeof scope === 'object' ? scope : {};
            const normalizedScope = {
                mode: ['all', 'includeTags', 'excludeTags'].includes(rawScope.mode) ? rawScope.mode : 'all',
                tags: Array.from(new Set((Array.isArray(rawScope.tags) ? rawScope.tags : [])
                    .map(tag => String(tag || '').trim())
                    .filter(Boolean)))
            };
            await ipcService.saveSettings({ defaultBookmarks: normalizedBookmarks, defaultBookmarkScope: normalizedScope });
            this.defaultBookmarks = normalizedBookmarks;
            this.defaultBookmarkScope = normalizedScope;
        },

        async saveDefaultPasswords(passwords, scope) {
            const normalizedPasswords = (Array.isArray(passwords) ? passwords : []).map(item => ({
                id: String(item?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`),
                name: String(item?.name || '').trim(),
                url: String(item?.url || '').trim(),
                username: String(item?.username || '').trim(),
                password: String(item?.password || ''),
                notes: String(item?.notes || '').trim(),
                twoFactorEnabled: item?.twoFactorEnabled !== false && !!String(item?.twoFactorSecret || '').trim(),
                twoFactorSecret: String(item?.twoFactorSecret || '').trim()
            }));
            const rawScope = scope && typeof scope === 'object' ? scope : {};
            const normalizedScope = {
                mode: ['all', 'includeTags', 'excludeTags'].includes(rawScope.mode) ? rawScope.mode : 'all',
                tags: Array.from(new Set((Array.isArray(rawScope.tags) ? rawScope.tags : [])
                    .map(tag => String(tag || '').trim())
                    .filter(Boolean)))
            };
            await ipcService.saveSettings({ defaultPasswords: normalizedPasswords, defaultPasswordScope: normalizedScope });
            this.defaultPasswords = normalizedPasswords;
            this.defaultPasswordScope = normalizedScope;
        },

        async loadExtensions() {
            try {
                this.userExtensions = await settingService.getUserExtensions() || [];
            } catch (e) {
                console.warn('[SettingsStore] loadExtensions failed:', e);
                this.userExtensions = [];
            }
        },

        async addExtension(path) {
            await settingService.addUserExtension({ type: 'folder', path });
            await this.loadExtensions();
        },

        async addCrxExtension(path) {
            await settingService.addUserExtension({ type: 'crx', path });
            await this.loadExtensions();
        },

        async addStoreExtension(item) {
            const payload = {
                type: 'store',
                storeId: item?.id || item?.storeId || '',
                name: item?.name || '',
                homepage: item?.homepage || ''
            };
            await settingService.addUserExtension(payload);
            await this.loadExtensions();
        },

        async removeExtension(ext) {
            await settingService.removeUserExtension({ id: ext?.id, path: ext?.path });
            await this.loadExtensions();
        },

        async updateExtensionScope(id, applyMode, profileIds = []) {
            const safeProfileIds = Array.from(profileIds || []).map(v => String(v || '')).filter(Boolean);
            await settingService.updateExtensionScope(String(id || ''), applyMode, safeProfileIds);
            await this.loadExtensions();
        },

        async loadKernelStatus() {
            try {
                const result = await settingService.getKernelStatus();
                const status = result && result.success === false ? null : (result?.data || null);
                this.kernelStatus = status;
                if (status?.engineMode) this.kernelEngine = status.engineMode;
            } catch (e) {
                console.warn('[SettingsStore] loadKernelStatus failed:', e);
                this.kernelStatus = null;
            }
        },

        async setKernelEngine(engine) {
            const result = await settingService.setKernelEngine(engine);
            if (result && result.success === false) throw new Error(result.error || 'kernel engine update failed');
            this.kernelEngine = ['auto', 'fingerprint-chromium', 'standard-chromium'].includes(engine) ? engine : 'auto';
            await this.loadKernelStatus();
        },

        async downloadKernel(kernelId) {
            this.kernelBusy = true;
            this.kernelProgress = null;
            try {
                const result = await settingService.downloadKernel(kernelId);
                if (result && result.success === false) throw new Error(result.error || 'kernel download failed');
                await this.loadKernelStatus();
                return result?.data || null;
            } finally {
                this.kernelBusy = false;
            }
        },

        async removeKernel(kernelId) {
            const result = await settingService.removeManagedKernel(kernelId);
            if (result && result.success === false) throw new Error(result.error || 'kernel removal failed');
            await this.loadKernelStatus();
        },

        setTab(tab) {
            this.activeTab = tab;
        }
    }
});
