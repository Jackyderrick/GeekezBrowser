import { defineStore } from 'pinia';
import { reactive, ref } from 'vue';
import { ipcService } from '../services/ipc.service';

function createEmptySummary(profileId) {
    return {
        profileId: String(profileId || ''),
        hasAccount: false,
        platform: '',
        username: '',
        hasPassword: false,
        hasTotp: false,
        updatedAt: 0
    };
}

function normalizeSummary(profileId, summary) {
    const source = summary && typeof summary === 'object' ? summary : {};
    return {
        profileId: String(source.profileId || profileId || ''),
        hasAccount: Boolean(source.hasAccount),
        platform: String(source.platform || ''),
        username: String(source.username || ''),
        hasPassword: Boolean(source.hasPassword),
        hasTotp: Boolean(source.hasTotp),
        updatedAt: Number(source.updatedAt) || 0
    };
}

export const useAccountVaultStore = defineStore('accountVault', () => {
    const summaryMap = reactive({});
    const loaded = ref(false);
    let loadingPromise = null;

    const invokeVault = (methodName, channel, ...args) => {
        const api = typeof window !== 'undefined' ? window.electronAPI : null;
        if (api && typeof api[methodName] === 'function') return api[methodName](...args);
        return ipcService.invoke(channel, ...args);
    };

    async function loadSummaries(force = false) {
        if (loaded.value && !force) return summaryMap;
        if (loadingPromise) return loadingPromise;
        loadingPromise = (async () => {
            try {
                const result = await invokeVault('listAccountVaultSummaries', 'account-vault-list-summaries');
                const list = Array.isArray(result?.summaries)
                    ? result.summaries
                    : (Array.isArray(result) ? result : []);
                const next = {};
                list.forEach(item => {
                    const profileId = String(item?.profileId || '').trim();
                    if (profileId) next[profileId] = normalizeSummary(profileId, item);
                });
                Object.keys(summaryMap).forEach(profileId => {
                    if (!next[profileId]) delete summaryMap[profileId];
                });
                Object.assign(summaryMap, next);
                loaded.value = true;
            } catch {
                loaded.value = true;
            } finally {
                loadingPromise = null;
            }
            return summaryMap;
        })();
        return loadingPromise;
    }

    function summaryOf(profileId) {
        const id = String(profileId || '');
        return summaryMap[id] || createEmptySummary(id);
    }

    function applySummary(profileId, summary) {
        const id = String(profileId || '');
        if (!id) return;
        if (!summary || !summary.hasAccount) {
            delete summaryMap[id];
            return;
        }
        summaryMap[id] = normalizeSummary(id, summary);
    }

    async function loadDetails(profileId) {
        const result = await invokeVault('getAccountVault', 'account-vault-get', profileId);
        if (result && result.success === false) {
            const error = new Error(result.message || result.error || 'load failed');
            error.code = result.error || '';
            throw error;
        }
        return result?.account || null;
    }

    async function saveAccount(profileId, account) {
        const result = await invokeVault('saveAccountVault', 'account-vault-save', profileId, account);
        if (!result || result.success === false) {
            const error = new Error(result?.message || result?.error || 'save failed');
            error.code = result?.error || '';
            throw error;
        }
        applySummary(profileId, result.summary);
        return result;
    }

    async function deleteAccount(profileId) {
        const result = await invokeVault('deleteAccountVault', 'account-vault-delete', profileId);
        if (!result || result.success === false) {
            const error = new Error(result?.message || result?.error || 'delete failed');
            error.code = result?.error || '';
            throw error;
        }
        applySummary(profileId, result.summary || createEmptySummary(profileId));
        return result;
    }

    async function fetchTotp(profileId) {
        try {
            const result = await invokeVault('getAccountVaultTotp', 'account-vault-totp', profileId);
            return result || { success: false, code: 'VAULT_ERROR' };
        } catch (error) {
            return { success: false, code: error?.code || 'VAULT_ERROR', message: error?.message || '' };
        }
    }

    async function parseTotp(rawInput) {
        try {
            const result = await invokeVault('parseAccountVaultTotp', 'account-vault-parse-totp', rawInput);
            return result || { success: false, error: 'INVALID_TOTP_INPUT' };
        } catch (error) {
            return { success: false, error: error?.code || 'INVALID_TOTP_INPUT', message: error?.message || '' };
        }
    }

    return {
        summaryMap,
        loaded,
        loadSummaries,
        summaryOf,
        applySummary,
        loadDetails,
        saveAccount,
        deleteAccount,
        fetchTotp,
        parseTotp,
        createEmptySummary
    };
});
