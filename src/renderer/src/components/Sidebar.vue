<template>
    <aside class="sidebar">
        <div class="sidebar-top">
            <div class="sidebar-brand">
                <span class="brand-logo">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
                        <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
                        <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
                        <path d="M2 12a10 10 0 0 1 18-6" />
                        <path d="M2 16h.01" />
                        <path d="M21.8 16c.2-2 .131-5.354 0-6" />
                        <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
                        <path d="M8.65 22c.21-.66.45-1.32.57-2" />
                        <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
                    </svg>
                </span>
                <span class="brand-text">
                    <span class="brand-title">GeekEZ Browser</span>
                    <span class="brand-subtitle">{{ $t('sidebarBrandSub') }}</span>
                </span>
            </div>

            <button class="create-button" @click="requestCreateProfile">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                    <path d="M12 5v14M5 12h14" />
                </svg>
                <span>{{ $t('newProfile') }}</span>
            </button>

            <nav class="sidebar-nav">
                <button class="nav-item active">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
                            <path d="M3 12.5 12 17l9-4.5" />
                            <path d="M3 17 12 21.5 21 17" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarProfiles') }}</span>
                    <span class="nav-badge">{{ profileStore.profiles.length }}</span>
                </button>

                <button class="nav-item" @click="uiStore.openFingerprintCheckModal()">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2" />
                            <path d="M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2" />
                            <path d="M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2" />
                            <path d="M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" />
                            <path d="M8 12h8" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarFingerprintCheck') }}</span>
                </button>

                <button class="nav-item" @click="uiStore.openProxyManager()">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="2" y="14" width="8" height="6" rx="1.5" />
                            <rect x="14" y="14" width="8" height="6" rx="1.5" />
                            <path d="M6 14V9h12v5" />
                            <path d="M12 9V4" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarProxies') }}</span>
                </button>

                <button class="nav-item" @click="openExtensions">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M10 3h4v4a2 2 0 1 0 4 0V6h3v6h-3a2 2 0 1 0 0 4h3v5h-6v-3a2 2 0 1 0-4 0v3H4v-6h3a2 2 0 1 0 0-4H4V6h6V3Z" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarExtensions') }}</span>
                </button>

                <button class="nav-item" @click="openCloudSync">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M7 18a4 4 0 0 1-.6-7.96 5.5 5.5 0 0 1 10.7-1.2A4.5 4.5 0 0 1 17.5 18H7Z" />
                            <path d="M12 12v5" />
                            <path d="m9.6 14.6 2.4-2.6 2.4 2.6" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarCloudSync') }}</span>
                    <span class="nav-dot" :class="{ online: cloudAuthStore.isLoggedIn }"></span>
                </button>

                <button class="nav-item" @click="openGlobalSettings">
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="3.2" />
                            <path d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a1.94 1.94 0 1 1-2.74 2.74l-.06-.06A1.6 1.6 0 0 0 15 19.4a1.6 1.6 0 0 0-1 1.47V21a1.94 1.94 0 1 1-3.88 0v-.09A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.76.32l-.06.06a1.94 1.94 0 1 1-2.74-2.74l.06-.06A1.6 1.6 0 0 0 4.6 15a1.6 1.6 0 0 0-1.47-1H3a1.94 1.94 0 1 1 0-3.88h.09A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.94 1.94 0 1 1 2.74-2.74l.06.06A1.6 1.6 0 0 0 9 4.6a1.6 1.6 0 0 0 1-1.47V3a1.94 1.94 0 1 1 3.88 0v.09A1.6 1.6 0 0 0 15 4.6a1.6 1.6 0 0 0 1.76-.32l.06-.06a1.94 1.94 0 1 1 2.74 2.74l-.06.06A1.6 1.6 0 0 0 19.4 9v.09a1.6 1.6 0 0 0 1.47 1H21a1.94 1.94 0 1 1 0 3.88h-.09a1.6 1.6 0 0 0-1.47 1.03Z" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarSettings') }}</span>
                </button>
            </nav>
        </div>

        <div class="sidebar-bottom">
            <button v-if="!cloudAuthStore.isLoggedIn" class="account-card logged-out" @click="uiStore.openCloudAccount()">
                <span class="account-avatar muted">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                    </svg>
                </span>
                <span class="account-text">
                    <span class="account-title">{{ $t('sidebarLoginHint') }}</span>
                    <span class="account-sub">{{ $t('sidebarLoginSub') }}</span>
                </span>
            </button>

            <button v-else class="account-card" @click="uiStore.openCloudAccount()">
                <div class="account-head">
                    <span class="account-avatar">{{ accountInitial }}</span>
                    <span class="account-text">
                        <span class="account-title" :title="accountEmail">{{ accountEmail }}</span>
                        <span class="plan-badge">{{ planLabel }}</span>
                    </span>
                    <svg class="account-chevron" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="m8 9 4-4 4 4M8 15l4 4 4-4" />
                    </svg>
                </div>
                <div class="quota-block">
                    <div class="quota-row">
                        <span>{{ $t('quotaLabel') }}</span>
                        <span class="quota-value">{{ profileStore.profiles.length }} / {{ quotaLimit }}</span>
                    </div>
                    <div class="quota-track">
                        <div class="quota-fill" :style="{ width: quotaPercent + '%' }"></div>
                    </div>
                </div>
            </button>

            <div class="sidebar-version">{{ engineVersion }}</div>
        </div>
    </aside>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useCloudAuthStore } from '../store/useCloudAuthStore';
import { useSettingsStore } from '../store/useSettingsStore';

const uiStore = useUIStore();
const profileStore = useProfileStore();
const cloudAuthStore = useCloudAuthStore();
const settingsStore = useSettingsStore();

const engineVersion = ref('');
const appVersion = ref('');

const formatKernelTag = (snapshot) => {
    if (!snapshot) return '';
    if (snapshot.engine === 'fingerprint-chromium') {
        return snapshot.major ? `FP Core ${snapshot.major}` : 'FP Core';
    }
    return snapshot.major ? `Chromium ${snapshot.major}` : '';
};

const applyKernelTag = (snapshot) => {
    const parts = [];
    if (appVersion.value) parts.push(`v${appVersion.value}`);
    const kernelTag = formatKernelTag(snapshot);
    if (kernelTag) parts.push(kernelTag);
    engineVersion.value = parts.join(' · ');
};

const accountEmail = computed(() => cloudAuthStore.state.user?.email || cloudAuthStore.state.user?.phone || '');
const accountInitial = computed(() => (accountEmail.value.trim().charAt(0) || 'G').toUpperCase());
const planLabel = computed(() => cloudAuthStore.planName || 'Free');
const quotaLimit = computed(() => cloudAuthStore.maxProfiles || 0);
const quotaPercent = computed(() => {
    const limit = quotaLimit.value;
    if (!limit) return 0;
    return Math.min(100, Math.round((profileStore.profiles.length / limit) * 100));
});

function requireLogin() {
    if (cloudAuthStore.isLoggedIn) return true;
    uiStore.openCloudAccount();
    return false;
}

function requestCreateProfile() {
    if (!requireLogin()) return;
    const limit = quotaLimit.value;
    if (limit && profileStore.profiles.length >= limit) {
        const translate = window.t || ((key) => key);
        uiStore.showConfirm(translate('cloudProfileLimit'), () => uiStore.openCloudAccount(), '', {
            okText: translate('cloudOpenAccount'),
            cancelText: translate('cancel')
        });
        return;
    }
    uiStore.openAddModal();
}

function openExtensions() {
    uiStore.openSettings();
    settingsStore.setTab('extensions');
}

function openCloudSync() {
    if (!requireLogin()) return;
    uiStore.openSettings();
    settingsStore.setTab('cloud-sync');
}

function openGlobalSettings() {
    uiStore.openSettings();
    settingsStore.setTab('advanced');
}

onMounted(async () => {
    const info = await window.electronAPI?.invoke?.('get-app-info').catch(() => null);
    const version = String(info?.version || '').trim();
    if (version) appVersion.value = version;
    applyKernelTag(info?.kernelSnapshot || info?.kernelVersion);
});

watch(() => settingsStore.kernelStatus?.activeKernel, (activeKernel) => {
    if (!activeKernel) return;
    applyKernelTag(activeKernel);
});
</script>

<style scoped>
.sidebar {
    width: var(--sidebar-width);
    flex: 0 0 var(--sidebar-width);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: var(--card-bg);
    border-right: 1px solid var(--border);
    overflow: hidden;
}

.sidebar-top {
    padding: 14px 12px 0;
}

.sidebar-brand {
    display: flex;
    align-items: center;
    gap: 9px;
    margin-bottom: 12px;
    padding: 0 2px;
    min-width: 0;
}

.brand-logo {
    flex: 0 0 28px;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: #FFFFFF;
    background: var(--accent);
    border-radius: 8px;
}

.brand-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
}

.brand-title {
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--text-primary);
    white-space: nowrap;
}

.brand-subtitle {
    font-size: 10px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.create-button {
    width: 100%;
    height: 34px;
    margin-bottom: 14px;
    font-size: 13px;
    font-weight: 600;
    color: #FFFFFF;
    background: var(--accent);
    border-color: var(--accent);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 1px 2px rgba(24, 29, 38, 0.08);
}

.create-button:hover:not(:disabled) {
    background: var(--accent-hover);
    border-color: var(--accent-hover);
}

.sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nav-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid transparent;
    border-radius: 8px;
    justify-content: flex-start;
}

.nav-item:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--surface-hover);
    border-color: transparent;
}

.nav-item.active {
    color: var(--accent);
    font-weight: 600;
    background: var(--accent-soft);
    border-color: var(--accent-border);
}

.nav-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
}

.nav-label {
    flex: 1 1 auto;
    text-align: left;
}

.nav-badge {
    min-width: 22px;
    height: 18px;
    padding: 0 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    background: rgba(36, 104, 242, 0.1);
    border-radius: 9px;
}

.nav-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #C9CDD4;
}

.nav-dot.online {
    background: #12B76A;
}

.sidebar-bottom {
    padding: 12px;
    border-top: 1px solid var(--border);
}

.account-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    width: 100%;
    padding: 10px;
    text-align: left;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: 8px;
    height: auto;
}

.account-card:hover:not(:disabled) {
    background: var(--surface-hover);
    border-color: var(--border-strong);
}

.account-card.logged-out {
    flex-direction: row;
    align-items: center;
    gap: 8px;
}

.account-head {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
}

.account-avatar {
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    color: #FFFFFF;
    background: var(--accent);
    border-radius: 50%;
}

.account-avatar.muted {
    color: var(--text-muted);
    background: #E9ECF2;
}

.account-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1 1 auto;
}

.account-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.account-sub {
    font-size: 10.5px;
    font-weight: 400;
    color: var(--text-muted);
}

.plan-badge {
    align-self: flex-start;
    padding: 1px 6px;
    font-size: 10px;
    font-weight: 600;
    color: #A15C00;
    background: var(--warning-soft);
    border: 1px solid #FFE0B2;
    border-radius: 4px;
}

.account-chevron {
    flex: 0 0 auto;
    color: var(--text-muted);
}

.quota-block {
    width: 100%;
    padding-top: 8px;
    border-top: 1px solid var(--border);
}

.quota-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 5px;
    font-size: 10.5px;
    color: var(--text-secondary);
}

.quota-value {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    color: var(--text-primary);
}

.quota-track {
    height: 4px;
    overflow: hidden;
    background: #E9ECF2;
    border-radius: 4px;
}

.quota-fill {
    height: 100%;
    background: var(--accent);
    border-radius: 4px;
    transition: width 0.25s ease;
}

.sidebar-version {
    margin-top: 8px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    color: var(--text-muted);
    text-align: center;
}
</style>
