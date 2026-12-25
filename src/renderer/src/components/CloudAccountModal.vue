<template>
    <div id="cloudAccountModal" class="modal-overlay cloud-overlay" :class="{ active: uiStore.cloudAccountModalVisible }" @mousedown.self="close">
        <div class="cloud-card" :class="{ 'cloud-card-manage': isLoggedIn }">
            <template v-if="!isLoggedIn">
                <aside class="cloud-brand-pane">
                    <div class="cloud-brand-top">
                        <div class="cloud-brand-lockup">
                            <span class="cloud-brand-mark">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M12 3.6c-4.6 0-8.4 3.8-8.4 8.4v2.2" />
                                    <path d="M20.4 12c0-4.6-3.8-8.4-8.4-8.4" />
                                    <path d="M12 6.6c-3 0-5.4 2.4-5.4 5.4v3.6" />
                                    <path d="M17.4 12c0-3-2.4-5.4-5.4-5.4" />
                                    <path d="M9.6 12c0-1.3 1.1-2.4 2.4-2.4s2.4 1.1 2.4 2.4v4.6" />
                                    <path d="M12 12.2v6.3" />
                                    <path d="M6.7 18.4c.6.9 1.3 1.7 2.1 2.3" />
                                    <path d="M17.3 17.9c-.5 1-1.1 1.8-1.9 2.5" />
                                </svg>
                            </span>
                            <div class="cloud-brand-text">
                                <div class="cloud-brand-line">
                                    <span class="cloud-brand-name">{{ t('appBrandShort') }}</span>
                                    <span class="cloud-brand-badge">{{ t('cloudBrandBadge') }}</span>
                                </div>
                                <p class="cloud-brand-pane-title">{{ t('cloudBrandPaneTitle') }}</p>
                            </div>
                        </div>

                        <div class="cloud-engine-pill">
                            <i class="cloud-engine-dot"></i>
                            <span>{{ t('cloudEngineStatus') }}</span>
                        </div>

                        <div class="cloud-profile-stage">
                            <div class="cloud-profile-node cloud-profile-node-primary">
                                <div class="cloud-node-head">
                                    <div class="cloud-node-title">
                                        <span class="cloud-node-logo cloud-node-logo-amazon">a</span>
                                        <span>{{ t('cloudStageProfileOne') }}</span>
                                    </div>
                                    <span class="cloud-node-latency"><i></i>42ms</span>
                                </div>
                                <div class="cloud-node-tags">
                                    <span>US-CA Resi</span>
                                    <span>Canvas 99.8%</span>
                                    <span>WebGL Safe</span>
                                </div>
                            </div>
                            <div class="cloud-profile-node cloud-profile-node-secondary">
                                <div class="cloud-node-head">
                                    <div class="cloud-node-title">
                                        <span class="cloud-node-logo cloud-node-logo-tiktok">TT</span>
                                        <span>{{ t('cloudStageProfileTwo') }}</span>
                                    </div>
                                    <span class="cloud-node-latency"><i></i>18ms</span>
                                </div>
                                <div class="cloud-node-tags">
                                    <span class="cloud-node-tag-accent">SG Static ISP</span>
                                    <span>AudioBuffer</span>
                                    <span>Fonts Matched</span>
                                </div>
                            </div>
                            <div class="cloud-sandbox-badge">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M12 3.4 5.2 6.1v5.2c0 4.2 2.8 7.5 6.8 9.2 4-1.7 6.8-5 6.8-9.2V6.1L12 3.4Z" />
                                    <path d="m9 11.8 2.1 2.1 4-4.3" />
                                </svg>
                                <span>{{ t('cloudSandboxIsolation') }}</span>
                            </div>
                        </div>
                    </div>

                    <div class="cloud-value-list">
                        <div class="cloud-value-item">
                            <span class="cloud-value-icon">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <circle cx="12" cy="12" r="2.6" />
                                    <circle cx="12" cy="4.8" r="1.7" />
                                    <circle cx="12" cy="19.2" r="1.7" />
                                    <circle cx="5.4" cy="8.4" r="1.7" />
                                    <circle cx="18.6" cy="8.4" r="1.7" />
                                    <circle cx="5.4" cy="15.6" r="1.7" />
                                    <circle cx="18.6" cy="15.6" r="1.7" />
                                    <path d="M10.2 10.4 6.9 9.1" />
                                    <path d="M13.8 10.4 17.1 9.1" />
                                    <path d="M10.2 13.6 6.9 14.9" />
                                    <path d="M13.8 13.6 17.1 14.9" />
                                </svg>
                            </span>
                            <div>
                                <div class="cloud-value-title">{{ t('cloudValueTitleIsolation') }}</div>
                                <div class="cloud-value-desc">{{ t('cloudValueDescIsolation') }}</div>
                            </div>
                        </div>
                        <div class="cloud-value-item">
                            <span class="cloud-value-icon">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M7.2 17.6h9.4a3.9 3.9 0 0 0 .4-7.8A5.4 5.4 0 0 0 6.9 8.4a3.8 3.8 0 0 0 .3 9.2Z" />
                                    <path d="M12 10.6v4.4" />
                                    <path d="m10.3 13.1 1.7 1.7 1.7-1.7" />
                                </svg>
                            </span>
                            <div>
                                <div class="cloud-value-title">{{ t('cloudValueTitleSync') }}</div>
                                <div class="cloud-value-desc">{{ t('cloudValueDescSync') }}</div>
                            </div>
                        </div>
                        <div class="cloud-value-item">
                            <span class="cloud-value-icon">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M12 3.4 5.2 6.1v5.2c0 4.2 2.8 7.5 6.8 9.2 4-1.7 6.8-5 6.8-9.2V6.1L12 3.4Z" />
                                    <path d="M8.9 12.3h2.2l1-2.3 1.6 4.5 1-2.2h2.4" />
                                </svg>
                            </span>
                            <div>
                                <div class="cloud-value-title">{{ t('cloudValueTitleGovernance') }}</div>
                                <div class="cloud-value-desc">{{ t('cloudValueDescGovernance') }}</div>
                            </div>
                        </div>
                    </div>

                    <div class="cloud-brand-footer">
                        <span>{{ t('cloudBrandFooterLicense') }}</span>
                        <span class="cloud-brand-footer-mono">{{ t('cloudBrandFooterEncryption') }}</span>
                    </div>
                </aside>

                <section class="cloud-auth-pane">
                    <div class="cloud-auth-top">
                        <div class="cloud-tab-group">
                            <button type="button" class="cloud-tab" :class="{ active: authMode === 'login' }" @click="switchMode('login')">
                                {{ t('cloudTabLogin') }}
                            </button>
                            <button type="button" class="cloud-tab" :class="{ active: authMode === 'register' }" @click="switchMode('register')">
                                {{ t('cloudTabRegister') }}
                            </button>
                        </div>
                        <button class="cloud-close" type="button" @click="close">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M6.4 6.4l11.2 11.2" />
                                <path d="M17.6 6.4 6.4 17.6" />
                            </svg>
                        </button>
                    </div>

                    <div class="cloud-heading">
                        <h2 class="cloud-heading-title">{{ authMode === 'login' ? t('cloudLoginTitle') : t('cloudRegisterTitle') }}</h2>
                        <p class="cloud-heading-subtitle">{{ authMode === 'login' ? t('cloudLoginSubtitle') : t('cloudRegisterSubtitle') }}</p>
                    </div>

                    <div v-if="message" class="cloud-status" :class="'cloud-status-' + messageTone">
                        <svg v-if="messageTone === 'success'" viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="12" cy="12" r="8.6" />
                            <path d="m8.4 12.2 2.5 2.5 4.7-5.1" />
                        </svg>
                        <svg v-else-if="messageTone === 'error'" viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="12" cy="12" r="8.6" />
                            <path d="M12 7.8v5" />
                            <path d="M12 16.2h.01" />
                        </svg>
                        <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M7.4 18.2h9.3a4.1 4.1 0 0 0 .5-8.2 5.6 5.6 0 0 0-10.7-1.4 4 4 0 0 0 .9 9.6Z" />
                            <path d="m9.6 13.4 1.9 1.9 3.5-3.8" />
                        </svg>
                        <span class="cloud-status-text">{{ message }}</span>
                        <span v-if="messageMeta" class="cloud-status-meta">{{ messageMeta }}</span>
                    </div>

                    <form class="cloud-form" @submit.prevent="submitAuth">
                        <div class="cloud-field">
                            <label class="cloud-label">{{ t('cloudEmail') }}</label>
                            <div class="cloud-input-wrap">
                                <svg class="cloud-input-icon" viewBox="0 0 24 24" aria-hidden="true">
                                    <rect x="3" y="5.2" width="18" height="13.6" rx="2.6" />
                                    <path d="M3.7 7.3 12 12.9l8.3-5.6" />
                                </svg>
                                <input type="email" v-model="email" autocomplete="username" :disabled="busy" :placeholder="t('cloudEmailPlaceholder')">
                            </div>
                        </div>

                        <div class="cloud-field">
                            <label class="cloud-label">{{ t('cloudPassword') }}</label>
                            <div class="cloud-input-wrap cloud-input-wrap-password">
                                <svg class="cloud-input-icon" viewBox="0 0 24 24" aria-hidden="true">
                                    <rect x="4.6" y="10.4" width="14.8" height="9.4" rx="2.4" />
                                    <path d="M8.3 10.4V7.9a3.7 3.7 0 0 1 7.4 0v2.5" />
                                </svg>
                                <input :type="passwordVisible ? 'text' : 'password'" v-model="password" autocomplete="current-password" :disabled="busy" :placeholder="t('cloudPasswordPlaceholder')">
                                <button class="cloud-input-action" type="button" @click="passwordVisible = !passwordVisible">
                                    <svg v-if="passwordVisible" viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M4 4.2 20 20" />
                                        <path d="M9.9 5.5A10.4 10.4 0 0 1 12 5.2c6 0 9.4 6.8 9.4 6.8a17.6 17.6 0 0 1-2.7 3.7" />
                                        <path d="M6.5 7.6A17 17 0 0 0 2.6 12s3.4 6.8 9.4 6.8a9.8 9.8 0 0 0 4-.84" />
                                        <path d="M9.9 10a2.9 2.9 0 0 0 4.1 4.1" />
                                    </svg>
                                    <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M2.6 12S6 5.2 12 5.2 21.4 12 21.4 12 18 18.8 12 18.8 2.6 12 2.6 12Z" />
                                        <circle cx="12" cy="12" r="2.8" />
                                    </svg>
                                </button>
                            </div>
                        </div>

                        <button class="cloud-primary-button" type="submit" :disabled="busy || !email || !password">
                            <span>{{ busy ? t('cloudSubmitting') : (authMode === 'login' ? t('cloudSubmitLogin') : t('cloudSubmitRegister')) }}</span>
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M4.6 12h14" />
                                <path d="m13.2 6.6 5.8 5.4-5.8 5.4" />
                            </svg>
                        </button>
                    </form>

                    <div class="cloud-trust">
                        <svg v-if="secureStorageAvailable" viewBox="0 0 24 24" aria-hidden="true">
                            <rect x="4.6" y="10.4" width="14.8" height="9.4" rx="2.4" />
                            <path d="M8.3 10.4V7.9a3.7 3.7 0 0 1 7.4 0v2.5" />
                        </svg>
                        <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="12" cy="12" r="8.6" />
                            <path d="M12 7.8v5" />
                            <path d="M12 16.2h.01" />
                        </svg>
                        <span>{{ secureStorageAvailable ? t('cloudTrustNotice') : t('cloudSecureStorageOff') }}</span>
                    </div>

                    <div class="cloud-legal">
                        <span>{{ t('cloudLegalNotice') }}</span>
                        <span class="cloud-legal-mono">{{ t('cloudSyncVersionLabel') }}</span>
                    </div>
                </section>
            </template>

            <template v-else>
                <div class="cloud-manage-pane">
                    <div class="cloud-manage-head">
                        <div class="cloud-brand-lockup">
                            <span class="cloud-brand-mark">
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M12 3.6c-4.6 0-8.4 3.8-8.4 8.4v2.2" />
                                    <path d="M20.4 12c0-4.6-3.8-8.4-8.4-8.4" />
                                    <path d="M12 6.6c-3 0-5.4 2.4-5.4 5.4v3.6" />
                                    <path d="M17.4 12c0-3-2.4-5.4-5.4-5.4" />
                                    <path d="M9.6 12c0-1.3 1.1-2.4 2.4-2.4s2.4 1.1 2.4 2.4v4.6" />
                                    <path d="M12 12.2v6.3" />
                                    <path d="M6.7 18.4c.6.9 1.3 1.7 2.1 2.3" />
                                    <path d="M17.3 17.9c-.5 1-1.1 1.8-1.9 2.5" />
                                </svg>
                            </span>
                            <div class="cloud-brand-text">
                                <div class="cloud-brand-line">
                                    <span class="cloud-brand-name">{{ t('cloudAccountTitle') }}</span>
                                </div>
                                <p class="cloud-brand-pane-title">{{ t('cloudBrandPaneTitle') }}</p>
                            </div>
                        </div>
                        <button class="cloud-close" type="button" @click="close">
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M6.4 6.4l11.2 11.2" />
                                <path d="M17.6 6.4 6.4 17.6" />
                            </svg>
                        </button>
                    </div>

                    <div class="cloud-identity">
                        <span class="cloud-avatar">{{ userInitial }}</span>
                        <div class="cloud-identity-text">
                            <div class="cloud-identity-email">{{ userEmail }}</div>
                            <div class="cloud-identity-plan">{{ planName }} · {{ t('cloudExpiresAt') }} {{ expiresText }}</div>
                        </div>
                        <span v-if="planId" class="cloud-plan-badge">{{ planId }}</span>
                        <button class="cloud-ghost-button cloud-logout-button" type="button" :disabled="busy" data-action="logout" @click="submitLogout">
                            {{ t('cloudLogout') }}
                        </button>
                    </div>

                    <div class="cloud-metrics">
                        <div class="cloud-metric">
                            <span class="cloud-metric-value">{{ currentProfileCount }}<i>/{{ maxProfiles }}</i></span>
                            <span class="cloud-metric-label">{{ t('cloudProfileQuota') }}</span>
                        </div>
                        <div class="cloud-metric">
                            <span class="cloud-metric-value">{{ activeDeviceCount }}<i>/{{ maxDevices }}</i></span>
                            <span class="cloud-metric-label">{{ t('cloudDeviceQuota') }}</span>
                        </div>
                    </div>

                    <div class="cloud-tab-group cloud-manage-tabs" role="tablist">
                        <button
                            v-for="tab in visibleAccountTabs"
                            :key="tab.key"
                            type="button"
                            class="cloud-tab"
                            :class="{ active: activeAccountTabKey === tab.key }"
                            :data-account-tab="tab.key"
                            @click="selectAccountTab(tab.key)"
                        >{{ t(tab.labelKey) }}</button>
                    </div>

                    <div class="cloud-tab-panel" :data-active-tab="activeAccountTabKey">
                        <div v-if="activeAccountTabKey === 'upgrade'" class="cloud-section cloud-tab-section" data-tab-panel="upgrade">
                            <div class="cloud-section-head">
                                <span class="cloud-section-title">{{ t('cloudUpgradeTitle') }}</span>
                                <span class="cloud-section-note">{{ t('cloudUpgradeSubtitle') }}</span>
                            </div>
                            <div v-if="isFreeTier" class="cloud-free-tier" data-free-tier="true">
                                <span class="cloud-free-tier-badge">{{ t('pricingUxFreeBadge') }}</span>
                                <div class="cloud-free-tier-copy">
                                    <span class="cloud-free-tier-title">{{ translateWithParams('pricingUxFreeTierTitle', { profiles: freeTierProfileLimit }) }}</span>
                                    <span class="cloud-free-tier-desc">{{ t('pricingUxFreeTierDesc') }}</span>
                                </div>
                            </div>
                            <div class="cloud-quota-guide" data-quota-guide="true">
                                <span class="cloud-quota-guide-main">{{ upgradeQuotaSummary }}</span>
                                <span v-if="recommendedGuideText" class="cloud-quota-guide-sub">{{ recommendedGuideText }}</span>
                            </div>

                            <div v-if="offerDisplayCards.length > 0" class="cloud-offer-grid">
                                <button
                                    v-for="card in offerDisplayCards"
                                    :key="card.offer.id"
                                    type="button"
                                    class="cloud-offer-card"
                                    :class="{
                                        selected: selectedOfferId === card.offer.id,
                                        recommended: recommendedOfferId === card.offer.id,
                                        'current-plan': isCurrentOffer(card.offer),
                                        'yearly-recommended': card.isYearly && card.discountPercent > 0
                                    }"
                                    :disabled="orderBusy"
                                    :data-offer-id="card.offer.id"
                                    :data-billing-cycle="card.billingCycle"
                                    :data-monthly-equivalent-fen="card.monthlyEquivalentFen"
                                    :data-discount-percent="card.discountPercent"
                                    :data-recommended="recommendedOfferId === card.offer.id ? 'true' : 'false'"
                                    :data-current-plan="isCurrentOffer(card.offer) ? 'true' : 'false'"
                                    @click="selectOffer(card.offer.id)"
                                >
                                    <div class="cloud-offer-top">
                                        <span class="cloud-offer-name">{{ card.offer.name }}</span>
                                        <span class="cloud-offer-price">¥{{ formatYuan(card.offer.amountCents) }}</span>
                                    </div>
                                    <div class="cloud-offer-cycle-row">
                                        <span class="cloud-offer-cycle">{{ t(cycleLabelKey(card.billingCycle)) }}</span>
                                        <span v-if="card.discountPercent > 0" class="cloud-offer-save-badge">{{ translateWithParams('pricingUxSavePercentBadge', { percent: card.discountPercent }) }}</span>
                                    </div>
                                    <div class="cloud-offer-monthly">
                                        <span class="cloud-offer-monthly-text">{{ translateWithParams('pricingUxMonthlyEquivalent', { price: formatYuan(card.monthlyEquivalentFen) }) }}</span>
                                        <span v-if="card.isYearly && card.discountPercent > 0" class="cloud-offer-yearly-badge">{{ t('pricingUxYearlyBestTag') }}</span>
                                    </div>
                                    <div v-if="isCurrentOffer(card.offer) || recommendedOfferId === card.offer.id" class="cloud-offer-badges">
                                        <span v-if="isCurrentOffer(card.offer)" class="cloud-offer-tag cloud-offer-tag-current">{{ t('quotaUxCurrentPlanTag') }}</span>
                                        <span v-if="recommendedOfferId === card.offer.id" class="cloud-offer-tag cloud-offer-tag-recommended">{{ t('quotaUxRecommendedTag') }}</span>
                                    </div>
                                    <div class="cloud-offer-meta">
                                        <span>{{ card.offer.days }}{{ t('cloudOfferDaysUnit') }}</span>
                                        <span>{{ card.offer.maxProfiles }}{{ t('cloudOfferProfilesUnit') }}</span>
                                        <span>{{ card.offer.maxDevices }}{{ t('cloudOfferDevicesUnit') }}</span>
                                        <span v-if="card.offer.storageQuotaMb > 0">{{ card.offer.storageQuotaMb }}MB {{ t('cloudOfferSyncUnit') }}</span>
                                    </div>
                                </button>
                            </div>
                            <div v-else class="cloud-empty">{{ t('cloudNoOffers') }}</div>

                            <div v-if="offerDisplayCards.length > 0" class="cloud-checkout-bar">
                                <span v-if="!paymentConfigured" class="cloud-checkout-hint">{{ t('cloudPaymentNotReady') }}</span>
                                <button
                                    type="button"
                                    class="cloud-primary-button cloud-compact-button cloud-pay-button"
                                    :disabled="orderBusy || !paymentConfigured || !selectedOfferId"
                                    data-action="checkout-offer"
                                    @click="startCheckout"
                                >
                                    {{ orderBusy ? t('cloudPayCreating') : t('cloudPayNow') }}
                                </button>
                            </div>

                            <div v-if="activeOrder && activeOrder.status === 'pending'" class="cloud-pending-order" data-pending-order="true">
                                <div class="cloud-pending-head">
                                    <span class="cloud-pending-title">{{ t('cloudPendingOrderTitle') }} · {{ activeOrder.offerName }} · ¥{{ formatYuan(activeOrder.amountCents) }}</span>
                                    <span class="cloud-pending-no">{{ t('cloudOrderNoLabel') }}: {{ activeOrder.orderNo }}</span>
                                </div>
                                <div class="cloud-pending-actions">
                                    <button type="button" class="cloud-ghost-button" :disabled="orderBusy || checkoutOpening" @click="reopenActiveCheckout">
                                        {{ t('cloudReopenCashier') }}
                                    </button>
                                    <button type="button" class="cloud-primary-button cloud-compact-button" :disabled="checkingOrder" data-action="verify-paid" @click="verifyOrderNow">
                                        {{ t('cloudPaidCheckNow') }}
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div v-else-if="activeAccountTabKey === 'orders' && ordersSupported" class="cloud-section cloud-tab-section" data-tab-panel="orders">
                            <div class="cloud-section-head">
                                <span class="cloud-section-title">{{ t('cloudOrdersTitle') }}</span>
                                <button class="cloud-ghost-button" type="button" :disabled="ordersLoading" @click="refreshOrdersManually">
                                    {{ t('cloudOrdersRefresh') }}
                                </button>
                            </div>
                            <div class="cloud-order-list" data-orders-list="true">
                                <div v-if="recentOrders.length === 0" class="cloud-empty">{{ t('cloudOrdersEmpty') }}</div>
                                <div v-for="order in recentOrders" :key="order.orderNo" class="cloud-order-row" :data-order-no="order.orderNo">
                                    <div class="cloud-order-main">
                                        <div class="cloud-order-head">
                                            <span class="cloud-order-name">{{ order.offerName || order.planId }}</span>
                                            <span class="cloud-order-status" :class="'cloud-order-status-' + orderStatusTone(order)">{{ orderStatusText(order) }}</span>
                                        </div>
                                        <div class="cloud-order-meta">
                                            <span class="cloud-order-no">{{ order.orderNo }}</span>
                                            <span class="cloud-order-amount">¥{{ formatYuan(order.amountCents) }}</span>
                                            <span>{{ formatOrderTime(order.createdAt) }}</span>
                                        </div>
                                        <div v-if="order.status === 'pending' && order.expiresAt" class="cloud-order-expiry">
                                            {{ translateWithParams('cloudOrderExpiresAt', { time: formatOrderTime(order.expiresAt) }) }}
                                        </div>
                                    </div>
                                    <div v-if="order.status === 'pending'" class="cloud-order-actions">
                                        <button type="button" class="cloud-ghost-button" :disabled="orderBusy || checkoutOpening" @click="openOrderCheckoutUrl(order.checkoutUrl)">
                                            {{ t('cloudOrderReopenCheckout') }}
                                        </button>
                                        <button type="button" class="cloud-primary-button cloud-compact-button" :disabled="checkingOrder" @click="verifyOrderStatus(order.orderNo)">
                                            {{ t('cloudOrderVerifyPaid') }}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div v-else-if="activeAccountTabKey === 'redeem'" class="cloud-section cloud-tab-section" data-tab-panel="redeem">
                            <div class="cloud-section-title">{{ t('cloudRedeem') }}</div>
                            <div class="cloud-inline-row">
                                <input type="text" v-model="redeemCode" :disabled="busy" :placeholder="t('cloudRedeemPlaceholder')">
                                <button class="cloud-primary-button cloud-compact-button" type="button" :disabled="busy || !redeemCode" @click="submitRedeem">
                                    {{ t('cloudRedeem') }}
                                </button>
                            </div>
                        </div>

                        <div v-else-if="activeAccountTabKey === 'devices'" class="cloud-section cloud-tab-section" data-tab-panel="devices">
                            <div class="cloud-section-head">
                                <span class="cloud-section-title">{{ t('cloudDevices') }}</span>
                                <div class="cloud-section-tools">
                                    <button class="cloud-ghost-button" type="button" :disabled="busy" @click="reloadDevices">
                                        {{ t('cloudRefreshDevices') }}
                                    </button>
                                    <button class="cloud-ghost-button" type="button" :disabled="busy" @click="refreshEntitlement">
                                        {{ t('cloudRefreshEntitlement') }}
                                    </button>
                                </div>
                            </div>
                            <div class="cloud-device-list">
                                <div v-if="activeDevices.length === 0" class="cloud-empty">{{ t('cloudNoDevices') }}</div>
                                <div v-for="device in activeDevices" :key="device.deviceId" class="cloud-device-row">
                                    <div class="cloud-device-meta">
                                        <div class="cloud-device-name">
                                            {{ device.deviceName || device.deviceId }}
                                            <span v-if="device.deviceId === deviceId" class="cloud-current-tag">{{ t('cloudCurrentDevice') }}</span>
                                        </div>
                                        <div class="cloud-device-sub">{{ device.os }} · {{ device.deviceId }}</div>
                                    </div>
                                    <button class="cloud-ghost-button cloud-danger-button" type="button" :disabled="busy" @click="confirmRevoke(device)">
                                        {{ t('cloudRevoke') }}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div v-if="message" class="cloud-status" :class="'cloud-status-' + messageTone">
                        <svg v-if="messageTone === 'success'" viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="12" cy="12" r="8.6" />
                            <path d="m8.4 12.2 2.5 2.5 4.7-5.1" />
                        </svg>
                        <svg v-else-if="messageTone === 'error'" viewBox="0 0 24 24" aria-hidden="true">
                            <circle cx="12" cy="12" r="8.6" />
                            <path d="M12 7.8v5" />
                            <path d="M12 16.2h.01" />
                        </svg>
                        <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M7.4 18.2h9.3a4.1 4.1 0 0 0 .5-8.2 5.6 5.6 0 0 0-10.7-1.4 4 4 0 0 0 .9 9.6Z" />
                            <path d="m9.6 13.4 1.9 1.9 3.5-3.8" />
                        </svg>
                        <span class="cloud-status-text">{{ message }}</span>
                        <span v-if="messageMeta" class="cloud-status-meta">{{ messageMeta }}</span>
                    </div>

                    <div class="cloud-trust">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <rect x="4.6" y="10.4" width="14.8" height="9.4" rx="2.4" />
                            <path d="M8.3 10.4V7.9a3.7 3.7 0 0 1 7.4 0v2.5" />
                        </svg>
                        <span>{{ t('cloudTrustNotice') }}</span>
                    </div>
                </div>
            </template>
        </div>
    </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { buildQuotaSummaryText, pickRecommendedOffer } from '../utils/cloudGuard';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();

const t = (key) => window.t ? window.t(key) : key;

const translateWithParams = (key, params) => {
    let text = String(t(key));
    Object.entries(params || {}).forEach(([name, value]) => {
        text = text.split(`{${name}}`).join(String(value));
    });
    return text;
};

const authMode = ref('login');
const email = ref('');
const password = ref('');
const passwordVisible = ref(false);
const redeemCode = ref('');
const selectedOfferId = ref('');
const activeAccountTab = ref('upgrade');
const pendingRecommendedOfferId = ref('');
const checkingOrder = ref(false);
const ordersLoading = ref(false);
const checkoutOpening = ref(false);
const message = ref('');
const messageTone = ref('info');
const messageMeta = ref('');
let unsubscribeStateChange = null;
let orderPollTimer = null;
let orderPollAttempts = 0;
let orderPollSessionId = 0;
let orderPollInFlight = false;
const MAXIMUM_ORDER_POLL_ATTEMPTS = 60;
const MAXIMUM_VISIBLE_ORDERS = 8;

const busy = computed(() => cloudAuthStore.busy);
const orderBusy = computed(() => cloudAuthStore.orderBusy);
const isLoggedIn = computed(() => cloudAuthStore.isLoggedIn);
const offers = computed(() => cloudAuthStore.offers);
const paymentConfigured = computed(() => cloudAuthStore.paymentConfigured);
const activeOrder = computed(() => cloudAuthStore.activeOrder);
const ordersSupported = computed(() => cloudAuthStore.ordersSupported);
const recentOrders = computed(() => cloudAuthStore.orders.slice(0, MAXIMUM_VISIBLE_ORDERS));
const planName = computed(() => cloudAuthStore.planName);
const planId = computed(() => cloudAuthStore.state.entitlement?.planId || '');
const maxProfiles = computed(() => cloudAuthStore.maxProfiles);
const freeTierProfileLimit = computed(() => {
    const currentMaxProfiles = Number(maxProfiles.value);
    return Number.isFinite(currentMaxProfiles) && currentMaxProfiles > 0 ? currentMaxProfiles : 3;
});
const isFreeTier = computed(() => {
    const currentPlanId = String(planId.value || 'free').toLowerCase();
    return currentPlanId === 'free';
});
const maxDevices = computed(() => cloudAuthStore.maxDevices);
const activeDeviceCount = computed(() => Number(cloudAuthStore.state.activeDeviceCount ?? 0));
const deviceId = computed(() => cloudAuthStore.state.deviceId || '');
const userEmail = computed(() => cloudAuthStore.state.user?.email || '');
const userInitial = computed(() => (userEmail.value.charAt(0) || 'W').toUpperCase());
const secureStorageAvailable = computed(() => cloudAuthStore.state.secureStorageAvailable !== false);
const currentProfileCount = computed(() => profileStore.profiles.length);
const activeDevices = computed(() => cloudAuthStore.devices.filter((device) => device.revoked !== true));

const visibleAccountTabs = computed(() => {
    const tabs = [
        { key: 'upgrade', labelKey: 'quotaUxTabUpgrade' },
        { key: 'orders', labelKey: 'quotaUxTabOrders' },
        { key: 'redeem', labelKey: 'quotaUxTabRedeem' },
        { key: 'devices', labelKey: 'quotaUxTabDevices' }
    ];
    return tabs.filter((tab) => tab.key !== 'orders' || ordersSupported.value);
});

const activeAccountTabKey = computed(() => {
    if (activeAccountTab.value === 'orders' && !ordersSupported.value) return 'upgrade';
    const supportedKeys = visibleAccountTabs.value.map((tab) => tab.key);
    return supportedKeys.includes(activeAccountTab.value) ? activeAccountTab.value : 'upgrade';
});

const upgradeRequiredProfiles = computed(() => {
    const currentLimit = maxProfiles.value > 0 ? maxProfiles.value : currentProfileCount.value;
    return Math.max(currentProfileCount.value + 1, currentLimit + 1);
});

const recommendedOffer = computed(() => {
    const explicitOffer = pendingRecommendedOfferId.value
        ? offers.value.find((offer) => offer.id === pendingRecommendedOfferId.value)
        : null;
    if (explicitOffer) return explicitOffer;
    return pickRecommendedOffer(offers.value, upgradeRequiredProfiles.value);
});

const recommendedOfferId = computed(() => recommendedOffer.value?.id || '');

const upgradeQuotaSummary = computed(() => buildQuotaSummaryText(
    currentProfileCount.value,
    maxProfiles.value,
    recommendedOffer.value?.maxProfiles || 0
));

const recommendedGuideText = computed(() => {
    if (!recommendedOffer.value) return '';
    return translateWithParams('quotaUxRecommendedOffer', {
        plan: recommendedOffer.value.name,
        target: recommendedOffer.value.maxProfiles
    });
});

function resolveOfferBillingCycle(offer) {
    const providedCycle = String(offer?.billingCycle || '').toLowerCase();
    if (providedCycle === 'monthly' || providedCycle === 'quarterly' || providedCycle === 'yearly') return providedCycle;
    const offerId = String(offer?.id || '').toLowerCase();
    if (offerId.endsWith('_yearly')) return 'yearly';
    if (offerId.endsWith('_quarterly')) return 'quarterly';
    if (offerId.endsWith('_monthly')) return 'monthly';
    const days = Number(offer?.days || 0);
    if (days >= 300) return 'yearly';
    if (days >= 60) return 'quarterly';
    return 'monthly';
}

function resolveOfferMonthlyEquivalentFen(offer) {
    const providedFen = Number(offer?.monthlyEquivalentFen);
    if (Number.isFinite(providedFen) && providedFen > 0) return Math.round(providedFen);
    const amountCents = Number(offer?.amountCents || 0);
    const days = Number(offer?.days || 0);
    if (!Number.isFinite(amountCents) || amountCents <= 0 || !Number.isFinite(days) || days <= 0) return 0;
    return Math.round((amountCents * 30) / days);
}

function cycleLabelKey(billingCycle) {
    if (billingCycle === 'yearly') return 'pricingUxCycleYearly';
    if (billingCycle === 'quarterly') return 'pricingUxCycleQuarterly';
    return 'pricingUxCycleMonthly';
}

const offerDisplayCards = computed(() => {
    const preparedCards = (offers.value || []).map((offer) => ({
        offer,
        billingCycle: resolveOfferBillingCycle(offer),
        monthlyEquivalentFen: resolveOfferMonthlyEquivalentFen(offer)
    }));
    const monthlyBaselineByPlan = {};
    preparedCards.forEach((card) => {
        if (card.billingCycle !== 'monthly') return;
        const planKey = String(card.offer?.planId || '');
        if (!Object.prototype.hasOwnProperty.call(monthlyBaselineByPlan, planKey)) {
            monthlyBaselineByPlan[planKey] = card.monthlyEquivalentFen;
        }
    });
    return preparedCards.map((card) => {
        const planKey = String(card.offer?.planId || '');
        const monthlyBaselineFen = monthlyBaselineByPlan[planKey] || card.monthlyEquivalentFen;
        const providedDiscount = Number(card.offer?.discountPercent);
        let discountPercent = 0;
        if (card.offer?.discountPercent !== undefined && card.offer?.discountPercent !== null && Number.isFinite(providedDiscount)) {
            discountPercent = Math.max(0, Math.round(providedDiscount));
        } else if (card.billingCycle !== 'monthly' && monthlyBaselineFen > 0 && card.monthlyEquivalentFen < monthlyBaselineFen) {
            discountPercent = Math.max(0, Math.round(((monthlyBaselineFen - card.monthlyEquivalentFen) * 100) / monthlyBaselineFen));
        }
        return {
            ...card,
            discountPercent,
            isYearly: card.billingCycle === 'yearly'
        };
    });
});

function isCurrentOffer(offer) {
    if (!offer) return false;
    if (planId.value) return offer.planId === planId.value;
    return Number(offer.maxProfiles) === maxProfiles.value;
}

function selectAccountTab(tabKey) {
    if (tabKey === 'orders' && !ordersSupported.value) {
        activeAccountTab.value = 'upgrade';
        return;
    }
    activeAccountTab.value = tabKey;
}

const expiresText = computed(() => {
    const expiresAt = cloudAuthStore.state.entitlement?.expiresAt ?? cloudAuthStore.state.subscription?.expiresAt;
    if (!expiresAt) return t('cloudNeverExpires');
    return new Date(Number(expiresAt) * 1000).toLocaleString();
});

function setMessage(text, tone, meta) {
    message.value = text || '';
    messageTone.value = tone || 'info';
    messageMeta.value = meta || '';
}

function close() {
    uiStore.cloudAccountModalVisible = false;
}

function switchMode(mode) {
    authMode.value = mode;
    passwordVisible.value = false;
    setMessage('', 'info');
}

function formatYuan(amountCents) {
    return (Number(amountCents || 0) / 100).toFixed(2);
}

function formatOrderTime(value) {
    if (value === null || value === undefined || value === '') return '';
    const textValue = String(value).trim();
    const numericValue = Number(value);
    const dateValue = Number.isFinite(numericValue) && /^\d+(?:\.\d+)?$/.test(textValue)
        ? new Date(numericValue < 1e12 ? numericValue * 1000 : numericValue)
        : new Date(textValue);
    if (Number.isNaN(dateValue.getTime())) return textValue;
    return dateValue.toLocaleString();
}

function orderStatusTone(order) {
    if (order?.status === 'paid') return 'paid';
    if (order?.status === 'cancelled') return order?.closeReason === 'expired' ? 'expired' : 'cancelled';
    return 'pending';
}

function orderStatusText(order) {
    return t({
        paid: 'cloudOrderStatusPaid',
        expired: 'cloudOrderStatusExpired',
        cancelled: 'cloudOrderStatusCancelled',
        pending: 'cloudOrderStatusPending'
    }[orderStatusTone(order)]);
}

function orderCloseMessage(order) {
    return order?.closeReason === 'expired'
        ? t('cloudOrderCloseReasonExpired')
        : t('cloudOrderCloseReasonAdmin');
}

function selectOffer(offerId) {
    selectedOfferId.value = offerId;
}

function stopOrderPolling() {
    orderPollSessionId += 1;
    if (orderPollTimer) {
        clearInterval(orderPollTimer);
        orderPollTimer = null;
    }
    orderPollAttempts = 0;
    orderPollInFlight = false;
}

function startOrderPolling(orderNo) {
    stopOrderPolling();
    if (!orderNo) return;
    const pollSessionId = orderPollSessionId;
    orderPollTimer = setInterval(async () => {
        if (pollSessionId !== orderPollSessionId) return;
        if (!uiStore.cloudAccountModalVisible || !isLoggedIn.value) {
            stopOrderPolling();
            return;
        }
        if (orderPollInFlight) return;
        orderPollInFlight = true;
        orderPollAttempts += 1;
        let pollResult;
        try {
            pollResult = await cloudAuthStore.getOrder(orderNo);
        } finally {
            if (pollSessionId === orderPollSessionId) orderPollInFlight = false;
        }
        if (pollSessionId !== orderPollSessionId) return;
        if (pollResult.ok) {
            const latestOrder = pollResult.data?.order;
            if (latestOrder?.status === 'paid') {
                stopOrderPolling();
                const ordersRefresh = await cloudAuthStore.loadOrders();
                if (!isLoggedIn.value || ordersRefresh.error?.code === 'SESSION_CHANGED') return;
                await cloudAuthStore.loadDevices();
                if (!isLoggedIn.value) return;
                setMessage(t('cloudOrderPaidSuccess'), 'success');
                resumeOrderPollingIfNeeded();
                return;
            }
            if (latestOrder?.status === 'cancelled') {
                stopOrderPolling();
                const ordersRefresh = await cloudAuthStore.loadOrders();
                if (!isLoggedIn.value || ordersRefresh.error?.code === 'SESSION_CHANGED') return;
                setMessage(orderCloseMessage(latestOrder), 'error');
                resumeOrderPollingIfNeeded();
                return;
            }
        } else if (pollResult.error?.code === 'NOT_FOUND') {
            stopOrderPolling();
            return;
        }
        if (orderPollAttempts >= MAXIMUM_ORDER_POLL_ATTEMPTS) {
            stopOrderPolling();
            setMessage(t('cloudOrderPollTimeout'), 'info');
        }
    }, 3000);
}

function resumeOrderPollingIfNeeded() {
    if (!uiStore.cloudAccountModalVisible || !isLoggedIn.value) {
        stopOrderPolling();
        return;
    }
    if (activeOrder.value?.status === 'pending' && activeOrder.value.orderNo) {
        startOrderPolling(activeOrder.value.orderNo);
        return;
    }
    stopOrderPolling();
}

async function loadAvailableOffers() {
    const result = await cloudAuthStore.loadPlans();
    if (!result.ok) return;
    const list = cloudAuthStore.offers;
    if (list.length === 0) return;
    const explicitOffer = pendingRecommendedOfferId.value
        ? list.find((item) => item.id === pendingRecommendedOfferId.value)
        : null;
    const nextRecommended = explicitOffer || pickRecommendedOffer(list, upgradeRequiredProfiles.value);
    if (nextRecommended) {
        selectedOfferId.value = nextRecommended.id;
        return;
    }
    if (!selectedOfferId.value || !list.some((item) => item.id === selectedOfferId.value)) {
        selectedOfferId.value = list[0].id;
    }
}

async function startCheckout() {
    if (!selectedOfferId.value || orderBusy.value) return;
    const createResult = await cloudAuthStore.createOrder(selectedOfferId.value);
    if (!isLoggedIn.value || createResult.error?.code === 'SESSION_CHANGED') return;
    if (!createResult.ok || !createResult.data?.order) {
        setMessage(createResult.error?.message || '创建订单失败', 'error');
        return;
    }
    const order = createResult.data.order;
    const openResult = await cloudAuthStore.openCheckoutUrl(order.checkoutUrl);
    if (!isLoggedIn.value) return;
    if (!openResult.ok) {
        setMessage(openResult.error?.message || '打开收银台失败', 'error');
    } else {
        setMessage(t('cloudCheckoutOpened'), 'info');
    }
    if (uiStore.cloudAccountModalVisible) startOrderPolling(order.orderNo);
}

async function openOrderCheckoutUrl(url) {
    if (checkoutOpening.value || !url) return;
    checkoutOpening.value = true;
    try {
        const openResult = await cloudAuthStore.openCheckoutUrl(url);
        if (!openResult.ok) {
            setMessage(openResult.error?.message || '打开收银台失败', 'error');
            return;
        }
        setMessage(t('cloudCheckoutOpened'), 'info');
    } finally {
        checkoutOpening.value = false;
    }
}

async function reopenActiveCheckout() {
    await openOrderCheckoutUrl(activeOrder.value?.checkoutUrl);
}

async function verifyOrderStatus(orderNo) {
    if (!orderNo || checkingOrder.value) return;
    checkingOrder.value = true;
    try {
        const result = await cloudAuthStore.getOrder(orderNo);
        if (!isLoggedIn.value) return;
        if (!result.ok) {
            if (result.error?.code !== 'SESSION_CHANGED') {
                setMessage(result.error?.message || '查询订单失败', 'error');
            }
            return;
        }
        const latestOrder = result.data?.order;
        if (latestOrder?.status === 'paid' || latestOrder?.status === 'cancelled') {
            stopOrderPolling();
        }
        const ordersResult = await cloudAuthStore.loadOrders();
        if (!isLoggedIn.value || ordersResult.error?.code === 'SESSION_CHANGED') return;
        if (latestOrder?.status === 'paid') {
            await cloudAuthStore.loadDevices();
            if (!isLoggedIn.value) return;
            setMessage(t('cloudOrderPaidSuccess'), 'success');
            resumeOrderPollingIfNeeded();
            return;
        }
        if (latestOrder?.status === 'cancelled') {
            setMessage(orderCloseMessage(latestOrder), 'error');
            resumeOrderPollingIfNeeded();
            return;
        }
        if (!ordersResult.ok) {
            setMessage(ordersResult.error?.message || '获取订单失败', 'error');
            resumeOrderPollingIfNeeded();
            return;
        }
        resumeOrderPollingIfNeeded();
        setMessage(t('cloudOrderStillPending'), 'info');
    } finally {
        checkingOrder.value = false;
    }
}

async function verifyOrderNow() {
    await verifyOrderStatus(activeOrder.value?.orderNo);
}

async function refreshOrdersManually() {
    if (ordersLoading.value) return;
    ordersLoading.value = true;
    try {
        const result = await cloudAuthStore.loadOrders();
        if (!isLoggedIn.value || result.error?.code === 'SESSION_CHANGED') return;
        if (!result.ok) {
            setMessage(result.error?.message || '获取订单失败', 'error');
            return;
        }
        resumeOrderPollingIfNeeded();
    } finally {
        ordersLoading.value = false;
    }
}

async function submitAuth() {
    if (busy.value) return;
    const action = authMode.value === 'login' ? cloudAuthStore.login : cloudAuthStore.register;
    const result = await action(email.value.trim(), password.value);
    if (!result.ok) {
        setMessage(result.error.message, 'error');
        return;
    }
    password.value = '';
    setMessage(authMode.value === 'login' ? t('cloudLoginSuccess') : t('cloudRegisterSuccess'), 'success');
    await Promise.all([
        cloudAuthStore.loadDevices(),
        loadAvailableOffers(),
        cloudAuthStore.loadOrders()
    ]);
    resumeOrderPollingIfNeeded();
}

async function submitRedeem() {
    const result = await cloudAuthStore.redeemCode(redeemCode.value.trim());
    if (!result.ok) {
        setMessage(result.error.message, 'error');
        return;
    }
    redeemCode.value = '';
    setMessage(t('cloudRedeemSuccess'), 'success');
}

async function submitLogout() {
    stopOrderPolling();
    await cloudAuthStore.logout();
    setMessage(t('cloudLoggedOut'), 'info');
}

async function refreshEntitlement() {
    const result = await cloudAuthStore.refreshSession();
    if (!result.ok) {
        setMessage(result.error.message, 'error');
        return;
    }
    await cloudAuthStore.loadDevices();
    setMessage(t('cloudRefreshDone'), 'success');
}

async function reloadDevices() {
    await cloudAuthStore.loadDevices();
}

function confirmRevoke(device) {
    uiStore.showConfirm(t('cloudRevokeConfirm'), async () => {
        const result = await cloudAuthStore.revokeDevice(device.deviceId);
        if (!result.ok) {
            setMessage(result.error.message, 'error');
            return;
        }
        setMessage(device.deviceId === deviceId.value ? t('cloudRevokedCurrent') : t('cloudRevokedDevice'), 'success');
    });
}

async function syncFromStore() {
    if (!isLoggedIn.value) {
        stopOrderPolling();
        return;
    }
    await Promise.all([
        cloudAuthStore.loadDevices(),
        loadAvailableOffers(),
        cloudAuthStore.loadOrders()
    ]);
    if (!uiStore.cloudAccountModalVisible || !isLoggedIn.value) {
        stopOrderPolling();
        return;
    }
    resumeOrderPollingIfNeeded();
}

watch(isLoggedIn, (loggedIn) => {
    if (!loggedIn) stopOrderPolling();
});

watch(() => uiStore.cloudAccountModalVisible, async (visible) => {
    if (!visible) {
        stopOrderPolling();
        return;
    }
    setMessage('', 'info');
    passwordVisible.value = false;
    const requestedTab = cloudAuthStore.accountModalTargetTab;
    pendingRecommendedOfferId.value = cloudAuthStore.accountModalRecommendedOfferId || '';
    activeAccountTab.value = requestedTab || 'upgrade';
    selectedOfferId.value = '';
    cloudAuthStore.clearAccountModalTarget();
    await cloudAuthStore.refreshState();
    await syncFromStore();
});

onMounted(() => {
    unsubscribeStateChange = cloudAuthStore.subscribeStateChanges(() => { });
    cloudAuthStore.refreshState().catch(() => { });
});

onUnmounted(() => {
    stopOrderPolling();
    if (unsubscribeStateChange) unsubscribeStateChange();
});
</script>

<style scoped>
#cloudAccountModal.cloud-overlay {
    background: rgba(15, 23, 42, 0.32);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
    padding: 24px;
}

#cloudAccountModal button::before {
    display: none;
}

#cloudAccountModal button {
    box-sizing: border-box;
    padding: 0;
    border: none;
    box-shadow: none;
    filter: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    text-transform: none;
    font-family: inherit;
    letter-spacing: normal;
}

.cloud-card {
    position: relative;
    display: flex;
    width: 920px;
    max-width: 100%;
    min-height: 566px;
    max-height: 90vh;
    box-sizing: border-box;
    border-radius: 14px;
    background: #FFFFFF;
    border: 1px solid #E5E8EF;
    box-shadow: 0 20px 60px rgba(15, 23, 42, 0.12);
    overflow: hidden;
}

.cloud-card-manage {
    display: block;
    width: 620px;
    min-height: 0;
}

.cloud-brand-pane {
    position: relative;
    width: 44%;
    flex-shrink: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 18px;
    padding: 28px 26px 20px;
    background: #F5F7FA;
    border-right: 1px solid #E5E8EF;
    overflow: hidden;
}

.cloud-brand-pane::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
        linear-gradient(to right, #E2E8F0 1px, transparent 1px),
        linear-gradient(to bottom, #E2E8F0 1px, transparent 1px);
    background-size: 24px 24px;
    opacity: 0.4;
    pointer-events: none;
}

.cloud-brand-top,
.cloud-value-list,
.cloud-brand-footer {
    position: relative;
    z-index: 1;
}

.cloud-brand-lockup {
    display: flex;
    align-items: center;
    gap: 10px;
}

.cloud-brand-mark {
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: #2468F2;
    box-shadow: 0 6px 14px rgba(36, 104, 242, 0.22);
}

.cloud-brand-mark svg {
    width: 19px;
    height: 19px;
    fill: none;
    stroke: #FFFFFF;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.cloud-brand-text {
    min-width: 0;
}

.cloud-brand-line {
    display: flex;
    align-items: center;
    gap: 6px;
}

.cloud-brand-name {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: -0.2px;
    color: #0F172A;
    white-space: nowrap;
}

.cloud-brand-badge {
    padding: 2px 6px;
    border-radius: 4px;
    background: rgba(36, 104, 242, 0.1);
    color: #2468F2;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.6px;
    white-space: nowrap;
    flex-shrink: 0;
}

.cloud-brand-pane-title {
    margin: 4px 0 0;
    font-size: 10.5px;
    color: #64748B;
}

.cloud-engine-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    margin-top: 14px;
    padding: 4px 10px;
    border-radius: 999px;
    background: #FFFFFF;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.07);
    font-size: 10.5px;
    color: #475569;
    align-self: flex-start;
}

.cloud-engine-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #10B981;
    box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.16);
}

.cloud-profile-stage {
    position: relative;
    height: 178px;
    margin-top: 16px;
}

.cloud-profile-node {
    position: absolute;
    width: 88%;
    box-sizing: border-box;
    padding: 10px 11px;
    border-radius: 9px;
    background: #FFFFFF;
    box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
}

.cloud-profile-node-primary {
    top: 0;
    left: 0;
    transform: rotate(-1deg);
}

.cloud-profile-node-secondary {
    top: 72px;
    right: 0;
    transform: rotate(1deg);
    box-shadow: 0 10px 22px rgba(15, 23, 42, 0.1);
}

.cloud-node-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
}

.cloud-node-title {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    font-size: 11px;
    font-weight: 600;
    color: #1E293B;
}

.cloud-node-title span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-node-logo {
    width: 19px;
    height: 19px;
    flex-shrink: 0;
    border-radius: 5px;
    display: grid;
    place-items: center;
    font-size: 10px;
    font-weight: 800;
}

.cloud-node-logo-amazon {
    background: rgba(245, 158, 11, 0.12);
    color: #B45309;
}

.cloud-node-logo-tiktok {
    background: #0F172A;
    color: #FFFFFF;
    font-size: 8px;
}

.cloud-node-latency {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    padding: 2px 6px;
    border-radius: 4px;
    background: #ECFDF5;
    color: #059669;
    font-size: 9.5px;
    font-weight: 600;
}

.cloud-node-latency i {
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: #10B981;
}

.cloud-node-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}

.cloud-node-tags span {
    padding: 2px 6px;
    border-radius: 4px;
    background: #F1F5F9;
    color: #475569;
    font-size: 9px;
}

.cloud-node-tags .cloud-node-tag-accent {
    background: #EFF6FF;
    color: #2468F2;
    font-weight: 500;
}

.cloud-sandbox-badge {
    position: absolute;
    left: 6px;
    bottom: 4px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: 8px;
    background: #0F172A;
    color: #FFFFFF;
    font-size: 10px;
    font-weight: 500;
    box-shadow: 0 8px 18px rgba(15, 23, 42, 0.24);
    transform: rotate(-2deg);
}

.cloud-sandbox-badge svg {
    width: 13px;
    height: 13px;
    fill: none;
    stroke: #34D399;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.cloud-value-list {
    display: flex;
    flex-direction: column;
    gap: 13px;
}

.cloud-value-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
}

.cloud-value-icon {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
    border-radius: 7px;
    display: grid;
    place-items: center;
    background: #FFFFFF;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.07);
}

.cloud-value-icon svg {
    width: 15px;
    height: 15px;
    fill: none;
    stroke: #2468F2;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.cloud-value-title {
    font-size: 11.5px;
    font-weight: 600;
    color: #1E293B;
}

.cloud-value-desc {
    margin-top: 2px;
    font-size: 10.5px;
    line-height: 1.45;
    color: #64748B;
}

.cloud-brand-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: auto;
    padding-top: 12px;
    font-size: 9.5px;
    color: #94A3B8;
}

.cloud-brand-footer-mono {
    font-family: 'Cascadia Mono', 'Consolas', monospace;
}

.cloud-auth-pane {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    padding: 26px 30px 20px;
    background: #FFFFFF;
    overflow-y: auto;
}

.cloud-auth-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 20px;
}

.cloud-tab-group {
    display: inline-flex;
    gap: 4px;
    padding: 4px;
    border-radius: 8px;
    background: #F1F5F9;
}

#cloudAccountModal .cloud-tab {
    height: 30px;
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: #64748B;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}

#cloudAccountModal .cloud-tab:hover {
    color: #334155;
    box-shadow: none;
}

#cloudAccountModal .cloud-tab.active {
    background: #FFFFFF;
    color: #2468F2;
    font-weight: 700;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

#cloudAccountModal .cloud-close {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
    border-radius: 6px;
    background: transparent;
    color: #94A3B8;
    cursor: pointer;
    display: grid;
    place-items: center;
    transition: background 0.16s ease, color 0.16s ease;
}

#cloudAccountModal .cloud-close svg {
    width: 13px;
    height: 13px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.9;
    stroke-linecap: round;
}

#cloudAccountModal .cloud-close:hover {
    background: #F1F5F9;
    color: #475569;
    box-shadow: none;
}

.cloud-heading {
    margin-bottom: 16px;
}

.cloud-heading-title {
    margin: 0;
    font-size: 19px;
    font-weight: 700;
    letter-spacing: -0.3px;
    color: #0F172A;
}

.cloud-heading-subtitle {
    margin: 6px 0 0;
    font-size: 11.5px;
    line-height: 1.5;
    color: #64748B;
}

.cloud-status {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 15px;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid transparent;
    font-size: 11px;
    line-height: 1.45;
}

.cloud-status svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.cloud-status-text {
    flex: 1;
    min-width: 0;
}

.cloud-status-meta {
    flex-shrink: 0;
    font-family: 'Cascadia Mono', 'Consolas', monospace;
    font-size: 9.5px;
    opacity: 0.72;
}

.cloud-status-info {
    background: #EFF6FF;
    border-color: #DBEAFE;
    color: #1D4ED8;
}

.cloud-status-success {
    background: #ECFDF5;
    border-color: #D1FAE5;
    color: #047857;
}

.cloud-status-error {
    background: #FEF2F2;
    border-color: #FEE2E2;
    color: #B91C1C;
}

.cloud-form {
    display: flex;
    flex-direction: column;
    gap: 13px;
}

.cloud-field {
    display: flex;
    flex-direction: column;
}

.cloud-label {
    display: block;
    margin-bottom: 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: #334155;
}

.cloud-input-wrap {
    position: relative;
    display: flex;
    align-items: center;
}

.cloud-input-icon {
    position: absolute;
    left: 11px;
    width: 15px;
    height: 15px;
    pointer-events: none;
    fill: none;
    stroke: #94A3B8;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
}

#cloudAccountModal .cloud-input-wrap input {
    width: 100%;
    height: 44px;
    margin: 0;
    padding: 0 12px 0 34px;
    box-sizing: border-box;
    border: 1px solid #E5E8EF;
    border-radius: 8px;
    background: #F7F8FA;
    color: #0F172A;
    font-size: 12.5px;
    outline: none;
    transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

#cloudAccountModal .cloud-input-wrap input::placeholder {
    color: #94A3B8;
}

#cloudAccountModal .cloud-input-wrap input:hover:not(:disabled) {
    background: #F1F5F9;
}

#cloudAccountModal .cloud-input-wrap input:focus {
    background: #FFFFFF;
    border-color: #2468F2;
    box-shadow: 0 0 0 3px rgba(36, 104, 242, 0.12);
}

#cloudAccountModal .cloud-input-wrap input:disabled {
    opacity: 0.6;
}

.cloud-input-wrap-password input {
    padding-right: 40px;
}

#cloudAccountModal .cloud-input-action {
    position: absolute;
    right: 6px;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    background: transparent;
    color: #94A3B8;
    cursor: pointer;
    display: grid;
    place-items: center;
    transition: background 0.16s ease, color 0.16s ease;
}

#cloudAccountModal .cloud-input-action svg {
    width: 15px;
    height: 15px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
}

#cloudAccountModal .cloud-input-action:hover {
    background: #F1F5F9;
    color: #475569;
    box-shadow: none;
}

#cloudAccountModal .cloud-primary-button {
    width: 100%;
    height: 42px;
    margin-top: 2px;
    border-radius: 8px;
    background: #2468F2;
    color: #FFFFFF;
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: 0.2px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    box-shadow: 0 4px 14px rgba(36, 104, 242, 0.25);
    transition: background 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;
}

#cloudAccountModal .cloud-primary-button svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
}

#cloudAccountModal .cloud-primary-button:hover:not(:disabled) {
    background: #1D56D8;
    box-shadow: 0 6px 18px rgba(36, 104, 242, 0.3);
    transform: none;
}

#cloudAccountModal .cloud-primary-button:active:not(:disabled) {
    transform: scale(0.995);
}

#cloudAccountModal .cloud-primary-button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    box-shadow: none;
    filter: none;
    background: #2468F2;
}

#cloudAccountModal .cloud-compact-button {
    width: auto;
    height: 36px;
    margin-top: 0;
    padding: 0 16px;
    flex-shrink: 0;
    font-size: 11.5px;
}

.cloud-inline-row {
    display: flex;
    align-items: center;
    gap: 8px;
}

#cloudAccountModal .cloud-inline-row input {
    flex: 1;
    min-width: 0;
    height: 36px;
    margin: 0;
    padding: 0 11px;
    box-sizing: border-box;
    border: 1px solid #E5E8EF;
    border-radius: 7px;
    background: #F7F8FA;
    color: #0F172A;
    font-size: 11.5px;
    outline: none;
    transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
}

#cloudAccountModal .cloud-inline-row input:focus {
    background: #FFFFFF;
    border-color: #2468F2;
    box-shadow: 0 0 0 3px rgba(36, 104, 242, 0.12);
}

#cloudAccountModal .cloud-ghost-button {
    height: 30px;
    padding: 0 11px;
    border: 1px solid #E5E8EF;
    border-radius: 6px;
    background: #FFFFFF;
    color: #475569;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

#cloudAccountModal .cloud-ghost-button:hover:not(:disabled) {
    background: #F7F8FA;
    border-color: #CBD5E1;
    color: #0F172A;
    box-shadow: none;
}

#cloudAccountModal .cloud-ghost-button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

#cloudAccountModal .cloud-danger-button {
    color: #DC2626;
    border-color: #FECACA;
    background: #FEF2F2;
}

#cloudAccountModal .cloud-danger-button:hover:not(:disabled) {
    color: #B91C1C;
    border-color: #FCA5A5;
    background: #FEE2E2;
    box-shadow: none;
}

.cloud-trust {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-top: auto;
    padding-top: 16px;
    font-size: 10.5px;
    color: #94A3B8;
    text-align: center;
}

.cloud-trust svg {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    fill: none;
    stroke: #94A3B8;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
}

.cloud-legal {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 9px;
    padding-top: 9px;
    font-size: 9.5px;
    color: #94A3B8;
}

.cloud-legal-mono {
    font-family: 'Cascadia Mono', 'Consolas', monospace;
}

.cloud-manage-pane {
    display: flex;
    flex-direction: column;
    max-height: 90vh;
    padding: 22px 24px 20px;
    overflow: hidden;
    background: #FFFFFF;
}

.cloud-manage-head {
    display: flex;
    flex-shrink: 0;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
}

.cloud-identity {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 11px;
    padding: 12px 13px;
    border-radius: 10px;
    background: #F5F7FA;
    border: 1px solid #E5E8EF;
}

.cloud-avatar {
    width: 38px;
    height: 38px;
    flex-shrink: 0;
    border-radius: 9px;
    display: grid;
    place-items: center;
    background: #2468F2;
    color: #FFFFFF;
    font-size: 14px;
    font-weight: 700;
}

.cloud-identity-text {
    flex: 1;
    min-width: 0;
}

.cloud-identity-email {
    font-size: 12.5px;
    font-weight: 600;
    color: #0F172A;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-identity-plan {
    margin-top: 3px;
    font-size: 10.5px;
    color: #64748B;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-plan-badge {
    flex-shrink: 0;
    padding: 3px 9px;
    border-radius: 999px;
    background: #EFF6FF;
    border: 1px solid #DBEAFE;
    color: #2468F2;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.5px;
    text-transform: uppercase;
}

#cloudAccountModal .cloud-logout-button {
    flex-shrink: 0;
}

.cloud-manage-tabs {
    display: flex;
    flex-shrink: 0;
    width: 100%;
    margin-top: 12px;
    box-sizing: border-box;
}

.cloud-manage-tabs .cloud-tab {
    flex: 1;
    min-width: 0;
    height: 32px;
    padding: 0 8px;
}

.cloud-tab-panel {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    margin-top: 2px;
    padding-right: 2px;
}

.cloud-tab-section {
    margin-top: 8px;
    padding-top: 6px;
    border-top: none;
}

.cloud-quota-guide {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-bottom: 9px;
    padding: 9px 11px;
    border-radius: 8px;
    border: 1px solid #DBEAFE;
    background: #EFF6FF;
}

.cloud-free-tier {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-bottom: 9px;
    padding: 9px 11px;
    border-radius: 8px;
    border: 1px solid #BBF7D0;
    background: #F0FDF4;
}

.cloud-free-tier-badge {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: 999px;
    background: #16A34A;
    color: #FFFFFF;
    font-size: 10px;
    font-weight: 700;
    white-space: nowrap;
}

.cloud-free-tier-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.cloud-free-tier-title {
    font-size: 11.5px;
    font-weight: 600;
    color: #166534;
}

.cloud-free-tier-desc {
    font-size: 10px;
    color: #15803D;
}

.cloud-quota-guide-main {
    font-size: 11.5px;
    font-weight: 600;
    color: #1E3A8A;
}

.cloud-quota-guide-sub {
    font-size: 10.5px;
    color: #2563EB;
}

.cloud-offer-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}

.cloud-offer-tag {
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 9px;
    font-weight: 600;
    line-height: 1.5;
}

.cloud-offer-tag-current {
    background: #F1F5F9;
    color: #475569;
}

.cloud-offer-tag-recommended {
    background: #2468F2;
    color: #FFFFFF;
}

#cloudAccountModal .cloud-offer-card.current-plan {
    border-color: #CBD5E1;
}

#cloudAccountModal .cloud-offer-card.recommended {
    border-color: #2468F2;
    box-shadow: 0 0 0 2px rgba(36, 104, 242, 0.16);
}

.cloud-metrics {
    display: grid;
    flex-shrink: 0;
    grid-template-columns: 1fr 1fr;
    gap: 9px;
    margin-top: 10px;
}

.cloud-metric {
    padding: 11px 13px;
    border-radius: 9px;
    background: #F5F7FA;
    border: 1px solid #E5E8EF;
}

.cloud-metric-value {
    font-size: 17px;
    font-weight: 700;
    color: #0F172A;
    letter-spacing: 0.2px;
}

.cloud-metric-value i {
    font-style: normal;
    font-size: 10.5px;
    font-weight: 500;
    color: #94A3B8;
}

.cloud-metric-label {
    display: block;
    margin-top: 3px;
    font-size: 10.5px;
    color: #64748B;
}

.cloud-section {
    margin-top: 14px;
    padding-top: 13px;
    border-top: 1px solid #F1F5F9;
}

.cloud-section-title {
    display: block;
    margin-bottom: 8px;
    font-size: 11px;
    font-weight: 600;
    color: #334155;
}

.cloud-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 9px;
    margin-bottom: 8px;
}

.cloud-section-head .cloud-section-title {
    margin-bottom: 0;
}

.cloud-section-note {
    font-size: 10px;
    color: #94A3B8;
}

.cloud-offer-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
}

#cloudAccountModal .cloud-offer-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 5px;
    width: 100%;
    height: auto;
    min-height: 56px;
    padding: 10px 12px;
    line-height: 1.35;
    border: 1px solid #E5E8EF;
    border-radius: 9px;
    background: #FFFFFF;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.16s ease, background 0.16s ease, box-shadow 0.16s ease;
}

#cloudAccountModal .cloud-offer-card:hover:not(:disabled) {
    border-color: #93C5FD;
    background: #F8FBFF;
}

#cloudAccountModal .cloud-offer-card.selected {
    border-color: #2468F2;
    background: #EFF6FF;
    box-shadow: 0 0 0 2px rgba(36, 104, 242, 0.12);
}

.cloud-offer-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
}

.cloud-offer-name {
    font-size: 11.5px;
    font-weight: 600;
    color: #0F172A;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-offer-price {
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 700;
    color: #2468F2;
    font-variant-numeric: tabular-nums;
}

.cloud-offer-cycle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}

.cloud-offer-cycle {
    font-size: 9.5px;
    font-weight: 600;
    color: #475569;
}

.cloud-offer-save-badge {
    padding: 1px 6px;
    border-radius: 999px;
    background: #FEF3C7;
    border: 1px solid #FDE68A;
    color: #B45309;
    font-size: 9px;
    font-weight: 700;
    white-space: nowrap;
}

.cloud-offer-monthly {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
}

.cloud-offer-monthly-text {
    font-size: 10px;
    color: #2468F2;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
}

.cloud-offer-yearly-badge {
    padding: 1px 6px;
    border-radius: 999px;
    background: #DC2626;
    color: #FFFFFF;
    font-size: 9px;
    font-weight: 700;
    white-space: nowrap;
}

#cloudAccountModal .cloud-offer-card.yearly-recommended:not(.selected) {
    border-color: #FDBA74;
    background: #FFFBF5;
}

.cloud-offer-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    font-size: 10px;
    color: #64748B;
}

.cloud-checkout-bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 9px;
}

.cloud-checkout-hint {
    flex: 1;
    min-width: 0;
    font-size: 10.5px;
    color: #B45309;
}

#cloudAccountModal .cloud-pay-button {
    flex-shrink: 0;
    padding: 0 14px;
}

.cloud-pending-order {
    margin-top: 9px;
    padding: 10px 11px;
    border-radius: 9px;
    border: 1px solid #BFDBFE;
    background: #EFF6FF;
    display: flex;
    flex-direction: column;
    gap: 7px;
}

.cloud-pending-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.cloud-pending-title {
    font-size: 11.5px;
    font-weight: 600;
    color: #1E3A8A;
}

.cloud-pending-no {
    font-size: 10px;
    color: #475569;
    font-family: 'Cascadia Mono', 'Consolas', monospace;
}

.cloud-pending-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 7px;
}

.cloud-order-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    max-height: 232px;
    overflow-y: auto;
}

.cloud-order-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 7px 9px;
    padding: 9px 11px;
    border-radius: 8px;
    border: 1px solid #E5E8EF;
    background: #FFFFFF;
    transition: border-color 0.16s ease, background 0.16s ease;
}

.cloud-order-row:hover {
    border-color: #CBD5E1;
    background: #FCFDFE;
}

.cloud-order-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.cloud-order-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.cloud-order-name {
    font-size: 11.5px;
    font-weight: 600;
    color: #0F172A;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-order-status {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 600;
}

.cloud-order-status-pending {
    background: #EFF6FF;
    color: #2468F2;
}

.cloud-order-status-paid {
    background: #ECFDF5;
    color: #059669;
}

.cloud-order-status-cancelled {
    background: #F1F5F9;
    color: #64748B;
}

.cloud-order-status-expired {
    background: #FEF2F2;
    color: #DC2626;
}

.cloud-order-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px 8px;
    font-size: 10px;
    color: #94A3B8;
}

.cloud-order-no {
    font-family: 'Cascadia Mono', 'Consolas', monospace;
    color: #475569;
}

.cloud-order-amount {
    font-weight: 600;
    color: #2468F2;
    font-variant-numeric: tabular-nums;
}

.cloud-order-expiry {
    font-size: 10px;
    color: #B45309;
}

.cloud-order-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    margin-left: auto;
}

.cloud-section-tools {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    justify-content: flex-end;
}

.cloud-device-list {
    display: flex;
    flex-direction: column;
    gap: 7px;
    max-height: 168px;
    overflow-y: auto;
}

.cloud-device-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 9px;
    padding: 9px 11px;
    border-radius: 8px;
    border: 1px solid #E5E8EF;
    background: #FFFFFF;
    transition: border-color 0.16s ease, background 0.16s ease;
}

.cloud-device-row:hover {
    border-color: #CBD5E1;
    background: #FCFDFE;
}

.cloud-device-meta {
    min-width: 0;
}

.cloud-device-name {
    font-size: 11.5px;
    font-weight: 600;
    color: #0F172A;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-device-sub {
    margin-top: 2px;
    font-size: 10px;
    color: #94A3B8;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cloud-current-tag {
    margin-left: 5px;
    padding: 1px 6px;
    border-radius: 999px;
    background: #EFF6FF;
    color: #2468F2;
    font-size: 9px;
    font-weight: 600;
}

.cloud-empty {
    padding: 13px;
    border-radius: 8px;
    border: 1px dashed #E5E8EF;
    font-size: 11px;
    color: #94A3B8;
    text-align: center;
}

.cloud-manage-pane .cloud-status {
    margin-top: 14px;
    margin-bottom: 0;
}

.cloud-auth-pane::-webkit-scrollbar,
.cloud-manage-pane::-webkit-scrollbar,
.cloud-tab-panel::-webkit-scrollbar,
.cloud-device-list::-webkit-scrollbar,
.cloud-order-list::-webkit-scrollbar {
    width: 6px;
}

.cloud-auth-pane::-webkit-scrollbar-thumb,
.cloud-manage-pane::-webkit-scrollbar-thumb,
.cloud-tab-panel::-webkit-scrollbar-thumb,
.cloud-device-list::-webkit-scrollbar-thumb,
.cloud-order-list::-webkit-scrollbar-thumb {
    background: #E2E8F0;
    border-radius: 3px;
}

@media (max-width: 900px) {
    .cloud-card {
        width: 100%;
        min-height: 0;
        flex-direction: column;
        max-height: 92vh;
    }

    .cloud-brand-pane {
        width: 100%;
        border-right: none;
        border-bottom: 1px solid #E5E8EF;
        padding: 20px 20px 16px;
        gap: 12px;
    }

    .cloud-profile-stage,
    .cloud-brand-footer {
        display: none;
    }

    .cloud-value-list {
        flex-direction: row;
        gap: 10px;
    }

    .cloud-value-item {
        flex: 1;
        min-width: 0;
    }

    .cloud-value-desc {
        display: none;
    }

    .cloud-auth-pane {
        padding: 20px;
    }
}
</style>
