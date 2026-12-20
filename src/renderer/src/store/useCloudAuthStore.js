import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { ipcService } from '../services/ipc.service';

const EMPTY_CLOUD_AUTH_STATE = {
    apiBaseUrl: 'https://browser-api.ddda.dpdns.org',
    authenticated: false,
    user: null,
    subscription: null,
    entitlement: null,
    activeDeviceCount: 0,
    deviceId: '',
    secureStorageAvailable: false,
    entitlementFetchedAt: 0,
    offlineGraceValid: false,
    error: ''
};

export const useCloudAuthStore = defineStore('cloudAuth', () => {
    const state = ref({ ...EMPTY_CLOUD_AUTH_STATE });
    const devices = ref([]);
    const offers = ref([]);
    const paymentConfigured = ref(false);
    const activeOrder = ref(null);
    const busy = ref(false);
    const orderBusy = ref(false);

    const applyState = (nextState) => {
        if (!nextState || typeof nextState !== 'object') return;
        state.value = { ...EMPTY_CLOUD_AUTH_STATE, ...nextState };
    };

    const isLoggedIn = computed(() => state.value.authenticated === true);
    const planName = computed(() => state.value.entitlement?.planName || '');
    const maxProfiles = computed(() => Number(state.value.entitlement?.maxProfiles ?? 0));
    const maxDevices = computed(() => Number(state.value.entitlement?.maxDevices ?? 0));

    const callChannel = async (channel, payload) => {
        busy.value = true;
        try {
            const result = await ipcService.invoke(channel, payload);
            if (result && result.ok) {
                if (result.data && result.data.apiBaseUrl) applyState(result.data);
                return { ok: true, data: result.data };
            }
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '操作失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '操作失败' } };
        } finally {
            busy.value = false;
        }
    };

    const refreshState = async () => {
        const result = await callChannel('cloud-auth-get-state');
        return result;
    };

    const saveApiUrl = (apiBaseUrl) => callChannel('cloud-auth-set-api-url', apiBaseUrl);

    const testConnection = async (apiBaseUrl) => {
        try {
            const result = await ipcService.invoke('cloud-auth-test-connection', { apiBaseUrl });
            if (result && result.ok) return { ok: true, data: result.data };
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '连接测试失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '连接测试失败' } };
        }
    };

    const login = (email, password) => callChannel('cloud-auth-login', { email, password });

    const register = (email, password) => callChannel('cloud-auth-register', { email, password });

    const logout = async () => {
        const result = await callChannel('cloud-auth-logout');
        devices.value = [];
        activeOrder.value = null;
        return result;
    };

    const refreshSession = () => callChannel('cloud-auth-refresh');

    const loadDevices = async () => {
        const result = await callChannel('cloud-auth-get-devices');
        devices.value = result.ok ? (result.data?.devices || []) : [];
        return result;
    };

    const revokeDevice = async (deviceId) => {
        const result = await callChannel('cloud-auth-revoke-device', { deviceId });
        if (result.ok && result.data?.revokedCurrentDevice) {
            devices.value = [];
            return result;
        }
        if (result.ok) await loadDevices();
        return result;
    };

    const redeemCode = async (code) => {
        const result = await callChannel('cloud-auth-redeem-code', { code });
        return result;
    };

    const loadPlans = async () => {
        try {
            const result = await ipcService.invoke('cloud-auth-get-plans');
            if (result && result.ok) {
                paymentConfigured.value = Boolean(result.data?.paymentConfigured);
                offers.value = Array.isArray(result.data?.offers) ? result.data.offers : [];
                return { ok: true, data: result.data };
            }
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '获取套餐失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '获取套餐失败' } };
        }
    };

    const createOrder = async (offerId) => {
        orderBusy.value = true;
        try {
            const result = await ipcService.invoke('cloud-auth-create-order', { offerId });
            if (result && result.ok && result.data?.order) {
                activeOrder.value = result.data.order;
                return { ok: true, data: result.data };
            }
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '创建订单失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '创建订单失败' } };
        } finally {
            orderBusy.value = false;
        }
    };

    const getOrder = async (orderNo) => {
        try {
            const result = await ipcService.invoke('cloud-auth-get-order', { orderNo });
            if (result && result.ok) {
                if (result.data?.state?.apiBaseUrl) applyState(result.data.state);
                if (result.data?.order) activeOrder.value = result.data.order;
                return { ok: true, data: result.data };
            }
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '查询订单失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '查询订单失败' } };
        }
    };

    const openCheckoutUrl = async (url) => {
        try {
            const result = await ipcService.invoke('cloud-auth-open-checkout', { url });
            if (result && result.ok) return { ok: true, data: result.data };
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '打开收银台失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '打开收银台失败' } };
        }
    };

    const clearActiveOrder = () => {
        activeOrder.value = null;
    };

    const subscribeStateChanges = (callback) => {
        if (!window.electronAPI?.onCloudAuthState) return () => { };
        return window.electronAPI.onCloudAuthState((nextState) => {
            applyState(nextState);
            if (typeof callback === 'function') callback(nextState);
        });
    };

    return {
        state,
        devices,
        offers,
        paymentConfigured,
        activeOrder,
        busy,
        orderBusy,
        isLoggedIn,
        planName,
        maxProfiles,
        maxDevices,
        applyState,
        refreshState,
        saveApiUrl,
        testConnection,
        login,
        register,
        logout,
        refreshSession,
        loadDevices,
        revokeDevice,
        redeemCode,
        loadPlans,
        createOrder,
        getOrder,
        openCheckoutUrl,
        clearActiveOrder,
        subscribeStateChanges
    };
});
