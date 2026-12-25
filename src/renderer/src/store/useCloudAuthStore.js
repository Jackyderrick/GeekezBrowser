import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { ipcService } from '../services/ipc.service';
import { pickRecommendedOffer } from '../utils/cloudGuard';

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
    const orders = ref([]);
    const ordersSupported = ref(true);
    const accountModalTargetTab = ref('upgrade');
    const accountModalRecommendedOfferId = ref('');
    const busy = ref(false);
    const orderBusy = ref(false);
    let orderSessionEpoch = 0;

    const requestAccountModalTab = (tab = 'upgrade', recommendedOfferId = '') => {
        const supportedTabs = ['upgrade', 'orders', 'redeem', 'devices'];
        accountModalTargetTab.value = supportedTabs.includes(tab) ? tab : 'upgrade';
        accountModalRecommendedOfferId.value = typeof recommendedOfferId === 'string' ? recommendedOfferId : '';
    };

    const clearAccountModalTarget = () => {
        accountModalTargetTab.value = 'upgrade';
        accountModalRecommendedOfferId.value = '';
    };

    const findRecommendedOffer = (requiredProfiles) => pickRecommendedOffer(offers.value, requiredProfiles);

    const resetAccountOrderState = () => {
        orderSessionEpoch += 1;
        orders.value = [];
        activeOrder.value = null;
        ordersSupported.value = true;
    };

    const applyState = (nextState) => {
        if (!nextState || typeof nextState !== 'object') return;
        state.value = { ...EMPTY_CLOUD_AUTH_STATE, ...nextState };
        if (state.value.authenticated !== true) resetAccountOrderState();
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

    const login = async (email, password) => {
        const result = await callChannel('cloud-auth-login', { email, password });
        if (result.ok) resetAccountOrderState();
        return result;
    };

    const register = async (email, password) => {
        const result = await callChannel('cloud-auth-register', { email, password });
        if (result.ok) resetAccountOrderState();
        return result;
    };

    const syncActiveOrderFromOrders = () => {
        const currentOrder = activeOrder.value;
        if (currentOrder?.orderNo) {
            const matchingOrder = orders.value.find((item) => item.orderNo === currentOrder.orderNo);
            if (matchingOrder?.status === 'pending') {
                activeOrder.value = { ...currentOrder, ...matchingOrder };
                return;
            }
        }
        const pendingOrder = orders.value.find((item) => item.status === 'pending');
        activeOrder.value = pendingOrder || null;
    };

    const logout = async () => {
        resetAccountOrderState();
        const result = await callChannel('cloud-auth-logout');
        devices.value = [];
        resetAccountOrderState();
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

    const loadOrders = async (limit = 20) => {
        const requestEpoch = orderSessionEpoch;
        try {
            const result = await ipcService.invoke('cloud-auth-list-orders', { limit });
            if (requestEpoch !== orderSessionEpoch) {
                return { ok: false, error: { code: 'SESSION_CHANGED', message: '登录状态已变化' } };
            }
            if (result && result.ok) {
                if (result.data?.unsupported === true) {
                    ordersSupported.value = false;
                    return { ok: true, data: { orders: orders.value, unsupported: true } };
                }
                ordersSupported.value = true;
                orders.value = Array.isArray(result.data?.orders) ? result.data.orders : [];
                syncActiveOrderFromOrders();
                return { ok: true, data: result.data };
            }
            return { ok: false, error: result?.error || { code: 'UNKNOWN', message: '获取订单失败' } };
        } catch (error) {
            return { ok: false, error: { code: 'IPC_ERROR', message: error?.message || '获取订单失败' } };
        }
    };

    const createOrder = async (offerId) => {
        const requestEpoch = orderSessionEpoch;
        orderBusy.value = true;
        try {
            const result = await ipcService.invoke('cloud-auth-create-order', { offerId });
            if (requestEpoch !== orderSessionEpoch) {
                return { ok: false, error: { code: 'SESSION_CHANGED', message: '登录状态已变化' } };
            }
            if (result && result.ok && result.data?.order) {
                const createdOrder = result.data.order;
                activeOrder.value = createdOrder;
                orders.value = [
                    createdOrder,
                    ...orders.value.filter((item) => item.orderNo !== createdOrder.orderNo)
                ];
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
        const requestEpoch = orderSessionEpoch;
        try {
            const result = await ipcService.invoke('cloud-auth-get-order', { orderNo });
            if (requestEpoch !== orderSessionEpoch) {
                return { ok: false, error: { code: 'SESSION_CHANGED', message: '登录状态已变化' } };
            }
            if (result && result.ok) {
                if (result.data?.state?.apiBaseUrl) applyState(result.data.state);
                if (result.data?.order) {
                    const latestOrder = result.data.order;
                    activeOrder.value = latestOrder;
                    const existingIndex = orders.value.findIndex((item) => item.orderNo === latestOrder.orderNo);
                    if (existingIndex >= 0) {
                        orders.value = orders.value.map((item, index) => (
                            index === existingIndex ? { ...item, ...latestOrder } : item
                        ));
                    } else {
                        orders.value = [latestOrder, ...orders.value];
                    }
                }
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
        orders,
        ordersSupported,
        accountModalTargetTab,
        accountModalRecommendedOfferId,
        busy,
        orderBusy,
        isLoggedIn,
        planName,
        maxProfiles,
        maxDevices,
        requestAccountModalTab,
        clearAccountModalTarget,
        findRecommendedOffer,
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
        loadOrders,
        createOrder,
        getOrder,
        openCheckoutUrl,
        clearActiveOrder,
        subscribeStateChanges
    };
});
