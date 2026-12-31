import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { ipcService } from '../services/ipc.service';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useUIStore } from '../store/useUIStore';

let retryRequest = null;

export function useProxyShop() {
    const uiStore = useUIStore();
    const auth = useCloudAuthStore();
    const state = shallowRef(null);
    const loading = ref(false);
    const submitting = ref(false);
    const errorCode = ref('');
    const checkoutOpenFailed = ref(false);
    const tab = ref('buy');
    const days = ref(30);
    const quantity = ref(1);
    const renewalId = ref('');
    const confirmation = shallowRef(null);
    const selections = ref({});
    const time = ref(Date.now());
    const lastUpdated = ref(0);
    const timedOut = ref(false);
    const savedName = ref('');
    const busy = computed(() => loading.value || submitting.value);
    const plan = computed(() => state.value?.catalog.find(item => item.days === days.value));
    const limit = computed(() => renewalId.value ? 1 : Math.min(20, state.value?.available ?? 0));
    const validQuantity = computed(() => Number.isInteger(quantity.value) && quantity.value >= 1 && quantity.value <= limit.value);
    const totalCents = computed(() => plan.value && validQuantity.value ? quantity.value * plan.value.priceCents : 0);
    const awaitingPayment = computed(() => state.value?.orders.some(order => order.status === 'pending_payment'));
    const awaitingDelivery = computed(() => state.value?.orders.some(order => order.status === 'paid_pending_fulfillment'));
    const activeAssets = computed(() => state.value?.allocations.filter(isActive) || []);
    const renewalAllowed = computed(() => !renewalId.value || state.value?.allocations.some(asset => asset.id === renewalId.value && canRenew(asset)));
    let pollUntil = 0;
    let nextPoll = 0;
    let disposed = false;
    let clock;

    function isActive(asset) {
        return asset.status === 'active' && Date.parse(asset.expiresAt) > time.value;
    }

    function canRenew(asset) {
        return asset.renewable && Date.parse(asset.expiresAt) + 72 * 3600000 > time.value;
    }

    function statusLabel(asset) {
        if (asset.status === 'unavailable') return 'shopDisabled';
        if (isActive(asset)) return Date.parse(asset.expiresAt) - time.value <= 72 * 3600000 ? 'shopExpiring' : 'shopActive';
        return canRenew(asset) ? 'shopGrace' : 'shopPastGrace';
    }

    function reviewBinding(asset) {
        if (busy.value || errorCode.value || !state.value.canBind || !isActive(asset)) return;
        savedName.value = '';
        const profileId = selections.value[asset.id];
        const target = state.value.environments.find(row => row.id === profileId);
        if (profileId && (!target || target.running || target.allocationId === asset.id)) return;
        confirmation.value = {
            kind: 'bind', target, reused: state.value.environments.some(row => row.allocationId === asset.id),
            payload: { id: asset.id, ...(target ? { profileId, revision: target.revision } : {}) }
        };
    }

    function changeTab(target) {
        tab.value = target;
        savedName.value = '';
        if (target !== 'buy') renewalId.value = '';
        selections.value = {};
    }

    function startRenewal(asset) {
        if (busy.value || errorCode.value || !canRenew(asset)) return;
        renewalId.value = asset.id;
        quantity.value = 1;
        changeTab('buy');
    }

    function stepQuantity(delta) {
        const current = Number.isInteger(quantity.value) ? quantity.value : 0;
        quantity.value = Math.max(1, Math.min(limit.value, current + delta));
    }

    function reviewOrder() {
        if (busy.value || errorCode.value || !totalCents.value || !renewalAllowed.value || (!renewalId.value && !state.value.available)) return;
        const details = {
            sku: plan.value.sku, days: plan.value.days, quantity: quantity.value,
            ...(renewalId.value ? { allocationId: renewalId.value } : {})
        };
        const signature = JSON.stringify([auth.state.user?.id, auth.state.apiBaseUrl, details, totalCents.value]);
        const requestId = retryRequest?.signature === signature ? retryRequest.requestId : crypto.randomUUID();
        confirmation.value = {
            kind: 'order', signature,
            payload: { request: { requestId, ...details }, expectedAmountCents: totalCents.value }
        };
    }

    function isProductionShop() {
        return Boolean(state.value && !state.value.demo && !state.value.local);
    }

    function reviewCheckout(order) {
        if (busy.value || errorCode.value || !order.canPay) return;
        if (isProductionShop()) {
            openProductionCheckout(order);
            return;
        }
        confirmation.value = {
            kind: 'checkout', order,
            payload: { orderId: order.id, expectedAmountCents: order.amountCents, simulate: state.value.demo }
        };
    }

    async function openProductionCheckout(order) {
        if (busy.value || disposed || !isProductionShop() || !order?.canPay) return;
        submitting.value = true;
        try {
            if (!(await invoke('proxy-shop-checkout', { orderId: order.id, expectedAmountCents: order.amountCents, simulate: false }))) return;
            restartPolling();
            const snapshot = await invoke('proxy-shop-state');
            if (snapshot) applyState(snapshot);
        } finally {
            submitting.value = false;
        }
    }

    function canChangeLink(environment) {
        const selection = selections.value[environment.id];
        return !busy.value && !errorCode.value && state.value.demo && !environment.running
            && selection !== undefined && (selection || null) !== environment.allocationId
            && (!selection || activeAssets.value.some(asset => asset.id === selection));
    }

    function reviewLink(environment) {
        if (!canChangeLink(environment)) return;
        const allocationId = selections.value[environment.id] || null;
        confirmation.value = {
            kind: 'link',
            payload: { environmentId: environment.id, allocationId, previousId: environment.allocationId }
        };
    }

    function applyState(snapshot) {
        state.value = snapshot;
        if (!awaitingDelivery.value && !awaitingPayment.value) {
            pollUntil = 0;
            timedOut.value = false;
        } else if (!pollUntil) restartPolling();
        nextPoll = Date.now() + (awaitingDelivery.value ? 4000 : 8000);
        lastUpdated.value = time.value = Date.now();
        if (!plan.value) days.value = snapshot.catalog[0]?.days || 30;
        if (!snapshot.demo && tab.value === 'links') changeTab('buy');
        errorCode.value = '';
        checkoutOpenFailed.value = false;
    }

    async function invoke(channel, payload) {
        try {
            const response = await ipcService.invoke(channel, payload);
            if (disposed) return null;
            if (response?.ok) {
                if (channel === 'proxy-shop-checkout') checkoutOpenFailed.value = false;
                return response.data;
            }
            const code = response?.error?.code || 'REQUEST_FAILED';
            if (channel === 'proxy-shop-checkout' && code === 'CHECKOUT_OPEN_FAILED') {
                checkoutOpenFailed.value = true;
                return null;
            }
            errorCode.value = code;
        } catch {
            if (!disposed) errorCode.value = 'REQUEST_FAILED';
        }
        if (['AUTH_REQUIRED', 'FORBIDDEN', 'ORIGIN_MISMATCH', 'SHOP_UNAVAILABLE', 'PAYMENT_NOT_CONFIGURED', 'INVENTORY_UNAVAILABLE'].includes(errorCode.value)) {
            state.value = null;
            retryRequest = null;
        }
        return null;
    }

    function restartPolling() {
        pollUntil = Date.now() + 120000;
        timedOut.value = false;
    }

    async function refresh(automatic = false) {
        if (disposed || busy.value || confirmation.value) return;
        if (automatic !== true) restartPolling();
        loading.value = true;
        try {
            const snapshot = await invoke('proxy-shop-state');
            if (snapshot) applyState(snapshot);
        } finally {
            loading.value = false;
        }
    }

    async function submitConfirmation() {
        const action = confirmation.value;
        if (!action || busy.value || disposed) return;
        submitting.value = true;
        try {
            if (action.kind === 'order') {
                retryRequest = { signature: action.signature, requestId: action.payload.request.requestId };
                const result = await invoke('proxy-shop-create-order', action.payload);
                if (!result) {
                    if (errorCode.value === 'OUT_OF_STOCK') retryRequest = null;
                    return;
                }
                retryRequest = null;
                const { order } = result;
                const orders = [order, ...state.value.orders.filter(item => item.id !== order.id)];
                state.value = { ...state.value, orders };
                quantity.value = 1;
                changeTab('orders');
                if (isProductionShop() && order.canPay) {
                    const opened = await invoke('proxy-shop-checkout', {
                        orderId: order.id, expectedAmountCents: order.amountCents, simulate: false
                    });
                    if (!opened) return;
                }
            } else if (action.kind === 'checkout') {
                if (!(await invoke('proxy-shop-checkout', action.payload))) return;
            } else if (action.kind === 'bind') {
                const saved = await invoke('proxy-shop-bind', { ...action.payload, confirmed: true });
                if (!saved?.id) return;
                savedName.value = action.target?.name || saved.id;
                selections.value = {};
            } else {
                const result = await invoke('proxy-shop-demo-link', { ...action.payload, confirmed: true });
                if (result) {
                    applyState(result);
                    selections.value = {};
                }
                return;
            }
            restartPolling();
            const snapshot = await invoke('proxy-shop-state');
            if (snapshot) applyState(snapshot);
        } finally {
            submitting.value = false;
            confirmation.value = null;
        }
    }

    function close() {
        if (!submitting.value) uiStore.closeProxyShop();
    }

    function openAccount() {
        close();
        uiStore.openCloudAccount();
    }

    function onFocus() {
        time.value = Date.now();
        if (!document.hidden) refresh();
    }

    watch(() => [auth.state.authenticated, auth.state.user?.id, auth.state.apiBaseUrl].join('|'), () => {
        disposed = true;
        retryRequest = null;
        uiStore.closeProxyShop();
    });

    onMounted(() => {
        refresh();
        window.addEventListener('focus', onFocus);
        clock = setInterval(() => {
            time.value = Date.now();
            if (!pollUntil || document.hidden || busy.value || confirmation.value) return;
            if (time.value >= pollUntil) {
                timedOut.value = true;
                pollUntil = 0;
            } else if (time.value >= nextPoll) {
                nextPoll = time.value + 8000;
                refresh(true);
            }
        }, 1000);
    });

    onUnmounted(() => {
        disposed = true;
        window.removeEventListener('focus', onFocus);
        clearInterval(clock);
    });

    return {
        state, loading, submitting, errorCode, checkoutOpenFailed, tab, days, quantity, renewalId, confirmation, selections, lastUpdated,
        busy, plan, limit, validQuantity, totalCents, awaitingDelivery, activeAssets, renewalAllowed,
        isActive, canRenew, statusLabel, reviewBinding, timedOut, savedName, changeTab, startRenewal, stepQuantity, reviewOrder, reviewCheckout, reviewLink,
        canChangeLink, refresh, submitConfirmation, close, openAccount
    };
}
