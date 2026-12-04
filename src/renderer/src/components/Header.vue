<template>
    <header class="titlebar">
        <div class="brand">
            <span class="brand-mark">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 3 5 6v5.5c0 4.4 3 8 7 9.5 4-1.5 7-5.1 7-9.5V6l-7-3Z" />
                    <path d="m9.2 12 2 2 3.6-3.8" />
                </svg>
            </span>
            <span class="brand-name">{{ $t('appBrandName') }}</span>
            <span v-if="appVersion" class="version-pill">v{{ appVersion }}</span>
            <button v-if="cloudAuthStore.isLoggedIn" class="plan-pill" type="button" @click="uiStore.openCloudAccount()">
                <span class="plan-name">{{ planLabel }}</span>
                <span class="plan-count">{{ profileStore.profiles.length }}/{{ quotaLimit }}</span>
            </button>
        </div>

        <div class="titlebar-actions">
            <button class="sync-pill" :class="{ ready: cloudAuthStore.isLoggedIn }" @click="handleSyncClick">
                <span class="sync-dot"></span>
                <span>{{ syncLabel }}</span>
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
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useProfileStore } from '../store/useProfileStore';
import { useSettingsStore } from '../store/useSettingsStore';

const uiStore = useUIStore();
const cloudAuthStore = useCloudAuthStore();
const profileStore = useProfileStore();
const settingsStore = useSettingsStore();
const appVersion = ref('');

const translate = (key) => (window.t ? window.t(key) : key);

const syncLabel = computed(() => (cloudAuthStore.isLoggedIn
    ? translate('cloudSyncReady')
    : translate('cloudSyncSignedOut')));

const planLabel = computed(() => cloudAuthStore.planName || 'Free');
const quotaLimit = computed(() => cloudAuthStore.maxProfiles || 0);
const accountEmail = computed(() => cloudAuthStore.state.user?.email || cloudAuthStore.state.user?.phone || '');
const accountInitial = computed(() => (accountEmail.value.trim().charAt(0) || 'W').toUpperCase());

function handleSyncClick() {
    if (!cloudAuthStore.isLoggedIn) {
        uiStore.openCloudAccount();
        return;
    }
    uiStore.openSettings();
    settingsStore.setTab('cloud-sync');
}

onMounted(() => {
    window.electronAPI?.invoke?.('get-app-info')
        .then((info) => {
            if (info?.version) appVersion.value = String(info.version);
            if (info?.platform) document.documentElement.dataset.platform = info.platform;
            if (info?.nativeGlass) document.documentElement.dataset.nativeGlass = 'true';
            else delete document.documentElement.dataset.nativeGlass;
        })
        .catch(() => { });
});
</script>

<style scoped>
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
    color: #FFFFFF;
    background: var(--accent);
    border-radius: 8px;
}

.brand-name {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-primary);
    white-space: nowrap;
}

.version-pill {
    padding: 1px 6px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    color: var(--text-muted);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 4px;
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

.sync-pill.ready {
    color: #067647;
    background: #ECFDF3;
    border-color: #ABEFC6;
}

.sync-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #C9CDD4;
}

.sync-pill.ready .sync-dot {
    background: #12B76A;
    animation: sync-dot-pulse 2.4s ease-in-out infinite;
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
