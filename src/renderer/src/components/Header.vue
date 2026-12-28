<template>
    <header class="titlebar">
        <div class="brand">
            <span class="brand-mark">
                <img src="../../../../resources/logo.svg" alt="" />
            </span>
            <span class="brand-name">{{ $t('appBrandName') }}</span>
            <button v-if="cloudAuthStore.isLoggedIn" class="plan-pill" type="button" data-plan-anchor="quota" @click="openPlanAccount">
                <span class="plan-name">{{ planLabel }}</span>
                <span class="plan-count">{{ profileStore.profiles.length }}/{{ quotaLimit }}</span>
            </button>
        </div>

        <div class="titlebar-actions">
            <button type="button" class="sync-pill" @click="openShop">{{ shopText('title') }}</button>
            <button
                class="sync-pill"
                :class="'state-' + pillState"
                type="button"
                :data-sync-state="pillState"
                :data-conflict-count="conflictCount"
                :title="syncPillTitle"
                @click="handleSyncClick"
            >
                <span class="sync-dot"></span>
                <span class="sync-label">{{ syncPillLabel }}</span>
            </button>
            <button class="lang-button" @click="uiStore.toggleLang()">
                <span :class="{ active: uiStore.lang === 'cn' }">中文</span>
                <span class="lang-sep">/</span>
                <span :class="{ active: uiStore.lang === 'en' }">EN</span>
            </button>
            <button class="account-pill" type="button" @click="uiStore.openCloudAccount()">
                <template v-if="cloudAuthStore.isLoggedIn">
                    <span class="account-avatar">{{ accountInitial }}</span>
                    <span class="account-email" :title="accountEmail">{{ accountEmail }}</span>
                    <svg class="account-chevron" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="m6.6 9.6 5.4 5.4 5.4-5.4" />
                    </svg>
                </template>
                <template v-else>
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                    </svg>
                    <span>{{ $t('cloudAccountButton') }}</span>
                </template>
            </button>
        </div>
    </header>
    <dialog v-if="cloudAuthStore.isLoggedIn" ref="shopDialog" class="shop-dialog" :aria-label="shopText('market')">
        <button type="button" class="sync-pill shop-close" @click="shopDialog.close()">{{ shopText('close') }}</button>
        <p v-if="checkoutFailed" role="alert">{{ shopText('checkoutFailed') }}</p>
        <ResidentialWorkbench v-if="shopLoaded" :key="cloudAuthStore.state.user?.id" :invoke="ipcService.invoke"
            :profiles="profileStore.profiles.map(({ id, name }) => ({ id, name }))" :locale="uiStore.lang === 'en' ? 'en' : 'zh'"
            @checkout="openShopCheckout" @bound="profileStore.loadProfiles()" />
    </dialog>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useProfileStore } from '../store/useProfileStore';
import { useSettingsStore } from '../store/useSettingsStore';

import ResidentialWorkbench from './residential/ResidentialWorkbench.vue';
import { translate as shopTranslate } from './residential/messages.mjs';
import { ipcService } from '../services/ipc.service';

const shopDialog = ref(null);
const shopLoaded = ref(false);
const checkoutFailed = ref(false);
const shopText = key => shopTranslate(uiStore.lang, key);
function openShop() {
    if (!cloudAuthStore.isLoggedIn) return uiStore.openCloudAccount();
    shopLoaded.value = true;
    shopDialog.value.showModal();
}
async function openShopCheckout(url) {
    checkoutFailed.value = !(await cloudAuthStore.openCheckoutUrl(url)).ok;
}

const uiStore = useUIStore();
const cloudAuthStore = useCloudAuthStore();
const profileStore = useProfileStore();
const settingsStore = useSettingsStore();
const syncStatus = ref(null);
let unsubscribeSyncStatus;
let lastAutoErrorKey = '';

const translate = (key) => (window.t ? window.t(key) : key);

const conflictCount = computed(() => {
    const value = syncStatus.value;
    const count = Number(value?.conflictCount ?? value?.conflicts ?? 0);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
});

const pillState = computed(() => {
    const status = syncStatus.value || {};
    const phase = status.phase || 'idle';
    if (phase === 'syncing' || status.busy) return 'syncing';
    if (phase === 'conflict' || conflictCount.value > 0) return 'conflict';
    if (phase === 'unauthenticated') return 'unauthenticated';
    if (phase === 'error' || (status.error && phase !== 'idle')) return 'error';
    if (!cloudAuthStore.isLoggedIn && !status.configured) return 'unauthenticated';
    if (phase === 'success') return 'success';
    return 'idle';
});

const syncPillLabel = computed(() => {
    if (pillState.value === 'unauthenticated') return translate('syncUxPillSignedOut');
    if (pillState.value === 'syncing') return translate('syncUxPillSyncing');
    if (pillState.value === 'conflict') return translate('syncUxPillConflict').replace('{count}', String(conflictCount.value));
    if (pillState.value === 'error') return translate('syncUxPillError');
    if (pillState.value === 'success') return translate('syncUxPillSynced');
    return translate('syncUxPillIdle');
});

const syncErrorText = computed(() => {
    const code = syncStatus.value?.error || '';
    if (!code) return translate('syncUxPillError');
    if (code === 'syncQuotaExceeded') return translate('syncUxQuotaError');
    return translate(code);
});

const syncPillTitle = computed(() => {
    if (pillState.value === 'unauthenticated') return translate('syncUxPillHintSignedOut');
    const status = syncStatus.value || {};
    if (pillState.value === 'error') {
        const detail = status.errorDetail ? ` (${status.errorDetail})` : '';
        return `${syncErrorText.value}${detail} · ${translate('syncUxPillHintOpenSync')}`;
    }
    if (pillState.value === 'conflict') return `${translate('syncUxPhaseConflict')} · ${translate('syncUxPillHintOpenSync')}`;
    return translate('syncUxPillHintOpenSync');
});

const planLabel = computed(() => cloudAuthStore.planName || 'Free');
const quotaLimit = computed(() => cloudAuthStore.maxProfiles || 0);
const accountEmail = computed(() => cloudAuthStore.state.user?.email || cloudAuthStore.state.user?.phone || '');
const accountInitial = computed(() => (accountEmail.value.trim().charAt(0) || 'W').toUpperCase());

function applySyncStatus(next) {
    if (!next || typeof next !== 'object') return;
    syncStatus.value = next;
    if (next.phase === 'error' && next.origin === 'auto' && next.error) {
        const autoErrorKey = `${next.error}|${next.errorDetail || ''}`;
        if (lastAutoErrorKey !== autoErrorKey) {
            lastAutoErrorKey = autoErrorKey;
            const message = next.error === 'syncQuotaExceeded' ? translate('syncUxQuotaError') : translate(next.error);
            const detail = next.errorDetail ? ` (${next.errorDetail})` : '';
            uiStore.showAlert(translate('syncUxAutoSyncFailed').replace('{message}', `${message}${detail}`));
        }
    } else if (next.phase === 'success') {
        lastAutoErrorKey = '';
    }
}

async function loadSyncStatus() {
    try {
        const result = await window.electronAPI?.invoke?.('config-sync-status');
        if (result?.success && result.data) applySyncStatus(result.data);
    } catch { }
}

function openPlanAccount() {
    const requiredProfiles = Math.max(profileStore.profiles.length + 1, quotaLimit.value + 1);
    const recommendedOffer = cloudAuthStore.findRecommendedOffer(requiredProfiles);
    cloudAuthStore.requestAccountModalTab('upgrade', recommendedOffer?.id || '');
    uiStore.openCloudAccount();
}

function handleSyncClick() {
    if (pillState.value === 'unauthenticated' && !cloudAuthStore.isLoggedIn) {
        uiStore.openCloudAccount();
        return;
    }
    uiStore.openSettings();
    settingsStore.setTab('cloud-sync');
}

onMounted(() => {
    unsubscribeSyncStatus = window.electronAPI?.onConfigSyncStatus?.(applySyncStatus);
    loadSyncStatus();
    window.electronAPI?.invoke?.('get-app-info')
        .then((info) => {
            if (info?.platform) document.documentElement.dataset.platform = info.platform;
            if (info?.nativeGlass) document.documentElement.dataset.nativeGlass = 'true';
            else delete document.documentElement.dataset.nativeGlass;
        })
        .catch(() => { });
});

onUnmounted(() => {
    unsubscribeSyncStatus?.();
});
</script>

<style scoped>
.shop-dialog { width: min(1050px, 94vw); max-height: 90vh; margin: auto; padding: 14px; border: 0; border-radius: 18px; background: #f5f8fb; overflow: auto; }
.shop-dialog::backdrop { background: #10273f66; }
.shop-close { float: right; position: sticky; top: 0; z-index: 1; }
.shop-dialog [role="alert"] { color: #942936; }

.titlebar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: var(--titlebar-height);
    flex: 0 0 var(--titlebar-height);
    padding: 0 148px 0 16px;
    background: var(--card-bg);
    border-bottom: 1px solid var(--border);
    -webkit-app-region: drag;
    user-select: none;
}

.brand {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
}

.brand-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    background: transparent;
}

.brand-mark img {
    display: block;
    width: 26px;
    height: 26px;
}

.brand-name {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-primary);
    white-space: nowrap;
}

.plan-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 22px;
    padding: 0 9px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    -webkit-app-region: no-drag;
    cursor: pointer;
}

.plan-pill:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.plan-count {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    color: var(--text-primary);
}

.titlebar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    -webkit-app-region: no-drag;
}

.sync-pill {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 0 10px;
    gap: 6px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    -webkit-app-region: no-drag;
    cursor: pointer;
}

.sync-label {
    white-space: nowrap;
}

.sync-pill.state-success {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.sync-pill.state-syncing {
    color: #1B54CC;
    background: #EEF4FF;
    border-color: #B7CCFA;
}

.sync-pill.state-conflict {
    color: #A15C00;
    background: #FFF7E8;
    border-color: #F6D9A8;
}

.sync-pill.state-error {
    color: #B42318;
    background: #FEF3F2;
    border-color: #F9C6C0;
}

.sync-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #C9CDD4;
}

.sync-pill.state-success .sync-dot {
    background: #12B76A;
    animation: sync-dot-pulse 2.4s ease-in-out infinite;
}

.sync-pill.state-syncing .sync-dot {
    background: #2468F2;
    animation: sync-dot-pulse 1s ease-in-out infinite;
}

.sync-pill.state-conflict .sync-dot {
    background: #E08A00;
}

.sync-pill.state-error .sync-dot {
    background: #D92D20;
}

.sync-pill.state-unauthenticated .sync-dot {
    background: #C9CDD4;
}

@keyframes sync-dot-pulse {
    0%, 100% {
        opacity: 1;
        transform: scale(1);
    }
    50% {
        opacity: 0.55;
        transform: scale(0.86);
    }
}

.lang-button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 26px;
    padding: 0 8px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 6px;
    -webkit-app-region: no-drag;
    cursor: pointer;
}

.lang-button .active {
    color: var(--accent);
    font-weight: 600;
}

.lang-sep {
    color: #C9CDD4;
}

.lang-button:hover:not(:disabled) {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: #B7CCFA;
}

.account-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 28px;
    padding: 0 10px 0 3px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--text-secondary);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 999px;
    -webkit-app-region: no-drag;
    cursor: pointer;
}

.account-pill:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--card-bg);
    border-color: var(--border-strong);
}

.account-avatar {
    width: 22px;
    height: 22px;
    flex: 0 0 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 700;
    color: #FFFFFF;
    background: var(--accent);
    border-radius: 50%;
}

.account-email {
    max-width: 112px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.account-chevron {
    flex: 0 0 auto;
    color: var(--text-muted);
}
</style>
