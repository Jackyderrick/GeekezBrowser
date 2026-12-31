<template>
    <dialog id="proxyShopModal" ref="dialog" class="modal-content ui-modal-shell shop"
        aria-labelledby="shop-title" @cancel.prevent="close">
        <header class="modal-header">
            <div class="inline">
                <span class="mark"><ShoppingBag :size="19" /></span>
                <h2 id="shop-title">{{ $t('shopTitle') }}</h2>
                <span v-if="state && (state.demo || state.local || state.synthetic)" class="badge warning">{{ $t(state.demo ? 'shopDemo' : 'shopLocal') }}</span>
            </div>
            <div class="inline">
                <span v-if="lastUpdated && state" class="secondary small">{{ $t('shopUpdated') }} {{ formatTime(lastUpdated) }}</span>
                <button v-if="state" data-action="refresh" :disabled="busy" @click="refresh">
                    <RefreshCw :size="14" :class="{ spinning: loading }" />{{ $t(tab === 'orders' ? 'shopRefreshOrders' : 'shopRefresh') }}
                </button>
                <button class="ui-modal-close" :aria-label="$t('shopClose')" :disabled="submitting" @click="close">
                    <X :size="17" />
                </button>
            </div>
        </header>

        <div v-if="!state" class="empty" role="status">
            <RefreshCw v-if="loading" :size="25" class="spinning" />
            <CircleAlert v-else :size="28" />
            <h3>{{ $t(loading ? 'shopLoading' : 'shopUnavailable') }}</h3>
            <p v-if="!loading">{{ errorMessage }}</p>
            <button v-if="errorCode === 'AUTH_REQUIRED'" class="primary" @click="openAccount">{{ $t('shopAccount') }}</button>
            <button v-else-if="!loading" @click="refresh">{{ $t('shopRetry') }}</button>
        </div>

        <template v-else>
            <nav class="shop-nav" :aria-label="$t('shopTitle')">
                <button v-for="item in tabs" :key="item.id" :data-tab="item.id"
                    :aria-pressed="tab === item.id" :disabled="submitting" @click="changeTab(item.id)">
                    <component :is="item.icon" :size="15" />
                    {{ $t(item.label) }}
                    <span v-if="item.count !== undefined" class="count">{{ item.count }}</span>
                </button>
            </nav>

            <div v-if="errorCode" class="notice danger" role="alert">
                <CircleAlert :size="16" /><span>{{ errorMessage }}</span>
                <button :disabled="busy" @click="refresh">{{ $t('shopRetry') }}</button>
            </div>
            <div v-else-if="checkoutOpenFailed" class="notice warning" role="status" data-notice="checkout-open-failed">
                <CircleAlert :size="16" /><span>{{ $t('shopError_CHECKOUT_OPEN_FAILED') }}</span>
            </div>
            <div v-else-if="timedOut" class="notice warning" role="status">{{ $t('shopTimedOut') }}</div>
            <div v-else-if="savedName && tab === 'assets'" class="notice success" role="status">{{ t('shopBound', { name: savedName }) }}</div>
            <div v-else-if="awaitingDelivery" class="notice warning" role="status">
                <Clock3 :size="16" />{{ $t('shopPendingHelp') }}
            </div>

            <main :key="tab" class="modal-body" :aria-busy="busy">
                <template v-if="tab === 'buy'">
                    <div class="product">
                        <div class="inline">
                            <span class="product-icon"><Globe2 :size="25" :stroke-width="1.7" /></span>
                            <div>
                                <h3>{{ $t('shopProduct') }}</h3>
                                <p class="secondary">{{ $t(renewalId ? 'shopRenew' : 'shopNew') }}</p>
                            </div>
                        </div>
                        <span v-if="!renewalId" class="stock" :class="state.available ? 'success' : 'warning'">
                            <Box :size="15" />{{ state.available ? t('shopAvailable', { count: state.available }) : $t('shopSoldOut') }}
                        </span>
                    </div>
                    <div v-if="renewalId" class="notice renewal">
                        <span>{{ $t('shopRenewTarget') }} <code>{{ renewalId }}</code></span>
                        <button @click="renewalId = ''">{{ $t('shopCancelRenew') }}</button>
                    </div>
                    <div v-if="!state.catalog.length" class="empty compact">
                        <PackageOpen :size="26" /><h3>{{ $t('shopNoPlans') }}</h3>
                    </div>
                    <template v-else>
                        <h4>{{ $t('shopPlan') }}</h4>
                        <div class="plans" role="group" :aria-label="$t('shopPlan')">
                            <button v-for="item in state.catalog" :key="item.days" class="plan"
                                :data-days="item.days" :aria-pressed="days === item.days" @click="days = item.days">
                                <span class="row">
                                    {{ t('shopDays', { days: item.days }) }}
                                    <CircleCheck v-if="item.days === days" :size="17" />
                                    <span v-else class="radio"></span>
                                </span>
                                <span class="price-line">
                                    <strong>{{ money(item.priceCents) }}</strong>
                                    <span class="secondary">{{ $t('shopPerUnit') }}</span>
                                </span>
                            </button>
                        </div>
                        <div class="quantity row">
                            <label for="shop-quantity">{{ $t('shopQuantity') }}</label>
                            <div class="inline">
                                <span id="shop-limit" class="secondary" :class="{ invalid: !validQuantity }">
                                    {{ renewalId ? $t('shopRenewOne') : limit ? t('shopLimit', { count: limit }) : $t('shopSoldOut') }}
                                </span>
                                <div class="stepper">
                                    <button :aria-label="$t('shopLess')" :disabled="!!renewalId || !limit || quantity <= 1" @click="stepQuantity(-1)">
                                        <Minus :size="14" />
                                    </button>
                                    <input id="shop-quantity" v-model.number="quantity" type="number" min="1" :max="limit || 1"
                                        step="1" :disabled="!!renewalId || !limit" aria-describedby="shop-limit" :aria-invalid="!validQuantity" />
                                    <button :aria-label="$t('shopMore')" :disabled="!!renewalId || !limit || quantity >= limit" @click="stepQuantity(1)">
                                        <Plus :size="14" />
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div v-if="!renewalAllowed" class="invalid" role="status">{{ $t('shopError_ASSET_UNAVAILABLE') }}</div>
                        <section class="summary row">
                            <div class="inline">
                                <span>{{ $t('shopTotal') }}</span>
                                <strong data-total aria-live="polite">{{ totalCents ? money(totalCents) : '—' }}</strong>
                                <span v-if="totalCents" class="secondary">{{ money(plan.priceCents) }} × {{ quantity }}</span>
                            </div>
                            <button class="primary" data-action="review" :disabled="busy || !!errorCode || !totalCents || !renewalAllowed || (!renewalId && !state.available)" @click="reviewOrder">
                                {{ $t(renewalId ? 'shopReviewRenew' : 'shopReview') }}<ArrowRight :size="15" />
                            </button>
                        </section>
                    </template>
                </template>

                <template v-else-if="tab === 'orders'">
                    <div v-if="!state.orders.length" class="empty">
                        <ReceiptText :size="29" /><h3>{{ $t('shopEmptyOrders') }}</h3>
                        <button @click="changeTab('buy')">{{ $t('shopBuy') }}</button>
                    </div>
                    <article v-for="order in state.orders" :key="order.id" class="record" :data-status="order.status">
                        <div class="record-content">
                            <div class="inline">
                                <strong>{{ $t('shopProduct') }}</strong>
                                <span class="badge" :class="orderTone[order.status]">{{ $t('shopStatus_' + order.status) }}</span>
                            </div>
                            <p class="secondary">{{ t('shopDays', { days: order.days }) }} × {{ order.quantity }} · {{ formatDate(order.createdAt) }}</p>
                            <code>{{ order.id }}</code>
                        </div>
                        <div class="record-action">
                            <strong>{{ money(order.amountCents) }}</strong>
                            <button v-if="order.canPay" class="primary" data-action="checkout" :disabled="busy || !!errorCode" @click="reviewCheckout(order)">
                                {{ $t('shopCheckout') }}<ArrowRight :size="14" />
                            </button>
                            <span v-else-if="order.status === 'pending_payment'" class="invalid">{{ $t('shopError_CHECKOUT_UNAVAILABLE') }}</span>
                            <button v-else-if="order.status === 'fulfilled'" @click="changeTab('assets')">{{ $t('shopSeeAssets') }}</button>
                        </div>
                    </article>
                </template>

                <template v-else-if="tab === 'assets'">
                    <div v-if="!state.allocations.length" class="empty">
                        <PackageOpen :size="29" /><h3>{{ $t('shopEmptyAssets') }}</h3>
                        <button @click="changeTab('buy')">{{ $t('shopBuy') }}</button>
                    </div>
                    <article v-for="asset in state.allocations" :key="asset.id" class="record" data-asset>
                        <div class="record-content">
                            <div class="inline">
                                <strong>{{ $t('shopProduct') }}</strong>
                                <span class="badge" :class="{ success: isActive(asset) }">
                                    {{ $t(statusLabel(asset)) }}
                                </span>
                            </div>
                            <p class="secondary">{{ $t('shopExpires') }} {{ formatDate(asset.expiresAt) }} · {{ t(state.demo ? 'shopUses' : 'shopRenewals', { count: asset.uses }) }}</p>
                            <code>{{ asset.id }}</code>
                            <span v-if="asset.proxyUrl" class="secondary">{{ $t('shopProxyUrl') }}</span>
                            <code v-if="asset.proxyUrl" class="proxy-url">{{ asset.proxyUrl }}</code>
                        </div>
                        <div v-if="state.canBind" class="inline">
                            <select v-model="selections[asset.id]" :aria-label="$t('shopTarget')" :disabled="busy || !isActive(asset)">
                                <option :value="undefined">{{ $t('shopNewProfile') }}</option>
                                <option v-for="target in state.environments" :key="target.id" :value="target.id"
                                    :disabled="target.running || target.allocationId === asset.id">
                                    {{ target.name }} {{ target.running ? $t('shopRunning') : '' }}
                                </option>
                            </select>
                            <button data-action="bind" :disabled="busy || !!errorCode || !isActive(asset)" @click="reviewBinding(asset)">
                                {{ $t('shopBind') }}
                            </button>
                        </div>
                        <button data-action="renew" :disabled="busy || !!errorCode || !canRenew(asset) || !state.catalog.length" @click="startRenewal(asset)">
                            <RefreshCw :size="13" />{{ $t('shopRenew') }}
                        </button>
                    </article>
                </template>

                <template v-else-if="tab === 'links' && state.demo">
                    <p class="secondary">{{ $t('shopLinkScope') }}</p>
                    <article v-for="environment in state.environments" :key="environment.id" class="record" data-environment>
                        <div class="record-content">
                            <strong>{{ t('shopEnvironment', { id: environment.id }) }}</strong>
                            <span v-if="environment.running" class="invalid">{{ $t('shopRunning') }}</span>
                            <code v-else-if="environment.allocationId">{{ environment.allocationId }}</code>
                            <span v-else class="secondary">{{ $t('shopNotLinked') }}</span>
                        </div>
                        <div class="inline">
                            <select :aria-label="t('shopEnvironment', { id: environment.id })" :disabled="environment.running || busy"
                                :value="selections[environment.id] ?? environment.allocationId ?? ''"
                                @change="selections[environment.id] = $event.target.value">
                                <option value="">{{ $t('shopNotLinked') }}</option>
                                <option v-if="environment.allocationId && !activeAssets.some(asset => asset.id === environment.allocationId)"
                                    :value="environment.allocationId" disabled>{{ $t('shopStatus_expired') }}</option>
                                <option v-for="asset in activeAssets" :key="asset.id" :value="asset.id">{{ asset.id }}</option>
                            </select>
                            <button :disabled="!canChangeLink(environment)" @click="reviewLink(environment)">
                                {{ $t('shopChange') }}
                            </button>
                        </div>
                    </article>
                </template>
            </main>

            <footer class="secondary">
                <ShieldCheck :size="15" />{{ $t(state.demo ? 'shopDemoScope' : state.canBind ? 'shopManagedScope' : 'shopLocalScope') }}
            </footer>
        </template>
    </dialog>

    <dialog ref="confirmDialog" class="modal-content ui-modal-shell confirmation" aria-labelledby="shop-confirm"
        @cancel.prevent="cancelConfirmation">
        <template v-if="confirmation">
            <h2 id="shop-confirm">{{ confirmationTitle }}</h2>
            <div v-if="confirmation.kind === 'bind'" class="detail">
                <strong>{{ confirmation.target?.name || $t('shopNewProfile') }}</strong>
                <code>{{ confirmation.payload.id }}</code>
                <p v-if="confirmation.reused">{{ $t('shopReuse') }}</p>
                <p>{{ $t(confirmation.target ? 'shopReplaceHelp' : 'shopBindHelp') }}</p>
            </div>
            <div v-else-if="confirmation.kind === 'link'" class="detail">
                <strong>{{ t('shopEnvironment', { id: confirmation.payload.environmentId }) }}</strong>
                <code>{{ confirmation.payload.previousId || $t('shopNotLinked') }}</code>
                <ArrowRight :size="15" />
                <code>{{ confirmation.payload.allocationId || $t('shopNotLinked') }}</code>
                <p class="secondary">{{ $t('shopLinkScope') }}</p>
            </div>
            <div v-else class="detail">
                <strong>{{ $t('shopProduct') }}</strong>
                <code v-if="confirmation.order">{{ confirmation.order.id }}</code>
                <code v-else-if="renewalId">{{ renewalId }}</code>
                <div class="row">
                    <span>{{ t('shopDays', { days: confirmationItem.days }) }} × {{ confirmationItem.quantity }}</span>
                    <strong>{{ money(confirmation.order?.amountCents ?? confirmation.payload.expectedAmountCents) }}</strong>
                </div>
                <p class="secondary">{{ $t(confirmation.order ? state.demo ? 'shopSimulateHelp' : state.local ? 'shopCheckoutHelp' : 'shopCloudCheckout' : productionShop ? 'shopReviewPayHelp' : 'shopReviewHelp') }}</p>
            </div>
            <div class="inline actions">
                <button autofocus :disabled="submitting" @click="cancelConfirmation">{{ $t('cancel') }}</button>
                <button class="primary" data-action="confirm" :disabled="submitting" @click="submitConfirmation">
                    {{ submitting ? $t('shopProcessing') : confirmationLabel }}
                </button>
            </div>
        </template>
    </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    ArrowRight, Box, CircleAlert, CircleCheck, Clock3, Globe2, Layers, Link2, Minus, PackageOpen,
    Plus, ReceiptText, RefreshCw, ShieldCheck, ShoppingBag, X
} from '@lucide/vue';
import { useProxyShop } from '../composables/useProxyShop';
import { activeLanguage } from '../utils/language';

const {
    state, loading, submitting, errorCode, checkoutOpenFailed, tab, days, quantity, renewalId, confirmation, selections, lastUpdated,
    busy, plan, limit, validQuantity, totalCents, awaitingDelivery, activeAssets, renewalAllowed,
    isActive, canRenew, statusLabel, reviewBinding, timedOut, savedName, changeTab, startRenewal, stepQuantity, reviewOrder, reviewCheckout, reviewLink,
    canChangeLink, refresh, submitConfirmation, close, openAccount
} = useProxyShop();

const dialog = ref(null);
const confirmDialog = ref(null);
const tabs = computed(() => [
    { id: 'buy', label: 'shopBuy', icon: ShoppingBag },
    { id: 'orders', label: 'shopOrders', icon: ReceiptText, count: state.value.orders.length },
    { id: 'assets', label: 'shopAssets', icon: Layers, count: state.value.allocations.length },
    ...(state.value.demo ? [{ id: 'links', label: 'shopLinks', icon: Link2 }] : [])
]);
const orderTone = { pending_payment: 'warning', paid_pending_fulfillment: 'warning', fulfilled: 'success', failed: 'danger' };
const locale = computed(() => activeLanguage.value === 'cn' ? 'zh-CN' : 'en-US');
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const money = cents => currency.format(cents / 100);
const formatTime = value => new Date(value).toLocaleTimeString(locale.value, { hour12: false });
const formatDate = value => new Date(value).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' });
const t = (key, values) => window.t(key).replace(/\{(\w+)\}/g, (_, name) => values[name]);
const errorMessage = computed(() => {
    const key = 'shopError_' + errorCode.value;
    return window.t(key) === key ? window.t('shopError_REQUEST_FAILED') : window.t(key);
});
const productionShop = computed(() => Boolean(state.value && !state.value.demo && !state.value.local));
const confirmationItem = computed(() => confirmation.value.order || confirmation.value.payload.request);
const confirmationTitle = computed(() => {
    if (confirmation.value.kind === 'bind') return window.t(confirmation.value.target ? 'shopReplace' : 'shopBind');
    if (confirmation.value.kind === 'link') return window.t(confirmation.value.payload.previousId ? 'shopReplace' : 'shopLink');
    if (confirmation.value.kind === 'checkout') return window.t(state.value.demo ? 'shopSimulate' : 'shopCheckout');
    return window.t(renewalId.value ? 'shopReviewRenew' : 'shopReview');
});
const confirmationLabel = computed(() => {
    if (['link', 'bind'].includes(confirmation.value.kind)) return window.t('shopConfirmChange');
    if (confirmation.value.kind === 'checkout') return window.t(state.value.demo ? 'shopSimulate' : 'shopOpenCheckout');
    if (productionShop.value) return window.t(renewalId.value ? 'shopSubmitRenewPay' : 'shopSubmitPay');
    return window.t('shopSubmit');
});

function cancelConfirmation() {
    if (!submitting.value) confirmation.value = null;
}

onMounted(() => dialog.value.showModal());
onBeforeUnmount(() => {
    confirmDialog.value.close();
    dialog.value.close();
});
watch(confirmation, action => {
    if (action) confirmDialog.value.showModal();
    else confirmDialog.value.close();
}, { flush: 'post' });
</script>

<style scoped>
dialog {
    color: var(--text-primary);
    margin: auto;
    padding: 0;
    border: 1px solid var(--border);
    box-shadow: 0 18px 56px rgba(24, 29, 38, .2);
}
dialog:not([open]) { display: none; }
dialog::backdrop { background: var(--overlay-bg); }
.shop {
    width: min(790px, calc(100vw - 40px));
    height: min(562px, calc(100vh - 76px));
    top: var(--titlebar-height);
    font-size: 13px;
}
.modal-header {
    margin: 0;
    padding: 18px 22px 15px;
    border: 0;
}
h2, h3, h4, p { margin: 0; }
h2 { font-size: 16px; }
h3 { font-size: 15px; }
h4, .quantity label { font-size: 13px; margin: 18px 0 10px; font-weight: 600; }
p { line-height: 1.6; }
.secondary { color: var(--text-secondary); font-size: 12px; font-weight: 400; }
.small { font-size: 11px; }
.inline, .row, .product, .record, .notice, .stock, footer, .price-line, .shop-nav {
    display: flex;
    align-items: center;
    gap: 10px;
}
.row, .product, .record { justify-content: space-between; }
.mark, .product-icon {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 10px;
}
.badge, .stock, .count {
    background: var(--chip-neutral-bg);
    color: var(--chip-neutral-text);
    border-radius: 20px;
    font-size: 11px;
    font-weight: 600;
    padding: 4px 9px;
}
.count { padding: 3px 6px; }
.stock { padding: 6px 11px; gap: 6px; font-size: 12px; }
.success { color: var(--success); background: var(--success-soft); }
.warning { color: var(--warning); background: var(--warning-soft); }
.danger { color: var(--danger); background: var(--danger-soft); }
.invalid { color: var(--danger); font-size: 12px; }
.shop-nav {
    flex-shrink: 0;
    padding: 0 22px;
    gap: 22px;
    border-bottom: 1px solid var(--border);
}
.shop-nav button {
    height: 38px;
    padding: 0 4px;
    color: var(--text-secondary);
    background: transparent;
    border: 0;
    border-radius: 0;
    border-bottom: 2px solid transparent;
    font-size: 13px;
}
.shop-nav button[aria-pressed=true] { color: var(--accent); border-color: var(--accent); font-weight: 600; }
.shop-nav button:hover { background: transparent; color: var(--accent); }
.notice { padding: 8px 12px; margin: 12px 22px 0; font-size: 12px; border-radius: 8px; }
.notice button { margin-left: auto; height: 26px; flex-shrink: 0; }
.renewal { margin: 10px 0 0; background: var(--accent-soft); }
.modal-body { padding: 18px 22px; }
.product, .summary {
    padding: 14px 16px;
    border-radius: 10px;
    background: var(--surface-hover);
    border: 1px solid var(--border);
}
.product-icon { width: 42px; height: 42px; background: var(--card-bg); border: 1px solid var(--accent-border); }
.product p { margin-top: 3px; }
.plans {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
}
button.plan {
    width: 100%;
    flex-direction: column;
    align-items: stretch;
    height: 94px;
    padding: 14px;
    gap: 14px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    border-color: var(--border-strong);
}
button.plan[aria-pressed=true], button.plan:hover {
    color: var(--accent);
    border-color: var(--accent);
    background: var(--accent-soft);
}
button.plan[aria-pressed=true] { box-shadow: inset 0 0 0 .5px var(--accent); }
.radio { width: 15px; height: 15px; border: 1px solid var(--border-strong); border-radius: 50%; }
.price-line { align-items: baseline; gap: 6px; }
.price-line strong { font-size: 21px; font-variant-numeric: tabular-nums; }
.quantity { padding: 18px 0; }
.quantity label { margin: 0; }
.stepper { display: flex; align-items: center; }
.stepper button { height: 32px; width: 34px; padding: 0; border-radius: 7px 0 0 7px; }
.stepper button:last-child { border-radius: 0 7px 7px 0; }
.stepper input[type=number] {
    margin: 0;
    width: 54px;
    height: 32px;
    font-size: 14px;
    font-weight: 600;
    border-radius: 0;
    text-align: center;
}
.stepper input::-webkit-inner-spin-button { appearance: none; }
.stepper input[aria-invalid=true] { color: var(--danger); }
.summary { background: var(--accent-soft); border-color: var(--accent-border); }
.summary strong { color: var(--accent); font-size: 22px; }
.summary button { height: 36px; font-size: 13px; padding: 0 20px; }
.record { padding: 14px 4px; border-bottom: 1px solid var(--border); }
.record:first-child { padding-top: 2px; }
.record:last-child { border: 0; }
.record-action, .record-content, .empty, .detail { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.record-action { align-items: flex-end; }
.record-action strong { font-size: 16px; }
.record select { margin: 0; max-width: 300px; }
.record button { flex-shrink: 0; }
code { color: var(--text-secondary); font: 11px var(--font-mono); overflow-wrap: anywhere; user-select: text; }
.proxy-url { word-break: break-all; }
.empty {
    align-items: center;
    justify-content: center;
    flex: 1;
    height: 100%;
    gap: 14px;
    color: var(--text-secondary);
    padding: 20px;
    text-align: center;
}
.empty h3 { color: var(--text-primary); }
.empty.compact { height: 160px; }
footer { flex-shrink: 0; border-top: 1px solid var(--border); gap: 7px; padding: 13px 22px; }
.confirmation { width: min(410px, calc(100vw - 40px)); padding: 22px; font-size: 13px; }
.detail { margin: 18px 0; gap: 10px; }
.detail .row { font-size: 15px; padding: 12px 0; border-block: 1px solid var(--border); }
.detail .row strong { color: var(--accent); font-size: 18px; }
.actions { justify-content: flex-end; }
@media (prefers-reduced-motion: no-preference) {
    .spinning { animation: shop-spin 1s linear infinite; }
    @keyframes shop-spin { to { transform: rotate(360deg); } }
}
</style>
