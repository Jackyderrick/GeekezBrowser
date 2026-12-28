import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { ipcService } from '../services/ipc.service';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useUIStore } from '../store/useUIStore';

export function useProxyShop() {
    const uiStore = useUIStore();
    const auth = useCloudAuthStore();
    const state = shallowRef(null);
    const loading = ref(false);
    const submitting = ref(false);
    const errorCode = ref('');
    const tab = ref('buy');
    const days = ref(30);
    const quantity = ref(1);
    const renewalId = ref('');
    const confirmation = shallowRef(null);
    const selections = ref({});
    const time = ref(Date.now());
    const lastUpdated = ref(0);
    const busy = computed(() => loading.value || submitting.value);
    const plan = computed(() => state.value?.catalog.find(item => item.days === days.value));
    const limit = computed(() => renewalId.value ? 1 : Math.min(20, state.value?.available ?? 0));
    const validQuantity = computed(() => Number.isInteger(quantity.value) && quantity.value >= 1 && quantity.value <= limit.value);
    const totalCents = computed(() => plan.value && validQuantity.value ? quantity.value * plan.value.priceCents : 0);
    const awaitingPayment = computed(() => state.value?.orders.some(order => order.status === 'pending_payment'));
    const awaitingDelivery = computed(() => state.value?.orders.some(order => order.status === 'paid_pending_fulfillment'));
    const activeAssets = computed(() => state.value?.allocations.filter(isActive) || []);
    const renewalAllowed = computed(() => !renewalId.value || activeAssets.value.some(asset => asset.id === renewalId.value));
    let retryRequest = null;
    let disposed = false;
    let clock;

    function isActive(asset) {
        return asset.status === 'active' && Date.parse(asset.expiresAt) > time.value;
    }

    function changeTab(target) {
        tab.value = target;
        if (target !== 'buy') renewalId.value = '';
        selections.value = {};
    }

    function startRenewal(asset) {
        if (busy.value || errorCode.value || !isActive(asset)) return;
        renewalId.value = asset.id;
        quantity.value = 1;
        changeTab('buy');
    }

    function stepQuantity(delta) {
        const current = Number.isInteger(quantity.value) ? quantity.value : 0;
        quantity.value = Math.max(1, Math.min(limit.value, current + delta));
    }

    function reviewOrder() {
        if (busy.value || errorCode.value || !totalCents.value || !renewalAllowed.value) return;
        const details = {
            sku: plan.value.sku, days: plan.value.days, quantity: quantity.value,
            ...(renewalId.value ? { allocationId: renewalId.value } : {})
        };
        const signature = JSON.stringify([details, totalCents.value]);
        const requestId = retryRequest?.signature === signature ? retryRequest.requestId : crypto.randomUUID();
        confirmation.value = {
            kind: 'order', signature,
            payload: { request: { requestId, ...details }, expectedAmountCents: totalCents.value }
        };
    }

    function reviewCheckout(order) {
        if (busy.value || errorCode.value || !order.canPay) return;
        confirmation.value = {
            kind: 'checkout', order,
            payload: { orderId: order.id, expectedAmountCents: order.amountCents, simulate: state.value.demo }
        };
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
        lastUpdated.value = time.value = Date.now();
        if (!plan.value) days.value = snapshot.catalog[0]?.days || 30;
        if (!snapshot.demo && tab.value === 'links') changeTab('buy');
        errorCode.value = '';
    }

    async function invoke(channel, payload) {
        try {
            const response = await ipcService.invoke(channel, payload);
            if (disposed) return null;
            if (response?.ok) return response.data;
            errorCode.value = response?.error?.code || 'REQUEST_FAILED';
        } catch {
            if (!disposed) errorCode.value = 'REQUEST_FAILED';
        }
        if (['AUTH_REQUIRED', 'FORBIDDEN', 'ORIGIN_MISMATCH', 'SHOP_UNAVAILABLE'].includes(errorCode.value)) {
            state.value = null;
            retryRequest = null;
        }
        return null;
    }

    async function refresh() {
        if (disposed || busy.value || confirmation.value) return;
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
                if (!result) return;
                retryRequest = null;
                const { order } = result;
                const orders = [order, ...state.value.orders.filter(item => item.id !== order.id)];
                state.value = { ...state.value, orders };
                quantity.value = 1;
                changeTab('orders');
            } else if (action.kind === 'checkout') {
                if (!(await invoke('proxy-shop-checkout', action.payload))) return;
            } else {
                const result = await invoke('proxy-shop-demo-link', { ...action.payload, confirmed: true });
                if (result) {
                    applyState(result);
                    selections.value = {};
                }
                return;
            }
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

    function refreshPending() {
        if (!document.hidden && !errorCode.value && (awaitingDelivery.value || awaitingPayment.value)) refresh();
    }

    watch(() => [auth.state.authenticated, auth.state.user?.id, auth.state.apiBaseUrl].join('|'), () => {
        disposed = true;
        uiStore.closeProxyShop();
    });

    onMounted(() => {
        refresh();
        window.addEventListener('focus', refreshPending);
        clock = setInterval(() => {
            time.value = Date.now();
            if (time.value - lastUpdated.value >= (awaitingDelivery.value ? 4000 : 15000)) refreshPending();
        }, 1000);
    });

    onUnmounted(() => {
        disposed = true;
        window.removeEventListener('focus', refreshPending);
        clearInterval(clock);
    });

    return {
        state, loading, submitting, errorCode, tab, days, quantity, renewalId, confirmation, selections, lastUpdated,
        busy, plan, limit, validQuantity, totalCents, awaitingDelivery, activeAssets, renewalAllowed,
        isActive, changeTab, startRenewal, stepQuantity, reviewOrder, reviewCheckout, reviewLink,
        canChangeLink, refresh, submitConfirmation, close, openAccount
    };
}
