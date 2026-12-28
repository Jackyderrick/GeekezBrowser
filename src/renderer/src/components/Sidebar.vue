<template>
    <aside class="sidebar">
        <nav class="sidebar-nav" :aria-label="$t('navUxLabel')">
            <div class="nav-group">
                <div class="nav-group-title">{{ $t('sidebarGroupWorkspace') }}</div>

                <button
                    class="nav-item"
                    :class="{ active: activeNav === 'profiles' }"
                    type="button"
                    data-nav="profiles"
                    :aria-current="activeNav === 'profiles' ? 'page' : undefined"
                    :title="activeNav === 'profiles' ? $t('navUxCurrent') : undefined"
                    @click="openWorkspace"
                >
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

                <button
                    class="nav-item"
                    :class="{ active: activeNav === 'fingerprint-check' }"
                    type="button"
                    data-nav="fingerprint-check"
                    :aria-current="activeNav === 'fingerprint-check' ? 'page' : undefined"
                    :title="activeNav === 'fingerprint-check' ? $t('navUxCurrent') : undefined"
                    @click="uiStore.openFingerprintCheckModal()"
                >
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
            </div>

            <div class="nav-group">
                <div class="nav-group-title">{{ $t('sidebarGroupResources') }}</div>

                <button
                    class="nav-item"
                    :class="{ active: activeNav === 'proxies' }"
                    type="button"
                    data-nav="proxies"
                    :aria-current="activeNav === 'proxies' ? 'page' : undefined"
                    :title="activeNav === 'proxies' ? $t('navUxCurrent') : undefined"
                    @click="uiStore.openProxyManager()"
                >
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

                <button
                    class="nav-item"
                    :class="{ active: activeNav === 'proxy-shop' }"
                    type="button"
                    data-nav="proxy-shop"
                    :aria-current="activeNav === 'proxy-shop' ? 'page' : undefined"
                    aria-haspopup="dialog"
                    @click="uiStore.openProxyShop()"
                >
                    <span class="nav-icon"><ShoppingBag :size="18" :stroke-width="1.8" aria-hidden="true" /></span>
                    <span class="nav-label">{{ $t('shopTitle') }}</span>
                </button>
            </div>

            <div class="nav-group">
                <div class="nav-group-title">{{ $t('sidebarGroupSystem') }}</div>

                <button
                    class="nav-item"
                    :class="{ active: activeNav === 'settings' }"
                    type="button"
                    data-nav="settings"
                    :aria-current="activeNav === 'settings' ? 'page' : undefined"
                    :title="activeNav === 'settings' ? $t('navUxCurrent') : undefined"
                    @click="openGlobalSettings"
                >
                    <span class="nav-icon">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="3.2" />
                            <path d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a1.94 1.94 0 1 1-2.74 2.74l-.06-.06A1.6 1.6 0 0 0 15 19.4a1.6 1.6 0 0 0-1 1.47V21a1.94 1.94 0 1 1-3.88 0v-.09A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.76.32l-.06.06a1.94 1.94 0 1 1-2.74-2.74l.06-.06A1.6 1.6 0 0 0 4.6 15a1.6 1.6 0 0 0-1.47-1H3a1.94 1.94 0 1 1 0-3.88h.09A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.94 1.94 0 1 1 2.74-2.74l.06.06A1.6 1.6 0 0 0 9 4.6a1.6 1.6 0 0 0 1-1.47V3a1.94 1.94 0 1 1 3.88 0v.09A1.6 1.6 0 0 0 15 4.6a1.6 1.6 0 0 0 1.76-.32l.06-.06a1.94 1.94 0 1 1 2.74 2.74l-.06.06A1.6 1.6 0 0 0 19.4 9v.09a1.6 1.6 0 0 0 1.47 1H21a1.94 1.94 0 1 1 0 3.88h-.09a1.6 1.6 0 0 0-1.47 1.03Z" />
                        </svg>
                    </span>
                    <span class="nav-label">{{ $t('sidebarSettings') }}</span>
                </button>
            </div>
        </nav>

        <div class="sidebar-bottom">
            <div class="sidebar-version">{{ engineVersion }}</div>
        </div>
    </aside>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { ShoppingBag } from '@lucide/vue';
import { useUIStore } from '../store/useUIStore';
import { useProfileStore } from '../store/useProfileStore';
import { useSettingsStore } from '../store/useSettingsStore';

const uiStore = useUIStore();
const profileStore = useProfileStore();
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

const activeNav = computed(() => {
    if (uiStore.fingerprintCheckModalVisible) return 'fingerprint-check';
    if (uiStore.proxyShopVisible) return 'proxy-shop';
    if (uiStore.proxyModalVisible) return 'proxies';
    if (uiStore.settingsModalVisible) return 'settings';
    return 'profiles';
});

function openWorkspace() {
    uiStore.closeSettings();
    uiStore.closeProxyManager();
    uiStore.closeProxyShop();
    uiStore.closeFingerprintCheckModal();
    uiStore.closeCloudAccount();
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
    padding: 14px 10px 12px;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-card);
    box-shadow: var(--shadow-card);
    overflow: hidden;
}

.sidebar-nav {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 0;
    overflow-y: auto;
}

.nav-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nav-group-title {
    padding: 0 10px;
    margin-bottom: 4px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--text-muted);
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
    position: relative;
    transition: background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s cubic-bezier(0.22, 1, 0.36, 1), color 0.18s cubic-bezier(0.22, 1, 0.36, 1), transform 0.14s cubic-bezier(0.22, 1, 0.36, 1);
}

.nav-item::before {
    content: '';
    position: absolute;
    left: 4px;
    top: 8px;
    bottom: 8px;
    width: 3px;
    border-radius: 99px;
    background: var(--accent);
    opacity: 0;
    transform: scaleY(0.4);
    transition: opacity 0.18s var(--ease-smooth), transform 0.22s var(--ease-smooth);
}

.nav-item.active::before {
    opacity: 1;
    transform: scaleY(1);
}

.nav-item:active:not(:disabled) {
    transform: scale(0.98);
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
    transition: transform 0.18s var(--ease-smooth);
}

.nav-item:hover .nav-icon {
    transform: scale(1.06);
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

.sidebar-bottom {
    flex: 0 0 auto;
    padding: 10px 4px 0;
    margin-top: 10px;
    border-top: 1px solid var(--border);
}

.sidebar-version {
    margin-top: 8px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    font-size: 10px;
    color: var(--text-muted);
    text-align: center;
    white-space: nowrap;
}
</style>
